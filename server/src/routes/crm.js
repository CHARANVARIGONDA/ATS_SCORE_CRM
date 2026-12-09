import fs from "node:fs";
import path from "node:path";
import express from "express";
import argon2 from "argon2";
import { query } from "../db/pool.js";
import { requireAdmin } from "../middleware/auth.js";
import { sendMail } from "../services/mailer.js";
import { UPLOADS_DIR } from "./analyze.js";
import { scoreResumeDeterministic } from "../services/scoring.js";

const router = express.Router();
router.use(requireAdmin);

async function writeAudit(admin, action, targetType, targetId, details = {}) {
  await query(
    `INSERT INTO audit_logs (actor_email, actor_role, action, target_type, target_id, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      admin.email,
      admin.role || "admin",
      action,
      targetType,
      targetId ? String(targetId) : null,
      JSON.stringify(details),
    ]
  );
}

function mergeTemplate(text, candidate) {
  return String(text || "")
    .replace(/\{\{name\}\}/gi, candidate.full_name || "Candidate")
    .replace(/\{\{role\}\}/gi, candidate.job_title_applied || "the open role");
}

function buildIcsInvite({ candidate, date, time, meetingLink, organizerEmail }) {
  const cleanDate = String(date || "2026-12-15").replace(/-/g, "");
  const cleanTime = String(time || "10:00").replace(/:/g, "").padEnd(6, "0");
  const dtStart = `${cleanDate}T${cleanTime}`;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Yulabs ATS CRM//Interview Invite//EN",
    "BEGIN:VEVENT",
    `UID:interview-${candidate.id}-${Date.now()}@yulabs-crm.local`,
    `DTSTAMP:${cleanDate}T090000Z`,
    `DTSTART:${dtStart}`,
    `SUMMARY:Interview with ${candidate.full_name} - ${candidate.job_title_applied}`,
    `DESCRIPTION:Meeting Link: ${meetingLink || "TBD"}`,
    `ORGANIZER:mailto:${organizerEmail}`,
    `ATTENDEE:mailto:${candidate.email || ""}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function filterCandidatesList(rows, q) {
  let list = rows;
  if (q.shortlisted === "true") list = list.filter((c) => c.shortlisted === true);
  else if (q.shortlisted === "false") list = list.filter((c) => c.shortlisted === false);

  if (q.stage && q.stage !== "all") list = list.filter((c) => c.pipeline_stage === q.stage);
  if (q.roleId && q.roleId !== "all") {
    list = list.filter((c) => String(c.job_role_id || "") === String(q.roleId));
  }
  if (q.minScore !== undefined && q.minScore !== "") {
    list = list.filter((c) => Number(c.ats_score) >= Number(q.minScore));
  }
  if (q.maxScore !== undefined && q.maxScore !== "") {
    list = list.filter((c) => Number(c.ats_score) <= Number(q.maxScore));
  }
  if (q.location) {
    const loc = String(q.location).toLowerCase();
    list = list.filter((c) => (c.address || "").toLowerCase().includes(loc));
  }
  if (q.tag) {
    const tag = String(q.tag).toLowerCase();
    list = list.filter((c) =>
      JSON.parse(c.tags || "[]").some((t) => String(t).toLowerCase().includes(tag))
    );
  }
  if (q.skill) {
    const sk = String(q.skill).toLowerCase();
    list = list.filter((c) => (c.parsed_json || "").toLowerCase().includes(sk));
  }
  if (q.search) {
    const s = String(q.search).toLowerCase().trim();
    list = list.filter(
      (c) =>
        (c.full_name || "").toLowerCase().includes(s) ||
        (c.email || "").toLowerCase().includes(s) ||
        (c.job_title_applied || "").toLowerCase().includes(s)
    );
  }
  return list;
}

// Dashboard Analytics
router.get("/stats", async (_req, res) => {
  try {
    const allRes = await query(
      "SELECT id, ats_score, shortlisted, pipeline_stage, job_title_applied, analysis_json, created_at, first_contacted_at FROM candidates"
    );
    const rows = allRes.rows;

    const totalAnalyzed = rows.length;
    const totalShortlisted = rows.filter((r) => r.shortlisted).length;
    const avgScore =
      totalAnalyzed > 0
        ? Math.round(rows.reduce((acc, r) => acc + Number(r.ats_score), 0) / totalAnalyzed)
        : 0;

    const stageCounts = {};
    const roleStatsMap = {};
    const dailyMap = {};
    const missingSkillsCount = {};
    let contactHoursSum = 0;
    let contactedCount = 0;

    for (const r of rows) {
      stageCounts[r.pipeline_stage] = (stageCounts[r.pipeline_stage] || 0) + 1;

      const roleName = r.job_title_applied || "General ATS Check";
      if (!roleStatsMap[roleName]) roleStatsMap[roleName] = { total: 0, count: 0 };
      roleStatsMap[roleName].total += Number(r.ats_score);
      roleStatsMap[roleName].count += 1;

      const day = new Date(r.created_at).toISOString().slice(0, 10);
      dailyMap[day] = (dailyMap[day] || 0) + 1;

      if (r.first_contacted_at) {
        const hrs =
          (new Date(r.first_contacted_at).getTime() - new Date(r.created_at).getTime()) / 3600000;
        if (hrs >= 0) {
          contactHoursSum += hrs;
          contactedCount += 1;
        }
      }

      try {
        const parsedAnalysis = JSON.parse(r.analysis_json || "{}");
        for (const sk of parsedAnalysis.missingSkills || []) {
          missingSkillsCount[sk] = (missingSkillsCount[sk] || 0) + 1;
        }
      } catch {
        // ignore malformed json
      }
    }

    const avgScorePerRole = Object.entries(roleStatsMap).map(([role, v]) => ({
      role,
      avgScore: Math.round(v.total / v.count),
      count: v.count,
    }));

    const applicationsPerDay = Object.entries(dailyMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, count]) => ({ date, count }));

    const topMissingSkills = Object.entries(missingSkillsCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([skill, count]) => ({ skill, count }));

    const overdueRes = await query(
      "SELECT COUNT(*) AS cnt FROM tasks WHERE completed = FALSE AND due_date < CURRENT_TIMESTAMP"
    );

    const recentRes = await query(
      `SELECT a.id, a.candidate_id, a.actor_email, a.action_type, a.summary, a.created_at, c.full_name
       FROM activity_logs a
       JOIN candidates c ON c.id = a.candidate_id
       ORDER BY a.id DESC
       LIMIT 10`
    );

    return res.json({
      totalAnalyzed,
      totalShortlisted,
      shortlistRate: totalAnalyzed > 0 ? Math.round((totalShortlisted / totalAnalyzed) * 100) : 0,
      avgScore,
      avgTimeToFirstContactHours:
        contactedCount > 0 ? Number((contactHoursSum / contactedCount).toFixed(1)) : null,
      overdueTasksCount: Number(overdueRes.rows[0]?.cnt || 0),
      stageCounts,
      avgScorePerRole,
      applicationsPerDay,
      topMissingSkills,
      recentActivity: recentRes.rows,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// List & Filter Candidates (Ranked by ats_score DESC)
router.get("/candidates", async (req, res) => {
  try {
    const result = await query(
      `SELECT id, full_name, name_needs_review, email, phone, address, linkedin_url, github_url,
              original_filename, resume_file_path, job_role_id, job_title_applied, ats_score,
              shortlisted, pipeline_stage, llm_provider, parsed_json, admin_notes, tags, star_rating,
              first_contacted_at, created_at, updated_at
       FROM candidates
       ORDER BY ats_score DESC, id DESC`
    );

    const filtered = filterCandidatesList(result.rows, req.query);
    const ranked = filtered.map((c, idx) => ({
      ...c,
      tags: JSON.parse(c.tags || "[]"),
      rank: idx + 1,
    }));

    return res.json({ candidates: ranked });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// CSV Export matching filters
router.get("/export/csv", async (req, res) => {
  try {
    const result = await query(
      `SELECT id, full_name, email, phone, address, job_title_applied, ats_score,
              shortlisted, pipeline_stage, tags, star_rating, created_at
       FROM candidates
       ORDER BY ats_score DESC, id DESC`
    );
    const filtered = filterCandidatesList(result.rows, req.query);
    const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

    const headers = [
      "ID",
      "Name",
      "Email",
      "Phone",
      "Location",
      "Role",
      "ATS Score",
      "Shortlisted",
      "Stage",
      "Tags",
      "Rating",
      "Uploaded At",
    ];
    const lines = [headers.join(",")];
    for (const c of filtered) {
      lines.push(
        [
          c.id,
          c.full_name,
          c.email || "",
          c.phone || "",
          c.address || "",
          c.job_title_applied || "",
          c.ats_score,
          c.shortlisted ? "Yes" : "No",
          c.pipeline_stage,
          JSON.parse(c.tags || "[]").join("; "),
          c.star_rating,
          new Date(c.created_at).toISOString(),
        ]
          .map(escapeCsv)
          .join(",")
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="candidates.csv"');
    return res.send(lines.join("\n"));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Bulk actions: move_stage, add_tag, send_email
router.post("/candidates/bulk", async (req, res) => {
  try {
    const candidateIds = Array.isArray(req.body?.candidateIds)
      ? req.body.candidateIds.map(Number).filter((n) => !Number.isNaN(n))
      : [];
    const action = String(req.body?.action || "");

    if (candidateIds.length === 0) {
      return res.status(400).json({ error: "No candidates selected." });
    }

    let affected = 0;
    for (const id of candidateIds) {
      const candRes = await query("SELECT * FROM candidates WHERE id = $1", [id]);
      if (candRes.rows.length === 0) continue;
      const cand = candRes.rows[0];

      if (action === "move_stage") {
        const stage = String(req.body?.stage || "").trim();
        if (!stage) return res.status(400).json({ error: "Target stage is required." });
        await query(
          "UPDATE candidates SET pipeline_stage = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
          [stage, id]
        );
        await query(
          `INSERT INTO activity_logs (candidate_id, actor_email, action_type, summary)
           VALUES ($1, $2, 'stage_change', $3)`,
          [id, req.admin.email, `Bulk moved stage to "${stage}".`]
        );
        affected += 1;
      } else if (action === "add_tag") {
        const tag = String(req.body?.tag || "").trim();
        if (!tag) return res.status(400).json({ error: "Tag is required." });
        const currentTags = JSON.parse(cand.tags || "[]");
        if (!currentTags.includes(tag)) currentTags.push(tag);
        await query("UPDATE candidates SET tags = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2", [
          JSON.stringify(currentTags),
          id,
        ]);
        affected += 1;
      } else if (action === "send_email") {
        if (!cand.email) continue;
        const subject = mergeTemplate(req.body?.subject || "Update from Yulabs", cand);
        const message = mergeTemplate(req.body?.message || "Hello {{name}},", cand);
        await sendMail({
          to: cand.email,
          subject,
          text: message,
          html: `<p>${message.replace(/\n/g, "<br/>")}</p>`,
        });
        affected += 1;
      } else {
        return res.status(400).json({ error: "Invalid bulk action." });
      }
    }

    await writeAudit(req.admin, `bulk_${action}`, "candidate", candidateIds.join(","), {
      affected,
    });
    return res.json({ ok: true, affected });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Candidate Full Profile
router.get("/candidates/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const candRes = await query("SELECT * FROM candidates WHERE id = $1", [id]);
    if (candRes.rows.length === 0) {
      return res.status(404).json({ error: "Candidate not found." });
    }
    const row = candRes.rows[0];
    const [logsRes, historyRes, scorecardsRes, interviewsRes, tasksRes] = await Promise.all([
      query("SELECT * FROM activity_logs WHERE candidate_id = $1 ORDER BY id DESC", [id]),
      query("SELECT * FROM candidate_score_history WHERE candidate_id = $1 ORDER BY id DESC", [id]),
      query("SELECT * FROM scorecards WHERE candidate_id = $1 ORDER BY id DESC", [id]),
      query("SELECT * FROM interviews WHERE candidate_id = $1 ORDER BY id DESC", [id]),
      query("SELECT * FROM tasks WHERE candidate_id = $1 ORDER BY due_date ASC", [id]),
    ]);

    return res.json({
      candidate: {
        ...row,
        tags: JSON.parse(row.tags || "[]"),
        parsed: JSON.parse(row.parsed_json || "{}"),
        analysis: JSON.parse(row.analysis_json || "{}"),
      },
      activities: logsRes.rows,
      scoreHistory: historyRes.rows,
      scorecards: scorecardsRes.rows,
      interviews: interviewsRes.rows,
      tasks: tasksRes.rows,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Download Original Resume File
router.get("/candidates/:id/resume", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const candRes = await query(
      "SELECT original_filename, resume_file_path FROM candidates WHERE id = $1",
      [id]
    );
    if (candRes.rows.length === 0) {
      return res.status(404).json({ error: "Candidate not found." });
    }
    const { original_filename, resume_file_path } = candRes.rows[0];
    if (!resume_file_path) {
      return res.status(404).json({ error: "Original resume file is not available." });
    }
    const fullPath = path.join(UPLOADS_DIR, resume_file_path);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: "Stored resume file missing on disk." });
    }
    return res.download(fullPath, original_filename);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Update Candidate (stage, notes, tags, star_rating, parsed contact fields)
router.patch("/candidates/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await query("SELECT * FROM candidates WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Candidate not found." });
    }
    const curr = existing.rows[0];

    const nextStage = req.body?.pipeline_stage ?? curr.pipeline_stage;
    const stagesRes = await query("SELECT slug FROM pipeline_stages WHERE slug = $1", [nextStage]);
    if (stagesRes.rows.length === 0) {
      return res.status(400).json({ error: "Invalid pipeline stage." });
    }

    const nextNotes =
      req.body?.admin_notes !== undefined ? String(req.body.admin_notes) : curr.admin_notes;
    const nextTags =
      req.body?.tags !== undefined ? JSON.stringify(req.body.tags) : curr.tags || "[]";
    const nextRating =
      req.body?.star_rating !== undefined
        ? Math.max(0, Math.min(5, Number(req.body.star_rating)))
        : curr.star_rating;
    const nextName =
      req.body?.full_name !== undefined ? String(req.body.full_name).trim() : curr.full_name;
    const nextNameReview =
      req.body?.full_name !== undefined ? false : curr.name_needs_review;
    const nextEmail = req.body?.email !== undefined ? String(req.body.email).trim() : curr.email;
    const nextPhone = req.body?.phone !== undefined ? String(req.body.phone).trim() : curr.phone;
    const nextAddress =
      req.body?.address !== undefined ? String(req.body.address).trim() : curr.address;

    const updated = await query(
      `UPDATE candidates
       SET pipeline_stage = $1, admin_notes = $2, tags = $3, star_rating = $4,
           full_name = $5, name_needs_review = $6, email = $7, phone = $8, address = $9,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $10
       RETURNING *`,
      [
        nextStage,
        nextNotes,
        nextTags,
        nextRating,
        nextName,
        nextNameReview,
        nextEmail,
        nextPhone,
        nextAddress,
        id,
      ]
    );

    if (nextStage !== curr.pipeline_stage) {
      await query(
        `INSERT INTO activity_logs (candidate_id, actor_email, action_type, summary, metadata)
         VALUES ($1, $2, 'stage_change', $3, $4)`,
        [
          id,
          req.admin.email,
          `Moved stage from "${curr.pipeline_stage}" to "${nextStage}".`,
          JSON.stringify({ from: curr.pipeline_stage, to: nextStage }),
        ]
      );
      await writeAudit(req.admin, "stage_change", "candidate", id, {
        from: curr.pipeline_stage,
        to: nextStage,
      });
    }

    return res.json({ candidate: updated.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Edit parsed fields & re-run deterministic score
router.post("/candidates/:id/rescore", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const candRes = await query("SELECT * FROM candidates WHERE id = $1", [id]);
    if (candRes.rows.length === 0) {
      return res.status(404).json({ error: "Candidate not found." });
    }
    const curr = candRes.rows[0];
    const parsedMeta = JSON.parse(curr.parsed_json || "{}");

    const updatedSkills = Array.isArray(req.body?.skills)
      ? req.body.skills
      : parsedMeta.skills?.allSkills || [];

    const syntheticParsed = {
      rawText: `${curr.redacted_resume_text}\nSkills: ${updatedSkills.join(", ")}`,
      isScannedPdf: false,
      sections: parsedMeta.sections || ["summary", "experience", "education", "skills"],
      layout: parsedMeta.layout || {},
      skills: {
        hardSkills: updatedSkills,
        softSkills: parsedMeta.skills?.softSkills || [],
        allSkills: updatedSkills,
      },
      employment: parsedMeta.employment || {},
    };

    let roleOpts = { jobTitle: curr.job_title_applied };
    if (curr.job_role_id) {
      const rRes = await query("SELECT * FROM job_roles WHERE id = $1", [curr.job_role_id]);
      if (rRes.rows.length > 0) {
        const r = rRes.rows[0];
        roleOpts = {
          jobTitle: r.title,
          jobDescription: r.description,
          requiredSkills: JSON.parse(r.required_skills || "[]"),
          preferredSkills: JSON.parse(r.preferred_skills || "[]"),
        };
      }
    }

    const nextScore = scoreResumeDeterministic(syntheticParsed, roleOpts);
    await query(
      `UPDATE candidates
       SET ats_score = $1, parsed_json = $2, analysis_json = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [
        nextScore.overallScore,
        JSON.stringify({ ...parsedMeta, skills: syntheticParsed.skills }),
        JSON.stringify(nextScore),
        id,
      ]
    );
    await query(
      `INSERT INTO candidate_score_history
       (candidate_id, job_role_id, job_title_applied, ats_score, file_hash, analysis_json)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        curr.job_role_id,
        curr.job_title_applied,
        nextScore.overallScore,
        curr.file_hash,
        JSON.stringify(nextScore),
      ]
    );
    await writeAudit(req.admin, "rescore", "candidate", id, { newScore: nextScore.overallScore });

    return res.json({ ok: true, ats_score: nextScore.overallScore, analysis: nextScore });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Delete Candidate (removes DB rows AND stored resume file)
router.delete("/candidates/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const candRes = await query("SELECT resume_file_path FROM candidates WHERE id = $1", [id]);
    if (candRes.rows.length > 0 && candRes.rows[0].resume_file_path) {
      const fullPath = path.join(UPLOADS_DIR, candRes.rows[0].resume_file_path);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
    await query("DELETE FROM candidates WHERE id = $1", [id]);
    await writeAudit(req.admin, "delete_candidate", "candidate", id, {});
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Send outreach email (with optional template + {{name}}, {{role}} merge fields)
router.post("/candidates/:id/email", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const candRes = await query("SELECT * FROM candidates WHERE id = $1", [id]);
    if (candRes.rows.length === 0) {
      return res.status(404).json({ error: "Candidate not found." });
    }
    const candidate = candRes.rows[0];
    const targetEmail = String(req.body?.to || candidate.email || "").trim();

    let rawSubject = String(req.body?.subject || "").trim();
    let rawMessage = String(req.body?.message || "").trim();

    if (req.body?.templateSlug) {
      const tplRes = await query("SELECT subject, body FROM email_templates WHERE slug = $1", [
        String(req.body.templateSlug),
      ]);
      if (tplRes.rows.length > 0) {
        rawSubject = rawSubject || tplRes.rows[0].subject;
        rawMessage = rawMessage || tplRes.rows[0].body;
      }
    }

    const subject = mergeTemplate(rawSubject, candidate);
    const message = mergeTemplate(rawMessage, candidate);

    if (!targetEmail) {
      return res.status(400).json({ error: "Candidate has no email address on file." });
    }
    if (!subject || !message) {
      return res.status(400).json({ error: "Subject and message are required." });
    }

    await sendMail({
      to: targetEmail,
      subject,
      text: message,
      html: `<div style="font-family:sans-serif;line-height:1.6">${message.replace(/\n/g, "<br/>")}</div>`,
    });

    const nextStage = candidate.pipeline_stage === "shortlisted" ? "contacted" : candidate.pipeline_stage;
    await query(
      `UPDATE candidates
       SET pipeline_stage = $1,
           first_contacted_at = COALESCE(first_contacted_at, CURRENT_TIMESTAMP),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [nextStage, id]
    );

    await query(
      `INSERT INTO activity_logs (candidate_id, actor_email, action_type, summary, metadata)
       VALUES ($1, $2, 'email_sent', $3, $4)`,
      [
        id,
        req.admin.email,
        `Sent email "${subject}" to ${targetEmail}.`,
        JSON.stringify({ to: targetEmail, subject }),
      ]
    );
    await writeAudit(req.admin, "email_sent", "candidate", id, { to: targetEmail, subject });

    return res.json({
      ok: true,
      pipeline_stage: nextStage,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to send email." });
  }
});

// Scorecards (1-5 ratings + recommendation + comment)
router.post("/candidates/:id/scorecards", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const {
      technical_rating = 3,
      communication_rating = 3,
      problem_solving_rating = 3,
      culture_rating = 3,
      recommendation = "hire",
      comment = "",
    } = req.body || {};

    const result = await query(
      `INSERT INTO scorecards
       (candidate_id, reviewer_email, technical_rating, communication_rating, problem_solving_rating, culture_rating, recommendation, comment)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        id,
        req.admin.email,
        Number(technical_rating),
        Number(communication_rating),
        Number(problem_solving_rating),
        Number(culture_rating),
        String(recommendation),
        String(comment),
      ]
    );

    await query(
      `INSERT INTO activity_logs (candidate_id, actor_email, action_type, summary)
       VALUES ($1, $2, 'scorecard', $3)`,
      [id, req.admin.email, `Submitted scorecard (${recommendation}).`]
    );
    return res.status(201).json({ scorecard: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Schedule Interview + Send .ics Calendar Invite
router.post("/candidates/:id/interviews", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const candRes = await query("SELECT * FROM candidates WHERE id = $1", [id]);
    if (candRes.rows.length === 0) return res.status(404).json({ error: "Candidate not found." });
    const candidate = candRes.rows[0];

    const interviewDate = String(req.body?.interview_date || "").trim();
    const interviewTime = String(req.body?.interview_time || "").trim();
    const meetingLink = String(req.body?.meeting_link || "").trim();
    const notes = String(req.body?.notes || "").trim();

    if (!interviewDate || !interviewTime) {
      return res.status(400).json({ error: "Interview date and time are required." });
    }

    const created = await query(
      `INSERT INTO interviews (candidate_id, scheduled_by, interview_date, interview_time, meeting_link, notes)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [id, req.admin.email, interviewDate, interviewTime, meetingLink, notes]
    );

    if (candidate.email) {
      const ics = buildIcsInvite({
        candidate,
        date: interviewDate,
        time: interviewTime,
        meetingLink,
        organizerEmail: req.admin.email,
      });

      await sendMail({
        to: candidate.email,
        subject: `Interview Scheduled: ${candidate.job_title_applied}`,
        text: `Hi ${candidate.full_name},\n\nYour interview is scheduled for ${interviewDate} at ${interviewTime}.\nMeeting Link: ${meetingLink || "TBD"}\n\nCalendar invite attached.`,
        attachments: [
          {
            filename: "interview.ics",
            content: ics,
            contentType: "text/calendar; charset=utf-8; method=REQUEST",
          },
        ],
      });
    }

    await query(
      "UPDATE candidates SET pipeline_stage = 'interview', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [id]
    );
    await query(
      `INSERT INTO activity_logs (candidate_id, actor_email, action_type, summary)
       VALUES ($1, $2, 'interview', $3)`,
      [id, req.admin.email, `Scheduled interview for ${interviewDate} at ${interviewTime}.`]
    );

    return res.status(201).json({ interview: created.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Tasks & Reminders
router.get("/tasks", async (_req, res) => {
  try {
    const result = await query(
      `SELECT t.*, c.full_name AS candidate_name
       FROM tasks t
       LEFT JOIN candidates c ON c.id = t.candidate_id
       ORDER BY t.completed ASC, t.due_date ASC`
    );
    return res.json({ tasks: result.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post("/tasks", async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const dueDate = req.body?.due_date;
    const candidateId = req.body?.candidate_id ? Number(req.body.candidate_id) : null;
    if (!title || !dueDate) {
      return res.status(400).json({ error: "Task title and due date are required." });
    }
    const created = await query(
      `INSERT INTO tasks (candidate_id, title, due_date, assigned_to)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [candidateId, title, new Date(dueDate), req.admin.email]
    );
    return res.status(201).json({ task: created.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch("/tasks/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const completed = Boolean(req.body?.completed);
    const updated = await query("UPDATE tasks SET completed = $1 WHERE id = $2 RETURNING *", [
      completed,
      id,
    ]);
    return res.json({ task: updated.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Pipeline Stages (customizable)
router.get("/stages", async (_req, res) => {
  try {
    const result = await query("SELECT * FROM pipeline_stages ORDER BY sort_order ASC, id ASC");
    return res.json({ stages: result.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post("/stages", async (req, res) => {
  try {
    const label = String(req.body?.label || "").trim();
    const slug =
      String(req.body?.slug || label)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "") || "";
    if (!label || !slug) return res.status(400).json({ error: "Stage label is required." });

    const maxRes = await query("SELECT COALESCE(MAX(sort_order), 0) AS m FROM pipeline_stages");
    const nextOrder = Number(maxRes.rows[0].m) + 1;
    const created = await query(
      "INSERT INTO pipeline_stages (slug, label, sort_order) VALUES ($1, $2, $3) RETURNING *",
      [slug, label, nextOrder]
    );
    return res.status(201).json({ stage: created.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch("/stages/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const label = String(req.body?.label || "").trim();
    if (!label) return res.status(400).json({ error: "Stage label is required." });
    const updated = await query("UPDATE pipeline_stages SET label = $1 WHERE id = $2 RETURNING *", [
      label,
      id,
    ]);
    return res.json({ stage: updated.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Email Templates
router.get("/templates", async (_req, res) => {
  try {
    const result = await query("SELECT * FROM email_templates ORDER BY id ASC");
    return res.json({ templates: result.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Saved Filters
router.get("/filters", async (_req, res) => {
  try {
    const result = await query("SELECT * FROM saved_filters ORDER BY id DESC");
    return res.json({
      filters: result.rows.map((f) => ({ ...f, filter: JSON.parse(f.filter_json || "{}") })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post("/filters", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const filter = req.body?.filter || {};
    if (!name) return res.status(400).json({ error: "Filter name is required." });
    const created = await query(
      "INSERT INTO saved_filters (name, filter_json, created_by) VALUES ($1, $2, $3) RETURNING *",
      [name, JSON.stringify(filter), req.admin.email]
    );
    return res.status(201).json({
      filter: { ...created.rows[0], filter },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete("/filters/:id", async (req, res) => {
  try {
    await query("DELETE FROM saved_filters WHERE id = $1", [Number(req.params.id)]);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Users (Admin & Recruiter)
router.get("/users", async (_req, res) => {
  try {
    const result = await query("SELECT id, email, name, role, created_at FROM admins ORDER BY id ASC");
    return res.json({ users: result.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post("/users", async (req, res) => {
  try {
    const email = String(req.body?.email || "").toLowerCase().trim();
    const name = String(req.body?.name || "Recruiter").trim();
    const password = String(req.body?.password || "");
    const role = ["admin", "recruiter"].includes(req.body?.role) ? req.body.role : "recruiter";

    if (!email || password.length < 8) {
      return res.status(400).json({ error: "Valid email and password (min 8 chars) required." });
    }
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const created = await query(
      "INSERT INTO admins (email, password_hash, name, role) VALUES ($1, $2, $3, $4) RETURNING id, email, name, role, created_at",
      [email, hash, name, role]
    );
    await writeAudit(req.admin, "create_user", "admin", created.rows[0].id, { email, role });
    return res.status(201).json({ user: created.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Audit Logs
router.get("/audit-logs", async (_req, res) => {
  try {
    const result = await query("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100");
    return res.json({ logs: result.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Settings & Data Retention
router.get("/settings", async (_req, res) => {
  try {
    const result = await query("SELECT key, value FROM app_settings");
    const settings = Object.fromEntries(result.rows.map((r) => [r.key, r.value]));
    return res.json({
      shortlist_threshold: Number(settings.shortlist_threshold || 70),
      preferred_llm: settings.preferred_llm || "gemini",
      retention_days: Number(settings.retention_days || 90),
      smtp_configured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch("/settings", async (req, res) => {
  try {
    if (req.body?.shortlist_threshold !== undefined) {
      const val = Math.max(0, Math.min(100, Number(req.body.shortlist_threshold)));
      if (Number.isNaN(val)) return res.status(400).json({ error: "Invalid threshold value." });
      await query(
        "UPDATE app_settings SET value = $1, updated_at = CURRENT_TIMESTAMP WHERE key = 'shortlist_threshold'",
        [String(val)]
      );
    }
    if (req.body?.preferred_llm !== undefined) {
      const llm = String(req.body.preferred_llm);
      if (!["groq", "gemini"].includes(llm)) {
        return res.status(400).json({ error: "LLM provider must be 'groq' or 'gemini'." });
      }
      await query(
        "UPDATE app_settings SET value = $1, updated_at = CURRENT_TIMESTAMP WHERE key = 'preferred_llm'",
        [llm]
      );
    }
    if (req.body?.retention_days !== undefined) {
      const days = Math.max(1, Math.min(3650, Number(req.body.retention_days)));
      await query(
        "UPDATE app_settings SET value = $1, updated_at = CURRENT_TIMESTAMP WHERE key = 'retention_days'",
        [String(days)]
      );
    }

    const result = await query("SELECT key, value FROM app_settings");
    const settings = Object.fromEntries(result.rows.map((r) => [r.key, r.value]));
    return res.json({
      shortlist_threshold: Number(settings.shortlist_threshold || 70),
      preferred_llm: settings.preferred_llm || "gemini",
      retention_days: Number(settings.retention_days || 90),
      smtp_configured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post("/retention/cleanup", async (req, res) => {
  try {
    const sRes = await query("SELECT value FROM app_settings WHERE key = 'retention_days'");
    const days = Number(sRes.rows[0]?.value || 90);
    const cutoff = new Date(Date.now() - days * 86400000);
    const oldRes = await query(
      "SELECT id, resume_file_path FROM candidates WHERE created_at < $1",
      [cutoff]
    );
    for (const row of oldRes.rows) {
      if (row.resume_file_path) {
        const fp = path.join(UPLOADS_DIR, row.resume_file_path);
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      }
      await query("DELETE FROM candidates WHERE id = $1", [row.id]);
    }
    await writeAudit(req.admin, "retention_cleanup", "candidate", null, {
      deletedCount: oldRes.rows.length,
      days,
    });
    return res.json({ ok: true, deletedCount: oldRes.rows.length });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
