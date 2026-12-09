import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { newDb } from "pg-mem";
import { initDatabase } from "../src/db/pool.js";
import { createApp } from "../src/app.js";
import { parseResumeBuffer } from "../src/services/parser.js";
import { scoreResumeDeterministic } from "../src/services/scoring.js";
import { getGeminiStructuredTips } from "../src/services/llm.js";
import {
  SAMPLE_A_STRONG_BACKEND,
  SAMPLE_B_SPARSE_BEGINNER,
  SAMPLE_C_TWO_COLUMN,
  SAMPLE_G_FAIRNESS_SWAPPED,
  createScannedImageOnlyPdfBuffer,
} from "./fixtures/resumes.js";

describe("Phase 1 Deterministic Scoring, Cache, Fairness & Gemini Fallback", () => {
  beforeEach(async () => {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    await initDatabase(new Pool());
  });

  it("same file + same JD uploaded 5 times gives identical score from cache and cold run", async () => {
    const app = createApp({
      llmOverrides: {
        extractAndTip: async () => ({
          extractedSkills: ["Node.js"],
          extractedTitles: ["Backend Engineer"],
          tips: ["Keep quantifying latency improvements."],
          aiAvailable: true,
        }),
      },
    });

    const jd = "Backend Engineer with Node.js, PostgreSQL, Docker, Kubernetes";
    const scores = [];
    const cachedFlags = [];

    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post("/api/analyze")
        .attach("resume", Buffer.from(SAMPLE_A_STRONG_BACKEND, "utf8"), "arjun.txt")
        .field("jobDescription", jd);
      expect(res.status).toBe(201);
      scores.push(res.body.analysis.overallScore);
      cachedFlags.push(res.body.cached);
    }

    expect(cachedFlags[0]).toBe(false);
    expect(cachedFlags.slice(1).every((c) => c === true)).toBe(true);
    expect(new Set(scores).size).toBe(1);
  });

  it("same file with two different JDs gives two different Job Match scores", async () => {
    const app = createApp({
      llmOverrides: {
        extractAndTip: async () => ({
          extractedSkills: [],
          extractedTitles: [],
          tips: ["Mock tip"],
          aiAvailable: true,
        }),
      },
    });

    const res1 = await request(app)
      .post("/api/analyze")
      .attach("resume", Buffer.from(SAMPLE_A_STRONG_BACKEND, "utf8"), "arjun.txt")
      .field("jobTitle", "Backend Engineer")
      .field("jobDescription", "Node.js, PostgreSQL, Docker, Kubernetes, Redis");

    const res2 = await request(app)
      .post("/api/analyze")
      .attach("resume", Buffer.from(SAMPLE_A_STRONG_BACKEND, "utf8"), "arjun.txt")
      .field("jobTitle", "Data Scientist")
      .field("jobDescription", "Python, Machine Learning, GraphQL, Terraform, Java, Go");

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);
    expect(res1.body.analysis.overallScore).toBeGreaterThan(res2.body.analysis.overallScore);
  });

  it("(a) beats (b), (c) loses formatting points, scanned (d) fails with ATS message, no-JD gives General score", async () => {
    const parsedA = await parseResumeBuffer(Buffer.from(SAMPLE_A_STRONG_BACKEND), "text/plain", "a.txt");
    const parsedB = await parseResumeBuffer(Buffer.from(SAMPLE_B_SPARSE_BEGINNER), "text/plain", "b.txt");
    const parsedC = await parseResumeBuffer(Buffer.from(SAMPLE_C_TWO_COLUMN), "text/plain", "c.txt");
    const parsedD = await parseResumeBuffer(createScannedImageOnlyPdfBuffer(), "application/pdf", "d.pdf");

    const jd = "Node.js, PostgreSQL, Docker, Kubernetes";
    const scoreA = scoreResumeDeterministic(parsedA, { jobDescription: jd, jobTitle: "Backend Engineer" });
    const scoreB = scoreResumeDeterministic(parsedB, { jobDescription: jd, jobTitle: "Backend Engineer" });
    const scoreC = scoreResumeDeterministic(parsedC, { jobDescription: jd, jobTitle: "Designer" });
    const scoreD = scoreResumeDeterministic(parsedD, { jobDescription: jd });
    const generalA = scoreResumeDeterministic(parsedA, {});

    expect(scoreA.overallScore).toBeGreaterThan(scoreB.overallScore);
    expect(scoreC.subScores.formatting).toBeLessThan(100);
    expect(scoreD.checks.some((c) => c.reason === "an ATS cannot read this file")).toBe(true);
    expect(generalA.scoreLabel).toBe("General score");
  });

  it("required skills weigh more than preferred, hard skills more than soft, and stuffing lowers score", async () => {
    const baseText =
      "Rohan Das\nrohan@example.com\nSUMMARY\nEngineer\nEXPERIENCE\n- Built APIs reducing latency by 20%.\nSKILLS\n";
    const withRequired = await parseResumeBuffer(
      Buffer.from(`${baseText}Node.js, PostgreSQL\nEDUCATION\nB.Tech`),
      "text/plain",
      "req.txt"
    );
    const withPreferredOnly = await parseResumeBuffer(
      Buffer.from(`${baseText}Communication, Leadership\nEDUCATION\nB.Tech`),
      "text/plain",
      "pref.txt"
    );
    const stuffed = await parseResumeBuffer(
      Buffer.from(
        `${baseText}${Array(12).fill("Node.js").join(" ")} PostgreSQL\nEDUCATION\nB.Tech`
      ),
      "text/plain",
      "stuffed.txt"
    );

    const opts = {
      jobDescription: "Backend role",
      requiredSkills: ["Node.js", "PostgreSQL"],
      preferredSkills: ["Communication", "Leadership"],
    };

    const reqScore = scoreResumeDeterministic(withRequired, opts);
    const prefScore = scoreResumeDeterministic(withPreferredOnly, opts);
    const stuffedScore = scoreResumeDeterministic(stuffed, opts);

    expect(reqScore.overallScore).toBeGreaterThan(prefScore.overallScore);
    expect(stuffedScore.overallScore).toBeLessThan(reqScore.overallScore);
    expect(stuffedScore.checks.some((c) => c.id === "keyword_stuffing" && c.status === "fail")).toBe(
      true
    );
  });

  it("fairness: (a) and (g) with swapped name, gender, and college name produce identical scores", async () => {
    const parsedA = await parseResumeBuffer(Buffer.from(SAMPLE_A_STRONG_BACKEND), "text/plain", "a.txt");
    const parsedG = await parseResumeBuffer(Buffer.from(SAMPLE_G_FAIRNESS_SWAPPED), "text/plain", "g.txt");

    const jd = "Node.js, Express, PostgreSQL, Docker, Kubernetes, Redis";
    const sA = scoreResumeDeterministic(parsedA, { jobDescription: jd, jobTitle: "Backend Engineer" });
    const sG = scoreResumeDeterministic(parsedG, { jobDescription: jd, jobTitle: "Backend Engineer" });

    expect(sA.overallScore).toBe(sG.overallScore);
    expect(sA.atsReadinessScore).toBe(sG.atsReadinessScore);
    expect(sA.subScores).toEqual(sG.subScores);
  });

  it("still returns deterministic score and 'AI tips unavailable' when Gemini key is missing or fails", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const tipRes = await getGeminiStructuredTips({ redactedText: "Node.js engineer" });
    expect(tipRes.aiAvailable).toBe(false);
    expect(tipRes.tips).toContain("AI tips unavailable");
    process.env.GEMINI_API_KEY = prevKey;
  });
});
