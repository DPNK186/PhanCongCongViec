# GEMINI.md — Hướng dẫn Dự án cho AI Agent

## 1. Tổng quan Dự án
- **Tên ứng dụng:** Lịch Gác — Điều Phối Ca Trực Thông Minh
- **Tác giả:** `ĐPNE03`
- **Phiên bản hiện tại:** `v2.1.0`
- **Kiến trúc:** Single-Page Application (SPA) thuần client-side, **100% offline-first**, triển khai tĩnh trên **GitHub Pages** và hỗ trợ **PWA** (`manifest.json` + `sw.js`). Không có backend server hay build bundler.
- **Lưu trữ dữ liệu:** Lưu đồng bộ tại `LocalStorage` (`guard_scheduler_state_v2`) và sao lưu tự động tại `IndexedDB` (`GuardSchedulerDB`).

---

## 2. Quy tắc Kiến trúc Bắt buộc (Không được phá vỡ)

1. **Tương thích kép `file://` + GitHub Pages + Node.js:**
   - Mọi tệp trong `js/` phải giữ mẫu **UMD / Namespace** (`window.GuardApp.<Module>` trên trình duyệt và `module.exports` trên Node.js).
   - **Không** đổi `<script>` trong `index.html` sang `type="module"` (tránh lỗi CORS khi mở trực tiếp file HTML trên máy chỉ huy).
2. **Đường dẫn tương đối cho GitHub Pages & PWA:**
   - Trong `index.html`, `manifest.json`, `sw.js`, `js/pwa.js`, `js/ui.js`, luôn dùng đường dẫn tương đối `./...` để chạy đúng dưới subpath `/PhanCongCongViec/`.
3. **Đồng bộ cấu hình ca tùy chỉnh (`customSlots`):**
   - Người dùng có thể thay đổi giờ bắt đầu/kết thúc/phân loại/cờ miễn Khu GĐ của 11 ca trong `state.settings.customSlots`.
   - Mọi logic lập lịch, kiểm tra ràng buộc, gợi ý, hiển thị UI và xuất CSV **phải** đọc qua `Scheduler.getAllSlots(state)` hoặc `Scheduler.getSlotById(slotId, state)` — **không** đọc cứng `Constants.TIME_SLOTS` trừ khi dùng làm giá trị mặc định.
4. **Sticky Table Headers trên Mobile (Anti-Overlap):**
   - Trong `css/styles.css`, mọi `thead th` (đặc biệt `.col-header-day`, `.col-header-evening`, `.col-header-night`) và `.sticky-col` **bắt buộc** dùng màu nền đặc 100% (`opaque solid`), không dùng `rgba(...)` bán trong suốt, và giữ phân tầng `z-index`: `thead th.sticky-col (30)` > `thead th (20)` > `tfoot td.sticky-col (15)` > `tbody td.sticky-col (10)` > `.shift-cell (1)`.
5. **Xử lý ngày tháng cục bộ:**
   - Dùng `State.formatDateISO`, `State.parseDateISO`, `State.getDaysInMonth` — không dùng `Date.toISOString().slice(0,10)` để tránh lệch múi giờ UTC+7.

---

## 3. Bản đồ Thư mục & Vai trò Tệp tin

