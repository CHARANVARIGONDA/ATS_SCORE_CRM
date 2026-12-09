# Yulabs ATS Deterministic Scoring Specification

All scoring weights live in `server/src/services/scoring.js` (`SCORING_VERSION = "1.0.0"`).
Scores are **100% deterministic code** and cached by `SHA-256(file) + SHA-256(role/JD) + SCORING_VERSION`.
Gemini never computes or modifies scores.

## 1. Score Weights (100 Points Total with Job Description)

| Category | Dimension | Weight |
| :--- | :--- | :---: |
| **Job Match** | Hard Skills Match | **30** |
| **Job Match** | Required vs Preferred Skills Coverage (`required` = 2x `preferred`, `hard` = 2x `soft`) | **15** |
| **Job Match** | Job Title Alignment | **10** |
| **ATS Readiness** | Sections Complete (`summary`, `experience`, `education`, `skills`) | **15** |
| **ATS Readiness** | Parse & Format Health (scanned PDF, multi-column, tables, reading order) | **15** |
| **ATS Readiness** | Impact & Writing (quantified metrics, strong verbs, `<35` words, no first-person, no repeated starters) | **15** |

## 2. General Score (No Job Description)
When no Job Description or Job Role is provided, the 55 Job Match points are re-spread proportionally across the 45 ATS Readiness points and labeled **`General score`**.

## 3. Penalties & Guardrails
- **Scanned / Image-Only PDF:** Format health drops to `0` (`"an ATS cannot read this file"`), overall score capped at `<= 15`.
- **Keyword Stuffing:** Repeating any skill `> 8` times applies a penalty up to `-15` points.
- **Employment Gaps:** Displayed as `info` only; never affects the score.
- **Fairness:** Candidate name, gender, age, DOB, photo, address, and college name are never used in scoring.
