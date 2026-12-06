# DESIGN.md — Lịch Gác (ĐPNE03) Design System

## 1. Visual Direction & Mode
- **Mode:** Operate — precision, high scannability, restraint, and predictable controls over decorative expression.
- **Style:** Minimalism & Swiss Utility Grid (`density: 8/10`, `motion: 3/10`), anchored to the **Khiên Trực** brand mark.

## 2. Color Tokens (WCAG AA ≥ 4.5:1)
### Light Mode (`:root`)
- **Canvas & Surfaces:** `--bg: #f3f6fb`, `--surface: #ffffff`, `--surface-alt: #f8fafc`, `--surface-hover: #eef2ff`
- **Text:** `--text: #0f172a`, `--text-muted: #475569`, `--text-soft: #526075` (≥ 4.5:1 on light surfaces)
- **Borders:** `--border: #dce3ee`, `--border-strong: #cbd5e1`
- **Brand & Semantic:**
  - Primary: `--primary: #1d4ed8`, `--primary-hover: #1e40af`, `--primary-soft: #dbeafe`
  - Accent: `--accent: #0f766e`, `--accent-hover: #115e59`, `--accent-soft: #ccfbf1`
  - Danger: `--danger: #dc2626`, `--danger-soft: #fee2e2`
  - Warning: `--warning: #b45309`, `--warning-soft: #fef3c7`
  - Success: `--success: #15803d`, `--success-soft: #dcfce7`
  - Focus Ring: `--focus-ring: #2563eb`
- **Today Row (Opaque Solid):** `--today-bg: #eff6ff`, `--today-sticky-bg: #dbeafe`, `--today-border: #1d4ed8`
- **Shift Matrix Categories (Opaque Solid Headers Required):**
  - Day: `--day-head-bg: #dbeafe`, `--day-bg: #eff6ff`, `--day-text: #1e3a8a`, `--day-border: #93c5fd`
  - Evening: `--evening-head-bg: #fef3c7`, `--evening-bg: #fffbeb`, `--evening-text: #92400e`, `--evening-border: #fcd34d`
  - Night: `--night-head-bg: #e0e7ff`, `--night-bg: #eef2ff`, `--night-text: #312e81`, `--night-border: #a5b4fc`

### Dark Mode (`[data-theme="dark"]`)
- **Canvas & Surfaces:** `--bg: #0b1120`, `--surface: #111827`, `--surface-alt: #1e293b`, `--surface-hover: #1e293b`
- **Text:** `--text: #f1f5f9`, `--text-muted: #cbd5e1`, `--text-soft: #94a3b8`
- **Borders:** `--border: #283548`, `--border-strong: #3b4b63`
- **Brand & Semantic:** `--primary: #3b82f6`, `--accent: #14b8a6`, `--focus-ring: #60a5fa`, `--today-bg: #172554`, `--today-sticky-bg: #1e3a8a`, `--today-border: #60a5fa`
- **Opaque Dark Headers:** `--day-head-bg: #172554`, `--evening-head-bg: #451a03`, `--night-head-bg: #1e1b4b`

## 3. Typography & Numerals
- **Font Family:** System UI sans (`system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`) for zero-latency offline loading and crisp Vietnamese diacritics.
- **Scale:** Fixed `rem`/`px` Operate hierarchy (`14px` body base, `16px` topbar title, `15.5px` card title, `12.5px` table cells, minimum `11px` compact labels).
- **Tabular Numerals:** `font-variant-numeric: tabular-nums` enforced on KPI values, calendar dates, shift time headers, hours pills, priority scores, and numeric table cells.

## 4. Elevation, Borders & Iconography
- **Single Elevation Rule:** Flat panels/cards/tables use crisp `1px solid var(--border)` without soft card shadows. `--shadow-md` is reserved strictly for floating layers (`modal-dialog`, `toast`, `pwa-update-banner`, fixed mobile `tabs-bar`).
- **No One-Sided Borders on Rounded Boxes:** Notifications/toasts and today highlights use full borders, subtle tints, and leading SVG icons/badges rather than thick left-only border bars on rounded corners.
- **Icon System:** Inline geometric outline SVGs in `js/icons.js` (`viewBox="0 0 24 24"`, `stroke-width="1.75"`, `aria-hidden="true"` when paired with text). No Unicode emojis as UI icons.

## 5. Sticky Table Z-Index & Accessibility Contract
- `thead th.sticky-col` (`z-index: 30`) > `thead th` (`z-index: 20`) > `tfoot td.sticky-col` (`z-index: 15`) > `tbody td.sticky-col` (`z-index: 10`) > `.shift-cell` (`z-index: 1`).
- Every sticky cell and header MUST remain 100% opaque solid.
- Visible `:focus-visible` ring on every control and interactive table cell; `scroll-padding` offsets sticky/bottom navbars; modal dialog traps `Tab` focus and restores focus on close; `@media (prefers-reduced-motion: reduce)` disables transitions/animations.
