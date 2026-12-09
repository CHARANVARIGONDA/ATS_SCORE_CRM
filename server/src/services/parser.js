import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import mammoth from "mammoth";
import { extractAndRedactPII } from "./pii.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const taxonomy = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../data/skills-taxonomy.json"), "utf8")
);

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

const HEADING_DENY_LIST = new Set([
  "career objective",
  "objective",
  "summary",
  "professional summary",
  "executive summary",
  "profile",
  "resume",
  "curriculum vitae",
  "cv",
  "education",
  "skills",
  "technical skills",
  "core competencies",
  "experience",
  "work experience",
  "professional experience",
  "employment history",
  "projects",
  "certifications",
  "achievements",
  "contact",
  "contact details",
  "personal details",
  "declaration",
  "references",
  "about me",
]);

function isPdfSignature(buf) {
  return buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-";
}

function isZipSignature(buf) {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

function isValidDocxBuffer(buf) {
  if (!isZipSignature(buf)) return false;
  try {
    const zip = new AdmZip(buf);
    const names = new Set(zip.getEntries().map((e) => e.entryName));
    return names.has("[Content_Types].xml") && names.has("word/document.xml");
  } catch {
    return false;
  }
}

function isValidTextBuffer(buf) {
  if (buf.length === 0) return false;
  // Reject binary files: any null byte or >10% non-printable control chars
  let controlCount = 0;
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i];
    if (b === 0) return false;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) {
      controlCount += 1;
    }
  }
  return controlCount / sampleLen <= 0.1;
}

export function detectFileType(buffer, originalname = "") {
  if (!buffer || buffer.length === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new Error("File exceeds the 5 MB maximum size limit.");
  }

  const ext = path.extname(originalname || "").toLowerCase();

  if (isPdfSignature(buffer)) return "pdf";
  if (isZipSignature(buffer)) {
    if (isValidDocxBuffer(buffer)) return "docx";
    throw new Error("Invalid DOCX file: archive is missing required Word document structure.");
  }

  // If extension claims pdf or docx but magic bytes didn't match, reject explicitly
  if (ext === ".pdf") {
    throw new Error("Invalid PDF file: file signature does not match %PDF-.");
  }
  if (ext === ".docx") {
    throw new Error("Invalid DOCX file: file signature does not match a valid Word archive.");
  }

  if (isValidTextBuffer(buffer)) return "txt";

  throw new Error("Unsupported or binary file format. Please upload a valid PDF, DOCX, or TXT resume.");
}

