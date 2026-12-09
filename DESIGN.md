# Yulabs ATS Design System (`DESIGN.md`)

Extracted from the Yulabs reference palette (`github-issues/src/styles.css`) and modernized for Phase 3.

## 1. Color Palette (OKLCH)
- **Background:** `oklch(0.965 0.012 85)` (warm cream/stone)
- **Card / Surface:** `oklch(0.988 0.008 85)`
- **Foreground (Text):** `oklch(0.24 0.03 200)` (deep teal-slate, WCAG AA+ contrast)
- **Muted Foreground:** `oklch(0.45 0.025 200)`
- **Primary (Teal):** `oklch(0.5 0.09 190)`
- **Primary Glow:** `oklch(0.62 0.09 175)`
- **Accent:** `oklch(0.92 0.035 180)` / **Accent Foreground:** `oklch(0.38 0.08 190)`
- **Success:** `oklch(0.58 0.11 155)` / Soft: `oklch(0.93 0.04 155)`
- **Warning:** `oklch(0.68 0.13 70)` / Soft: `oklch(0.94 0.05 80)`
- **Destructive:** `oklch(0.58 0.16 30)` / Soft: `oklch(0.93 0.035 30)`
- **Border / Input:** `oklch(0.89 0.018 85)`
- **Glass Surface:** `oklch(0.975 0.01 85 / 80%)` + `backdrop-filter: blur(18px)`

## 2. Typography & Spacing Grid
- **Sans Font:** `"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif`
- **Mono Font:** `"JetBrains Mono", ui-monospace, monospace`
- **Type Scale:** Body `>= 16px` (`1rem`), labels `>= 14px` (`0.875rem`), minimum size `13px` (nothing below `13px`).
- **Spacing Grid:** `8px` base unit (`8px`, `16px`, `24px`, `32px`, `48px`, `64px`).

## 3. Layout & Navbar Geometry
- **Floating Navbar:** Centered, sticky at `top: 12px`, `width: calc(100% - 80px)`, `max-width: 1080px`, `height: ~56px`, `border-radius: 20px`, frosted glass blur. On mobile (`< 640px`), `width: calc(100% - 32px)` (`16px` side margins) and collapses links into a mobile menu.
- **Page Container:** `max-width: 1280px`, centered, `px-4 sm:px-6`.
- **Motion:** Subtle transitions (`150ms–300ms ease-out`), disabled when `prefers-reduced-motion: reduce` is active.
