import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { newDb } from "pg-mem";
import { initDatabase, query } from "../src/db/pool.js";
import { createApp } from "../src/app.js";

describe("Phase 1 Ops: Seeding Idempotency, /health, No Stack Traces, No Secrets in Logs", () => {
  let smtpServer;
  let smtpPort;
  const caughtEmails = [];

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
  });

  it("seeds admin from .env on first run and does not duplicate on restart", async () => {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    const pool = new Pool();

    await initDatabase(pool);
    await initDatabase(pool);
    await initDatabase(pool);

    const admins = await query("SELECT email FROM admins WHERE email = $1", [
      "charanvarigonda@gmail.com",
    ]);
    expect(admins.rows.length).toBe(1);
  });

  it("/health returns 200 and error responses contain no stack traces", async () => {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    await initDatabase(new Pool());

    const app = createApp({ disableRateLimit: true });
    const health = await request(app).get("/health");
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);

    // Trigger malformed JSON error
    const badJson = await request(app)
      .post("/api/analyze")
      .set("Content-Type", "application/json")
      .send("{bad-json");
    expect(badJson.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(badJson.body)).not.toContain("at ");
    expect(JSON.stringify(badJson.body)).not.toContain("stack");
  });

  it("never logs passwords or OTPs in server logs", async () => {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    await initDatabase(new Pool());

    const logs = [];
    const app = createApp({
      disableRateLimit: true,
      logger: (entry) => logs.push(JSON.stringify(entry)),
    });

    const agent = request.agent(app);
    const csrfRes = await agent.get("/api/auth/csrf");
    await agent
      .post("/api/auth/login")
      .set("x-csrf-token", csrfRes.body.csrfToken)
      .send({ email: "charanvarigonda@gmail.com", password: "charan@123" });

    const otp = (caughtEmails[0]?.text || "").match(/\b(\d{6})\b/)?.[1];
    expect(otp).toMatch(/^\d{6}$/);

    const combinedLogs = logs.join("\n");
    expect(combinedLogs).not.toContain("charan@123");
    expect(combinedLogs).not.toContain(otp);
  });
});
