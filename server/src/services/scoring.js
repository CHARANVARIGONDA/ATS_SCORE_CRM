import { extractSkillsFromText } from "./parser.js";

export const SCORING_VERSION = "1.0.0";

export const WEIGHTS = {
  jobMatch: {
    hardSkillsMatch: 30,
    requiredPreferredCoverage: 15,
    jobTitleAlignment: 10,
  },
  atsReadiness: {
    sectionsComplete: 15,
    parseFormatHealth: 15,
    impactAndWriting: 15,
  },
};

const STRONG_VERBS = new Set([
  "architected",
  "built",
  "designed",
  "developed",
  "engineered",
  "implemented",
  "improved",
  "launched",
  "led",
  "optimized",
  "reduced",
  "scaled",
  "automated",
  "delivered",
  "created",
]);

function countOccurrences(text, term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = text.match(new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "gi"));
  return matches ? matches.length : 0;
}

export function scoreResumeDeterministic(
  parsed,
  { jobDescription = "", jobTitle = "", requiredSkills = [], preferredSkills = [] } = {}
) {
  const checks = [];
  const rawText = parsed.rawText || "";
  const lower = rawText.toLowerCase();

  // 1. ATS Readiness: Sections Complete (15)
  const requiredSections = ["summary", "experience", "education", "skills"];
  const foundSections = parsed.sections || [];
  const sectionHits = requiredSections.filter((s) => foundSections.includes(s)).length;
  const sectionsScore = Math.round((sectionHits / requiredSections.length) * WEIGHTS.atsReadiness.sectionsComplete);
  checks.push({
    id: "sections_complete",
    category: "ATS Readiness",
    label: "Standard Sections",
    status: sectionHits >= 3 ? "pass" : sectionHits >= 2 ? "warn" : "fail",
    reason: `Found ${sectionHits}/${requiredSections.length} core sections (${foundSections.join(", ") || "none"}).`,
    fix:
      sectionHits < 4
        ? `Add missing sections: ${requiredSections.filter((s) => !foundSections.includes(s)).join(", ")}.`
        : "All core ATS sections are present.",
  });

  // 2. ATS Readiness: Parse & Format Health (15)
  let formatScore = WEIGHTS.atsReadiness.parseFormatHealth;
  if (parsed.isScannedPdf) {
    formatScore = 0;
    checks.push({
      id: "scanned_pdf",
      category: "ATS Readiness",
      label: "Readable Text Layer",
      status: "fail",
      reason: "an ATS cannot read this file",
      fix: "Export your resume as a text-selectable PDF or DOCX instead of a scanned image.",
    });
  } else {
    if (parsed.layout?.hasMultiColumn) formatScore -= 6;
    if (parsed.layout?.hasTables) formatScore -= 5;
    if (parsed.layout?.hasOddReadingOrder) formatScore -= 4;
    formatScore = Math.max(0, formatScore);

    checks.push({
      id: "format_health",
      category: "ATS Readiness",
      label: "Parse & Format Health",
      status: formatScore >= 12 ? "pass" : formatScore >= 8 ? "warn" : "fail",
      reason:
        formatScore === 15
          ? "Single-column clean layout with no tables or reading-order issues."
          : "Detected multi-column, table, or odd reading-order formatting.",
      fix:
        formatScore < 15
          ? "Use a clean single-column layout without tables or text boxes."
          : "No formatting changes needed.",
    });
  }

  // 3. ATS Readiness: Impact & Writing (15)
  const bullets = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-•*]\s+/.test(l) || l.split(/\s+/).length >= 6);
  const quantifiedCount = (rawText.match(/\b\d+(?:\.\d+)?%|\$\d+|\d+\+?\s*(?:users|ms|x|clients|requests)\b/gi) || []).length;
  const firstPersonCount = (rawText.match(/\b(i|me|my|myself)\b/gi) || []).length;
  const longBullets = bullets.filter((b) => b.split(/\s+/).length > 35).length;

  const starters = bullets
    .map((b) => b.replace(/^[-•*]\s+/, "").split(/\s+/)[0]?.toLowerCase())
    .filter(Boolean);
  const strongVerbHits = starters.filter((w) => STRONG_VERBS.has(w)).length;
  const starterCounts = {};
  for (const s of starters) starterCounts[s] = (starterCounts[s] || 0) + 1;
  const repeatedStarters = Object.values(starterCounts).filter((c) => c >= 3).length;

  let writingScore = 6;
  if (quantifiedCount >= 2) writingScore += 4;
  else if (quantifiedCount === 1) writingScore += 2;
  if (strongVerbHits >= 2) writingScore += 3;
  if (firstPersonCount === 0) writingScore += 2;
  if (longBullets > 0) writingScore -= Math.min(3, longBullets);
  if (repeatedStarters > 0) writingScore -= Math.min(2, repeatedStarters);
  writingScore = Math.max(0, Math.min(WEIGHTS.atsReadiness.impactAndWriting, writingScore));

  checks.push({
    id: "impact_writing",
    category: "ATS Readiness",
    label: "Impact & Writing Quality",
    status: writingScore >= 11 ? "pass" : writingScore >= 7 ? "warn" : "fail",
    reason: `Found ${quantifiedCount} quantified metrics, ${firstPersonCount} first-person pronouns, ${longBullets} bullets >35 words.`,
    fix:
      writingScore < 11
        ? "Start bullets with strong action verbs, keep bullets under 35 words, avoid 'I/my', and quantify results."
        : "Strong action-oriented and quantified writing.",
  });

  // Keyword stuffing detection
  let stuffingPenalty = 0;
  const allFoundSkills = parsed.skills?.allSkills || [];
  const stuffedSkills = allFoundSkills.filter((sk) => countOccurrences(lower, sk) > 8);
  if (stuffedSkills.length > 0) {
    stuffingPenalty = Math.min(15, stuffedSkills.length * 8);
    checks.push({
      id: "keyword_stuffing",
      category: "ATS Readiness",
      label: "Keyword Stuffing Check",
      status: "fail",
      reason: `Excessive repetition detected for: ${stuffedSkills.join(", ")}.`,
      fix: "Use keywords naturally in context rather than repeating them excessively.",
    });
  }

  // Employment gaps (info only, NEVER scored)
  if (parsed.employment?.employmentGaps?.length > 0) {
    checks.push({
      id: "employment_gaps",
      category: "Info",
      label: "Timeline Note (Not Scored)",
      status: "info",
      reason: `Detected timeline gap(s): ${parsed.employment.employmentGaps.join(", ")}.`,
      fix: "Informational only — employment gaps do not affect your ATS score.",
    });
  }

  const readinessRaw = Math.max(0, sectionsScore + formatScore + writingScore - stuffingPenalty);
  const atsReadinessScore = parsed.isScannedPdf
    ? Math.min(15, Math.round((readinessRaw / 45) * 100))
    : Math.round((readinessRaw / 45) * 100);

  // 4. Job Match (55 pts) — only when JD or explicit role/skills are provided
  const hasJd = Boolean(
    (jobDescription && jobDescription.trim().length > 0) ||
      requiredSkills.length > 0 ||
      preferredSkills.length > 0
  );

  let matchedSkills = [];
  let missingSkills = [];
  let keywordDetails = [];
  let jobMatchRaw = 0;
  let hardScore = 0;
  let coverageScore = 0;
  let titleScore = 0;

  if (hasJd) {
    const jdExtracted = extractSkillsFromText(jobDescription);
    const reqHard = requiredSkills.length ? requiredSkills : jdExtracted.hardSkills;
    const prefSkills = preferredSkills.length ? preferredSkills : jdExtracted.softSkills;

    const resumeHard = new Set((parsed.skills?.hardSkills || []).map((s) => s.toLowerCase()));
    const resumeSoft = new Set((parsed.skills?.softSkills || []).map((s) => s.toLowerCase()));
    const resumeAll = new Set([...resumeHard, ...resumeSoft]);

    // Hard skills match (30 pts) — hard skills weigh 2x soft skills
    const matchedHard = reqHard.filter((s) => resumeAll.has(s.toLowerCase()));
    const missingHard = reqHard.filter((s) => !resumeAll.has(s.toLowerCase()));
    const hardRatio = reqHard.length > 0 ? matchedHard.length / reqHard.length : 0.6;
    hardScore = Math.round(hardRatio * WEIGHTS.jobMatch.hardSkillsMatch);

    // Required vs Preferred coverage (15 pts) — required weighs 2x preferred, hard weighs 2x soft
    const matchedPref = prefSkills.filter((s) => resumeAll.has(s.toLowerCase()));
    const missingPref = prefSkills.filter((s) => !resumeAll.has(s.toLowerCase()));
    const totalWeight = reqHard.length * 2 + prefSkills.length * 1;
    const hitWeight = matchedHard.length * 2 + matchedPref.length * 1;
    const covRatio = totalWeight > 0 ? hitWeight / totalWeight : 0.6;
    coverageScore = Math.round(covRatio * WEIGHTS.jobMatch.requiredPreferredCoverage);

    // Job title alignment (10 pts)
    const targetTitle = (jobTitle || "").toLowerCase().trim();
    titleScore = 5;
    if (targetTitle) {
      const titleTokens = targetTitle.split(/\s+/).filter((t) => t.length > 2);
      const titleHits = titleTokens.filter((t) => lower.includes(t)).length;
      titleScore = titleTokens.length
        ? Math.round((titleHits / titleTokens.length) * WEIGHTS.jobMatch.jobTitleAlignment)
        : 5;
    }

    jobMatchRaw = hardScore + coverageScore + titleScore;
    matchedSkills = Array.from(new Set([...matchedHard, ...matchedPref]));
    missingSkills = Array.from(new Set([...missingHard, ...missingPref]));

    const jdLower = String(jobDescription || "").toLowerCase();
    for (const sk of reqHard) {
      keywordDetails.push({
        keyword: sk,
        found: resumeAll.has(sk.toLowerCase()),
        importance: "required",
        type: "hard",
        jdFrequency: Math.max(1, countOccurrences(jdLower, sk)),
        synonymMatched: resumeAll.has(sk.toLowerCase()) ? sk : null,
      });
    }
    for (const sk of prefSkills) {
      if (reqHard.some((r) => r.toLowerCase() === sk.toLowerCase())) continue;
      keywordDetails.push({
        keyword: sk,
        found: resumeAll.has(sk.toLowerCase()),
        importance: "preferred",
        type: "soft",
        jdFrequency: Math.max(1, countOccurrences(jdLower, sk)),
        synonymMatched: resumeAll.has(sk.toLowerCase()) ? sk : null,
      });
    }

    checks.push({
      id: "hard_skills_match",
      category: "Job Match",
      label: "Hard Skills Match",
      status: hardRatio >= 0.7 ? "pass" : hardRatio >= 0.4 ? "warn" : "fail",
      reason: `Matched ${matchedHard.length}/${reqHard.length || 0} required hard skills.`,
      fix:
        missingHard.length > 0
          ? `Add missing required skills where accurate: ${missingHard.slice(0, 5).join(", ")}.`
          : "Strong hard skill alignment.",
    });
  } else {
    matchedSkills = parsed.skills?.allSkills || [];
    for (const sk of matchedSkills) {
      keywordDetails.push({
        keyword: sk,
        found: true,
        importance: "required",
        type: (parsed.skills?.hardSkills || []).includes(sk) ? "hard" : "soft",
        jdFrequency: countOccurrences(lower, sk),
        synonymMatched: sk,
      });
    }
  }

  let overallScore;
  let scoreLabel;
  if (parsed.isScannedPdf) {
    overallScore = Math.min(15, atsReadinessScore);
    scoreLabel = hasJd ? "Job Match Score" : "General score";
  } else if (hasJd) {
    overallScore = Math.max(0, Math.min(100, readinessRaw + jobMatchRaw));
    scoreLabel = "Job Match Score";
  } else {
    // No JD: re-spread Job Match weights proportionally across ATS Readiness
    overallScore = Math.max(0, Math.min(100, atsReadinessScore));
    scoreLabel = "General score";
  }

  // Normalized 0-100 subScores for UI bars
  const subScores = {
    formatting: Math.round((formatScore / WEIGHTS.atsReadiness.parseFormatHealth) * 100),
    impact: Math.round((writingScore / WEIGHTS.atsReadiness.impactAndWriting) * 100),
    keywords: hasJd
      ? Math.round((jobMatchRaw / 55) * 100)
      : Math.min(100, (parsed.skills?.hardSkills?.length || 0) * 14 + 25),
    completeness: Math.round((sectionsScore / WEIGHTS.atsReadiness.sectionsComplete) * 100),
  };

  const categories = [
    { id: "sections", title: "Sections Complete", score: sectionsScore, max: WEIGHTS.atsReadiness.sectionsComplete, status: sectionsScore >= 11 ? "pass" : "warn" },
    { id: "format", title: "Parse & Format Health", score: formatScore, max: WEIGHTS.atsReadiness.parseFormatHealth, status: formatScore >= 12 ? "pass" : formatScore >= 8 ? "warn" : "fail" },
    { id: "writing", title: "Impact & Writing", score: writingScore, max: WEIGHTS.atsReadiness.impactAndWriting, status: writingScore >= 11 ? "pass" : "warn" },
    { id: "hard_skills", title: "Hard Skills Match", score: hasJd ? hardScore : Math.round((subScores.keywords / 100) * 30), max: WEIGHTS.jobMatch.hardSkillsMatch, status: hasJd ? (hardScore >= 20 ? "pass" : "warn") : "pass" },
    { id: "coverage", title: "Required & Preferred", score: hasJd ? coverageScore : Math.round((subScores.keywords / 100) * 15), max: WEIGHTS.jobMatch.requiredPreferredCoverage, status: hasJd ? (coverageScore >= 10 ? "pass" : "warn") : "pass" },
    { id: "title", title: "Title Alignment", score: hasJd ? titleScore : 8, max: WEIGHTS.jobMatch.jobTitleAlignment, status: titleScore >= 7 ? "pass" : "warn" },
  ];

  return {
    scoringVersion: SCORING_VERSION,
    scoreLabel,
    overallScore,
    atsReadinessScore,
    jobMatchScore: hasJd ? overallScore : null,
    readinessRaw,
    titleScore,
    subScores,
    categories,
    keywordDetails,
    matchedSkills,
    missingSkills,
    checks,
    strengths: checks.filter((c) => c.status === "pass").map((c) => c.reason),
    improvements: checks
      .filter((c) => c.status === "warn" || c.status === "fail")
      .map((c) => c.fix),
    summary: `${scoreLabel}: ${overallScore}/100. ATS Readiness: ${atsReadinessScore}/100.`,
  };
}
