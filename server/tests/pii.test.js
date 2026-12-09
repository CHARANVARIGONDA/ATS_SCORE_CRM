import { describe, it, expect } from "vitest";
import { extractAndRedactPII } from "../src/services/pii.js";

describe("Phase 1 PII & Demographic Redaction", () => {
  it("redacts name, email, phone, address, links, photo, gender, age, DOB, and marital status before Gemini", () => {
    const rawResume = `
      Aarav Sharma
      Gender: Male | Age: 28 | DOB: 12-05-1998 | Marital Status: Single | Photo: headshot.png
      742 Evergreen Terrace, Bengaluru
      Email: aarav.sharma@example.com | Phone: +91 98765 43210
      LinkedIn: https://linkedin.com/in/aaravsharma
      GitHub: https://github.com/aaravsharma

      EXPERIENCE
      Senior Full Stack Engineer (2021 - 2025)
      Built React and Node.js microservices serving 1M+ users with 40% lower latency.
    `;

    const { contact, redactedText, piiStats } = extractAndRedactPII(rawResume, "Aarav Sharma");

    expect(contact.fullName).toBe("Aarav Sharma");
    expect(contact.email).toBe("aarav.sharma@example.com");
    expect(contact.phone).toContain("98765");
    expect(contact.address).toContain("742 Evergreen Terrace");
    expect(contact.linkedinUrl).toBe("https://linkedin.com/in/aaravsharma");
    expect(contact.githubUrl).toBe("https://github.com/aaravsharma");

    expect(redactedText).not.toContain("Aarav Sharma");
    expect(redactedText).not.toContain("aarav.sharma@example.com");
    expect(redactedText).not.toContain("98765 43210");
    expect(redactedText).not.toContain("742 Evergreen Terrace");
    expect(redactedText).not.toContain("https://linkedin.com/in/aaravsharma");
    expect(redactedText).not.toContain("Gender: Male");
    expect(redactedText).not.toContain("Age: 28");
    expect(redactedText).not.toContain("12-05-1998");
    expect(redactedText).not.toContain("Marital Status: Single");
    expect(redactedText).not.toContain("headshot.png");

    expect(redactedText).toContain("[REDACTED_NAME]");
    expect(redactedText).toContain("[REDACTED_EMAIL]");
    expect(redactedText).toContain("[REDACTED_PHONE]");
    expect(redactedText).toContain("[REDACTED_ADDRESS]");
    expect(redactedText).toContain("React and Node.js microservices");
    expect(piiStats.emailsRedacted).toBe(1);
    expect(piiStats.phonesRedacted).toBe(1);
  });
});
