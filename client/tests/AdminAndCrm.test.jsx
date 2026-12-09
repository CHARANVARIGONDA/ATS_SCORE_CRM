import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { AdminLoginPage } from "../src/pages/AdminLoginPage";
import { CrmDashboardPage } from "../src/pages/CrmDashboardPage";

describe("Admin 2-Step OTP Login & CRM Dashboard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("completes Email+Password -> OTP login flow without showing OTP on screen", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/auth/csrf") {
        return { ok: true, json: async () => ({ csrfToken: "test-csrf" }) };
      }
      if (url === "/api/auth/login") {
        return {
          ok: true,
          json: async () => ({
            message: "OTP sent to your email address.",
            email: "charanvarigonda@gmail.com",
          }),
        };
      }
      if (url === "/api/auth/verify-otp") {
        return {
          ok: true,
          json: async () => ({
            admin: { id: 1, email: "charanvarigonda@gmail.com", name: "CRM Admin" },
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const onLoginSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/admin/login"]}>
        <Routes>
          <Route
            path="/admin/login"
            element={<AdminLoginPage onLoginSuccess={onLoginSuccess} />}
          />
          <Route path="/crm" element={<div>CRM Portal Loaded</div>} />
        </Routes>
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/Admin Email/i), "charanvarigonda@gmail.com");
    await user.type(screen.getByLabelText(/Password/i), "charan@123");
    await user.click(screen.getByRole("button", { name: /Continue & Send OTP/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/6-Digit Verification OTP/i)).toBeInTheDocument();
      expect(screen.queryByText(/Local Dev Mode/i)).not.toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/6-Digit Verification OTP/i), "654321");
    await user.click(screen.getByRole("button", { name: /Verify & Enter CRM/i }));

    await waitFor(() => {
      expect(onLoginSuccess).toHaveBeenCalled();
      expect(screen.getByText("CRM Portal Loaded")).toBeInTheDocument();
    });
  });

  it("renders CRM dashboard with shortlisted candidates and opens CandidateDrawer", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url.startsWith("/api/crm/stats")) {
        return {
          ok: true,
          json: async () => ({
            totalAnalyzed: 5,
            totalShortlisted: 2,
            shortlistRate: 40,
            avgScore: 76,
          }),
        };
      }
      if (url.startsWith("/api/crm/candidates?")) {
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                id: 1,
                full_name: "Priya Nair",
                email: "priya@example.com",
                job_title_applied: "Full Stack Engineer",
                ats_score: 88,
                pipeline_stage: "shortlisted",
              },
            ],
          }),
        };
      }
      if (url === "/api/crm/candidates/1") {
        return {
          ok: true,
          json: async () => ({
            candidate: {
              id: 1,
              full_name: "Priya Nair",
              email: "priya@example.com",
              phone: "+91 99887 66554",
              address: "Bengaluru",
              job_title_applied: "Full Stack Engineer",
              ats_score: 88,
              pipeline_stage: "shortlisted",
              admin_notes: "",
            },
            activities: [],
          }),
        };
      }
      if (url === "/api/crm/roles") {
        return { ok: true, json: async () => ({ roles: [] }) };
      }
      if (url === "/api/crm/stages") {
        return { ok: true, json: async () => ({ stages: [{ slug: "shortlisted", label: "Shortlisted" }] }) };
      }
      if (url === "/api/crm/templates") {
        return { ok: true, json: async () => ({ templates: [{ slug: "invite", name: "Interview Invite", subject: "Hi {{name}}", body: "Body" }] }) };
      }
      if (url === "/api/crm/filters") {
        return { ok: true, json: async () => ({ filters: [] }) };
      }
      if (url === "/api/crm/tasks") {
        return { ok: true, json: async () => ({ tasks: [] }) };
      }
      if (url === "/api/crm/users") {
        return { ok: true, json: async () => ({ users: [] }) };
      }
      if (url === "/api/crm/audit-logs") {
        return { ok: true, json: async () => ({ logs: [] }) };
      }
      if (url === "/api/crm/settings") {
        return {
          ok: true,
          json: async () => ({ shortlist_threshold: 70, preferred_llm: "gemini", retention_days: 90 }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <CrmDashboardPage
          admin={{ id: 1, email: "charanvarigonda@gmail.com" }}
          authChecked={true}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Priya Nair")).toBeInTheDocument();
      expect(screen.getByText("88/100")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Review" }));

    await waitFor(() => {
      expect(screen.getByText(/Email Candidate \(SMTP Templates\)/i)).toBeInTheDocument();
    });
  });
});
