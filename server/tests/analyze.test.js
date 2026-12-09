import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { newDb } from "pg-mem";
import { initDatabase, query } from "../src/db/pool.js";
import { createApp } from "../src/app.js";
import { SAMPLE_A_STRONG_BACKEND, SAMPLE_B_SPARSE_BEGINNER } from "./fixtures/resumes.js";

describe("POST /api/analyze (Phase 2: Hidden Public Shortlist & Duplicate Detection)", () => {
  beforeEach(async () => {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    await initDatabase(new Pool());
  });

  it("redacts PII before Gemini, hides shortlist status from public response, and stores shortlist in DB", async () => {
    let textSeenByGemini = "";
    const app = createApp({
      llmOverrides: {
        extractAndTip: async ({ redactedText }) => {
          textSeenByGemini = redactedText;
          return {
            extractedSkills: ["Node.js", "PostgreSQL"],
            extractedTitles: ["Senior Backend Engineer"],
            tips: ["Highlight Kubernetes scale metrics."],
            aiAvailable: true,
          };
        },
      },
    });

    const res = await request(app)
      .post("/api/analyze")
      .attach("resume", Buffer.from(SAMPLE_A_STRONG_BACKEND, "utf8"), "arjun.txt")
      .field("jobTitle", "Backend Engineer")
      .field("jobDescription", "Node.js, Express, PostgreSQL, Docker, Kubernetes, Redis");

    expect(res.status).toBe(201);
    expect(res.body.shortlisted).toBeUndefined();
    expect(res.body.threshold).toBeUndefined();
    expect(res.body.analysis.overallScore).toBeGreaterThanOrEqual(70);
    expect(res.body.piiProtection.redactedBeforeLlm).toBe(true);

    const dbRow = await query("SELECT shortlisted, resume_file_path FROM candidates WHERE id = $1", [
      res.body.candidateId,
    ]);
    expect(dbRow.rows[0].shortlisted).toBe(true);
    expect(dbRow.rows[0].resume_file_path).toBeTruthy();

    expect(textSeenByGemini).not.toContain("Arjun Mehta");
    expect(textSeenByGemini).not.toContain("arjun.mehta@example.com");
    expect(textSeenByGemini).toContain("[REDACTED_EMAIL]");
  });

  it("detects duplicate candidate by email/phone and keeps score history", async () => {
    const app = createApp({
      llmOverrides: {
        extractAndTip: async () => ({
          extractedSkills: [],
          extractedTitles: [],
          tips: ["Add skills"],
          aiAvailable: true,
        }),
      },
    });

    await request(app)
      .post("/api/analyze")
      .attach("resume", Buffer.from(SAMPLE_B_SPARSE_BEGINNER, "utf8"), "samir1.txt")
      .field("jobTitle", "Junior Dev");

    await request(app)
      .post("/api/analyze")
      .attach(
        "resume",
        Buffer.from(`${SAMPLE_B_SPARSE_BEGINNER}\nSKILLS\nNode.js, PostgreSQL, React`, "utf8"),
        "samir2.txt"
      )
      .field("jobTitle", "Backend Dev");

    const cands = await query("SELECT id FROM candidates WHERE email = $1", ["samir.rao@example.com"]);
    expect(cands.rows.length).toBe(1);

    const hist = await query("SELECT ats_score FROM candidate_score_history WHERE candidate_id = $1", [
      cands.rows[0].id,
    ]);
    expect(hist.rows.length).toBe(2);
  });
});
