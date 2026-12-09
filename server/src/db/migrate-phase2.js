import "dotenv/config";
import { getPool, initDatabase, query } from "./pool.js";

async function migratePhase2() {
  try {
    const alters = [
      "ALTER TABLE admins ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'admin'",
      "ALTER TABLE job_roles ADD COLUMN IF NOT EXISTS min_experience INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE candidates ADD COLUMN IF NOT EXISTS resume_file_path TEXT",
      "ALTER TABLE candidates ADD COLUMN IF NOT EXISTS tags TEXT NOT NULL DEFAULT '[]'",
      "ALTER TABLE candidates ADD COLUMN IF NOT EXISTS star_rating INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE candidates ADD COLUMN IF NOT EXISTS consent_given BOOLEAN NOT NULL DEFAULT TRUE",
      "ALTER TABLE candidates ADD COLUMN IF NOT EXISTS first_contacted_at TIMESTAMP",
    ];
    for (const sql of alters) {
      await query(sql);
    }

    // Create new Phase 2 tables if they don't exist yet on dev DB
    const creates = [
      `CREATE TABLE IF NOT EXISTS pipeline_stages (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS candidate_score_history (
        id SERIAL PRIMARY KEY,
        candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        job_role_id INTEGER REFERENCES job_roles(id) ON DELETE SET NULL,
        job_title_applied TEXT,
        ats_score INTEGER NOT NULL,
        file_hash TEXT,
        analysis_json TEXT NOT NULL DEFAULT '{}',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS scorecards (
        id SERIAL PRIMARY KEY,
        candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        reviewer_email TEXT NOT NULL,
        technical_rating INTEGER NOT NULL DEFAULT 3,
        communication_rating INTEGER NOT NULL DEFAULT 3,
        problem_solving_rating INTEGER NOT NULL DEFAULT 3,
        culture_rating INTEGER NOT NULL DEFAULT 3,
        recommendation TEXT NOT NULL DEFAULT 'hire',
        comment TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS interviews (
        id SERIAL PRIMARY KEY,
        candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        scheduled_by TEXT NOT NULL,
        interview_date TEXT NOT NULL,
        interview_time TEXT NOT NULL,
        meeting_link TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS tasks (
        id SERIAL PRIMARY KEY,
        candidate_id INTEGER REFERENCES candidates(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        due_date TIMESTAMP NOT NULL,
        completed BOOLEAN NOT NULL DEFAULT FALSE,
        assigned_to TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS email_templates (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS saved_filters (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        filter_json TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        actor_email TEXT NOT NULL,
        actor_role TEXT NOT NULL DEFAULT 'admin',
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT,
        details TEXT NOT NULL DEFAULT '{}',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
    ];
    for (const sql of creates) {
      await query(sql);
    }

    await initDatabase();
    console.log("Phase 2 migration completed safely.");
  } catch (err) {
    console.error("Phase 2 migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await getPool().end();
  }
}

migratePhase2();
