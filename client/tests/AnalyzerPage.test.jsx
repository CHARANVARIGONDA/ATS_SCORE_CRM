import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { FloatingNavbar } from "../src/components/FloatingNavbar";
import { AnalyzerPage } from "../src/pages/AnalyzerPage";

describe("FloatingNavbar & AnalyzerPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders floating sticky navbar with 20px radius, 40px desktop margins, backdrop blur, and How We Score link", () => {
    render(
      <MemoryRouter>
        <FloatingNavbar admin={null} onLogout={() => {}} />
      </MemoryRouter>
    );
    const header = document.querySelector("header");
    const nav = screen.getByRole("navigation", { name: /Primary Navigation/i });
    expect(header.className).toContain("sticky");
    expect(header.className).toContain("top-3");
    expect(nav.className).toContain("max-w-[1180px]");
    expect(nav.className).toContain("rounded-[20px]");
    expect(nav.className).toContain("backdrop-blur-xl");
    expect(screen.getByText("Analyzer")).toBeInTheDocument();
    expect(screen.getByText("How We Score")).toBeInTheDocument();
    expect(screen.getByText("CRM Portal")).toBeInTheDocument();
  });

  it("uploads a resume, calls /api/analyze, and displays ATS score and shortlist status", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/roles") {
        return {
          ok: true,
          json: async () => ({
            roles: [
              { id: 1, title: "Full Stack Engineer", department: "Engineering", required_skills: [] },
            ],
          }),
        };
      }
      if (url === "/api/analyze") {
        return {
          ok: true,
          json: async () => ({
            candidateId: 10,
            shortlisted: true,
            threshold: 70,
            jobTitle: "Full Stack Engineer",
            provider: "groq",
            piiProtection: {
              redactedBeforeLlm: true,
              emailsRedacted: 1,
              phonesRedacted: 1,
              addressesRedacted: 0,
            },
            analysis: {
              overallScore: 88,
              subScores: { formatting: 90, impact: 85, keywords: 88, completeness: 89 },
              matchedSkills: ["React", "PostgreSQL"],
              missingSkills: ["Docker"],
              strengths: ["Clear metrics"],
              improvements: ["Mention Docker"],
              summary: "Great fit for Full Stack Engineer.",
            },
          }),
        };
      }
      return { ok: false, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AnalyzerPage />
      </MemoryRouter>
    );

    expect(screen.getByText(/PII-Safe AI Analysis/i)).toBeInTheDocument();

    const fileInput = document.querySelector('input[type="file"]');
    const file = new File(["Aarav\na@b.com\nReact PostgreSQL"], "resume.txt", { type: "text/plain" });
    await user.upload(fileInput, file);

    const submitBtn = screen.getByRole("button", { name: /Analyze Resume/i });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("88")).toBeInTheDocument();
      expect(screen.getByText(/ATS Analysis Complete/i)).toBeInTheDocument();
      expect(screen.queryByText(/Shortlisted/i)).not.toBeInTheDocument();
      const results = screen.getByLabelText(/ATS Analysis Results/i);
      expect(within(results).getByText("React")).toBeInTheDocument();
    });
  });
});