| Đường dẫn | Vai trò |
| :--- | :--- |
| `index.html` | Khung HTML SPA, meta PWA, 5 tab điều hướng (`Lịch gác`, `Tổng hợp`, `Công việc`, `Quản lý`, `Thông tin`) |
| `css/styles.css` | CSS Variables (Sáng/Tối), sticky matrix solid, nav cố định Top (Desktop/Landscape) & Bottom (Mobile/Portrait) |
| `manifest.json` | Khai báo PWA (`Lịch Gác`, icons `192`/`512`/`svg`, `display: standalone`) |
| `sw.js` | Service Worker precache & Network-First fallback cache; kích hoạt `SKIP_WAITING` khi update |
| `assets/` | Bộ icon đồng bộ `Lịch Gác` / `ĐPNE03`: `icon.svg`, `favicon-32.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` |
| `js/constants.js` | `APP_VERSION`, `APP_AUTHOR`, `TIME_SLOTS` mặc định, nhóm Khu GĐ, danh sách 13 quân nhân mặc định |
| `js/icons.js` | Bộ biểu tượng SVG nội tuyến (UMD, 100% offline, thay thế emoji/Unicode trong UI) |
| `js/state.js` | Trạng thái ứng dụng, `normalizeCustomSlots`, `updateCustomSlot`, tính `ActiveDays`, Undo/Redo, `LocalStorage`/`IndexedDB` |
| `js/personnel.js` | Quản lý vòng đời quân nhân (`active`/`inactive`/`deleted`), Unique ID bất biến, phát hiện trùng tên, Batch Edit & Hard Delete |
| `js/scheduler.js` | Ràng buộc cứng/mềm, định mức quy đổi, bộ tối ưu 2 giai đoạn (Greedy + Local Search), thống kê theo khung giờ |
| `js/advisory.js` | Kiểm tra đổi ca 2 chiều & xếp hạng ứng viên thay ca đột xuất kèm giải thích tiếng Việt |
| `js/tasks.js` | Quản lý đầu mục công việc (phát hiện trùng/tương tự), gợi ý người đảm nhiệm theo lịch gác/nghỉ phép, tổng hợp ngày/tuần/tháng |
| `js/export.js` | Sao lưu/khôi phục JSON, xuất/nhập CSV (UTF-8 BOM) tổng hợp và độc lập theo từng menu |
| `js/crypto.js` | Lớp mã hóa đầu-cuối Web Crypto (`PBKDF2-SHA256` 600.000 vòng + Domain Separation + `AES-256-GCM`, định dạng `LG-ENC-V2`, tương thích ngược `LG-ENC-V1`) |
| `js/tokenStore.js` | Lưu trữ Token bảo mật (IETF Patterns C & D): Access Token chỉ giữ trong RAM, Refresh Token mã hóa `AES-256-GCM` (`extractable: false`) tại `GuardSchedulerAuthVault` |
| `js/sync.js` | Đồng bộ Google Drive (`appDataFolder`), gia hạn token qua Cloudflare Worker, Auto-Sync nền 1 giờ & xử lý xung đột |
| `js/ui.js` | Kết xuất toàn bộ bảng, modal chi tiết/đổi ca/cân bằng/sửa quân nhân, cấu hình ca và tab Thông tin |
| `js/pwa.js` | Đăng ký SW, banner tự reload sau 3 giây khi có bản mới, banner lưu trang iOS / cài app Android |
| `js/app.js` | Điều phối sự kiện, phím tắt và vòng đời ứng dụng |
| `tests/verify.js` | Bộ kiểm thử tự động Node.js |
| `docs/` | Tài liệu kiến trúc ([ARCHITECTURE.md](docs/ARCHITECTURE.md)) và hướng dẫn sử dụng ([USER_GUIDE.md](docs/USER_GUIDE.md)) |

---

## 4. Lệnh Kiểm thử & Quy ước Nâng Phiên bản

1. **Kiểm tra bắt buộc sau mọi chỉnh sửa mã nguồn:**
   ```powershell
   $files = @('sw.js','js/constants.js','js/icons.js','js/state.js','js/personnel.js','js/scheduler.js','js/advisory.js','js/tasks.js','js/export.js','js/crypto.js','js/tokenStore.js','js/sync.js','js/ui.js','js/pwa.js','js/app.js','tests/verify.js'); foreach ($f in $files) { node --check $f; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }; node tests/verify.js
   ```
   Tất cả tệp phải qua `node --check` và `node tests/verify.js` đạt **100% PASS**.

2. **Khi phát hành phiên bản mới:**
   - Cập nhật đồng bộ `APP_VERSION` & `APP_RELEASE_DATE` trong `js/constants.js`.
   - Tăng chuỗi `CACHE_NAME` trong `sw.js` (VD: `lich-gac-dpne03-v1.4.0`) và cập nhật `PRECACHE_URLS` nếu thêm tệp mới.
   - Cập nhật số phiên bản hiển thị trong `index.html`, `README.md` và ghi nhật ký vào `CHANGELOG.md`.
