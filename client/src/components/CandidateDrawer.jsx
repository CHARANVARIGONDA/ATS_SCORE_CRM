import React, { useEffect, useState } from "react";
import {
  X,
  Mail,
  Phone,
  MapPin,
  Send,
  CheckCircle2,
  Clock,
  Star,
  Download,
  Trash2,
  RefreshCw,
  Calendar,
  Plus,
} from "lucide-react";
import { apiRequest } from "../lib/api";

export function CandidateDrawer({ candidateId, stages = [], templates = [], onClose, onUpdated }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [drawerTab, setDrawerTab] = useState("overview"); // 'overview' | 'scorecards' | 'interviews'
  const [stage, setStage] = useState("shortlisted");
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState([]);
  const [newTag, setNewTag] = useState("");
  const [starRating, setStarRating] = useState(0);
  const [editFields, setEditFields] = useState({ full_name: "", email: "", phone: "", address: "" });

  const [selectedTemplate, setSelectedTemplate] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");

  const [scorecardForm, setScorecardForm] = useState({
    technical_rating: 4,
    communication_rating: 4,
    problem_solving_rating: 4,
    culture_rating: 4,
    recommendation: "hire",
    comment: "",
  });

  const [interviewForm, setInterviewForm] = useState({
    interview_date: "",
    interview_time: "10:00",
    meeting_link: "",
    notes: "",
  });

  const [taskForm, setTaskForm] = useState({ title: "", due_date: "" });
  const [statusMsg, setStatusMsg] = useState("");
  const [sending, setSending] = useState(false);

  async function fetchDetail() {
    if (!candidateId) return;
    setLoading(true);
    try {
      const data = await apiRequest(`/crm/candidates/${candidateId}`);
      setDetail(data);
      const c = data.candidate;
      setStage(c.pipeline_stage);
      setNotes(c.admin_notes || "");
      setTags(Array.isArray(c.tags) ? c.tags : []);
      setStarRating(Number(c.star_rating || 0));
      setEditFields({
        full_name: c.full_name || "",
        email: c.email || "",
        phone: c.phone || "",
        address: c.address || "",
      });
      setEmailSubject(`Interview Opportunity: ${c.job_title_applied}`);
      setEmailMessage(
        `Hi ${c.full_name},\n\nWe reviewed your resume for ${c.job_title_applied} and would love to connect.\n\nBest regards,\nRecruitment Team`
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setStatusMsg("");
    fetchDetail();
  }, [candidateId]);

  if (!candidateId) return null;

  function applyTemplate(slug) {
    setSelectedTemplate(slug);
    const tpl = templates.find((t) => t.slug === slug);
    if (!tpl || !detail?.candidate) return;
    const c = detail.candidate;
    const merge = (str) =>
      str
        .replace(/\{\{name\}\}/gi, c.full_name || "Candidate")
        .replace(/\{\{role\}\}/gi, c.job_title_applied || "the open role");
    setEmailSubject(merge(tpl.subject));
    setEmailMessage(merge(tpl.body));
  }

  async function handleSaveCandidate(e) {
    e.preventDefault();
    setStatusMsg("");
    const res = await apiRequest(`/crm/candidates/${candidateId}`, {
      method: "PATCH",
      body: JSON.stringify({
        pipeline_stage: stage,
        admin_notes: notes,
        tags,
        star_rating: starRating,
        ...editFields,
      }),
    });
    setStatusMsg("Candidate updated.");
    if (onUpdated) onUpdated(res.candidate);
    fetchDetail();
  }

  async function handleRescore() {
    setStatusMsg("");
    await apiRequest(`/crm/candidates/${candidateId}`, {
      method: "PATCH",
      body: JSON.stringify(editFields),
    });
    const res = await apiRequest(`/crm/candidates/${candidateId}/rescore`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    setStatusMsg(`Re-scored: ${res.ats_score}/100`);
    if (onUpdated) onUpdated();
    fetchDetail();
  }

  async function handleDeleteCandidate() {
    await apiRequest(`/crm/candidates/${candidateId}`, { method: "DELETE" });
    if (onUpdated) onUpdated();
    onClose();
  }

  async function handleSendEmail(e) {
    e.preventDefault();
    setSending(true);
    setStatusMsg("");
    try {
      const res = await apiRequest(`/crm/candidates/${candidateId}/email`, {
        method: "POST",
        body: JSON.stringify({
          to: editFields.email || detail.candidate.email,
          templateSlug: selectedTemplate || undefined,
          subject: emailSubject,
          message: emailMessage,
        }),
      });
      setStage(res.pipeline_stage);
      setStatusMsg(`Email sent. Stage: ${res.pipeline_stage}.`);
      if (onUpdated) onUpdated();
      fetchDetail();
    } catch (err) {
      setStatusMsg(err.message || "Failed to send email.");
    } finally {
      setSending(false);
    }
  }

  async function handleAddScorecard(e) {
    e.preventDefault();
    await apiRequest(`/crm/candidates/${candidateId}/scorecards`, {
      method: "POST",
      body: JSON.stringify(scorecardForm),
    });
    setScorecardForm({ ...scorecardForm, comment: "" });
    setStatusMsg("Scorecard submitted.");
    fetchDetail();
  }

  async function handleScheduleInterview(e) {
    e.preventDefault();
    await apiRequest(`/crm/candidates/${candidateId}/interviews`, {
      method: "POST",
      body: JSON.stringify(interviewForm),
    });
    setStatusMsg("Interview scheduled & .ics calendar invite sent.");
    if (onUpdated) onUpdated();
    fetchDetail();
  }

  async function handleAddTask(e) {
    e.preventDefault();
    await apiRequest("/crm/tasks", {
      method: "POST",
      body: JSON.stringify({ ...taskForm, candidate_id: candidateId }),
    });
    setTaskForm({ title: "", due_date: "" });
    setStatusMsg("Follow-up task added.");
    fetchDetail();
  }

  const stageOptions =
    stages.length > 0
      ? stages
      : [
          { slug: "shortlisted", label: "Shortlisted" },
          { slug: "contacted", label: "Contacted" },
          { slug: "screening", label: "Screening" },
          { slug: "interview", label: "Interview" },
          { slug: "offer", label: "Offer" },
          { slug: "hired", label: "Hired" },
          { slug: "rejected", label: "Rejected" },
        ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-border bg-card p-6 shadow-float">
        <div className="flex items-start justify-between border-b border-border pb-4">
          <div>
            <h2 className="text-xl font-bold text-foreground">
              {loading ? "Loading candidate..." : detail?.candidate?.full_name}
            </h2>
            {!loading && detail?.candidate && (
              <p className="text-sm text-muted-foreground">
                {detail.candidate.job_title_applied} • Score{" "}
                <span className="font-mono font-bold text-primary">
                  {detail.candidate.ats_score}/100
                </span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {detail?.candidate?.resume_file_path && (
              <a
                href={`/api/crm/candidates/${candidateId}/resume`}
                className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm font-semibold hover:bg-secondary"
              >
                <Download className="h-4 w-4" />
                <span>Resume</span>
              </a>
            )}
            <button
              type="button"
              onClick={handleDeleteCandidate}
              title="Delete candidate"
              className="rounded-full p-2 text-[var(--destructive)] hover:bg-[var(--danger-soft)]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="rounded-full p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Drawer Sub-tabs */}
        <div className="mt-4 flex gap-2 border-b border-border pb-3">
          {[
            { id: "overview", label: "Profile & Email" },
            { id: "scorecards", label: "Scorecards" },
            { id: "interviews", label: "Interviews & Tasks" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setDrawerTab(t.id)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${
                drawerTab === t.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-[var(--success-soft)] px-3.5 py-2 text-sm font-medium text-[var(--success)]">
            <CheckCircle2 className="h-4 w-4" />
            <span>{statusMsg}</span>
          </div>
        )}

        {!loading && detail?.candidate && drawerTab === "overview" && (
          <div className="mt-5 space-y-5">
            {/* Editable Parsed Fields + Re-run Score */}
            <form
              onSubmit={handleSaveCandidate}
              className="space-y-3 rounded-2xl border border-border bg-background p-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-semibold">Full Name</label>
                  <input
                    type="text"
                    value={editFields.full_name}
                    onChange={(e) => setEditFields({ ...editFields, full_name: e.target.value })}
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-semibold">Email</label>
                  <input
                    type="email"
                    value={editFields.email}
                    onChange={(e) => setEditFields({ ...editFields, email: e.target.value })}
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-semibold">Phone</label>
                  <input
                    type="text"
                    value={editFields.phone}
                    onChange={(e) => setEditFields({ ...editFields, phone: e.target.value })}
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-semibold">Location</label>
                  <input
                    type="text"
                    value={editFields.address}
                    onChange={(e) => setEditFields({ ...editFields, address: e.target.value })}
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Stage, Rating & Tags */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <label className="text-sm font-semibold">Stage:</label>
                  <select
                    value={stage}
                    onChange={(e) => setStage(e.target.value)}
                    className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold capitalize"
                  >
                    {stageOptions.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setStarRating(n)}
                      aria-label={`Rate ${n} stars`}
                      className="p-0.5"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          n <= starRating ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              {/* Tags */}
              <div className="flex flex-wrap items-center gap-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => setTags(tags.filter((t) => t !== tag))}
                      className="ml-1 text-xs"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Add tag..."
                    className="w-28 rounded-full border border-border bg-card px-3 py-1 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (newTag.trim() && !tags.includes(newTag.trim())) {
                        setTags([...tags, newTag.trim()]);
                        setNewTag("");
                      }
                    }}
                    className="rounded-full bg-secondary px-2.5 py-1 text-sm font-semibold"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-semibold">Recruiter Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add interview feedback or follow-up notes..."
                  className="w-full rounded-xl border border-border bg-card p-2.5 text-sm outline-none focus:border-primary"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                >
                  Save Stage &amp; Profile
                </button>
                <button
                  type="button"
                  onClick={handleRescore}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-secondary"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Re-run Score</span>
                </button>
              </div>
            </form>

            {/* Outreach Email with Templates */}
            <form
              onSubmit={handleSendEmail}
              className="space-y-3 rounded-2xl border border-border bg-background p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-foreground">
                  Email Candidate (SMTP Templates)
                </h3>
                <select
                  value={selectedTemplate}
                  onChange={(e) => applyTemplate(e.target.value)}
                  className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm"
                >
                  <option value="">Choose Template (auto-fills name &amp; role)</option>
                  {templates.map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Email subject"
                className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm outline-none focus:border-primary"
              />
              <textarea
                rows={4}
                value={emailMessage}
                onChange={(e) => setEmailMessage(e.target.value)}
                className="w-full rounded-xl border border-border bg-card p-3 text-sm outline-none focus:border-primary"
              />
              <button
                type="submit"
                disabled={sending || !(editFields.email || detail.candidate.email)}
                className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>{sending ? "Sending Email..." : "Send Email"}</span>
              </button>
            </form>

            {/* Score History */}
            {(detail.scoreHistory || []).length > 0 && (
              <div className="rounded-2xl border border-border bg-background p-4">
                <h3 className="text-sm font-bold text-foreground">Score History</h3>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {detail.scoreHistory.map((h) => (
                    <li key={h.id} className="flex justify-between">
                      <span>{h.job_title_applied}</span>
                      <span className="font-mono font-semibold text-primary">
                        {h.ats_score}/100 ({new Date(h.created_at).toLocaleDateString()})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Activity Timeline */}
            <div className="rounded-2xl border border-border bg-background p-4">
              <h3 className="text-sm font-bold text-foreground">Activity Timeline</h3>
              <ul className="mt-3 space-y-2.5 text-sm">
                {(detail.activities || []).map((act) => (
                  <li key={act.id} className="flex items-start gap-2 text-muted-foreground">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div>
                      <span className="font-medium text-foreground">{act.summary}</span>
                      <div className="text-[13px]">
                        by {act.actor_email} • {new Date(act.created_at).toLocaleString()}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {!loading && detail?.candidate && drawerTab === "scorecards" && (
          <div className="mt-5 space-y-5">
            <form
              onSubmit={handleAddScorecard}
              className="space-y-3 rounded-2xl border border-border bg-background p-4"
            >
              <h3 className="text-sm font-bold text-foreground">Submit Interview Scorecard (1–5)</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["technical_rating", "Technical"],
                  ["communication_rating", "Communication"],
                  ["problem_solving_rating", "Problem Solving"],
                  ["culture_rating", "Culture Fit"],
                ].map(([key, label]) => (
                  <div key={key}>
                    <label className="mb-1 block text-sm font-semibold">{label}</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={scorecardForm[key]}
                      onChange={(e) =>
                        setScorecardForm({ ...scorecardForm, [key]: Number(e.target.value) })
                      }
                      className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                    />
                  </div>
                ))}
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold">Recommendation</label>
                <select
                  value={scorecardForm.recommendation}
                  onChange={(e) =>
                    setScorecardForm({ ...scorecardForm, recommendation: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                >
                  <option value="strong_hire">Strong Hire</option>
                  <option value="hire">Hire</option>
                  <option value="no_hire">No Hire</option>
                </select>
              </div>
              <textarea
                rows={3}
                value={scorecardForm.comment}
                onChange={(e) => setScorecardForm({ ...scorecardForm, comment: e.target.value })}
                placeholder="Reviewer feedback..."
                className="w-full rounded-xl border border-border bg-card p-3 text-sm"
              />
              <button
                type="submit"
                className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground"
              >
                Submit Scorecard
              </button>
            </form>

            <div className="space-y-3">
              {(detail.scorecards || []).map((sc) => (
                <div key={sc.id} className="rounded-2xl border border-border bg-background p-4 text-sm">
                  <div className="flex justify-between font-semibold">
                    <span>{sc.reviewer_email}</span>
                    <span className="uppercase text-primary">{sc.recommendation}</span>
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    Tech: {sc.technical_rating}/5 • Comm: {sc.communication_rating}/5 • Problem:{" "}
                    {sc.problem_solving_rating}/5 • Culture: {sc.culture_rating}/5
                  </div>
                  {sc.comment && <p className="mt-2 text-foreground">{sc.comment}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {!loading && detail?.candidate && drawerTab === "interviews" && (
          <div className="mt-5 space-y-5">
            <form
              onSubmit={handleScheduleInterview}
              className="space-y-3 rounded-2xl border border-border bg-background p-4"
            >
              <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Calendar className="h-4 w-4 text-primary" />
                <span>Schedule Interview (Sends .ics Calendar Invite)</span>
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="date"
                  required
                  value={interviewForm.interview_date}
                  onChange={(e) =>
                    setInterviewForm({ ...interviewForm, interview_date: e.target.value })
                  }
                  className="rounded-xl border border-border bg-card px-3 py-2 text-sm"
                />
                <input
                  type="time"
                  required
                  value={interviewForm.interview_time}
                  onChange={(e) =>
                    setInterviewForm({ ...interviewForm, interview_time: e.target.value })
                  }
                  className="rounded-xl border border-border bg-card px-3 py-2 text-sm"
                />
              </div>
              <input
                type="url"
                placeholder="Meeting link (Google Meet / Zoom)"
                value={interviewForm.meeting_link}
                onChange={(e) =>
                  setInterviewForm({ ...interviewForm, meeting_link: e.target.value })
                }
                className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground"
              >
                Schedule &amp; Send .ics Invite
              </button>
            </form>

            <form
              onSubmit={handleAddTask}
              className="space-y-3 rounded-2xl border border-border bg-background p-4"
            >
              <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Plus className="h-4 w-4 text-primary" />
                <span>Add Follow-up Task</span>
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  placeholder="Task title (e.g. Call for availability)"
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  className="rounded-xl border border-border bg-card px-3 py-2 text-sm"
                />
                <input
                  type="date"
                  required
                  value={taskForm.due_date}
                  onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })}
                  className="rounded-xl border border-border bg-card px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold"
              >
                Add Task
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
