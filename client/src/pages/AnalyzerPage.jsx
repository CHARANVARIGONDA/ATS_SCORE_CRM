import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { jsPDF } from "jspdf";
import {
  UploadCloud,
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Briefcase,
  Lock,
  BarChart3,
  UserCheck,
  Download,
  Eye,
  Info,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { ScoreGauge } from "../components/ScoreGauge";

const PROGRESS_STEPS = [
  "Reading file",
  "Checking format",
  "Matching skills",
  "Writing tips",
];

const FAQS = [
  {
    q: "Is my personal contact information sent to Gemini AI?",
    a: "No. Name, email, phone, address, links, gender, age, DOB, and marital status are stripped locally before any text is sent for AI tips.",
  },
  {
    q: "Why does the same resume always get the exact same score?",
    a: "Our scoring engine is 100% deterministic code (not an LLM opinion) and caches results by file hash, job description hash, and scoring version.",
  },
  {
    q: "What if I upload a resume without a job description?",
    a: "The analyzer re-spreads the Job Match weights proportionally across ATS Readiness and gives you a transparent General score.",
  },
  {
    q: "Can I exclude keywords from the Job Description that don't apply?",
    a: "Yes. Use the Exclude toggle in the Keyword Analysis table after scanning to recalculate your Job Match score immediately.",
  },
];

export function AnalyzerPage() {
  const [roles, setRoles] = useState([]);
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [file, setFile] = useState(null);
  const [consent, setConsent] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressIdx, setProgressIdx] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [excludedKeywords, setExcludedKeywords] = useState([]);

  useEffect(() => {
    apiRequest("/roles")
      .then((data) => setRoles(data.roles || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!loading) return;
    setProgressIdx(0);
    const interval = setInterval(() => {
      setProgressIdx((i) => (i < PROGRESS_STEPS.length - 1 ? i + 1 : i));
    }, 550);
    return () => clearInterval(interval);
  }, [loading]);

  function handleFileSelect(selected) {
    if (!selected) return;
    setError("");
    setFile(selected);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) {
      setError("Please select or drop a PDF, DOCX, or TXT resume file.");
      return;
    }

    setLoading(true);
    setError("");
    setResult(null);
    setExcludedKeywords([]);

    try {
      const formData = new FormData();
      formData.append("resume", file);
      formData.append("consent", String(consent));
      if (selectedRoleId) formData.append("jobRoleId", selectedRoleId);
      if (jobDescription.trim()) formData.append("jobDescription", jobDescription.trim());

      const data = await apiRequest("/analyze", {
        method: "POST",
        body: formData,
      });
      setResult(data);
    } catch (err) {
      setError(err.message || "Failed to analyze resume.");
    } finally {
      setLoading(false);
    }
  }

  // Recalculate score live when user excludes non-applicable keywords
  const recalculatedScore = useMemo(() => {
    if (!result?.analysis) return 0;
    const details = result.analysis.keywordDetails || [];
    if (
      excludedKeywords.length === 0 ||
      result.analysis.scoreLabel === "General score" ||
      details.length === 0
    ) {
      return result.analysis.overallScore;
    }

    const active = details.filter((d) => !excludedKeywords.includes(d.keyword));
    if (active.length === 0) return result.analysis.atsReadinessScore;

    const hardItems = active.filter((d) => d.type === "hard");
    const hardHits = hardItems.filter((d) => d.found).length;
    const hardScore = hardItems.length ? Math.round((hardHits / hardItems.length) * 30) : 20;

    const totalW = active.reduce((acc, d) => acc + (d.importance === "required" ? 2 : 1), 0);
    const hitW = active
      .filter((d) => d.found)
      .reduce((acc, d) => acc + (d.importance === "required" ? 2 : 1), 0);
    const covScore = totalW ? Math.round((hitW / totalW) * 15) : 10;

    const readinessRaw = result.analysis.readinessRaw ?? Math.round((result.analysis.atsReadinessScore / 100) * 45);
    const titleScore = result.analysis.titleScore ?? 6;
    return Math.max(0, Math.min(100, readinessRaw + hardScore + covScore + titleScore));
  }, [result, excludedKeywords]);

  function toggleKeywordExclude(kw) {
    setExcludedKeywords((prev) =>
      prev.includes(kw) ? prev.filter((k) => k !== kw) : [...prev, kw]
    );
  }

  function handleDownloadPdf() {
    if (!result?.analysis) return;
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text("Yulabs ATS Resume Analysis Report", 14, 20);
    doc.setFontSize(12);
    doc.text(`Target Role: ${result.jobTitle}`, 14, 32);
    doc.text(`${result.analysis.scoreLabel}: ${recalculatedScore}/100`, 14, 40);
    doc.text(`ATS Readiness Score: ${result.analysis.atsReadinessScore}/100`, 14, 48);
    doc.text("Summary:", 14, 60);
    doc.setFontSize(10);
    doc.text(doc.splitTextToSize(result.analysis.summary || "", 180), 14, 67);

    let y = 85;
    doc.setFontSize(12);
    doc.text("Top Improvements:", 14, y);
    y += 8;
    doc.setFontSize(10);
    for (const tip of result.analysis.improvements || []) {
      const lines = doc.splitTextToSize(`- ${tip}`, 180);
      doc.text(lines, 14, y);
      y += lines.length * 6;
    }
    doc.save("ats-analysis-report.pdf");
  }

  return (
    <main className="w-full px-5 pb-16 pt-6 sm:px-12 lg:px-16">
      {/* Resume Upload Workspace (gently inset left & right) */}
      <section className="mx-auto max-w-[1160px] rounded-3xl border border-border bg-card p-6 shadow-soft sm:p-8">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-background px-3.5 py-1 text-sm font-semibold text-primary">
          <Lock className="h-3.5 w-3.5" />
          <span>PII-Safe AI Analysis</span>
        </div>

        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          ATS Resume Analyzer &amp; <span className="text-primary">Deterministic Scoring</span>
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Get your ATS Readiness Score, Job Match Score, keyword gap table, and resume-grounded
          improvements.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const dropped = e.dataTransfer.files?.[0];
              handleFileSelect(dropped);
            }}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
              dragActive
                ? "border-primary bg-accent/60"
                : "border-border bg-background/60 hover:border-primary/60"
            }`}
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary">
              <UploadCloud className="h-5 w-5" />
            </div>

            <p className="mt-2 text-base font-semibold text-foreground">
              {file ? file.name : "Drag & drop your resume here"}
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Supports PDF, DOCX, or TXT up to 5 MB
            </p>

            <label className="mt-3 cursor-pointer rounded-full bg-secondary px-5 py-2 text-sm font-semibold text-foreground transition hover:bg-accent">
              <span>{file ? "Change File" : "Browse Files"}</span>
              <input
                type="file"
                accept=".pdf,.docx,.txt"
                className="sr-only"
                onChange={(e) => handleFileSelect(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="job-role-select"
                className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-foreground"
              >
                <Briefcase className="h-4 w-4 text-primary" />
                <span>Target Role (Optional)</span>
              </label>
              <select
                id="job-role-select"
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-primary"
              >
                <option value="">General ATS Check</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="job-desc-input"
                className="mb-1.5 block text-sm font-semibold text-foreground"
              >
                Custom Job Description (Optional)
              </label>
              <textarea
                id="job-desc-input"
                rows={2}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste JD to check keyword match..."
                className="w-full rounded-xl border border-border bg-background p-2.5 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-background/70 px-3.5 py-2.5 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              required
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>
              I consent to my resume being analyzed and stored for recruitment evaluation.
            </span>
          </label>

          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-2.5 text-sm font-medium text-[var(--destructive)]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && (
            <div className="rounded-2xl border border-border bg-background p-3">
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                {PROGRESS_STEPS.map((stepLabel, idx) => (
                  <div
                    key={stepLabel}
                    className={`rounded-lg px-2 py-1 text-center font-medium ${
                      idx <= progressIdx
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {stepLabel}
                  </div>
                ))}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-base font-semibold text-primary-foreground shadow-sm transition hover:opacity-95 disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {loading ? PROGRESS_STEPS[progressIdx] : "Analyze Resume & Check ATS Score"}
            </span>
          </button>
        </form>
      </section>

      {/* Supporting Cards Placed Below the Resume Upload */}
      <section className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-border bg-card p-5 shadow-soft">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Privacy Guarantee</h2>
              <p className="text-sm text-muted-foreground">Zero PII sent to AI</p>
            </div>
          </div>
          <ul className="mt-4 space-y-2 text-sm leading-relaxed text-muted-foreground">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
              <span>Name, email, phone, address &amp; DOB stripped locally.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
              <span>
                Only <code className="font-mono">[REDACTED_*]</code> sent for tips.
              </span>
            </li>
          </ul>
        </div>

        <div className="rounded-3xl border border-border bg-card p-5 shadow-soft">
          <h3 className="text-base font-bold text-foreground">ATS Readiness Checklist</h3>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            <li>• Single-column PDF or DOCX</li>
            <li>• Standard headings (Experience, Skills)</li>
            <li>• Quantified metrics (%, $, latency)</li>
            <li>• Bullets under 35 words</li>
          </ul>
          <Link
            to="/how-we-score"
            className="mt-3 inline-block text-sm font-semibold text-primary hover:underline"
          >
            View full scoring weights →
          </Link>
        </div>

        <div className="rounded-3xl border border-border bg-card p-5 shadow-soft">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-base font-bold text-foreground">Live Score Preview</span>
            <span className="rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[13px] font-semibold text-[var(--success)]">
              Deterministic
            </span>
          </div>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold text-foreground">Job Match Score</span>
              <span className="font-mono text-xl font-bold text-primary">84 / 100</span>
            </div>
            <div className="text-muted-foreground">ATS Readiness: 89 / 100</div>
            <div className="flex items-center gap-1.5 text-[var(--success)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Single-column &amp; quantified</span>
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-border bg-card p-5 shadow-soft">
          <h3 className="text-base font-bold text-foreground">Top Tracked Skills</h3>
          <p className="mt-1 text-sm text-muted-foreground">Canonical taxonomy with synonyms</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {["Node.js", "React", "PostgreSQL", "TypeScript", "Docker", "Kubernetes", "Python"].map(
              (sk) => (
                <span
                  key={sk}
                  className="rounded-full bg-secondary px-3 py-1 text-[13px] font-semibold text-foreground"
                >
                  {sk}
                </span>
              )
            )}
          </div>
        </div>
      </section>

      {/* Results Panel */}
      {result && (
        <section
          aria-label="ATS Analysis Results"
          className="mt-10 rounded-3xl border border-border bg-card p-6 shadow-float sm:p-8"
        >
          <div className="flex flex-col items-center justify-between gap-6 border-b border-border pb-6 md:flex-row">
            <div className="space-y-2.5 text-center md:text-left">
              <div className="inline-flex items-center gap-2 rounded-full bg-accent px-3.5 py-1 text-sm font-semibold text-accent-foreground">
                <FileText className="h-4 w-4" />
                <span>{result.jobTitle}</span>
              </div>
              <h2 className="text-2xl font-bold text-foreground">ATS Analysis Complete</h2>
              <p className="max-w-xl text-base text-muted-foreground">{result.analysis.summary}</p>
              <div className="flex flex-wrap justify-center gap-2 pt-1 text-sm text-muted-foreground md:justify-start">
                <span className="rounded-full bg-secondary px-3 py-1 font-mono">
                  ATS Readiness: {result.analysis.atsReadinessScore}/100
                </span>
                {result.scoreDelta !== null && result.scoreDelta !== undefined && (
                  <span className="rounded-full bg-[var(--success-soft)] px-3 py-1 font-mono font-semibold text-[var(--success)]">
                    {result.scoreDelta >= 0 ? `+${result.scoreDelta}` : result.scoreDelta} since last
                    upload
                  </span>
                )}
                <span className="rounded-full bg-secondary px-3 py-1 font-mono">
                  Engine: {result.provider}
                </span>
              </div>

              <button
                type="button"
                onClick={handleDownloadPdf}
                className="mt-2 inline-flex items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground hover:bg-secondary"
              >
                <Download className="h-4 w-4" />
                <span>Download PDF Report</span>
              </button>
            </div>

            <ScoreGauge
              score={recalculatedScore}
              label={result.analysis.scoreLabel || "ATS Readiness Score"}
            />
          </div>

          {/* 6 Category Cards */}
          {(result.analysis.categories || []).length > 0 && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {result.analysis.categories.map((cat) => (
                <div key={cat.id} className="rounded-2xl border border-border bg-background p-4">
                  <div className="flex items-center justify-between text-sm font-semibold">
                    <span>{cat.title}</span>
                    <span className="font-mono text-primary">
                      {cat.score}/{cat.max}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.round((cat.score / cat.max) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Interactive Keyword Table */}
          {(result.analysis.keywordDetails || []).length > 0 && (
            <div className="mt-6 overflow-x-auto rounded-2xl border border-border bg-background p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-foreground">Keyword Analysis</h3>
                <span className="text-sm text-muted-foreground">
                  Exclude keywords that don&apos;t apply to recalculate your score
                </span>
              </div>
              <table className="mt-3 w-full text-left text-sm">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Keyword</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">JD Freq</th>
                    <th className="py-2">Exclude</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.analysis.keywordDetails.map((kw) => {
                    const isExcluded = excludedKeywords.includes(kw.keyword);
                    return (
                      <tr key={kw.keyword} className={isExcluded ? "opacity-45" : ""}>
                        <td className="py-2 pr-3 font-semibold">{kw.keyword}</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${
                              kw.found
                                ? "bg-[var(--success-soft)] text-[var(--success)]"
                                : "bg-[var(--warning-soft)] text-[var(--warning)]"
                            }`}
                          >
                            {kw.found ? "Found" : "Missing"}
                          </span>
                        </td>
                        <td className="py-2 pr-3 capitalize">
                          {kw.importance} ({kw.type})
                        </td>
                        <td className="py-2 pr-3 font-mono">{kw.jdFrequency}x</td>
                        <td className="py-2">
                          <input
                            type="checkbox"
                            aria-label={`Exclude ${kw.keyword}`}
                            checked={isExcluded}
                            onChange={() => toggleKeywordExclude(kw.keyword)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Skills & Tips */}
          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-background p-5">
              <h3 className="text-base font-bold text-foreground">Matched Skills</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {(result.analysis.matchedSkills || []).length > 0 ? (
                  result.analysis.matchedSkills.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-full bg-[var(--success-soft)] px-3.5 py-1 text-sm font-medium text-[var(--success)]"
                    >
                      {skill}
                    </span>
                  ))
                ) : (
                  <span className="text-sm text-muted-foreground">No specific skills matched.</span>
                )}
              </div>

              <h3 className="mt-6 text-base font-bold text-foreground">
                Top Improvements &amp; AI Tips (Add only if true)
              </h3>
              <ul className="mt-3 space-y-2.5 text-base text-muted-foreground">
                {[...(result.analysis.improvements || []), ...(result.analysis.aiTips || [])].map(
                  (item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <AlertCircle className="mt-1 h-4 w-4 shrink-0 text-[var(--warning)]" />
                      <span>{item}</span>
                    </li>
                  )
                )}
              </ul>
            </div>

            {/* How an ATS Sees Your Resume */}
            <div className="rounded-2xl border border-border bg-background p-5">
              <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
                <Eye className="h-4 w-4 text-primary" />
                <span>How an ATS Sees Your Resume</span>
              </h3>
              {result.atsPreview && (
                <div className="mt-3 space-y-3 text-sm">
                  <div>
                    <span className="font-semibold">Detected Sections: </span>
                    <span className="text-muted-foreground">
                      {(result.atsPreview.detectedSections || []).join(", ") || "None"}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold">Detected Contact: </span>
                    <span className="text-muted-foreground">
                      {result.atsPreview.detectedContactFields?.fullName} •{" "}
                      {result.atsPreview.detectedContactFields?.email || "No email"} •{" "}
                      {result.atsPreview.detectedContactFields?.phone || "No phone"}
                    </span>
                  </div>
                  {result.atsPreview.redFlags?.length > 0 && (
                    <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-[var(--warning)]">
                      {result.atsPreview.redFlags.map((flag, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <Info className="h-4 w-4 shrink-0" />
                          <span>{flag}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border bg-card p-3 font-mono text-[13px] text-muted-foreground">
                    {result.atsPreview.extractedPlainText}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* How It Works (3 Steps) */}
      <section className="mt-14">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-foreground">How It Works</h2>
          <p className="mt-2 text-base text-muted-foreground">
            Three simple steps from resume upload to actionable ATS feedback
          </p>
        </div>
        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {[
            {
              step: "01",
              title: "Upload",
              desc: "Drop your PDF, DOCX, or TXT resume and optionally match against an open role or custom job description.",
              icon: UploadCloud,
            },
            {
              step: "02",
              title: "Get Scored",
              desc: "PII is redacted locally first, then deterministic code scores formatting, impact metrics, keywords, and completeness.",
              icon: BarChart3,
            },
            {
              step: "03",
              title: "Recruiter Review",
              desc: "Qualified resumes are ranked and routed to our recruiting team so they can contact you.",
              icon: UserCheck,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="rounded-3xl border border-border bg-card p-6 shadow-soft transition hover:-translate-y-0.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-primary">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-sm font-bold text-muted-foreground">
                    STEP {item.step}
                  </span>
                </div>
                <h3 className="mt-4 text-lg font-bold text-foreground">{item.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-muted-foreground">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* What We Evaluate */}
      <section className="mt-14 rounded-3xl border border-border bg-card p-6 shadow-soft sm:p-8">
        <h2 className="text-2xl font-bold text-foreground">What We Evaluate</h2>
        <p className="mt-1 text-base text-muted-foreground">
          Every resume is audited across four core ATS dimensions
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: "Formatting",
              desc: "Clean section headings, machine-readable layout, and parseable structure.",
            },
            {
              label: "Impact",
              desc: "Action verbs paired with quantified metrics, percentages, and business outcomes.",
            },
            {
              label: "Keywords",
              desc: "Hard and soft skills aligned with the target role or job description.",
            },
            {
              label: "Completeness",
              desc: "Work history, education, skills, and contact details properly represented.",
            },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl border border-border bg-background p-5">
              <div className="text-base font-bold text-foreground">{item.label}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="mt-14 rounded-3xl border border-border bg-card p-6 shadow-soft sm:p-8">
        <h2 className="text-2xl font-bold text-foreground">Frequently Asked Questions</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {FAQS.map((item) => (
            <div key={item.q} className="rounded-2xl border border-border bg-background p-5">
              <h3 className="text-base font-bold text-foreground">{item.q}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-8 text-sm text-muted-foreground">
        <p>Yulabs ATS — Privacy-First Resume Analyzer &amp; Recruitment CRM</p>
        <Link to="/how-we-score" className="font-semibold text-primary hover:underline">
          How We Score
        </Link>
      </footer>
    </main>
  );
}
