import React, { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import {
  Users,
  CheckCircle2,
  TrendingUp,
  Search,
  KanbanSquare,
  Table2,
  Briefcase,
  Settings,
  Plus,
  Trash2,
  BarChart3,
  CheckSquare,
  Shield,
  Download,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { CandidateDrawer } from "../components/CandidateDrawer";

export function CrmDashboardPage({ admin, authChecked }) {
  const [activeTab, setActiveTab] = useState("candidates");
  const [viewMode, setViewMode] = useState("table");
  const [shortlistedOnly, setShortlistedOnly] = useState(true);
  const [filters, setFilters] = useState({
    search: "",
    stage: "all",
    minScore: "",
    skill: "",
    location: "",
    tag: "",
  });
  const [savedFilters, setSavedFilters] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkTag, setBulkTag] = useState("");
  const [bulkStage, setBulkStage] = useState("contacted");

  const [stats, setStats] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [stages, setStages] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [roles, setRoles] = useState([]);
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [settings, setSettings] = useState({
    shortlist_threshold: 70,
    preferred_llm: "gemini",
    retention_days: 90,
  });

  const [selectedCandidateId, setSelectedCandidateId] = useState(null);
  const [newRole, setNewRole] = useState({
    title: "",
    department: "Engineering",
    description: "",
    required_skills: "",
    preferred_skills: "",
    min_experience: 0,
    shortlist_threshold: 70,
  });
  const [newStageLabel, setNewStageLabel] = useState("");
  const [newUser, setNewUser] = useState({
    email: "",
    name: "",
    password: "",
    role: "recruiter",
  });
  const [saveMsg, setSaveMsg] = useState("");

  async function loadCrmData() {
    try {
      const qs = new URLSearchParams({
        shortlisted: shortlistedOnly ? "true" : "all",
        search: filters.search,
        stage: filters.stage,
        minScore: filters.minScore,
        skill: filters.skill,
        location: filters.location,
        tag: filters.tag,
      }).toString();

      const [
        statsData,
        candData,
        stagesData,
        tplData,
        rolesData,
        settingsData,
        savedData,
        tasksData,
        usersData,
        auditData,
      ] = await Promise.all([
        apiRequest("/crm/stats"),
        apiRequest(`/crm/candidates?${qs}`),
        apiRequest("/crm/stages"),
        apiRequest("/crm/templates"),
        apiRequest("/crm/roles"),
        apiRequest("/crm/settings"),
        apiRequest("/crm/filters"),
        apiRequest("/crm/tasks"),
        apiRequest("/crm/users"),
        apiRequest("/crm/audit-logs"),
      ]);

      setStats(statsData);
      setCandidates(candData.candidates || []);
      setStages(stagesData.stages || []);
      setTemplates(tplData.templates || []);
      setRoles(rolesData.roles || []);
      setSettings(settingsData);
      setSavedFilters(savedData.filters || []);
      setTasks(tasksData.tasks || []);
      setUsers(usersData.users || []);
      setAuditLogs(auditData.logs || []);
    } catch {
      // Handled by auth redirect if 401
    }
  }

  useEffect(() => {
    if (admin) {
      loadCrmData();
    }
  }, [admin, shortlistedOnly, filters]);

  if (!authChecked) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-16 text-center text-base text-muted-foreground">
        Checking admin session...
      </div>
    );
  }

  if (!admin) {
    return <Navigate to="/admin/login" replace />;
  }

  async function handleDragDropStage(candidateId, targetStage) {
    await apiRequest(`/crm/candidates/${candidateId}`, {
      method: "PATCH",
      body: JSON.stringify({ pipeline_stage: targetStage }),
    });
    loadCrmData();
  }

  async function handleBulkAction(action) {
    if (selectedIds.length === 0) return;
    await apiRequest("/crm/candidates/bulk", {
      method: "POST",
      body: JSON.stringify({
        candidateIds: selectedIds,
        action,
        stage: bulkStage,
        tag: bulkTag,
      }),
    });
    setSelectedIds([]);
    setBulkTag("");
    loadCrmData();
  }

  async function handleSaveFilter() {
    const name = window.prompt("Name this filter:");
    if (!name) return;
    await apiRequest("/crm/filters", {
      method: "POST",
      body: JSON.stringify({ name, filter: filters }),
    });
    loadCrmData();
  }

  async function handleCreateRole(e) {
    e.preventDefault();
    await apiRequest("/crm/roles", { method: "POST", body: JSON.stringify(newRole) });
    setNewRole({
      title: "",
      department: "Engineering",
      description: "",
      required_skills: "",
      preferred_skills: "",
      min_experience: 0,
      shortlist_threshold: 70,
    });
    loadCrmData();
  }

  async function handleDeleteRole(id) {
    await apiRequest(`/crm/roles/${id}`, { method: "DELETE" });
    loadCrmData();
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    const updated = await apiRequest("/crm/settings", {
      method: "PATCH",
      body: JSON.stringify(settings),
    });
    setSettings(updated);
    setSaveMsg("Settings saved.");
  }

  async function handleAddStage(e) {
    e.preventDefault();
    if (!newStageLabel.trim()) return;
    await apiRequest("/crm/stages", {
      method: "POST",
      body: JSON.stringify({ label: newStageLabel }),
    });
    setNewStageLabel("");
    loadCrmData();
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    await apiRequest("/crm/users", { method: "POST", body: JSON.stringify(newUser) });
    setNewUser({ email: "", name: "", password: "", role: "recruiter" });
    loadCrmData();
  }

  const stageList =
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
    <main className="w-full px-4 pb-20 pt-8 sm:px-8 lg:px-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
            Recruitment CRM
          </h1>
          <p className="text-sm text-muted-foreground">
            Ranked candidates, drag-and-drop pipeline, scorecards, interviews &amp; outreach
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-full border border-border bg-card p-1 shadow-soft">
          {[
            { id: "candidates", label: "Candidates", icon: Users },
            { id: "analytics", label: "Analytics", icon: BarChart3 },
            { id: "tasks", label: "Tasks", icon: CheckSquare },
            { id: "roles", label: "Job Roles", icon: Briefcase },
            { id: "team", label: "Team & Audit", icon: Shield },
            { id: "settings", label: "Settings", icon: Settings },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition ${
                  activeTab === tab.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Cards */}
      {stats && (
        <section className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
            <div className="text-base font-medium text-muted-foreground">Total Analyzed</div>
            <div className="mt-2 font-mono text-3xl font-bold text-foreground">
              {stats.totalAnalyzed}
            </div>
          </div>
          <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
            <div className="flex items-center justify-between text-base font-medium text-muted-foreground">
              <span>Shortlisted</span>
              <CheckCircle2 className="h-5 w-5 text-[var(--success)]" />
            </div>
            <div className="mt-2 font-mono text-3xl font-bold text-[var(--success)]">
              {stats.totalShortlisted}
            </div>
          </div>
          <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
            <div className="text-base font-medium text-muted-foreground">Shortlist Rate</div>
            <div className="mt-2 font-mono text-3xl font-bold text-primary">
              {stats.shortlistRate}%
            </div>
          </div>
          <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
            <div className="flex items-center justify-between text-base font-medium text-muted-foreground">
              <span>Avg ATS Score</span>
              <TrendingUp className="h-5 w-5 text-primary" />
            </div>
            <div className="mt-2 font-mono text-3xl font-bold text-foreground">
              {stats.avgScore}/100
            </div>
          </div>
        </section>
      )}

      {activeTab === "candidates" && (
        <section className="mt-6 space-y-4">
          {/* Multi-filter Bar */}
          <div className="grid gap-3 rounded-3xl border border-border bg-card p-5 shadow-soft md:grid-cols-6">
            <div className="relative md:col-span-2">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                placeholder="Search name, email, role..."
                className="w-full rounded-xl border border-border bg-background py-2.5 pl-10 pr-3.5 text-base"
              />
            </div>

            <select
              value={filters.stage}
              onChange={(e) => setFilters({ ...filters, stage: e.target.value })}
              className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-base"
            >
              <option value="all">All Stages</option>
              {stageList.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.label}
                </option>
              ))}
            </select>

            <input
              type="number"
              placeholder="Min Score"
              value={filters.minScore}
              onChange={(e) => setFilters({ ...filters, minScore: e.target.value })}
              className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-base"
            />

            <input
              type="text"
              placeholder="Skill / Tag..."
              value={filters.skill}
              onChange={(e) => setFilters({ ...filters, skill: e.target.value })}
              className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-base"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShortlistedOnly(!shortlistedOnly)}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${
                  shortlistedOnly
                    ? "bg-accent text-accent-foreground"
                    : "border border-border bg-background text-muted-foreground"
                }`}
              >
                {shortlistedOnly ? "Shortlisted" : "All"}
              </button>

              <div className="flex rounded-full border border-border bg-background p-1">
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`rounded-full p-2 ${
                    viewMode === "table" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                  }`}
                  title="Table View"
                >
                  <Table2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("kanban")}
                  className={`rounded-full p-2 ${
                    viewMode === "kanban" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                  }`}
                  title="Kanban Pipeline"
                >
                  <KanbanSquare className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Saved Filters & CSV Export */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {savedFilters.map((sf) => (
                <button
                  key={sf.id}
                  type="button"
                  onClick={() => setFilters({ ...filters, ...sf.filter })}
                  className="rounded-full border border-border bg-card px-3 py-1 text-sm font-medium hover:bg-accent"
                >
                  {sf.name}
                </button>
              ))}
              <button
                type="button"
                onClick={handleSaveFilter}
                className="rounded-full border border-dashed border-border px-3 py-1 text-sm font-semibold text-primary hover:bg-accent"
              >
                + Save Filter
              </button>
            </div>

            <a
              href={`/api/crm/export/csv?shortlisted=${shortlistedOnly ? "true" : "all"}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-1.5 text-sm font-semibold hover:bg-secondary"
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </a>
          </div>

          {/* Bulk Actions Bar */}
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-accent/50 p-3 text-sm">
              <span className="font-semibold">{selectedIds.length} selected</span>
              <select
                value={bulkStage}
                onChange={(e) => setBulkStage(e.target.value)}
                className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm"
              >
                {stageList.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleBulkAction("move_stage")}
                className="rounded-full bg-primary px-3.5 py-1.5 text-sm font-semibold text-primary-foreground"
              >
                Move Stage
              </button>
              <input
                type="text"
                placeholder="Tag name"
                value={bulkTag}
                onChange={(e) => setBulkTag(e.target.value)}
                className="w-32 rounded-xl border border-border bg-card px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => handleBulkAction("add_tag")}
                className="rounded-full bg-secondary px-3.5 py-1.5 text-sm font-semibold"
              >
                Add Tag
              </button>
            </div>
          )}

          {viewMode === "table" ? (
            <div className="overflow-x-auto rounded-3xl border border-border bg-card shadow-soft">
              <table className="w-full text-left text-base">
                <thead className="border-b border-border bg-background/60 text-sm text-muted-foreground">
                  <tr>
                    <th className="px-4 py-4">
                      <input
                        type="checkbox"
                        checked={
                          candidates.length > 0 && selectedIds.length === candidates.length
                        }
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? candidates.map((c) => c.id) : [])
                        }
                      />
                    </th>
                    <th className="px-4 py-4 font-semibold">Rank</th>
                    <th className="px-4 py-4 font-semibold">Candidate</th>
                    <th className="px-4 py-4 font-semibold">Applied Role</th>
                    <th className="px-4 py-4 font-semibold">ATS Score</th>
                    <th className="px-4 py-4 font-semibold">Stage</th>
                    <th className="px-4 py-4 font-semibold">Email &amp; Phone</th>
                    <th className="px-4 py-4 font-semibold">Location</th>
                    <th className="px-4 py-4 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {candidates.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-muted-foreground">
                        No candidates match your filter yet.
                      </td>
                    </tr>
                  ) : (
                    candidates.map((c, idx) => (
                      <tr key={c.id} className="transition hover:bg-accent/20">
                        <td className="px-4 py-4">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={(e) =>
                              setSelectedIds(
                                e.target.checked
                                  ? [...selectedIds, c.id]
                                  : selectedIds.filter((id) => id !== c.id)
                              )
                            }
                          />
                        </td>
                        <td className="px-4 py-4 font-mono font-bold text-foreground">
                          #{c.rank || idx + 1}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                            <span>{c.full_name}</span>
                            {c.name_needs_review && (
                              <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[13px] font-semibold text-[var(--warning)]">
                                Needs Review
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm text-muted-foreground">
                          {c.job_title_applied}
                        </td>
                        <td className="px-4 py-4 font-mono font-bold text-primary">
                          {c.ats_score}/100
                        </td>
                        <td className="px-4 py-4">
                          <span className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold capitalize">
                            {c.pipeline_stage}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-sm text-muted-foreground">
                          <div>{c.email || "—"}</div>
                          <div className="text-[13px]">{c.phone || ""}</div>
                        </td>
                        <td className="px-4 py-4 text-sm text-muted-foreground">
                          <div className="max-w-[180px] truncate">{c.address || "—"}</div>
                        </td>
                        <td className="px-4 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedCandidateId(c.id)}
                            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-95"
                          >
                            Review
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid gap-4 overflow-x-auto md:grid-cols-3 lg:grid-cols-7">
              {stageList.map((st) => {
                const col = candidates.filter((c) => c.pipeline_stage === st.slug);
                return (
                  <div
                    key={st.slug}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const candId = e.dataTransfer.getData("text/plain");
                      if (candId) handleDragDropStage(Number(candId), st.slug);
                    }}
                    className="min-h-[260px] rounded-2xl border border-border bg-card p-3 shadow-soft"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-sm font-bold text-foreground">{st.label}</span>
                      <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-[13px]">
                        {col.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {col.map((c) => (
                        <div
                          key={c.id}
                          draggable
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}
                          onClick={() => setSelectedCandidateId(c.id)}
                          className="cursor-grab rounded-xl border border-border bg-background p-2.5 text-left transition hover:border-primary"
                        >
                          <div className="truncate text-sm font-semibold text-foreground">
                            {c.full_name}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[13px] text-muted-foreground">
                            <span className="truncate">{c.job_title_applied}</span>
                            <span className="font-mono font-bold text-primary">{c.ats_score}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === "analytics" && stats && (
        <section className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
            <h2 className="text-base font-bold text-foreground">Pipeline Funnel</h2>
            <div className="mt-4 space-y-3">
              {stageList.map((st) => {
                const count = stats.stageCounts?.[st.slug] || 0;
                const pct = stats.totalAnalyzed ? Math.round((count / stats.totalAnalyzed) * 100) : 0;
                return (
                  <div key={st.slug}>
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">{st.label}</span>
                      <span className="font-mono font-semibold">{count}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
              <h2 className="text-base font-bold text-foreground">Top Missing Skills</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {(stats.topMissingSkills || []).map((item) => (
                  <span
                    key={item.skill}
                    className="rounded-full bg-[var(--warning-soft)] px-3 py-1 text-sm font-medium text-[var(--warning)]"
                  >
                    {item.skill} ({item.count})
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft text-sm">
              <div>
                Avg Time to First Contact:{" "}
                <strong className="font-mono">
                  {stats.avgTimeToFirstContactHours !== null
                    ? `${stats.avgTimeToFirstContactHours} hrs`
                    : "No outreach yet"}
                </strong>
              </div>
              <div className="mt-2">
                Overdue Tasks: <strong className="font-mono">{stats.overdueTasksCount || 0}</strong>
              </div>
            </div>
          </div>
        </section>
      )}

      {activeTab === "tasks" && (
        <section className="mt-6 space-y-3 rounded-2xl border border-border bg-card p-5 shadow-soft">
          <h2 className="text-base font-bold text-foreground">Tasks &amp; Follow-up Reminders</h2>
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tasks yet.</p>
          ) : (
            tasks.map((t) => {
              const overdue = !t.completed && new Date(t.due_date) < new Date();
              return (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-xl border border-border bg-background p-3 text-sm"
                >
                  <div>
                    <div className={`font-semibold ${t.completed ? "line-through text-muted-foreground" : ""}`}>
                      {t.title} {t.candidate_name ? `— ${t.candidate_name}` : ""}
                    </div>
                    <div className="text-[13px] text-muted-foreground">
                      Due: {new Date(t.due_date).toLocaleDateString()}{" "}
                      {overdue && <span className="font-semibold text-[var(--destructive)]">(Overdue)</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/crm/tasks/${t.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({ completed: !t.completed }),
                      });
                      loadCrmData();
                    }}
                    className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold"
                  >
                    {t.completed ? "Reopen" : "Complete"}
                  </button>
                </div>
              );
            })
          )}
        </section>
      )}

      {activeTab === "roles" && (
        <section className="mt-6 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateRole}
            className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-soft lg:col-span-5"
          >
            <h2 className="text-base font-bold text-foreground">Create Open Job Role</h2>
            <input
              type="text"
              required
              placeholder="Role title"
              value={newRole.title}
              onChange={(e) => setNewRole({ ...newRole, title: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Department"
              value={newRole.department}
              onChange={(e) => setNewRole({ ...newRole, department: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Required skills (comma separated)"
              value={newRole.required_skills}
              onChange={(e) => setNewRole({ ...newRole, required_skills: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Preferred skills (comma separated)"
              value={newRole.preferred_skills}
              onChange={(e) => setNewRole({ ...newRole, preferred_skills: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                placeholder="Min exp (yrs)"
                value={newRole.min_experience}
                onChange={(e) => setNewRole({ ...newRole, min_experience: Number(e.target.value) })}
                className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Shortlist threshold"
                value={newRole.shortlist_threshold}
                onChange={(e) =>
                  setNewRole({ ...newRole, shortlist_threshold: Number(e.target.value) })
                }
                className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
            <textarea
              rows={3}
              required
              placeholder="Job description..."
              value={newRole.description}
              onChange={(e) => setNewRole({ ...newRole, description: e.target.value })}
              className="w-full rounded-xl border border-border bg-background p-3 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              <Plus className="h-4 w-4" />
              <span>Add Job Role</span>
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {roles.map((r) => (
              <div
                key={r.id}
                className="flex items-start justify-between gap-4 rounded-2xl border border-border bg-card p-4 shadow-soft"
              >
                <div>
                  <div className="text-base font-bold text-foreground">{r.title}</div>
                  <div className="text-sm text-muted-foreground">
                    {r.department} • Threshold: {r.shortlist_threshold || 70}
                  </div>
                  <p className="mt-1.5 text-sm text-muted-foreground">{r.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteRole(r.id)}
                  className="rounded-full p-2 text-muted-foreground hover:bg-[var(--danger-soft)] hover:text-[var(--destructive)]"
                  title="Delete role"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeTab === "team" && (
        <section className="mt-6 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateUser}
            className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-soft lg:col-span-5"
          >
            <h2 className="text-base font-bold text-foreground">Add Admin / Recruiter User</h2>
            <input
              type="email"
              required
              placeholder="Email"
              value={newUser.email}
              onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Name"
              value={newUser.name}
              onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              placeholder="Password (min 8 chars)"
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="recruiter">Recruiter</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              Add User
            </button>
            <div className="pt-3 text-sm">
              <div className="font-semibold">Team Members ({users.length})</div>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {users.map((u) => (
                  <li key={u.id}>
                    {u.email} ({u.role})
                  </li>
                ))}
              </ul>
            </div>
          </form>

          <div className="rounded-2xl border border-border bg-card p-5 shadow-soft lg:col-span-7">
            <h2 className="text-base font-bold text-foreground">Audit Log</h2>
            <div className="mt-3 max-h-[360px] space-y-2 overflow-y-auto text-sm">
              {auditLogs.map((l) => (
                <div key={l.id} className="rounded-xl border border-border bg-background p-2.5">
                  <span className="font-semibold">{l.actor_email}</span> — {l.action} ({l.target_type}{" "}
                  #{l.target_id})
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {activeTab === "settings" && (
        <section className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-6 shadow-soft">
            <h2 className="text-base font-bold text-foreground">ATS, LLM &amp; Retention Settings</h2>
            <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-sm font-semibold">
                  Auto-Shortlist Threshold (0–100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={settings.shortlist_threshold}
                  onChange={(e) =>
                    setSettings({ ...settings, shortlist_threshold: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-semibold">
                  Data Retention (Auto-delete after N days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={settings.retention_days}
                  onChange={(e) =>
                    setSettings({ ...settings, retention_days: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm"
                />
              </div>

              {saveMsg && (
                <div className="text-sm font-semibold text-[var(--success)]">{saveMsg}</div>
              )}

              <button
                type="submit"
                className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground"
              >
                Save Settings
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-border bg-card p-6 shadow-soft">
            <h2 className="text-base font-bold text-foreground">Custom Pipeline Stages</h2>
            <form onSubmit={handleAddStage} className="mt-4 flex gap-2">
              <input
                type="text"
                placeholder="New stage name..."
                value={newStageLabel}
                onChange={(e) => setNewStageLabel(e.target.value)}
                className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                Add Stage
              </button>
            </form>
            <ul className="mt-4 space-y-2 text-sm">
              {stageList.map((s) => (
                <li
                  key={s.slug}
                  className="flex items-center justify-between rounded-xl bg-background px-3 py-2"
                >
                  <span className="font-medium">{s.label}</span>
                  <span className="font-mono text-[13px] text-muted-foreground">{s.slug}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <CandidateDrawer
        candidateId={selectedCandidateId}
        stages={stageList}
        templates={templates}
        onClose={() => setSelectedCandidateId(null)}
        onUpdated={() => loadCrmData()}
      />
    </main>
  );
}
