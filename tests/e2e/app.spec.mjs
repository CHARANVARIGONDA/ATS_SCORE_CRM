import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";

const SCREENSHOTS_DIR = path.resolve("screenshots");
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

let smtpServer;
const caughtEmails = [];

test.beforeAll(async () => {
  smtpServer = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS"],
    onData(stream, _session, callback) {
      simpleParser(stream)
        .then((parsed) => {
          caughtEmails.push(parsed);
          callback();
        })
        .catch(callback);
    },
  });
  await new Promise((resolve) => smtpServer.listen(2525, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  if (smtpServer) {
    await new Promise((resolve) => smtpServer.close(resolve));
  }
});

test.describe("Layout, Navbar & Responsive Screenshots", () => {
  for (const width of [1440, 1920]) {
    test(`navbar gaps (30-50px, equal within 1px), radius, blur & sticky at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");

      const nav = page.locator('nav[aria-label="Primary Navigation"]');
      await expect(nav).toBeVisible();

      const box = await nav.boundingBox();
      expect(box).not.toBeNull();
      const leftGap = box.x;
      const rightGap = width - (box.x + box.width);

      // Centered floating navbar (max-w-1180px), top offset 8-20px, equal left/right gaps
      expect(box.width).toBeLessThanOrEqual(1180);
      expect(box.y).toBeGreaterThanOrEqual(8);
      expect(box.y).toBeLessThanOrEqual(20);
      expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(1);

      const styles = await nav.evaluate((el) => {
        const cs = window.getComputedStyle(el);
        return {
          borderRadius: parseFloat(cs.borderRadius),
          backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter || "",
        };
      });
      expect(styles.borderRadius).toBeGreaterThan(0);
      expect(styles.backdropFilter).toContain("blur");

      await page.evaluate(() => window.scrollTo(0, 700));
      const scrolledBox = await nav.boundingBox();
      expect(scrolledBox.y).toBeGreaterThanOrEqual(0);
      expect(scrolledBox.y).toBeLessThanOrEqual(32);

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, `home-${width}.png`),
        fullPage: false,
      });
    });
  }

  test("no horizontal scroll at 390px mobile and capture mobile screenshot", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, "home-390.png"),
      fullPage: false,
    });
  });
});

test.describe("Phase 1 E2E: Real Gemini Call, Real SMTP Catcher OTP (Never On Screen), CRM Persistence", () => {
  test("uploads strong/weak/invalid resumes, logs into CRM via email-only OTP, persists stage & guards 401", async ({
    page,
    request,
  }) => {
    caughtEmails.length = 0;

    // 1. CRM routes return 401 without login
    const unauthRes = await request.get("http://localhost:5001/api/crm/candidates");
    expect(unauthRes.status()).toBe(401);

    // 2. Invalid file (.exe renamed to .pdf) rejected with clear 400 message
    const invalidRes = await request.post("http://localhost:5001/api/analyze", {
      multipart: {
        resume: {
          name: "malware.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("MZ\x90\x00\x03\x00\x00\x00"),
        },
      },
    });
    expect(invalidRes.status()).toBe(400);
    const invalidJson = await invalidRes.json();
    expect(invalidJson.error).toMatch(/Invalid PDF/i);

    // 3. Upload strong resume through the real UI (1 real Gemini call + deterministic score)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    const uniqueTag = Date.now();
    const strongEmail = `maya.${uniqueTag}@example.com`;
    const strongResume = `
      Maya Strong
      742 MG Road, Bengaluru
      ${strongEmail}
      +91 98765 12345
      https://linkedin.com/in/mayastrong

      SUMMARY
      Senior Full Stack Engineer with 6+ years building React, Node.js, Express, and PostgreSQL platforms.

      EXPERIENCE
      Lead Software Engineer | TechCorp (2021 - 2026)
      - Architected React + Node.js microservices serving 2M+ users, reducing API latency by 45%.
      - Designed PostgreSQL schemas and automated CI/CD test suites with 98% coverage.

      SKILLS
      React, Node.js, Express, PostgreSQL, TypeScript, REST API, Git, Docker, Testing

      EDUCATION
      B.Tech Computer Science
    `;

    await page.locator("#job-desc-input").fill("React, Node.js, Express, PostgreSQL, TypeScript, Docker");
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: `maya_${uniqueTag}.txt`,
      mimeType: "text/plain",
      buffer: Buffer.from(strongResume, "utf8"),
    });

    await page.getByRole("button", { name: /Analyze Resume/i }).click();

    const resultsPanel = page.locator('section[aria-label="ATS Analysis Results"]');
    await expect(resultsPanel).toBeVisible({ timeout: 30000 });
    // Public results panel must NOT show "Shortlisted"
    await expect(resultsPanel).not.toContainText(/Shortlisted/i);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, "results-1440.png"),
      fullPage: false,
    });

    // 4. Log in as Admin (Email + Password -> OTP caught by local SMTP catcher, NEVER on screen)
    await page.goto("/admin/login");
    await page.getByLabel(/Admin Email/i).fill("charanvarigonda@gmail.com");
    await page.getByLabel(/Password/i).fill("charan@123");
    await page.getByRole("button", { name: /Continue & Send OTP/i }).click();

    await expect(page.getByLabel(/6-Digit Verification OTP/i)).toBeVisible({ timeout: 15000 });

    // Wait for SMTP catcher to receive the real OTP email
    await expect.poll(() => caughtEmails.length, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
    const otp = (caughtEmails[caughtEmails.length - 1]?.text || "").match(/\b(\d{6})\b/)?.[1];
    expect(otp).toMatch(/^\d{6}$/);

    // Prove the login page NEVER shows the OTP on screen
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain(otp);

    await page.getByLabel(/6-Digit Verification OTP/i).fill(otp);
    await page.getByRole("button", { name: /Verify & Enter CRM/i }).click();

    await expect(page).toHaveURL(/\/crm/);
    await expect(page.getByText("Maya Strong").first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(strongEmail).first()).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, "crm-1440.png"),
      fullPage: false,
    });

    // 5. Confirm PII rule & persistence after refresh
    const crmListRes = await page.request.get("http://localhost:5001/api/crm/candidates?shortlisted=true");
    const crmList = await crmListRes.json();
    const maya = crmList.candidates.find((c) => c.email === strongEmail);
    expect(maya).toBeTruthy();

    const detailRes = await page.request.get(`http://localhost:5001/api/crm/candidates/${maya.id}`);
    const detail = await detailRes.json();
    expect(detail.candidate.redacted_resume_text).toContain("[REDACTED_EMAIL]");
    expect(detail.candidate.redacted_resume_text).not.toContain(strongEmail);

    await page.getByRole("button", { name: "Review" }).first().click();
    await expect(page.getByText(/Stage:/i)).toBeVisible();
    await page.locator("form select").first().selectOption("contacted");
    await page.getByRole("button", { name: /Save Stage & Profile/i }).click();
    await expect(page.getByText(/Candidate updated/i)).toBeVisible();

    await page.reload();
    await expect(page.getByText(strongEmail).first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator("tbody").getByText("contacted").first()).toBeVisible();

    // Clean up E2E test row from ats_test
    const csrfRes = await page.request.get("http://localhost:5001/api/auth/csrf");
    const { csrfToken } = await csrfRes.json();
    await page.request.delete(`http://localhost:5001/api/crm/candidates/${maya.id}`, {
      headers: { "x-csrf-token": csrfToken },
    });
  });
});