export function extractCandidateName(rawText, originalname = "") {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Explicit "Name:" label anywhere in top 10 lines
  for (const line of lines.slice(0, 10)) {
    const labelMatch = line.match(/^(?:Candidate\s+Name|Full\s+Name|Name)\s*[:\-]\s*(.+)$/i);
    if (labelMatch && labelMatch[1]) {
      const candidate = labelMatch[1].replace(/[|•].*$/, "").trim();
      if (candidate && !HEADING_DENY_LIST.has(candidate.toLowerCase()) && !/\d/.test(candidate)) {
        return { fullName: candidate, nameNeedsReview: false, confidence: "high" };
      }
    }
  }

  // 2. Scan top 8 lines for a 2-4 word name (strip inline emails/phones/URLs on the same line first)
  for (const line of lines.slice(0, 8)) {
    const withoutContacts = line
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, " ")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, " ")
      .replace(/[|•].*$/, "")
      .replace(/\s+/g, " ")
      .trim();

    const lower = withoutContacts.toLowerCase();

    if (
      !withoutContacts ||
      HEADING_DENY_LIST.has(lower) ||
      /\d{3,}/.test(withoutContacts) ||
      /^(?:email|phone|mobile|tel|address|location|objective|summary)\s*[:\-]/i.test(withoutContacts)
    ) {
      continue;
    }

    // Must contain only letters, spaces, dots, hyphens, apostrophes
    if (!/^[A-Za-z][A-Za-z.\s'-]{1,46}[A-Za-z.]$/.test(withoutContacts)) {
      continue;
    }

    const words = withoutContacts.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && words.length <= 4) {
      return { fullName: withoutContacts, nameNeedsReview: false, confidence: "high" };
    }
  }

  // 3. Fallback: derive from filename if it looks like a person's name (e.g. CHARAN_VARIGONDA.pdf)
  if (originalname) {
    const base = path
      .basename(originalname, path.extname(originalname))
      .replace(/[_-]+/g, " ")
      .replace(/\b(resume|cv|curriculum|vitae|final|updated|v\d+|\d+)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const words = base.split(/\s+/).filter(Boolean);
    if (
      words.length >= 2 &&
      words.length <= 4 &&
      /^[A-Za-z\s.'-]+$/.test(base) &&
      !HEADING_DENY_LIST.has(base.toLowerCase())
    ) {
      const titled = words
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(" ");
      return { fullName: titled, nameNeedsReview: false, confidence: "medium" };
    }
  }

  return { fullName: "Name needs review", nameNeedsReview: true, confidence: "low" };
}

export function extractSkillsFromText(text) {
  const lower = String(text || "").toLowerCase();
  const hardSkills = [];
  const softSkills = [];

  for (const [canonical, synonyms] of Object.entries(taxonomy.hardSkills)) {
    const terms = [canonical.toLowerCase(), ...synonyms.map((s) => s.toLowerCase())];
    const matched = terms.some((t) => {
      const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(lower);
    });
    if (matched) hardSkills.push(canonical);
  }

  for (const [canonical, synonyms] of Object.entries(taxonomy.softSkills)) {
    const terms = [canonical.toLowerCase(), ...synonyms.map((s) => s.toLowerCase())];
    const matched = terms.some((t) => {
      const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(lower);
    });
    if (matched) softSkills.push(canonical);
  }

  return { hardSkills, softSkills, allSkills: [...hardSkills, ...softSkills] };
}

export function detectLayoutIssues(rawText) {
  const lines = String(rawText || "").split(/\r?\n/);
  const multiColumnLines = lines.filter((l) => /\S+\s{5,}\S+/.test(l) && l.trim().length > 25).length;
  const tableLines = lines.filter((l) => /\|.*\|/.test(l) || /\t.*\t/.test(l)).length;
  const hasMultiColumn = multiColumnLines >= 3;
  const hasTables = tableLines >= 3;
  const hasOddReadingOrder = lines.slice(0, 3).some((l) => /^\s{10,}/.test(l));

  return {
    hasMultiColumn,
    hasTables,
    hasOddReadingOrder,
    multiColumnLines,
    tableLines,
  };
}

export function detectSections(rawText) {
  const lower = String(rawText || "").toLowerCase();
  const sectionPatterns = {
    summary: /\b(summary|career objective|objective|profile)\b/i,
    experience: /\b(experience|work history|employment)\b/i,
    education: /\b(education|academic|degree|b\.tech|b\.sc|m\.sc|bachelor|master)\b/i,
    skills: /\b(skills|technologies|competencies|tech stack)\b/i,
    projects: /\b(projects|portfolio)\b/i,
  };
  const found = [];
  for (const [name, rx] of Object.entries(sectionPatterns)) {
    if (rx.test(lower)) found.push(name);
  }
  return found;
}

export function extractEmploymentMetadata(rawText) {
  const text = String(rawText || "");
  const yearMatches = Array.from(text.matchAll(/\b(19\d{2}|20\d{2})\b/g)).map((m) => Number(m[1]));
  const minYear = yearMatches.length ? Math.min(...yearMatches) : null;
  const maxYear = yearMatches.length ? Math.max(...yearMatches) : null;
  const yearsOfExperience = minYear && maxYear && maxYear >= minYear ? maxYear - minYear : 0;

  // Detect >1 year gap between consecutive year ranges (info only, never scored)
  const sortedYears = Array.from(new Set(yearMatches)).sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i < sortedYears.length; i++) {
    const diff = sortedYears[i] - sortedYears[i - 1];
    if (diff >= 2) {
      gaps.push(`${sortedYears[i - 1]}–${sortedYears[i]} (${diff} yr gap)`);
    }
  }

  const titleMatches =
    text.match(
      /\b(?:Senior|Lead|Principal|Junior|Staff)?\s*(?:Software|Full Stack|Backend|Frontend|Data|DevOps|ML|AI|QA)?\s*(?:Engineer|Developer|Architect|Manager|Analyst|Designer)\b/gi
    ) || [];

  const degreeMatches =
    text.match(/\b(?:B\.Tech|B\.E\.|B\.Sc|M\.Tech|M\.Sc|MBA|Bachelor|Master|Ph\.D)[^\n]*/gi) || [];

  return {
    dates: sortedYears.map(String),
    yearsOfExperience,
    employmentGaps: gaps,
    jobTitles: Array.from(new Set(titleMatches.map((t) => t.trim()))).slice(0, 6),
    education: Array.from(new Set(degreeMatches.map((d) => d.trim()))).slice(0, 4),
  };
}

export async function parseResumeBuffer(buffer, mimetype = "", originalname = "") {
  const fileType = detectFileType(buffer, originalname);

  let rawText = "";
  let isScannedPdf = false;

  if (fileType === "pdf") {
    try {
      const { default: pdfParse } = await import("pdf-parse/lib/pdf-parse.js");
      const parsed = await pdfParse(buffer);
      rawText = (parsed.text || "").trim();
    } catch {
      rawText = "";
    }
    const alphaCount = (rawText.match(/[A-Za-z0-9]/g) || []).length;
    if (alphaCount < 30) {
      isScannedPdf = true;
    }
  } else if (fileType === "docx") {
    const result = await mammoth.extractRawText({ buffer });
    rawText = (result.value || "").trim();
    if (!rawText) {
      throw new Error("Could not extract readable text from the DOCX file.");
    }
  } else {
    rawText = buffer.toString("utf8").trim();
    if (!rawText) {
      throw new Error("Uploaded text file is empty.");
    }
  }

  const nameInfo = extractCandidateName(rawText, originalname);
  const { contact, redactedText, piiStats } = extractAndRedactPII(rawText, nameInfo.fullName);
  const layout = detectLayoutIssues(rawText);
  const sections = detectSections(rawText);
  const skills = extractSkillsFromText(rawText);
  const employment = extractEmploymentMetadata(rawText);

  return {
    fileType,
    isScannedPdf,
    rawText,
    redactedText,
    piiStats,
    contact: {
      ...contact,
      fullName: nameInfo.fullName,
      nameNeedsReview: nameInfo.nameNeedsReview,
    },
    layout,
    sections,
    skills,
    employment,
  };
}

// Keep backward-compatible helper name for existing callers
export async function extractTextFromBuffer(buffer, mimetype = "", originalname = "") {
  const parsed = await parseResumeBuffer(buffer, mimetype, originalname);
  if (parsed.isScannedPdf) {
    throw new Error("an ATS cannot read this file");
  }
  return parsed.rawText;
}
