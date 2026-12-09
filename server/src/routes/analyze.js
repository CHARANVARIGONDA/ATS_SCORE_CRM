import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import multer from "multer";
import { query } from "../db/pool.js";
import { MAX_FILE_SIZE_BYTES, parseResumeBuffer } from "../services/parser.js";
import { scoreResumeDeterministic, SCORING_VERSION } from "../services/scoring.js";
import { getGeminiStructuredTips } from "../services/llm.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOADS_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), "ats-uploads")
  : path.resolve(__dirname, "../../uploads");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

function sha256(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function saveResumeFile(buffer, originalname) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const safeName = String(originalname || "resume.txt").replace(/[^A-Za-z0-9._-]/g, "_");
  const filename = `${Date.now()}_${crypto.randomBytes(6).toString("hex")}_${safeName}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buffer);
  return filename;
}

export function createAnalyzeRouter(deps = {}) {
  const router = express.Router();

  router.post("/", upload.single("resume"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Please upload a PDF, DOCX, or TXT resume file." });
      }
      if (req.body?.consent === "false" || req.body?.consent === false) {
        return res.status(400).json({ error: "Candidate consent is required before analysis." });
      }

      const parsed = await parseResumeBuffer(
        req.file.buffer,
        req.file.mimetype,
        req.file.originalname
      );

      // Load settings
      const settingsRes = await query("SELECT key, value FROM app_settings");
      const settingsMap = Object.fromEntries(settingsRes.rows.map((r) => [r.key, r.value]));
      let threshold = Number(settingsMap.shortlist_threshold || 70);

      // Resolve optional Job Role or custom Job Description
      let jobRoleId = req.body?.jobRoleId ? Number(req.body.jobRoleId) : null;
      let jobTitle = String(req.body?.jobTitle || "").trim();
      let jobDescription = String(req.body?.jobDescription || "").trim();
      let requiredSkills = [];
      let preferredSkills = [];

      if (jobRoleId && !Number.isNaN(jobRoleId)) {
        const roleRes = await query(
          "SELECT id, title, description, required_skills, preferred_skills, shortlist_threshold FROM job_roles WHERE id = $1",
          [jobRoleId]
        );
        if (roleRes.rows.length > 0) {
          const role = roleRes.rows[0];
          jobTitle = jobTitle || role.title;
          requiredSkills = JSON.parse(role.required_skills || "[]");
          preferredSkills = JSON.parse(role.preferred_skills || "[]");
          threshold = Number(role.shortlist_threshold || threshold);
          jobDescription =
            jobDescription || `${role.description}\nRequired Skills: ${requiredSkills.join(", ")}`;
        } else {
          jobRoleId = null;
        }
      }

      // Deterministic Cache Key = file_hash + role/JD_hash + scoring_version
      const fileHash = sha256(req.file.buffer);
      const jdHash = sha256(`${jobRoleId || ""}|${jobTitle}|${jobDescription}`);
      const cacheKey = `${fileHash}:${jdHash}:${SCORING_VERSION}`;

      let deterministicScore;
      let cached = false;

      const cacheRes = await query("SELECT result_json FROM analysis_cache WHERE cache_key = $1", [
        cacheKey,
      ]);

      if (cacheRes.rows.length > 0) {
        deterministicScore = JSON.parse(cacheRes.rows[0].result_json);
        cached = true;
      } else {
        deterministicScore = scoreResumeDeterministic(parsed, {
          jobDescription,
          jobTitle,
          requiredSkills,
          preferredSkills,
        });
        await query(
          `INSERT INTO analysis_cache (cache_key, file_hash, jd_hash, scoring_version, result_json)
           VALUES ($1, $2, $3, $4, $5)`,
          [cacheKey, fileHash, jdHash, SCORING_VERSION, JSON.stringify(deterministicScore)]
        );
      }

      const aiResult = await getGeminiStructuredTips({
        redactedText: parsed.redactedText,
        jobDescription,
        llmOverrides: deps.llmOverrides,
      });

      const shortlisted = !parsed.isScannedPdf && deterministicScore.overallScore >= threshold;
      const pipelineStage = shortlisted ? "shortlisted" : "rejected";
      const storedFilename = saveResumeFile(req.file.buffer, req.file.originalname);

      const fullAnalysis = {
        ...deterministicScore,
        aiTips: aiResult.tips,
        aiAvailable: aiResult.aiAvailable,
        extractedByAi: {
          skills: aiResult.extractedSkills,
          titles: aiResult.extractedTitles,
        },
      };

      const parsedPayload = JSON.stringify({
        sections: parsed.sections,
        skills: parsed.skills,
        employment: parsed.employment,
        layout: parsed.layout,
      });

      // Duplicate detection by email or phone
      let existingCandidate = null;
      if (parsed.contact.email || parsed.contact.phone) {
        const dupRes = await query(
          `SELECT id, ats_score, shortlisted, pipeline_stage
           FROM candidates
           WHERE ($1::text IS NOT NULL AND email = $1)
              OR ($2::text IS NOT NULL AND phone = $2)
           ORDER BY id DESC
           LIMIT 1`,
          [parsed.contact.email, parsed.contact.phone]
        );
        if (dupRes.rows.length > 0) {
          existingCandidate = dupRes.rows[0];
        }
      }

      let candidateId;
      let duplicateUpdated = false;

      if (existingCandidate) {
        candidateId = existingCandidate.id;
        duplicateUpdated = true;
        const nextShortlisted = existingCandidate.shortlisted || shortlisted;
        const nextStage =
          existingCandidate.pipeline_stage === "rejected" && shortlisted
            ? "shortlisted"
            : existingCandidate.pipeline_stage;

        await query(
          `UPDATE candidates
           SET full_name = $1, name_needs_review = $2, original_filename = $3,
               resume_file_path = $4, file_hash = $5, job_role_id = $6,
               job_title_applied = $7, ats_score = $8, shortlisted = $9,
               pipeline_stage = $10, parsed_json = $11, analysis_json = $12,
               redacted_resume_text = $13, updated_at = CURRENT_TIMESTAMP
           WHERE id = $14`,
          [
            parsed.contact.fullName,
            parsed.contact.nameNeedsReview,
            req.file.originalname,
            storedFilename,
            fileHash,
            jobRoleId,
            jobTitle || "General ATS Check",
            deterministicScore.overallScore,
            nextShortlisted,
            nextStage,
            parsedPayload,
            JSON.stringify(fullAnalysis),
            parsed.redactedText,
            candidateId,
          ]
        );
      } else {
        const insertRes = await query(
          `INSERT INTO candidates (
            full_name, name_needs_review, email, phone, address, linkedin_url, github_url,
            original_filename, resume_file_path, file_hash, job_role_id, job_title_applied,
            ats_score, shortlisted, pipeline_stage, llm_provider,
            parsed_json, analysis_json, redacted_resume_text, consent_given
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,TRUE)
          RETURNING id`,
          [
            parsed.contact.fullName,
            parsed.contact.nameNeedsReview,
            parsed.contact.email,
            parsed.contact.phone,
            parsed.contact.address,
            parsed.contact.linkedinUrl,
            parsed.contact.githubUrl,
            req.file.originalname,
            storedFilename,
            fileHash,
            jobRoleId,
            jobTitle || "General ATS Check",
            deterministicScore.overallScore,
            shortlisted,
            pipelineStage,
            aiResult.aiAvailable ? "deterministic+gemini" : "deterministic",
            parsedPayload,
            JSON.stringify(fullAnalysis),
            parsed.redactedText,
          ]
        );
        candidateId = insertRes.rows[0].id;
      }

      // Compute score delta vs previous upload (if duplicate candidate)
      let previousScore = null;
      if (duplicateUpdated) {
        const prevHist = await query(
          "SELECT ats_score FROM candidate_score_history WHERE candidate_id = $1 ORDER BY id DESC LIMIT 1",
          [candidateId]
        );
        if (prevHist.rows.length > 0) {
          previousScore = Number(prevHist.rows[0].ats_score);
        }
      }

      // Append to score history for every upload
      await query(
        `INSERT INTO candidate_score_history
         (candidate_id, job_role_id, job_title_applied, ats_score, file_hash, analysis_json)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          candidateId,
          jobRoleId,
          jobTitle || "General ATS Check",
          deterministicScore.overallScore,
          fileHash,
          JSON.stringify(fullAnalysis),
        ]
      );

      await query(
        `INSERT INTO activity_logs (candidate_id, actor_email, action_type, summary, metadata)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          candidateId,
          "system@ats-analyzer",
          shortlisted ? "shortlisted" : "analyzed",
          duplicateUpdated
            ? `Re-uploaded resume for "${jobTitle || "General ATS Check"}" — score ${deterministicScore.overallScore}/100.`
            : shortlisted
              ? `Auto-shortlisted for "${jobTitle || "General ATS Check"}" with score ${deterministicScore.overallScore}/100 (threshold ${threshold}).`
              : `Analyzed with score ${deterministicScore.overallScore}/100 (below threshold ${threshold}).`,
          JSON.stringify({ score: deterministicScore.overallScore, threshold, cached }),
        ]
      );

      const redFlags = [];
      if (parsed.isScannedPdf) redFlags.push("Image-only scanned PDF: an ATS cannot read this file");
      if (parsed.layout?.hasMultiColumn) redFlags.push("Multi-column layout detected (may scramble reading order)");
      if (parsed.layout?.hasTables) redFlags.push("Table formatting detected");
      if (parsed.contact.nameNeedsReview) redFlags.push("Candidate name could not be confidently identified");
      if (!parsed.contact.email) redFlags.push("No email address detected");
      if (!parsed.contact.phone) redFlags.push("No phone number detected");

      // Public response NEVER exposes shortlisted / selected status
      return res.status(201).json({
        candidateId,
        cached,
        fileHash,
        jobTitle: jobTitle || "General ATS Check",
        provider: aiResult.aiAvailable ? "deterministic+gemini" : "deterministic",
        scoreDelta:
          previousScore !== null ? deterministicScore.overallScore - previousScore : null,
        piiProtection: {
          redactedBeforeLlm: true,
          ...parsed.piiStats,
        },
        contactPreview: {
          fullName: parsed.contact.fullName,
          nameNeedsReview: parsed.contact.nameNeedsReview,
          hasEmail: Boolean(parsed.contact.email),
          hasPhone: Boolean(parsed.contact.phone),
        },
        atsPreview: {
          extractedPlainText: parsed.rawText.slice(0, 4000),
          detectedSections: parsed.sections,
          detectedContactFields: parsed.contact,
          redFlags,
        },
        analysis: {
          scoreLabel: deterministicScore.scoreLabel,
          overallScore: deterministicScore.overallScore,
          atsReadinessScore: deterministicScore.atsReadinessScore,
          jobMatchScore: deterministicScore.jobMatchScore,
          readinessRaw: deterministicScore.readinessRaw,
          titleScore: deterministicScore.titleScore,
          subScores: deterministicScore.subScores,
          categories: deterministicScore.categories,
          keywordDetails: deterministicScore.keywordDetails,
          matchedSkills: deterministicScore.matchedSkills,
          missingSkills: deterministicScore.missingSkills,
          checks: deterministicScore.checks,
          strengths: deterministicScore.strengths,
          improvements: deterministicScore.improvements,
          aiTips: aiResult.tips,
          aiAvailable: aiResult.aiAvailable,
          summary: deterministicScore.summary,
        },
      });
    } catch (err) {
      return res.status(400).json({ error: err.message || "Failed to analyze resume." });
    }
  });

  return router;
}

export default createAnalyzeRouter();
