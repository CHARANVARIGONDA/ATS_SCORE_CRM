import { describe, it, expect } from "vitest";
import AdmZip from "adm-zip";
import {
  extractCandidateName,
  parseResumeBuffer,
  MAX_FILE_SIZE_BYTES,
} from "../src/services/parser.js";
import {
  SAMPLE_A_STRONG_BACKEND,
  SAMPLE_C_TWO_COLUMN,
  SAMPLE_E_CAREER_OBJECTIVE_FIRST,
  createScannedImageOnlyPdfBuffer,
  createSampleFDocxBuffer,
} from "./fixtures/resumes.js";

describe("Phase 1 Parser & Magic-Byte Validation", () => {
  it("rejects .exe renamed to .pdf, random .zip renamed to .docx, binary renamed to .txt, and >5MB files", async () => {
    const exeAsPdf = Buffer.from("MZ\x90\x00\x03\x00\x00\x00", "binary");
    await expect(parseResumeBuffer(exeAsPdf, "application/pdf", "malware.pdf")).rejects.toThrow(
      /Invalid PDF/i
    );

    const randomZip = new AdmZip();
    randomZip.addFile("hello.txt", Buffer.from("not a docx"));
    await expect(
      parseResumeBuffer(
        randomZip.toBuffer(),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "fake.docx"
      )
    ).rejects.toThrow(/Invalid DOCX/i);

    const binaryAsTxt = Buffer.from([0x00, 0x01, 0x02, 0x03, 0xff, 0xfe, 0x00, 0x11]);
    await expect(parseResumeBuffer(binaryAsTxt, "text/plain", "binary.txt")).rejects.toThrow(
      /Unsupported or binary/i
    );

    const huge = Buffer.alloc(MAX_FILE_SIZE_BYTES + 10, "a");
    await expect(parseResumeBuffer(huge, "text/plain", "huge.txt")).rejects.toThrow(/5 MB/i);
  });

  it("extracts real name even when resume starts with Career Objective, CURRICULUM VITAE, ALL-CAPS, initials, or Name: label", async () => {
    const parsedE = await parseResumeBuffer(
      Buffer.from(SAMPLE_E_CAREER_OBJECTIVE_FIRST, "utf8"),
      "text/plain",
      "e.txt"
    );
    expect(parsedE.contact.fullName).toBe("Kiran Deshmukh");
    expect(parsedE.contact.fullName).not.toBe("Career Objective");
    expect(parsedE.contact.nameNeedsReview).toBe(false);

    expect(extractCandidateName("PRIYA NAIR\npriya@example.com").fullName).toBe("PRIYA NAIR");
    expect(extractCandidateName("V. Charan\nv.charan@example.com").fullName).toBe("V. Charan");
    expect(extractCandidateName("Name: Rohan Verma\nrohan@example.com").fullName).toBe(
      "Rohan Verma"
    );
    expect(
      extractCandidateName("CURRICULUM VITAE\nDeepak Kumar\ndeepak@example.com").fullName
    ).toBe("Deepak Kumar");
    expect(
      extractCandidateName("CHARAN VARIGONDA  9182328720  charanvarigonda@gmail.com").fullName
    ).toBe("CHARAN VARIGONDA");
    expect(extractCandidateName("Career Objective\nSkills", "CHARAN_VARIGONDA.pdf").fullName).toBe(
      "Charan Varigonda"
    );

    const lowConf = extractCandidateName("Career Objective\nSummary\n123456\nonly@email.com");
    expect(lowConf.fullName).toBe("Name needs review");
    expect(lowConf.nameNeedsReview).toBe(true);
  });

  it("flags image-only scanned PDF (d) as unreadable by ATS", async () => {
    const scannedPdf = createScannedImageOnlyPdfBuffer();
    const parsed = await parseResumeBuffer(scannedPdf, "application/pdf", "scanned.pdf");
    expect(parsed.isScannedPdf).toBe(true);
  });

  it("detects multi-column layout in sample (c)", async () => {
    const parsedC = await parseResumeBuffer(
      Buffer.from(SAMPLE_C_TWO_COLUMN, "utf8"),
      "text/plain",
      "c.txt"
    );
    expect(parsedC.layout.hasMultiColumn).toBe(true);
  });

  it("parses DOCX version (f) of sample (a) cleanly", async () => {
    const docxBuf = await createSampleFDocxBuffer();
    const parsedF = await parseResumeBuffer(
      docxBuf,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "f.docx"
    );
    expect(parsedF.fileType).toBe("docx");
    expect(parsedF.rawText).toContain("Arjun Mehta");
    expect(parsedF.skills.hardSkills).toContain("Node.js");
    expect(parsedF.skills.hardSkills).toContain("PostgreSQL");
    expect(SAMPLE_A_STRONG_BACKEND).toContain("Arjun Mehta");
  });
});
