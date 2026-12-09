import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { newDb } from "pg-mem";
import { initDatabase, query } from "../src/db/pool.js";
import { createApp } from "../src/app.js";

function extractOtpFromEmailText(text) {
  const match = String(text || "").match(/\b(\d{6})\b/);
  return match ? match[1] : null;
}

describe("Phase 1 Admin Auth (Argon2, HMAC-OTP, Real SMTP Catcher, CSRF, Rate Limit, 15m Lockout)", () => {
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
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    process.env.SMTP_SECURE = "false";

    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    await initDatabase(new Pool());
  });

  async function getCsrfAgent(app) {
    const agent = request.agent(app);
    const csrfRes = await agent.get("/api/auth/csrf");
    return { agent, csrfToken: csrfRes.body.csrfToken };
  }

  it("blocks unauthenticated CRM requests with 401 and missing CSRF with 403", async () => {
    const app = createApp({ disableRateLimit: true });
    const crmRes = await request(app).get("/api/crm/candidates");
    expect(crmRes.status).toBe(401);

    const noCsrf = await request(app)
      .post("/api/auth/login")
      .send({ email: "charanvarigonda@gmail.com", password: "charan@123" });
    expect(noCsrf.status).toBe(403);
  });

  it("stores passwords (argon2) and OTPs (HMAC-SHA256) hashed, delivers OTP only by email, enforces reuse/expiry/cooldown", async () => {
    const app = createApp({ disableRateLimit: true });
    const { agent, csrfToken } = await getCsrfAgent(app);

    // Password stored as argon2 hash, never plaintext
    const adminRow = await query("SELECT password_hash FROM admins WHERE email = $1", [
      "charanvarigonda@gmail.com",
    ]);
    expect(adminRow.rows[0].password_hash).toMatch(/^\$argon2id\$/);

    const loginRes = await agent
      .post("/api/auth/login")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", password: "charan@123" });

    expect(loginRes.status).toBe(200);
    // OTP must NEVER be in API response
    expect(JSON.stringify(loginRes.body)).not.toMatch(/\b\d{6}\b/);
    expect(loginRes.body.devOtpPreview).toBeUndefined();

    // Caught by real SMTP catcher
    expect(caughtEmails.length).toBe(1);
    const otp = extractOtpFromEmailText(caughtEmails[0].text);
    expect(otp).toMatch(/^\d{6}$/);

    // OTP stored hashed in DB, never plaintext
    const otpRow = await query("SELECT code_hash FROM otp_codes ORDER BY id DESC LIMIT 1");
    expect(otpRow.rows[0].code_hash).not.toBe(otp);
    expect(otpRow.rows[0].code_hash).toHaveLength(64);

    // 60s resend cooldown enforced
    const resendRes = await agent
      .post("/api/auth/login")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", password: "charan@123" });
    expect(resendRes.status).toBe(429);

    // Verify OTP succeeds
    const verifyRes = await agent
      .post("/api/auth/verify-otp")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", otp });
    expect(verifyRes.status).toBe(200);

    // Reused OTP fails
    const reuseRes = await agent
      .post("/api/auth/verify-otp")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", otp });
    expect(reuseRes.status).toBe(401);

    // Expired OTP fails
    await query(
      "UPDATE otp_codes SET used = FALSE, expires_at = NOW() - INTERVAL '10 minutes'"
    );
    const expiredRes = await agent
      .post("/api/auth/verify-otp")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", otp });
    expect(expiredRes.status).toBe(401);
  });

  it("locks account for 15 minutes after 5 wrong OTP attempts", async () => {
    const app = createApp({ disableRateLimit: true });
    const { agent, csrfToken } = await getCsrfAgent(app);

    await agent
      .post("/api/auth/login")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", password: "charan@123" });

    for (let i = 1; i <= 4; i++) {
      const bad = await agent
        .post("/api/auth/verify-otp")
        .set("x-csrf-token", csrfToken)
        .send({ email: "charanvarigonda@gmail.com", otp: "000000" });
      expect(bad.status).toBe(401);
    }

    // 5th wrong attempt triggers 15-minute lockout
    const fifth = await agent
      .post("/api/auth/verify-otp")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", otp: "000000" });
    expect(fifth.status).toBe(429);

    const row = await query("SELECT locked_until FROM otp_codes ORDER BY id DESC LIMIT 1");
    const lockedUntilMs = new Date(row.rows[0].locked_until).getTime();
    const diffMinutes = (lockedUntilMs - Date.now()) / 60000;
    expect(diffMinutes).toBeGreaterThan(14);
    expect(diffMinutes).toBeLessThanOrEqual(15.1);

    // 6th attempt also blocked with 429
    const sixth = await agent
      .post("/api/auth/verify-otp")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", otp: "000000" });
    expect(sixth.status).toBe(429);
  });

  it("rate limits excessive login requests with 429", async () => {
    process.env.LOGIN_RATE_LIMIT_MAX = "3";
    const app = createApp({ disableRateLimit: false });
    const { agent, csrfToken } = await getCsrfAgent(app);

    for (let i = 0; i < 3; i++) {
      await agent
        .post("/api/auth/login")
        .set("x-csrf-token", csrfToken)
        .send({ email: "charanvarigonda@gmail.com", password: "wrong" });
    }
    const limited = await agent
      .post("/api/auth/login")
      .set("x-csrf-token", csrfToken)
      .send({ email: "charanvarigonda@gmail.com", password: "wrong" });
    expect(limited.status).toBe(429);
    delete process.env.LOGIN_RATE_LIMIT_MAX;
  });
});
