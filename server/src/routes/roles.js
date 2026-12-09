import express from "express";
import { query } from "../db/pool.js";
import { requireAdmin } from "../middleware/auth.js";

export const publicRolesRouter = express.Router();
export const adminRolesRouter = express.Router();

function parseSkillsField(val) {
  if (Array.isArray(val)) return val.map((s) => String(s).trim()).filter(Boolean);
  return String(val || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatRole(r) {
  return {
    ...r,
    required_skills: JSON.parse(r.required_skills || "[]"),
    preferred_skills: JSON.parse(r.preferred_skills || "[]"),
  };
}

// Public: active job roles for the Resume Analyzer dropdown
publicRolesRouter.get("/", async (_req, res) => {
  try {
    const result = await query(
      "SELECT id, title, department, description, required_skills, preferred_skills, min_experience FROM job_roles WHERE is_active = TRUE ORDER BY id DESC"
    );
    return res.json({ roles: result.rows.map(formatRole) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin CRM: manage job roles
adminRolesRouter.use(requireAdmin);

adminRolesRouter.get("/", async (_req, res) => {
  try {
    const result = await query("SELECT * FROM job_roles ORDER BY id DESC");
    return res.json({ roles: result.rows.map(formatRole) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

adminRolesRouter.post("/", async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const department = String(req.body?.department || "Engineering").trim();
    const description = String(req.body?.description || "").trim();
    const requiredSkills = parseSkillsField(req.body?.required_skills);
    const preferredSkills = parseSkillsField(req.body?.preferred_skills);
    const minExperience = Math.max(0, Number(req.body?.min_experience || 0));
    const shortlistThreshold = Math.max(
      0,
      Math.min(100, Number(req.body?.shortlist_threshold || 70))
    );

    if (!title || !description) {
      return res.status(400).json({ error: "Title and description are required." });
    }

    const result = await query(
      `INSERT INTO job_roles
       (title, department, description, required_skills, preferred_skills, min_experience, shortlist_threshold, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING *`,
      [
        title,
        department,
        description,
        JSON.stringify(requiredSkills),
        JSON.stringify(preferredSkills),
        minExperience,
        shortlistThreshold,
      ]
    );

    return res.status(201).json({ role: formatRole(result.rows[0]) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

adminRolesRouter.patch("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await query("SELECT * FROM job_roles WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Job role not found." });
    }
    const curr = existing.rows[0];
    const title = req.body?.title !== undefined ? String(req.body.title).trim() : curr.title;
    const department =
      req.body?.department !== undefined ? String(req.body.department).trim() : curr.department;
    const description =
      req.body?.description !== undefined ? String(req.body.description).trim() : curr.description;
    const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : curr.is_active;
    const shortlistThreshold =
      req.body?.shortlist_threshold !== undefined
        ? Number(req.body.shortlist_threshold)
        : curr.shortlist_threshold;

    const updated = await query(
      `UPDATE job_roles
       SET title = $1, department = $2, description = $3, is_active = $4, shortlist_threshold = $5
       WHERE id = $6 RETURNING *`,
      [title, department, description, isActive, shortlistThreshold, id]
    );
    return res.json({ role: formatRole(updated.rows[0]) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

adminRolesRouter.delete("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    await query("DELETE FROM job_roles WHERE id = $1", [id]);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});
