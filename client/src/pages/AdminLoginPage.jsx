import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, Mail, KeyRound, ArrowRight, AlertCircle, ShieldCheck } from "lucide-react";
import { apiRequest } from "../lib/api";

export function AdminLoginPage({ onLoginSuccess }) {
  const navigate = useNavigate();
  const [step, setStep] = useState("credentials"); // 'credentials' | 'otp'
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleCredentialsSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setCooldown(60);
      setStep("otp");
    } catch (err) {
      setError(err.message || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const data = await apiRequest("/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email, otp }),
      });
      if (onLoginSuccess) onLoginSuccess(data.admin);
      navigate("/crm");
    } catch (err) {
      setError(err.message || "Invalid or expired OTP.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
      <div className="rounded-3xl border border-border bg-card p-8 shadow-float">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-primary">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">CRM Admin Login</h1>
            <p className="text-sm text-muted-foreground">
              {step === "credentials"
                ? "Step 1: Verify email & password"
                : "Step 2: Enter the 6-digit OTP sent to your email"}
            </p>
          </div>
        </div>

        {step === "credentials" ? (
          <form onSubmit={handleCredentialsSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-email" className="mb-1.5 block text-sm font-semibold">
                Admin Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="charanvarigonda@gmail.com"
                  className="w-full rounded-xl border border-border bg-background py-2.5 pl-10 pr-3.5 text-base outline-none focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label htmlFor="admin-password" className="mb-1.5 block text-sm font-semibold">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                <input
                  id="admin-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-border bg-background py-2.5 pl-10 pr-3.5 text-base outline-none focus:border-primary"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--destructive)]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 text-base font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-60"
            >
              <span>{loading ? "Sending OTP..." : "Continue & Send OTP"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleOtpSubmit} className="mt-6 space-y-4">
            <div className="rounded-xl border border-border bg-background p-3.5 text-sm text-muted-foreground">
              We sent a 6-digit verification code to <strong className="text-foreground">{email}</strong>.
              It expires in 5 minutes.
            </div>

            <div>
              <label htmlFor="admin-otp" className="mb-1.5 block text-sm font-semibold">
                6-Digit Verification OTP
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                <input
                  id="admin-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="123456"
                  className="w-full rounded-xl border border-border bg-background py-2.5 pl-10 pr-3.5 font-mono text-base tracking-widest outline-none focus:border-primary"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--destructive)]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setStep("credentials");
                  setError("");
                }}
                className="rounded-full border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-secondary"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-base font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-60"
              >
                <span>{loading ? "Verifying..." : "Verify & Enter CRM"}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={cooldown > 0 || loading}
              onClick={handleCredentialsSubmit}
              className="w-full text-center text-sm font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
            >
              {cooldown > 0 ? `Resend OTP in ${cooldown}s` : "Resend OTP"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
