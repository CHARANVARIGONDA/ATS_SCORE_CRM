import { GoogleGenAI } from "@google/genai";

function parseJsonSafe(raw) {
  const cleaned = String(raw || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

function validateGeminiOutput(obj) {
  return {
    extractedSkills: Array.isArray(obj?.extractedSkills)
      ? obj.extractedSkills.filter((x) => typeof x === "string").slice(0, 20)
      : [],
    extractedTitles: Array.isArray(obj?.extractedTitles)
      ? obj.extractedTitles.filter((x) => typeof x === "string").slice(0, 10)
      : [],
    tips: Array.isArray(obj?.tips)
      ? obj.tips.filter((x) => typeof x === "string").slice(0, 5)
      : [],
    aiAvailable: true,
  };
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Gemini is used ONLY for:
 * (a) schema-validated structured extraction (skills, titles, dates)
 * (b) concise improvement tips
 * Gemini NEVER decides the score. Default temperature is preserved.
 */
export async function getGeminiStructuredTips({
  redactedText,
  jobDescription = "",
  llmOverrides = null,
}) {
  if (llmOverrides?.extractAndTip) {
    return llmOverrides.extractAndTip({ redactedText, jobDescription });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      extractedSkills: [],
      extractedTitles: [],
      tips: ["AI tips unavailable"],
      aiAvailable: false,
    };
  }

  const prompt = `You are a resume parser and career coach.
Extract structured data and write up to 4 concise improvement tips using ONLY facts already present in the redacted resume.
Return ONLY valid JSON matching this schema:
{
  "extractedSkills": string[],
  "extractedTitles": string[],
  "tips": string[]
}

Job Description (optional):
${String(jobDescription || "None").slice(0, 2000)}

PII-Redacted Resume:
${String(redactedText || "").slice(0, 6000)}`;

  const ai = new GoogleGenAI({ apiKey });
  const delays = [200, 600];

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        },
      });
      const parsed = parseJsonSafe(response.text);
      return validateGeminiOutput(parsed);
    } catch {
      if (attempt < delays.length) {
        await sleep(delays[attempt]);
      }
    }
  }

  return {
    extractedSkills: [],
    extractedTitles: [],
    tips: ["AI tips unavailable"],
    aiAvailable: false,
  };
}
