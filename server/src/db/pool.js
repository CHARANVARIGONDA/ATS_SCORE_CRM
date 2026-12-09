import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import argon2 from "argon2";

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let activePool = null;

export function getPool() {
  if (!activePool) {
    const connStr =
      process.env.NODE_ENV === "test" && process.env.TEST_DATABASE_URL
        ? process.env.TEST_DATABASE_URL
        : process.env.DATABASE_URL || "";

    const isRemote =
      connStr.includes("supabase.") ||
      connStr.includes("neon.tech") ||
      connStr.includes("sslmode=require") ||
      (!connStr.includes("localhost") && !connStr.includes("127.0.0.1"));

    activePool = new Pool({
      connectionString: connStr,
      ssl: isRemote ? { rejectUnauthorized: false } : false,
    });
  }
  return activePool;
}

export function setPool(customPool) {
  activePool = customPool;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

export async function initDatabase(customPool = null) {
  if (customPool) {
    setPool(customPool);
  }
  const tableCheck = await query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'admins'"
  );
  if (tableCheck.rows.length === 0) {
    const schemaPath = path.join(__dirname, "schema.sql");
    const sql = fs.readFileSync(schemaPath, "utf8");
    const statements = sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const stmt of statements) {
      await query(stmt);
    }
  }

  // In isolated test DB (ats_test), clear otp_codes on server startup so back-to-back E2E runs don't trip prior run's 60s cooldown
  if (process.env.NODE_ENV === "test" && process.env.TEST_DATABASE_URL) {
    await query("DELETE FROM otp_codes");
  }

  // Seed default settings
  const defaults = [
    ["shortlist_threshold", "70"],
    ["preferred_llm", "gemini"],
    ["retention_days", "90"],
  ];
  for (const [key, value] of defaults) {
    const existing = await query("SELECT key FROM app_settings WHERE key = $1", [key]);
    if (existing.rows.length === 0) {
      await query("INSERT INTO app_settings (key, value) VALUES ($1, $2)", [key, value]);
    }
  }

  // Seed default pipeline stages
  const stagesCount = await query("SELECT COUNT(*) AS cnt FROM pipeline_stages");
  if (Number(stagesCount.rows[0].cnt) === 0) {
    const defaultStages = [
      ["shortlisted", "Shortlisted", 1],
      ["contacted", "Contacted", 2],
      ["screening", "Screening", 3],
      ["interview", "Interview", 4],
      ["offer", "Offer", 5],
      ["hired", "Hired", 6],
      ["rejected", "Rejected", 7],
    ];
    for (const [slug, label, sortOrder] of defaultStages) {
      await query(
        "INSERT INTO pipeline_stages (slug, label, sort_order) VALUES ($1, $2, $3)",
        [slug, label, sortOrder]
      );
    }
  }

  // Seed default email templates
  const tplCount = await query("SELECT COUNT(*) AS cnt FROM email_templates");
  if (Number(tplCount.rows[0].cnt) === 0) {
    const templates = [
      [
        "invite",
        "Interview Invite",
        "Interview Invitation: {{role}}",
        "Hi {{name}},\n\nWe reviewed your application for {{role}} and would love to invite you for an interview. Please let us know your availability this week.\n\nBest regards,\nYulabs Recruitment Team",
      ],
      [
        "thank-you",
        "Application Thank You",
        "Thank you for applying for {{role}}",
        "Hi {{name}},\n\nThank you for submitting your resume for {{role}}. Our recruiting team has received your profile and will reach out with next steps.\n\nBest regards,\nYulabs Recruitment Team",
      ],
      [
        "follow-up",
        "Follow-up Check-in",
        "Following up on your {{role}} application",
        "Hi {{name}},\n\nJust following up regarding your {{role}} application. Are you still available for a quick introductory call?\n\nBest regards,\nYulabs Recruitment Team",
      ],
      [
        "rejection",
        "Polite Rejection",
        "Update on your {{role}} application",
        "Hi {{name}},\n\nThank you for your interest in {{role}}. At this time we are moving forward with other candidates, but we will keep your profile on file for future openings.\n\nBest wishes,\nYulabs Recruitment Team",
      ],
    ];
    for (const [slug, name, subject, body] of templates) {
      await query(
        "INSERT INTO email_templates (slug, name, subject, body) VALUES ($1, $2, $3, $4)",
        [slug, name, subject, body]
      );
    }
  }

  // Seed default admin from .env on first run (never duplicate on restart)
  const adminEmail = (process.env.ADMIN_EMAIL || "charanvarigonda@gmail.com").toLowerCase().trim();
  const adminPass = process.env.ADMIN_PASSWORD || "charan@123";
  const existingAdmin = await query("SELECT id FROM admins WHERE email = $1", [adminEmail]);
  if (existingAdmin.rows.length === 0) {
    const hash = await argon2.hash(adminPass, { type: argon2.argon2id });
    await query(
      "INSERT INTO admins (email, password_hash, name, role) VALUES ($1, $2, $3, $4)",
      [adminEmail, hash, "Charan Varigonda (Admin)", "admin"]
    );
  }

  // Seed sample job roles if none exist
  const rolesCount = await query("SELECT COUNT(*) AS cnt FROM job_roles");
  if (Number(rolesCount.rows[0].cnt) === 0) {
    await query(
      `INSERT INTO job_roles (title, department, description, required_skills, preferred_skills, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        "Full Stack Engineer (React + Node.js)",
        "Engineering",
        "Build modern React web applications and Node.js/Express REST APIs backed by PostgreSQL. Focus on clean architecture, automated testing, and performance.",
        JSON.stringify(["React", "Node.js", "Express", "PostgreSQL", "TypeScript", "REST API", "Git"]),
        JSON.stringify(["Docker", "Testing", "CI/CD"]),
        true,
      ]
    );
    await query(
      `INSERT INTO job_roles (title, department, description, required_skills, preferred_skills, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        "Backend Engineer (Node.js + PostgreSQL)",
        "Backend",
        "Design scalable backend microservices, PostgreSQL schemas, and automated tests.",
        JSON.stringify(["Node.js", "PostgreSQL", "REST API", "Docker", "Git", "Testing"]),
        JSON.stringify(["Kubernetes", "Redis", "CI/CD"]),
        true,
      ]
    );
  }
}
