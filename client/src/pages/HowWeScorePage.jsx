import React from "react";
import { Scale, ShieldCheck, CheckCircle2, Info } from "lucide-react";

const WEIGHT_ROWS = [
  { group: "Job Match", factor: "Hard Skills Match", weight: "30 pts", note: "Canonical taxonomy + synonyms (e.g. k8s = Kubernetes)" },
  { group: "Job Match", factor: "Required vs Preferred Coverage", weight: "15 pts", note: "Required skills weigh 2x preferred; hard skills weigh 2x soft" },
  { group: "Job Match", factor: "Job Title Alignment", weight: "10 pts", note: "Matches target role title keywords" },
  { group: "ATS Readiness", factor: "Sections Complete", weight: "15 pts", note: "Summary, Experience, Education, Skills" },
  { group: "ATS Readiness", factor: "Parse & Format Health", weight: "15 pts", note: "Detects scanned PDFs, multi-column, tables, reading order" },
  { group: "ATS Readiness", factor: "Impact & Writing Quality", weight: "15 pts", note: "Quantified metrics, strong verbs, <35 word bullets, no first-person" },
];

export function HowWeScorePage() {
  return (
    <main className="w-full px-4 pb-20 pt-10 sm:px-8 lg:px-10">
      <div className="mx-auto max-w-3xl text-center">
        <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-1.5 text-sm font-semibold text-primary shadow-soft">
          <Scale className="h-4 w-4" />
          <span>100% Deterministic Scoring Formula</span>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
          How We Score Your Resume
        </h1>
        <p className="mt-3 text-base text-muted-foreground">
          No tool can show a proprietary employer ATS score. We compute two transparent,
          deterministic scores — <strong>ATS Readiness Score</strong> and{" "}
          <strong>Job Match Score</strong> — without ever letting an LLM decide your score.
        </p>
      </div>

      <section className="mt-10 overflow-x-auto rounded-3xl border border-border bg-card p-6 shadow-soft">
        <h2 className="text-xl font-bold text-foreground">Exact Scoring Weights (100 Points)</h2>
        <table className="mt-4 w-full text-left text-base">
          <thead className="border-b border-border text-sm text-muted-foreground">
            <tr>
              <th className="py-3 pr-4">Category</th>
              <th className="py-3 pr-4">Dimension</th>
              <th className="py-3 pr-4">Weight</th>
              <th className="py-3">How It Works</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-sm sm:text-base">
            {WEIGHT_ROWS.map((row) => (
              <tr key={row.factor}>
                <td className="py-3.5 pr-4 font-semibold text-primary">{row.group}</td>
                <td className="py-3.5 pr-4 font-semibold text-foreground">{row.factor}</td>
                <td className="py-3.5 pr-4 font-mono font-bold text-foreground">{row.weight}</td>
                <td className="py-3.5 text-muted-foreground">{row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mt-8 grid gap-6 md:grid-cols-3">
        <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
          <CheckCircle2 className="h-6 w-6 text-[var(--success)]" />
          <h3 className="mt-3 text-lg font-bold text-foreground">General Score (No JD)</h3>
          <p className="mt-2 text-base text-muted-foreground">
            When no Job Description is provided, the 55 Job Match points are re-spread
            proportionally across the 45 ATS Readiness points and labeled{" "}
            <strong>General score</strong>.
          </p>
        </div>

        <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
          <ShieldCheck className="h-6 w-6 text-primary" />
          <h3 className="mt-3 text-lg font-bold text-foreground">Fairness Guarantee</h3>
          <p className="mt-2 text-base text-muted-foreground">
            Candidate name, gender, age, DOB, photo, address, and college name are stripped before
            AI tips and never affect your deterministic score.
          </p>
        </div>

        <div className="rounded-3xl border border-border bg-card p-6 shadow-soft">
          <Info className="h-6 w-6 text-[var(--warning)]" />
          <h3 className="mt-3 text-lg font-bold text-foreground">Gaps &amp; Keyword Stuffing</h3>
          <p className="mt-2 text-base text-muted-foreground">
            Employment gaps are displayed as informational notes only (never penalized). Excessive
            keyword repetition (&gt;8x) triggers a stuffing penalty.
          </p>
        </div>
      </section>
    </main>
  );
}
