import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { newDb } from "pg-mem";
import { initDatabase } from "../src/db/pool.js";
import { createApp } from "../src/app.js";
import { UPLOADS_DIR } from "../src/routes/analyze.js";
import { SAMPLE_A_STRONG_BACKEND } from "./fixtures/resumes.js";

describe("Phase 2 CRM: Templates, Scorecards, ICS Interviews, Bulk, CSV Export & Delete", () => {
  let smtpServer;
  let smtpPort;
  const caughtEmails = [];
  let app;
  let agent;
  let csrfToken;

  beforeAll(async () => {
    smtpServer = new SMTPServer({
      authOptional: true,
      disabledCommands: ["STARTTLS"],
      onData(stream, _session, callback) {
        simpleParser(stream)
          .then((parsed) => {
            caughtEmails.push(parsed);
            callback();
          })
          .catch(callback);
      },
    });
    await new Promise((resolve) => {
      smtpServer.listen(0, "127.0.0.1", () => {
        smtpPort = smtpServer.server.address().port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (smtpServer) {
      await new Promise((resolve) => smtpServer.close(resolve));
    }
  });

  beforeEach(async () => {
    caughtEmails.length = 0;
    process.env.ADMIN_EMAIL = "charanvarigonda@gmail.com";
    process.env.ADMIN_PASSWORD = "charan@123";
    process.env.OTP_SECRET = "test_otp_hmac_secret";
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = String(smtpPort);
    process.env.SMTP_SECURE = "false";
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    await initDatabase(new Pool());

    app = createApp({
      disableRateLimit: true,
      llmOverrides: {
        extractAndTip: async () => ({
          extractedSkills: ["Node.js", "PostgreSQL"],
          extractedTitles: ["Senior Backend Engineer"],
          tips: ["Strong resume."],
          aiAvailable: true,
        }),
      },
    });

    agent = request.agent(app);
    const csrfRes = await agent.get("/api/auth/csrf");
    csrfToken = csrfRes.body.csrfToken;

    await agent
      .post("/api/auth/login")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", password: "charan@123" });

    const otp = (caughtEmails[0]?.text || "").match(/\b(\d{6})\b/)?.[1];
    await agent
      .post("/api/auth/verify-otp")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", otp });
  });

  it("supports template emails, scorecards, .ics interviews, bulk actions, CSV export, and full delete", async () => {
    const analyzeRes = await request(app)
      .post("/api/analyze")
      .attach("resume", Buffer.from(SAMPLE_A_STRONG_BACKEND, "utf8"), "arjun.txt")
      .field("jobTitle", "Backend Engineer")
      .field("jobDescription", "Node.js, Express, PostgreSQL, Docker, Kubernetes, Redis");

    expect(analyzeRes.status).toBe(201);
    const candidateId = analyzeRes.body.candidateId;

    const detailBefore = await agent.get(`/api/crm/candidates/${candidateId}`);
    const storedFile = detailBefore.body.candidate.resume_file_path;
    expect(fs.existsSync(path.join(UPLOADS_DIR, storedFile))).toBe(true);

    // 1. Template email with {{name}} and {{role}}
    caughtEmails.length = 0;
    const emailRes = await agent
      .post(`/api/crm/candidates/${candidateId}/email`)
      .set("x-csrf-token", csrfToken)
      .send({ templateSlug: "invite" });
    expect(emailRes.status).toBe(200);
    expect(emailRes.body.pipeline_stage).toBe("contacted");
    expect(caughtEmails.length).toBe(1);
    expect(caughtEmails[0].text).toContain("Arjun Mehta");
    expect(caughtEmails[0].text).toContain("Backend Engineer");

    // 2. Scorecard
    const scRes = await agent
      .post(`/api/crm/candidates/${candidateId}/scorecards`)
      .set("x-csrf-token", csrfToken)
      .send({
        technical_rating: 5,
        communication_rating: 4,
        problem_solving_rating: 5,
        culture_rating: 4,
        recommendation: "strong_hire",
        comment: "Great systems design.",
      });
    expect(scRes.status).toBe(201);

    // 3. Interview with .ics attachment
    caughtEmails.length = 0;
    const intRes = await agent
      .post(`/api/crm/candidates/${candidateId}/interviews`)
      .set("x-csrf-token", csrfToken)
      .send({
        interview_date: "2026-12-20",
        interview_time: "14:30",
        meeting_link: "https://meet.example.com/abc",
      });
    expect(intRes.status).toBe(201);
    expect(caughtEmails.length).toBe(1);
    expect(caughtEmails[0].attachments.some((a) => a.filename === "interview.ics")).toBe(true);

    // 4. Bulk move & CSV export
    const bulkRes = await agent
      .post("/api/crm/candidates/bulk")
      .set("x-csrf-token", csrfToken)
      .send({ candidateIds: [candidateId], action: "move_stage", stage: "offer" });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.affected).toBe(1);

    const csvRes = await agent.get("/api/crm/export/csv?shortlisted=true");
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("Arjun Mehta");
    expect(csvRes.text).toContain("offer");

    // 5. Delete candidate removes DB row AND stored file
    const delRes = await agent
      .delete(`/api/crm/candidates/${candidateId}`)
      .set("x-csrf-token", csrfToken);
    expect(delRes.status).toBe(200);
    expect(fs.existsSync(path.join(UPLOADS_DIR, storedFile))).toBe(false);

    const afterDel = await agent.get(`/api/crm/candidates/${candidateId}`);
    expect(afterDel.status).toBe(404);
  });
});
