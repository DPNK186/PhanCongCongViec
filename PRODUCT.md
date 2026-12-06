# PRODUCT.md - Lịch Gác (ĐPNE03)

## Overview
- **Product name:** Lịch Gác (ĐPNE03), a guard-duty scheduling and shift coordination web app.
- **Interface mode:** Operate. Designed for fast task completion, dense schedule tables, and predictable controls.
- **Architecture:** Client-side Single-Page Application (SPA) and offline-first PWA. Runs directly over `file://`, local HTTP, or static GitHub Pages under `/PhanCongCongViec/`. Has no backend server, no bundler, and no external CDN dependencies.

## Users and usage context
- **Primary users:** Unit duty commanders, shift coordinators, and personnel checking monthly assignments.
- **Devices and lighting:** Used on office desktops (`1024px` to `1440px+`) and mobile phones (`375px` to `430px` portrait or landscape) in both Light and Dark themes.
- **Core tasks:**
  1. Generate and rebalance monthly 24/7 guard schedules (up to 11 shifts per day) across total shifts, total hours, night shifts, per-slot counts, and cross-month weekends (Saturday and Sunday).
  2. Handle urgent absences, lock fixed cells, run 2-click shift swaps, and rebalance remaining days (`D+1` to month end).
  3. Audit per-slot fairness (current month or multi-month cumulative) and converted quotas excluding leave, duty, and out-of-window days.
  4. Manage open personnel rosters, leave/duty records, custom shift times, offline JSON/CSV backup, and A4 printing.

## Hard constraints
- Zero external runtime dependencies (no Google Fonts CDN, no icon CDN, no ES modules in `<script>`).
- Full `file://`, GitHub Pages `./` relative-path, and Node.js (`tests/verify.js`) UMD compatibility.
- Preserves existing scheduling math, constraint validation, and storage formats (`LocalStorage` and `IndexedDB`).
