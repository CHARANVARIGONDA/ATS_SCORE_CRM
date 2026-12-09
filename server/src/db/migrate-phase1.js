import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { getPool, initDatabase, query } from "./pool.js";
import { extractCandidateName, parseResumeBuffer } from "../services/parser.js";

async function migratePhase1() {
  try {
    await initDatabase();

    const existing = await query(
      "SELECT id, full_name, original_filename, resume_file_path, redacted_resume_text FROM candidates"
    );
    let correctedNames = 0;
    let flaggedNeedsReview = 0;

    for (const row of existing.rows) {
      let nameInfo = null;
      if (row.resume_file_path) {
        const fp = path.resolve("./uploads", row.resume_file_path);
        if (fs.existsSync(fp)) {
          const parsed = await parseResumeBuffer(fs.readFileSync(fp), "", row.original_filename);
          nameInfo = {
            fullName: parsed.contact.fullName,
            nameNeedsReview: parsed.contact.nameNeedsReview,
          };
        }
      }

      if (!nameInfo || nameInfo.nameNeedsReview) {
        nameInfo = extractCandidateName(row.redacted_resume_text || "", row.original_filename || "");
      }

      if (!nameInfo.nameNeedsReview && nameInfo.fullName !== row.full_name) {
        await query(
          "UPDATE candidates SET full_name = $1, name_needs_review = FALSE WHERE id = $2",
          [nameInfo.fullName, row.id]
        );
        correctedNames += 1;
      } else if (nameInfo.nameNeedsReview) {
        await query(
          "UPDATE candidates SET full_name = 'Name needs review', name_needs_review = TRUE WHERE id = $1",
          [row.id]
        );
        flaggedNeedsReview += 1;
      }
    }

    console.log(
      JSON.stringify({
        migration: "name_recheck_complete",
        existingCandidatesChecked: existing.rows.length,
        correctedNames,
        flaggedNeedsReview,
      })
    );
  } catch (err) {
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await getPool().end();
  }
}

migratePhase1();
