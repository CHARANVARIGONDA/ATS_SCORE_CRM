import crypto from "node:crypto";
import express from "express";
import argon2 from "argon2";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { query } from "../db/pool.js";
import { sendMail } from "../services/mailer.js";
import {
  clearAuthCookie,
  requireAdmin,
  setAuthCookie,
  signAdminToken,
} from "../middleware/auth.js";
import { issueCsrfToken, requireCsrf } from "../middleware/csrf.js";

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

export function getOtpSecret() {
  return process.env.OTP_SECRET || process.env.JWT_SECRET || "dev_otp_hmac_secret_change_me";
}

export function hashOtp(otp) {
  return crypto.createHmac("sha256", getOtpSecret()).update(String(otp)).digest("hex");
}

export function verifyOtpHash(otp, storedHex) {
  const candidate = Buffer.from(hashOtp(otp), "hex");
  const expected = Buffer.from(String(storedHex || ""), "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function createAuthRouter({ disableRateLimit = false } = {}) {
  const router = express.Router();

  const loginLimiter = disableRateLimit
    ? (_req, _res, next) => next()
    : rateLimit({
        windowMs: 15 * 60 * 1000,
        max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 20),
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Too many login attempts. Please try again later." },
      });

  router.get("/csrf", issueCsrfToken);

  // Step 1: Verify Email + Password, enforce cooldown & lockout, send 6-digit OTP via SMTP email only
  router.post("/login", loginLimiter, requireCsrf, async (req, res) => {
    try {
      const email = String(req.body?.email || "").toLowerCase().trim();
      const password = String(req.body?.password || "");

      if (!email || !password) {
        return res.status(400).json({ error: "Email and password are required." });
      }

      const adminRes = await query(
        "SELECT id, email, password_hash, name FROM admins WHERE email = $1",
        [email]
      );
      if (adminRes.rows.length === 0) {
        return res.status(401).json({ error: "Invalid email or password." });
      }

      const admin = adminRes.rows[0];
      let validPassword = false;
      if (admin.password_hash.startsWith("$argon2")) {
        validPassword = await argon2.verify(admin.password_hash, password);
      } else {
        // Legacy bcrypt migration path
        validPassword = await bcrypt.compare(password, admin.password_hash);
        if (validPassword) {
          const upgraded = await argon2.hash(password, { type: argon2.argon2id });
          await query("UPDATE admins SET password_hash = $1 WHERE id = $2", [upgraded, admin.id]);
        }
      }

      if (!validPassword) {
        return res.status(401).json({ error: "Invalid email or password." });
      }

      // Check active lockout or 60s resend cooldown
      const latestOtpRes = await query(
        `SELECT id, locked_until, last_sent_at
         FROM otp_codes
         WHERE admin_id = $1
         ORDER BY id DESC
         LIMIT 1`,
        [admin.id]
      );

      if (latestOtpRes.rows.length > 0) {
        const latest = latestOtpRes.rows[0];
        if (latest.locked_until && new Date(latest.locked_until) > new Date()) {
          return res.status(429).json({
            error: "Account temporarily locked due to failed OTP attempts. Try again in 15 minutes.",
          });
        }
        if (latest.last_sent_at) {
          const elapsed = Date.now() - new Date(latest.last_sent_at).getTime();
          if (elapsed < RESEND_COOLDOWN_MS) {
            const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
            return res.status(429).json({
              error: `Please wait ${waitSec}s before requesting another OTP.`,
            });
          }
        }
      }

      const otp = String(crypto.randomInt(100000, 999999));
      const codeHash = hashOtp(otp);
      const expiresAt = new Date(Date.now() + OTP_TTL_MS);
      const now = new Date();

      await query(
        "INSERT INTO otp_codes (admin_id, code_hash, expires_at, last_sent_at) VALUES ($1, $2, $3, $4)",
        [admin.id, codeHash, expiresAt, now]
      );

      await sendMail({
        to: admin.email,
        subject: "Your Yulabs ATS CRM Login OTP",
        text: `Hello ${admin.name},\n\nYour 6-digit admin login OTP is: ${otp}\nThis code expires in 5 minutes.\n`,
        html: `<div style="font-family:sans-serif;padding:16px">
          <h2>Yulabs ATS CRM Admin Verification</h2>
          <p>Hello ${admin.name},</p>
          <p>Your 6-digit login OTP is:</p>
          <p style="font-size:28px;font-weight:700;letter-spacing:6px;color:#0f766e">${otp}</p>
          <p>This code expires in 5 minutes.</p>
        </div>`,
      });

      // Never return OTP in API response or logs
      return res.json({
        message: "OTP sent to your email address.",
        email: admin.email,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || "Failed to process login request." });
    }
  });

  // Step 2: Verify 6-digit OTP (HMAC-SHA256 + timingSafeEqual) and issue httpOnly JWT cookie
  router.post("/verify-otp", requireCsrf, async (req, res) => {
    try {
      const email = String(req.body?.email || "").toLowerCase().trim();
      const otp = String(req.body?.otp || "").trim();

      if (!email || !otp) {
        return res.status(400).json({ error: "Email and OTP are required." });
      }

      const adminRes = await query("SELECT id, email, name FROM admins WHERE email = $1", [email]);
      if (adminRes.rows.length === 0) {
        return res.status(401).json({ error: "Invalid verification request." });
      }
      const admin = adminRes.rows[0];

      const otpRes = await query(
        `SELECT id, code_hash, expires_at, attempts, used, locked_until
         FROM otp_codes
         WHERE admin_id = $1
         ORDER BY id DESC
         LIMIT 1`,
        [admin.id]
      );

      if (otpRes.rows.length === 0) {
        return res.status(401).json({ error: "No active OTP found. Please log in again." });
      }

      const otpRow = otpRes.rows[0];
      if (otpRow.locked_until && new Date(otpRow.locked_until) > new Date()) {
        return res.status(429).json({
          error: "Too many failed OTP attempts. Locked for 15 minutes.",
        });
      }

      if (otpRow.used) {
        return res.status(401).json({ error: "OTP has already been used. Request a new one." });
      }

      if (new Date(otpRow.expires_at) < new Date()) {
        return res.status(401).json({ error: "OTP has expired. Please log in again." });
      }

      const match = verifyOtpHash(otp, otpRow.code_hash);
      if (!match) {
        const nextAttempts = Number(otpRow.attempts) + 1;
        if (nextAttempts >= MAX_OTP_ATTEMPTS) {
          const lockedUntil = new Date(Date.now() + LOCKOUT_MS);
          await query("UPDATE otp_codes SET attempts = $1, locked_until = $2 WHERE id = $3", [
            nextAttempts,
            lockedUntil,
            otpRow.id,
          ]);
          return res.status(429).json({
            error: "Too many failed OTP attempts. Locked for 15 minutes.",
          });
        }
        await query("UPDATE otp_codes SET attempts = $1 WHERE id = $2", [nextAttempts, otpRow.id]);
        return res.status(401).json({ error: "Incorrect OTP code." });
      }

      await query("UPDATE otp_codes SET used = TRUE WHERE id = $1", [otpRow.id]);

      const token = signAdminToken(admin);
      setAuthCookie(res, token);

      return res.json({
        admin: { id: admin.id, email: admin.email, name: admin.name },
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || "OTP verification failed." });
    }
  });

  router.post("/logout", requireCsrf, (_req, res) => {
    clearAuthCookie(res);
    return res.json({ ok: true });
  });

  router.get("/me", requireAdmin, (req, res) => {
    return res.json({ admin: req.admin });
  });

  return router;
}

export default createAuthRouter();
