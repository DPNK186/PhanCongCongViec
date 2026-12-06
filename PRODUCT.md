# PRODUCT.md — Lịch Gác (ĐPNE03)

## Overview
- **Product Name:** Lịch Gác — Điều Phối Ca Trực Thông Minh (`ĐPNE03`)
- **Surface Mode:** Operate (operational scheduling, fairness auditing, and shift coordination tool)
- **Architecture:** 100% client-side Single-Page Application (SPA) + offline-first Progressive Web App (PWA). Runs directly via `file://`, local HTTP, or static GitHub Pages under `/PhanCongCongViec/`. No backend server, no bundler, no external CDN dependencies.

## Target Users & Real Usage Context
- **Primary Users:** Unit duty commanders / shift coordinators and personnel reviewing their monthly schedule.
- **Devices & Lighting:** Used both on office desktops (`1024px–1440px+`) and mobile phones (`375px–430px` portrait/landscape) during day and night duty hours (Light and Dark modes).
- **Primary Tasks:**
  1. Generate fair 24/7 monthly guard schedules (up to 11 shifts/day) balancing total shifts, total hours, night shifts, per-slot distribution, and cross-month weekends (Sat/Sun).
  2. Handle urgent absences, lock fixed cells, execute 2-click peer-to-peer shift swaps, and rebalance remaining days (`D+1` to end of month).
  3. Audit per-slot fairness (current month or multi-month cumulative) and converted targets excluding leave/duty/out-of-window days.
  4. Manage open personnel roster, absences/duty periods, custom shift schedules, and offline JSON/CSV backup & A4 printing.

## Hard Constraints
- Zero external runtime dependencies (no Google Fonts CDN, no icon CDN, no ES modules in `<script>`).
- Full `file://`, GitHub Pages `./` relative-path, and Node.js (`tests/verify.js`) UMD compatibility.
- Preserves existing scheduling math, constraint validation, and storage formats (`LocalStorage` + `IndexedDB`).
