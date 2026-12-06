# DESIGN.md - Lịch Gác (ĐPNE03) design system

## 1. Visual direction and mode
- **Mode:** Operate. Prioritizes clarity, data density, restraint, and standard controls over decoration.
- **Style:** Swiss utility grid (`density: 8/10`, `motion: 3/10`), aligned with the **Khiên Trực** app mark.

## 2. Color tokens (WCAG AA >= 4.5:1)
### Light mode (`:root`)
- **Backgrounds and cards:** `--bg: #f3f6fb`, `--surface: #ffffff`, `--surface-alt: #f8fafc`, `--surface-hover: #eef2ff`
- **Text:** `--text: #0f172a`, `--text-muted: #475569`, `--text-soft: #526075`
- **Borders:** `--border: #dce3ee`, `--border-strong: #cbd5e1`
- **Brand and semantic:**
  - Primary: `--primary: #1d4ed8`, `--primary-hover: #1e40af`, `--primary-soft: #dbeafe`
  - Accent: `--accent: #0f766e`, `--accent-hover: #115e59`, `--accent-soft: #ccfbf1`
  - Danger: `--danger: #b91c1c`, `--danger-soft: #fee2e2`
  - Warning: `--warning: #b45309`, `--warning-soft: #fef3c7`
  - Success: `--success: #15803d`, `--success-soft: #dcfce7`
  - Focus ring: `--focus-ring: #2563eb`
- **Today row (100% opaque solid for sticky cells):** `--today-bg: #eff6ff`, `--today-sticky-bg: #dbeafe`, `--today-border: #1d4ed8`
- **Shift matrix categories (100% opaque solid headers):**
  - Day: `--day-head-bg: #dbeafe`, `--day-bg: #eff6ff`, `--day-text: #1e3a8a`, `--day-border: #93c5fd`
  - Evening: `--evening-head-bg: #fef3c7`, `--evening-bg: #fffbeb`, `--evening-text: #92400e`, `--evening-border: #fcd34d`
  - Night: `--night-head-bg: #e0e7ff`, `--night-bg: #eef2ff`, `--night-text: #312e81`, `--night-border: #a5b4fc`

### Dark mode (`[data-theme="dark"]`)
- **Backgrounds and cards:** `--bg: #0b1120`, `--surface: #111827`, `--surface-alt: #1e293b`, `--surface-hover: #1e293b`
- **Text:** `--text: #f1f5f9`, `--text-muted: #cbd5e1`, `--text-soft: #94a3b8`
- **Borders:** `--border: #283548`, `--border-strong: #3b4b63`
- **Brand and semantic:** `--primary: #3b82f6`, `--accent: #14b8a6`, `--focus-ring: #60a5fa`, `--today-bg: #172554`, `--today-sticky-bg: #1e3a8a`, `--today-border: #60a5fa`
- **Opaque dark headers:** `--day-head-bg: #172554`, `--evening-head-bg: #451a03`, `--night-head-bg: #1e1b4b`

## 3. Typography and numerals
- **Font family:** System UI sans (`system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`) for offline loading and crisp Vietnamese diacritics.
- **Scale:** Fixed `px` Operate scale (`14px` body base, `18px` topbar title on desktop and `16.5px` on mobile, `16px` card title, `12.5px` table cells, `11px` minimum functional label floor).
- **Tabular numerals:** `font-variant-numeric: tabular-nums` enforced on KPI values, dates, shift times, hour pills, priority scores, and numeric table cells.

## 4. Elevation, borders, and icons
- **Single elevation rule:** Flat panels, cards, and tables use `1px solid var(--border)` without card drop shadows. `--shadow-md` applies only to floating layers (`modal-dialog`, `toast`, `pwa-update-banner`, and the fixed mobile `tabs-bar`).
- **No one-sided borders on rounded boxes:** Toasts and active tabs use uniform borders, subtle background tints, and leading SVG icons instead of thick single-side accent stripes.
- **Icon system:** Inline geometric outline SVGs in `js/icons.js` (`viewBox="0 0 24 24"`, `stroke-width="1.75"`, `aria-hidden="true"` when paired with visible labels). Never use emojis as UI icons.

## 5. Sticky table z-index and accessibility contract
- `thead th.sticky-col` (`z-index: 30`) > `thead th` (`z-index: 20`) > `tfoot td.sticky-col` (`z-index: 15`) > `tbody td.sticky-col` (`z-index: 10`) > `.shift-cell` (`z-index: 1`).
- Every sticky cell and header must use a 100% opaque solid background.
- Visible `:focus-visible` ring on every control and interactive table cell, `scroll-padding` offsets for sticky/fixed navbars, `Tab` focus trapping inside modals with focus restoration on close, and `@media (prefers-reduced-motion: reduce)` removing motion while keeping clear state transitions.
