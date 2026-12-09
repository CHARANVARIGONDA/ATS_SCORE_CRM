/**
 * Local PII & demographic extraction/redaction before sending resume text to any external LLM.
 * Strips: name, email, phone, address, links, photo, gender, age, DOB, marital status.
 */

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_REGEX =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}\b/g;
const LINKEDIN_REGEX = /https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+\/?/gi;
const GITHUB_REGEX = /https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_-]+\/?/gi;
const URL_REGEX = /https?:\/\/[^\s)]+/gi;
const ADDRESS_REGEX =
  /\b\d{1,5}\s+[A-Za-z0-9.\s]{2,35}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Terrace|Way|Court|Ct|Circle|Cir|Place|Pl|Parkway|Pkwy|Nagar|Colony|Layout|Cross|Main|Sector|Phase|Block)\b[^\n]*/gi;
const LABELED_LOCATION_REGEX = /(?:Address|Location|City|Residence)\s*[:\-]\s*([^\n|]+)/gi;
const GENDER_LINE_REGEX = /\b(?:Gender|Sex)\s*[:\-]\s*(?:Male|Female|Non-binary|Other|M|F)\b/gi;
const AGE_DOB_REGEX =
  /\b(?:Age\s*[:\-]\s*\d{1,2}|(?:DOB|Date of Birth)\s*[:\-]\s*[^\n|]+)\b/gi;
const MARITAL_REGEX = /\b(?:Marital Status)\s*[:\-]\s*(?:Single|Married|Divorced|Widowed)\b/gi;
const PHOTO_REGEX = /\b(?:Photo|Photograph)\s*[:\-]\s*[^\n|]+/gi;

export function extractAndRedactPII(rawText = "", knownName = null) {
  const text = String(rawText || "");

  const emails = Array.from(new Set(text.match(EMAIL_REGEX) || []));
  const linkedinMatches = text.match(LINKEDIN_REGEX) || [];
  const githubMatches = text.match(GITHUB_REGEX) || [];
  const addressMatches = text.match(ADDRESS_REGEX) || [];
  const labeledLocations = [];
  for (const m of text.matchAll(LABELED_LOCATION_REGEX)) {
    if (m[1]) labeledLocations.push(m[1].trim());
  }

  const rawPhones = text.match(PHONE_REGEX) || [];
  const phones = Array.from(
    new Set(
      rawPhones.filter((p) => {
        const digits = p.replace(/\D/g, "");
        return digits.length >= 10 && digits.length <= 15;
      })
    )
  );

  let redactedText = text
    .replace(EMAIL_REGEX, "[REDACTED_EMAIL]")
    .replace(LINKEDIN_REGEX, "[REDACTED_LINKEDIN]")
    .replace(GITHUB_REGEX, "[REDACTED_GITHUB]")
    .replace(URL_REGEX, "[REDACTED_URL]")
    .replace(ADDRESS_REGEX, "[REDACTED_ADDRESS]")
    .replace(GENDER_LINE_REGEX, "[REDACTED_DEMOGRAPHIC]")
    .replace(AGE_DOB_REGEX, "[REDACTED_DOB]")
    .replace(MARITAL_REGEX, "[REDACTED_MARITAL]")
    .replace(PHOTO_REGEX, "[REDACTED_PHOTO]");

  for (const loc of labeledLocations) {
    redactedText = redactedText.split(loc).join("[REDACTED_ADDRESS]");
  }

  let phonesRedacted = 0;
  for (const phone of phones) {
    if (redactedText.includes(phone)) {
      redactedText = redactedText.split(phone).join("[REDACTED_PHONE]");
      phonesRedacted += 1;
    }
  }

  if (knownName && knownName !== "Name needs review" && knownName !== "Unknown Candidate") {
    redactedText = redactedText.split(knownName).join("[REDACTED_NAME]");
  }

  const resolvedAddress = addressMatches[0]
    ? addressMatches[0].trim()
    : labeledLocations[0] || null;

  return {
    contact: {
      fullName: knownName || "Name needs review",
      email: emails[0] || null,
      phone: phones[0] || null,
      address: resolvedAddress,
      linkedinUrl: linkedinMatches[0] || null,
      githubUrl: githubMatches[0] || null,
    },
    redactedText,
    piiStats: {
      emailsRedacted: emails.length,
      phonesRedacted,
      addressesRedacted: addressMatches.length + labeledLocations.length,
      urlsRedacted: linkedinMatches.length + githubMatches.length,
    },
  };
}
