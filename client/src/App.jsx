import React, { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { FloatingNavbar } from "./components/FloatingNavbar";
import { AnalyzerPage } from "./pages/AnalyzerPage";
import { HowWeScorePage } from "./pages/HowWeScorePage";
import { AdminLoginPage } from "./pages/AdminLoginPage";
import { CrmDashboardPage } from "./pages/CrmDashboardPage";
import { apiRequest } from "./lib/api";

export function AppRoutes() {
  const [admin, setAdmin] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    apiRequest("/auth/me")
      .then((data) => setAdmin(data.admin))
      .catch(() => setAdmin(null))
      .finally(() => setAuthChecked(true));
  }, []);

  async function handleLogout() {
    await apiRequest("/auth/logout", { method: "POST" }).catch(() => {});
    setAdmin(null);
  }

  return (
    <div className="min-h-screen">
      <FloatingNavbar admin={admin} onLogout={handleLogout} />
      <Routes>
        <Route path="/" element={<AnalyzerPage />} />
        <Route path="/how-we-score" element={<HowWeScorePage />} />
        <Route path="/admin/login" element={<AdminLoginPage onLoginSuccess={setAdmin} />} />
        <Route
          path="/crm"
          element={<CrmDashboardPage admin={admin} authChecked={authChecked} />}
        />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
