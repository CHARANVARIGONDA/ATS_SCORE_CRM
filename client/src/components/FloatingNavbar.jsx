import React, { useState } from "react";
import { NavLink, Link } from "react-router-dom";
import {
  Sparkles,
  ShieldCheck,
  LayoutDashboard,
  LogOut,
  FileSearch,
  Scale,
  Menu,
  X,
} from "lucide-react";

export function FloatingNavbar({ admin, onLogout }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-2 rounded-full px-4 py-2 text-base font-semibold transition-colors ${
      isActive
        ? "bg-primary text-primary-foreground shadow-sm"
        : "text-muted-foreground hover:bg-secondary hover:text-foreground"
    }`;

  return (
    <header className="sticky top-3 z-50 flex w-full flex-col items-center">
      <nav
        aria-label="Primary Navigation"
        className="flex min-h-[68px] w-[calc(100%-32px)] max-w-[1180px] items-center justify-between gap-3 rounded-[20px] border border-border/80 bg-[var(--glass)] px-5 py-3 shadow-float backdrop-blur-xl transition-all sm:w-[calc(100%-80px)] sm:px-7"
      >
        <div className="flex items-center justify-start sm:flex-1">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight text-foreground">
              Yulabs <span className="text-primary">ATS</span>
            </span>
          </Link>
        </div>

        {/* Desktop Links */}
        <div className="hidden items-center justify-center gap-1.5 sm:flex">
          <NavLink to="/" end className={navLinkClass}>
            <FileSearch className="h-4 w-4" />
            <span>Analyzer</span>
          </NavLink>
          <NavLink to="/how-we-score" className={navLinkClass}>
            <Scale className="h-4 w-4" />
            <span>How We Score</span>
          </NavLink>
          <NavLink to="/crm" className={navLinkClass}>
            <LayoutDashboard className="h-4 w-4" />
            <span>CRM Portal</span>
          </NavLink>
        </div>

        <div className="flex items-center justify-end gap-2 sm:flex-1">
          {admin ? (
            <button
              type="button"
              onClick={onLogout}
              className="hidden items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition hover:bg-secondary sm:flex"
              title={`Signed in as ${admin.email}`}
            >
              <LogOut className="h-4 w-4 text-muted-foreground" />
              <span>Sign Out</span>
            </button>
          ) : (
            <Link
              to="/admin/login"
              className="hidden items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-accent hover:text-accent-foreground sm:flex"
            >
              <ShieldCheck className="h-4 w-4 text-primary" />
              <span>Admin</span>
            </Link>
          )}

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-foreground sm:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </nav>

      {/* Mobile Dropdown Menu */}
      {mobileOpen && (
        <div className="mt-2 flex w-[calc(100%-32px)] flex-col gap-1.5 rounded-[20px] border border-border bg-card p-3 shadow-float sm:hidden">
          <NavLink to="/" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
            <FileSearch className="h-4 w-4" />
            <span>Analyzer</span>
          </NavLink>
          <NavLink
            to="/how-we-score"
            className={navLinkClass}
            onClick={() => setMobileOpen(false)}
          >
            <Scale className="h-4 w-4" />
            <span>How We Score</span>
          </NavLink>
          <NavLink to="/crm" className={navLinkClass} onClick={() => setMobileOpen(false)}>
            <LayoutDashboard className="h-4 w-4" />
            <span>CRM Portal</span>
          </NavLink>
          {admin ? (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onLogout();
              }}
              className="flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-2 text-sm font-medium text-foreground"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          ) : (
            <Link
              to="/admin/login"
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-2 text-sm font-semibold text-foreground"
            >
              <ShieldCheck className="h-4 w-4 text-primary" />
              <span>Admin Login</span>
            </Link>
          )}
        </div>
      )}
    </header>
  );
}
