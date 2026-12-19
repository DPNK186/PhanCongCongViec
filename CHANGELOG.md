# Changelog

## [2.2.0] - 2026-12-19

### Tối ưu Lighthouse Performance, CLS, Lazy Tab Rendering, SEO `100`, WCAG AA Dark Mode & PWA
- **Khắc phục tự reload lần đầu & tối ưu PWA/SW (`js/pwa.js`, `sw.js`, `manifest.json`):**
  - Lưu `hadController` trước khi đăng ký Service Worker để chỉ reload trong `controllerchange` khi nâng cấp từ bản SW cũ (xóa hoàn toàn ~`3.27s` redirect/reload khi truy cập lần đầu trên Mobile).
  - Trì hoãn đăng ký SW đến sau `window.load`/idle, bỏ `{ cache: 'reload' }` khi precache, xử lý lỗi độc lập từng URL, giữ **Network-First** cho HTML navigate và chuyển tài nguyên tĩnh sang **Stale-While-Revalidate**.
  - Tách riêng các entry icon `"purpose": "any"` và `"purpose": "maskable"` cho `192×192` và `512×512` trong `manifest.json`; dùng `./assets/icon.svg` kèm `width`/`height`/`decoding="async"` cho banner cài đặt.
- **Khử CLS & tối ưu tải trang (`index.html`, `css/styles.css`):**
  - Thêm 4 thẻ KPI giữ chỗ chống dịch chuyển bố cục, khóa `min-height` `.kpi-strip` & `min-width` `#select-month`/`#select-year`, chuyển `.pwa-install-banner` sang nổi cố định phía dưới (giảm CLS từ `0.333` xuống `0.05` trên Mobile / `0.245` xuống `0.05` trên Desktop).
  - Thêm `defer` cho cả 14 `<script>`, thêm `<meta name="mobile-web-app-capable" content="yes">`, đổi brand logo sang `./assets/icon.svg` (`38×38`), thêm `.delta-zero` và xóa 8 class CSS không còn dùng.
- **Lazy Tab Rendering & trì hoãn Sync nền (`js/ui.js`, `js/app.js`, `js/sync.js`):**
  - Chỉ kết xuất DOM của tab đang mở (`renderTab` + `renderTabIfDirty` + `dirtyTabs`), bỏ 2 lần gọi thừa `renderAddMemberSlotsPicker`, gắn `loading="lazy"`/`width`/`height` cho ảnh Tab 5 và đảm bảo luôn hydrate tab `schedule` trước khi in (`about-print` + `beforeprint`) — giảm DOM khởi tạo từ `4,912` xuống `2,449` (-50%) và số requests từ `50` xuống `25` (-50%).
  - Đơn giản hóa `scheduleScrollToToday`, trì hoãn `bootstrapOnlineServices` sau `window.load` và chỉ chạy khi `Sync.isConnected()`, đồng thời bỏ ping `/health` nền tự động trên `localhost`/`127.0.0.1` (sạch `0` lỗi console CORS).
- **SEO `100` & Accessibility WCAG 2.2 AA / tương phản Dark Mode (`index.html`, `js/ui.js`, `css/styles.css`):**
  - Sửa `link-text` mô tả GitHub (SEO đạt `100`), hoàn thiện ARIA Tabs (`id`, `aria-controls`, `role="tabpanel"`, `aria-labelledby`), thêm `scope="col"` cho các bảng chính, chuẩn hóa heading `h2`/`h3` trong modal/settings, đồng bộ `aria-label` các ô ca trực và nâng tương phản Dark Mode đạt chuẩn WCAG AA `≥ 4.5:1`.
- **PWA (`sw.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v2.2.0`.

## [2.1.1] - 2026-12-17

### Tối ưu giao diện Mobile Menu 3 "Công việc", sửa lỗi checkbox Modal & ẩn Tạo lịch/Cân đối ngoài Menu 1
- **Chỉ hiện `Tạo lịch` và `Cân đối` ở Menu `1. Lịch gác` (`js/app.js`, `css/styles.css`):** Tự động ẩn `#btn-generate` và `#btn-rebalance` khi chuyển sang các Menu 2–5, đồng thời thu gọn thanh điều khiển tháng/năm và Hoàn tác/Làm lại về **1 dòng** trên Mobile (`.compact-topbar-controls`).
- **Sửa lỗi checkbox đẩy bẹp tên quân nhân trong Modal *Giao công việc mới* (`css/styles.css`):** Giới hạn `.form-field input:not([type="checkbox"]):not([type="radio"])`, cố định kích thước checkbox `18×18px` (`flex: 0 0 18px`) và giữ màu chữ `--text` để hiển thị đầy đủ tên quân nhân cạnh badge đối tượng.
- **Thu gọn nút & tối ưu Modal trên Mobile (`js/ui.js`, `css/styles.css`):** Gom 3 nút `+ Giao việc`, `Đầu mục (N)` và `Xuất CSV` lên 1 hàng gọn (`btn-xs`, `min-height: 32px` ghi đè `@media (pointer: coarse)` trong `#panel-tasks`); tối ưu tiêu đề đóng/mở mục *Đang bận* & *Sĩ quan* kèm mũi tên `chevronDown` xoay mượt và bỏ cuộn lồng nhau trong Modal trên màn hình nhỏ.
- **PWA (`sw.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v2.1.1`.

## [2.1.0] - 2026-12-17

### Bổ sung Menu 3 "Công việc" (Phân công, Gợi ý thông minh, Tổng hợp Tuần/Tháng) & Thanh điều hướng Mobile 5 tab gọn
- **Menu thứ 3 `3. Công việc` (`js/tasks.js`, `js/state.js`, `js/personnel.js`, `js/export.js`, `js/ui.js`, `js/app.js`, `index.html`, `css/styles.css`):**
  - **Quản lý đầu mục công việc tự thêm (`taskCatalog`) & Phát hiện trùng/tương tự:** Hỗ trợ thêm mới ngay khi giao việc hoặc qua hộp thoại **Đầu mục**; tự động chuẩn hóa tiếng Việt (bỏ dấu, kiểm tra chuỗi con, độ trùng từ khóa Jaccard và Levenshtein) để gợi ý đầu mục có sẵn khi tên bị trùng hoặc gần giống.
  - **Nhật ký giao việc theo ngày (`taskAssignments`):** Lưu vết công việc đã giao theo từng ngày (hỗ trợ chọn 1 hoặc nhiều quân nhân/lượt, sửa/xóa kèm Undo/Redo, bảo toàn khi sao lưu JSON/đồng bộ Google Drive và tự dọn khi Hard Delete quân nhân).
  - **Gợi ý người đảm nhiệm thông minh 3 tầng:**
    1. *Đề xuất ưu tiên:* Tự động tránh người đang gác (đối chiếu theo khung giờ *Sáng/Trưa/Chiều/Tối/Hiện tại* kể cả ca qua đêm từ ngày D-1, hoặc chế độ *Cả ngày*), người đang *Nghỉ phép*, *Công tác* hoặc *Ngừng gác*; ưu tiên người chưa được cắt trong ngày/tuần, ít làm công việc đó/tháng nhất và ưu tiên **Chiến sĩ (`soldier`) hơn QNCN (`nco`)**.
    2. *Đang bận:* Liệt kê riêng kèm lý do (`Đang gác Ca X`, `Nghỉ phép`, `Công tác`) nhưng vẫn cho chọn thủ công nếu cần đột xuất.
    3. *Sĩ quan (`officer`):* Tách thành danh mục riêng ở dưới cùng (không gợi ý tự động, vẫn cho phép chọn giao việc và thống kê đầy đủ).
  - **Tổng hợp Tuần (T2–CN) / Tháng & Xuất CSV:** Thống kê số lượt theo từng quân nhân, chi tiết từng đầu mục, ngày gần nhất, trạng thái cân bằng theo đối tượng (nhấn vào tên để xem lịch sử cá nhân) và nút **Xuất CSV công việc** chuẩn UTF-8 BOM.
- **Thanh điều hướng Mobile 5 tab tối ưu (`index.html`, `css/styles.css`):**
  - Cập nhật thứ tự 5 tab: `1. Lịch gác`, `2. Tổng hợp`, `3. Công việc`, `4. Quản lý`, `5. Thông tin`.
  - Trên Mobile/Portrait: bỏ số thứ tự để tiết kiệm diện tích; chỉ tab đang **Active** hiển thị tên đầy đủ, các tab khác thu gọn thành viết tắt **`LG` / `TH` / `CV` / `QL` / `TT`** kèm icon ở trên.
- **PWA, Tài liệu & Kiểm thử (`sw.js`, `README.md`, `GEMINI.md`, `docs/ARCHITECTURE.md`, `docs/USER_GUIDE.md`, `tests/verify.js`):** Precache `js/tasks.js`, nâng `CACHE_NAME` lên `lich-gac-dpne03-v2.1.0` và mở rộng `tests/verify.js` lên **59/59 PASS**.

## [2.0.1] - 2026-12-11

### Bản nháp Tạo lịch (Approve/Reject), Mở khóa nhanh & Modal Xem theo ngày 4 cột + Swipe
- **Chế độ Bản nháp (`draft`) cho Tạo lịch / Cân đối (`js/scheduler.js`, `js/state.js`, `js/ui.js`, `js/app.js`, `css/styles.css`):**
  - Toàn bộ ca mới sinh tự động từ **Tạo lịch** / **Cân đối** được đánh dấu bản nháp (`draft: true`), giữ nguyên khả năng xem trước trong **Xem theo ngày**.
  - Hiển thị viền nét đứt nhẹ cùng 2 nút nhỏ gọn **Approve (✓ xanh)** để duyệt & tự khóa ca và **Reject (✕ đỏ)** để xóa tên để trống ngay tại hàng dưới ô lịch (không che tên quân nhân, hỗ trợ Undo/Redo).
- **Chế độ "Mở khóa" nhanh (`index.html`, `js/ui.js`, `js/app.js`, `css/styles.css`):**
  - Thay nút **Xuất CSV lịch gác** tại thanh công cụ Tab 1 bằng nút **Mở khóa** (xuất CSV vẫn đầy đủ tại Tab 4); khi bật cho phép bấm/chạm liên tiếp các ô đang khóa để mở khóa ngay không cần mở modal từng ca.
- **Nâng cấp Modal "Xem theo ngày" (`js/ui.js`, `js/app.js`, `css/styles.css`):**
  - Bố cục bảng 4 cột rõ ràng: `Ca trực` · `Quân nhân` · `ĐT` (`SQ`/`QNCN`/`CS`) · `Nhóm` (`GĐ Chẵn`/`GĐ Lẻ`/`Tiêu chuẩn`).
  - Loại bỏ hiển thị ngày bị trùng lặp 3 lần (chỉ hiện ngày 1 lần duy nhất dạng `T6, 11/12/2026` ở thanh điều hướng, bấm trực tiếp để chọn ngày); cố định vị trí nút `<` và `>`, đưa `Về hôm nay` xuống dòng phụ.
  - Bổ sung thao tác **vuốt ngang (Swipe)** kèm animation trượt mượt để chuyển ngày trên cảm ứng và kéo chuột.
- **PWA & Kiểm thử (`sw.js`, `tests/verify.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v2.0.1` và mở rộng `tests/verify.js` lên **53/53 PASS**.

## [2.0.0] - 2026-12-11

### Miễn trực trọn ngày cuối tuần Khu GĐ, Ma trận Khu GĐ theo Chẵn/Lẻ & Chọn nhanh chế độ 11/6/5 ca
- **Miễn trực toàn bộ ngày cuối tuần (T7/CN) cho Nhóm Khu GĐ (`js/constants.js`, `js/state.js`, `js/scheduler.js`, `js/advisory.js`):**
  - Bổ sung cờ `isFamilyWeekendRest: true` (kèm migration một lần `familyWeekendV4Migrated` cho dữ liệu cũ): **GĐ Lẻ** nghỉ toàn bộ Ca 1–Ca 11 vào **ngày lẻ cuối tuần (T7/CN)** + miễn Ca 1 sáng ngày chẵn hôm sau; **GĐ Chẵn** nghỉ toàn bộ Ca 1–Ca 11 vào **ngày chẵn cuối tuần (T7/CN)** + miễn Ca 1 sáng ngày lẻ hôm sau.
  - Bổ sung 2 mã ràng buộc cứng `family_even_weekend` / `family_odd_weekend`, tự động chuẩn hóa lại định mức công bằng (`computeFairnessStats`) và cập nhật tư vấn ứng viên (`advisory.js`) + Modal chi tiết ca (`js/ui.js`).
- **Nâng cấp bảng ma trận "Theo Nhóm Khu GĐ" (`js/ui.js`, `js/app.js`):**
  - Thay 3 dòng tĩnh `GĐ Chẵn / GĐ Lẻ / Tiêu chuẩn` bằng **3 hàng quy tắc đối xứng theo ngày chẵn/lẻ** trực quan (tích = được gác, bỏ tích = miễn): **GĐ ngày thường** (`4/11`), **GĐ cuối tuần** (`0/11`), **GĐ hôm sau** (`10/11`), đồng thời lược bỏ 2 ô checkbox trùng lặp trên danh sách giờ ca.
- **Chọn nhanh chế độ tổng ca gác (`index.html`, `js/constants.js`, `js/ui.js`, `js/app.js`):**
  - Bổ sung 3 nút preset và chuyển ô **Chế độ tổng ca gác / ngày** thành dropdown đồng bộ chọn nhanh giữa **Gác cả ngày (11 ca)**, **Chỉ gác ngày (6 ca: Ca 1–Ca 6)**, **Chỉ gác đêm (5 ca: Ca 7–Ca 11)** và tự nhận **Tùy chỉnh** khi tick lẻ.
- **PWA & Kiểm thử (`sw.js`, `tests/verify.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v2.0.0` và mở rộng `tests/verify.js` lên **52/52 PASS**.

## [1.9.4] - 2026-12-11

### Nâng cấp bảo mật Google Drive Auth theo chuẩn Sign In With Google (IETF Patterns C & D)
- **Lưu trữ Token bảo mật (`js/tokenStore.js`, `js/sync.js`):**
  - **Pattern C (Access Token):** Chuyển `access_token` vào RAM closure của module, xóa sạch `lich_gac_gd_access_token` và `lich_gac_gd_token_expires_at` khỏi `localStorage`.
  - **Pattern D (Refresh Token):** Mã hóa `refresh_token` bằng Web Crypto `AES-256-GCM` với khóa `CryptoKey` không thể xuất (`extractable: false`) trong IndexedDB riêng **`GuardSchedulerAuthVault`** (tách biệt khỏi `FuelTrackerAuthVault` và `GuardSchedulerDB`), kèm `migrateLegacyTokens()` tự động di trú không cần đăng nhập lại.
- **Chuẩn hóa Google Identity Services (`js/sync.js`):**
  - Thay `setInterval` polling trong `loadGoogleGisScript()` bằng event listener `load`/`error` xác định kèm timeout 7 giây.
  - Bổ sung `error_callback` xử lý `popup_failed_to_open` và `popup_closed` cho cả `initTokenClient()` và `initCodeClient()`, tránh treo Promise đăng nhập.
  - Nâng cấp `logout()` gọi `google.accounts.oauth2.revoke()` + `google.accounts.id.disableAutoSelect()` và dọn sạch RAM + `GuardSchedulerAuthVault`.
- **PWA, Tài liệu & Kiểm thử (`index.html`, `sw.js`, `GEMINI.md`, `docs/ARCHITECTURE.md`, `tests/verify.js`):** Nạp và precache `js/tokenStore.js`, nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.9.4`, bổ sung ghi chú CSP/COOP và mở rộng `tests/verify.js` lên **50/50 PASS**.

## [1.9.3] - 2026-12-09

### Cắt tuần tự Ca 1 → Ca 11 theo từng ngày, Chặn tối đa 2 ca/ngày & Cấm 2 ca nối đuôi
- **Ràng buộc cứng mới (`js/scheduler.js`, `js/advisory.js`):**
  - Bổ sung `max_daily_shifts` chặn cứng từ ca thứ 3 trở đi trong cùng 1 ngày (mỗi quân nhân tối đa 2 ca/ngày).
  - Bổ sung `back_to_back` chặn cứng 2 ca nối đuôi liên tiếp (`0h` nghỉ, VD Ca 8 → Ca 9) ngay cả khi `minRestHours = 0`.
- **Cắt tuần tự từng ca theo từng ngày & Repair Pass (`js/scheduler.js`):** Chuyển `generateSchedule` (dùng cho cả **Tạo lịch** và **Cân đối**) sang rà soát tuần tự **Ca 1 → Ca 11** trong từng ngày từ `fromDay → cuối tháng`, chấm điểm theo tiến độ lũy kế, kết hợp vòng **Repair Pass** (Move + Swap + 2-step Chain Repair) để đảm bảo 0 vi phạm cứng và duy trì công bằng `max - min ≤ 1`.
- **PWA & Kiểm thử (`sw.js`, `tests/verify.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.9.3` và mở rộng `tests/verify.js` lên **48/48 PASS**.

## [1.9.2] - 2026-12-09

### Tách Đã trực / Dự kiến trong Chi tiết khung giờ & Gợi ý thay ca theo mốc ngày cắt gác
- **Modal Chi tiết trực theo khung giờ (`js/scheduler.js`, `js/ui.js`, `js/app.js`):** Bổ sung `isoDates` và đối chiếu với ngày hôm nay để tách riêng 2 nhóm **Ngày đã trực** (`≤ hôm nay`) và **Ngày sẽ trực · Dự kiến** (`> hôm nay`) kèm tóm tắt số lượng từng nhóm ngay cả khi đang xem cả tháng hoặc tích lũy.
- **Gợi ý thay ca chính xác theo mốc ngày đang cắt gác (`js/advisory.js`):** Khi sửa 1 ca cụ thể ngày `D`, bộ gợi ý bỏ qua toàn bộ các ca tương lai **chưa khóa** (`day > D && !locked`) và chấm điểm ưu tiên dựa trên lũy kế **tháng liền trước** (nếu đã lưu lịch) **+ tháng hiện tại đến hết ngày `D`**.
- **PWA & Kiểm thử (`sw.js`, `tests/verify.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.9.2` và mở rộng `tests/verify.js` lên **47/47 PASS**.

## [1.9.1] - 2026-12-09

### Sửa lệch tự động cuộn Hôm nay, tối ưu Mobile & chống lệch cache PWA
- **Chính xác vị trí cuộn tới Hôm nay (`js/app.js`):** Dùng `getBoundingClientRect()` để căn cạnh trái cột **Hôm nay** khít ngay sát sau cột cố định `Ca trực / Khung giờ` trên cả Desktop và Mobile; tự cuộn lại sau `window.load`, sau khi `Auto-Sync` tải dữ liệu mới và sau khi khôi phục `IndexedDB`.
- **Nút "Đến hết Hôm nay" & Chống lệch cache PWA (`js/app.js`, `js/ui.js`, `sw.js`):** Chuyển sự kiện click nút sang event delegation trên `#panel-fairness`, cập nhật nhãn trực quan khi bật (`Đang lọc: Hết Hôm nay`); bật `{ cache: 'reload' }` khi precache và `{ cache: 'no-cache' }` khi fetch trong `sw.js` để tránh tình trạng mobile tải HTML mới nhưng giữ JS cũ trong HTTP cache. Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.9.1`.

## [1.9.0] - 2026-12-09

### Tổng hợp đến hết Hôm nay & Tự động cuộn tới Hôm nay khi mở ứng dụng
- **Chế độ "Đến hết Hôm nay" tại Tab `2. Tổng hợp` (`js/constants.js`, `js/state.js`, `js/scheduler.js`, `js/ui.js`, `js/app.js`, `js/export.js`, `index.html`):**
  - Thêm nút bật/tắt **Đến hết Hôm nay** ngay trên thanh công cụ Tab `2. Tổng hợp`, lưu vào `state.settings.summaryUntilToday` để giữ nguyên khi tắt máy và đồng bộ Google Drive.
  - Khi bật, toàn bộ số ca thực tế, định mức quy đổi, bảng khung giờ (Tháng hiện tại & Tích lũy các tháng), thẻ Xem cá nhân và Xuất CSV Tab 2 chỉ tổng hợp đến hết ngày hiện tại (giữ nguyên tháng quá khứ, cắt tháng hiện tại đến hôm nay, loại tháng tương lai) mà không ảnh hưởng thuật toán tạo lịch cả tháng ở Tab 1.
- **Tự động cuộn tới Hôm nay cho cả 2 chế độ bảng (`js/app.js`):** Tự động cuộn `#schedule-matrix-container` tới đúng cột/dòng **Hôm nay** ngay khi mở app (kể cả khi khôi phục từ `IndexedDB`), khi chuyển đổi hướng bảng (`Ngày dọc ↔ Ca dọc`) và khi bấm nút **Hôm nay**.
- **PWA & Kiểm thử (`sw.js`, `tests/verify.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.9.0` và mở rộng `tests/verify.js` lên **46/46 PASS**.

## [1.8.2] - 2026-12-09

### Bổ sung mục giới thiệu hệ sinh thái ứng dụng ĐPNE03
- **Tab `4. Thông tin` (`js/ui.js`, `css/styles.css`, `assets/`):** Thêm thẻ giới thiệu kèm icon offline và liên kết mở nhanh đến 2 ứng dụng web khác cùng tác giả ĐPNE03 (`Fuel Tracker ĐPNE03` và `KQHT E103`).
- **PWA (`sw.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.8.2`.

## [1.8.1] - 2026-12-09

### Khắc phục triệt để lỗi dồn ca đầu tháng & trùng cùng ca nhiều ngày liên tiếp
- **Greedy theo tiến độ ngày & Tăng phạt dồn ca (`js/scheduler.js`):** Chấm điểm giai đoạn Greedy theo tiến độ `day / daysInMonth` để trải đều ca từ đầu đến cuối tháng (không dồn nhóm Tiêu chuẩn vào đầu tháng); tăng mạnh phạt trùng cùng ca ngày liền kề (`28 → 180`), lặp cùng ca trong 7 ngày và trực ≥2 ca trong cùng ngày (`22 → 120`).
- **Temporal Deconfliction Pass (`js/scheduler.js`):** Bổ sung vòng hoán đổi cùng khung ca giữa 2 ngày khác nhau giúp đưa số lần trùng cùng ca ngày liền kề về **0** và giảm hơn 50% số ngày trực ≥2 ca mà vẫn giữ nguyên độ công bằng `max - min ≤ 1` theo từng khung giờ.
- **PWA & Kiểm thử (`sw.js`, `tests/verify.js`):** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.8.1` và bổ sung assertion kiểm tra 0 lần trùng cùng ca ngày liền kề (**45/45 PASS**).

## [1.8.0] - 2026-12-09

### Công bằng chặt theo khung ca, Chống lặp ca trong tuần, Tích chọn ca Đối tượng/Nhóm & Modal Xem theo ngày
- **Chống lặp cùng ca trong tuần & Siết công bằng từng khung ca `max - min ≤ 1` (`js/scheduler.js`, `js/advisory.js`):**
  - Bổ sung hình phạt khoảng cách gần khi lặp lại cùng một khung ca trong cửa sổ 7 ngày (kể cả qua ranh giới 6 ngày cuối tháng trước) trong bộ tối ưu tự động và hạ điểm ưu tiên kèm cảnh báo `same_slot_in_week` trong hộp thoại gợi ý thay ca.
  - Tăng trọng số cân bằng theo từng khung giờ (`W_SLOT`), thêm phạt vượt biên phi tuyến (`W_SLOT_BAND`) và phạt 0 ca khi có định mức (`W_SLOT_ZERO`), kết hợp vòng **Targeted Slot-Balancing Pass** (chuyển trực tiếp & hoán đổi chéo khung ca) giúp thu hẹp chênh lệch từng ca giữa các quân nhân cùng nhóm/định mức xuống `≤ 1`.
- **Ma trận tích chọn ca theo Đối tượng & Nhóm + Miễn Ca 1 sáng hôm sau cho Khu GĐ (`js/constants.js`, `js/state.js`, `js/scheduler.js`, `js/ui.js`, `js/app.js`, `index.html`):**
  - Thêm ma trận tích chọn `6 × 11` trong *Cấu hình ca trực* cho phép điều chỉnh ca đảm nhiệm cho từng Đối tượng (`Sĩ quan`, `QNCN`, `Chiến sĩ`) và từng Nhóm (`GĐ Chẵn`, `GĐ Lẻ`, `Tiêu chuẩn`), lưu đồng bộ qua Google Drive.
  - Mặc định **Khu GĐ ngày lẻ** miễn thêm **Ca 1 ngày chẵn hôm sau** và **Khu GĐ ngày chẵn** miễn thêm **Ca 1 ngày lẻ hôm sau** (cấu hình linh hoạt qua cờ `isFamilyNextMorningRest`, kèm migration `familyNextMorningV3Migrated` cho dữ liệu cũ và tự quy đổi định mức Ca 1).
- **Xoay bảng Lịch gác, Danh sách Cảnh báo tương tác & Modal Xem theo ngày (`index.html`, `js/ui.js`, `js/app.js`, `css/styles.css`):**
  - Thêm nút chuyển đổi hướng bảng tại Tab `1. Lịch gác` (**Ngày dọc / Ca ngang** ↔ **Ca dọc / Ngày ngang**), giữ nền đặc chống chồng chữ trên mobile và lưu lại trong `state.settings.scheduleOrientation` (bền vững khi tắt máy và đồng bộ Google Drive).
  - Biến thẻ KPI **Cảnh báo** (và banner xung đột) thành phím bấm mở danh sách toàn bộ cảnh báo trong tháng; bấm từng mục mở ngay modal chọn người thay thế của đúng ca đó ngày đó.
  - Thêm nút **Xem theo ngày** mở modal 1 ngày (mặc định Hôm nay, hỗ trợ chuyển ngày trước/sau/chọn ngày) hiển thị Ca dọc gọn gàng tối ưu trên 1 trang mobile, bấm trực tiếp vào từng ca để chỉnh sửa.
  - Đặt khối *Danh sách quân nhân* trong Tab `3. Quản lý` ở trạng thái thu gọn (`collapse`) mặc định và lược gọn phần mô tả dài dòng tại thẻ *Kết nối Google Drive*.
- **PWA & Kiểm thử:** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.8.0` và mở rộng `tests/verify.js` lên **45/45 PASS**.

## [1.7.0] - 2026-12-08

### Cảnh báo xung đột trực tiếp, Tổng hợp theo Section & Cá nhân, Modal 3 Section & Công cụ Deploy
- **Cảnh báo tự động trên Ma trận Lịch gác (`js/scheduler.js`, `js/ui.js`, `css/styles.css`):** Bổ sung `auditScheduleCell` tự rà soát các ca đã xếp: cảnh báo đỏ nếu trùng lịch Nghỉ phép/Công tác (**cả ngày đã qua lẫn tương lai**), cảnh báo cam nếu ngoài ca đảm nhiệm (**chỉ từ ngày hôm nay trở đi**, không báo nhiễu ngày đã qua), kèm banner tóm tắt phía trên bảng và thông báo ngay đầu hộp thoại chi tiết ca.
- **Tab `2. Tổng hợp` chia Section & Xem cá nhân so sánh tháng trước (`index.html`, `js/scheduler.js`, `js/ui.js`, `js/app.js`):**
  - Thêm dropdown **Phân nhóm** (*Theo đối tượng SQ / QNCN / CS* mặc định, *Theo nhóm Khu GĐ*, *Theo ca đảm nhiệm*, *Tất cả*) với chỉ số công bằng & `TB / Min–Max` riêng cho từng nhóm; ô không đảm nhiệm hiển thị `—` xám trung tính.
  - Tính toán `slotStats` và `fairnessIndex` loại trừ hoàn toàn quân nhân nghỉ trọn kỳ (phép/công tác/inactive) và quân nhân không đảm nhiệm ca đó.
  - Thêm dropdown **Xem cá nhân** hiển thị thẻ tổng hợp riêng cho 1 quân nhân (số ca, % định mức, tổng giờ, cuối tuần T7/CN, Ngày/Chiều-Tối/Đêm và chi tiết từng ca) kèm **so sánh chênh lệch trực tiếp với tháng liền trước**.
- **Modal Phân công 3 Section, Điểm ưu tiên chuẩn hóa & Chi tiết đầy đủ (`js/advisory.js`, `js/ui.js`, `js/app.js`):**
  - Chuẩn hóa điểm ưu tiên theo **tỷ lệ `% hoàn thành định mức`** và giới hạn `restBonus` tối đa `+6` để so sánh công bằng giữa SQ và QNCN/CS; bổ sung thanh lọc nhanh `Tất cả / SQ / QNCN / CS` ngay trong Modal.
  - Tách 3 section độc lập: **1. Gợi ý đủ điều kiện**, **2. Không đủ điều kiện**, **3. Không đảm nhiệm** (màu xám dưới cùng, vẫn cho phép bấm **Ghi đè** khi bất khả kháng).
  - Bấm **Chi tiết** ở Section 2 & 3 liệt kê đầy đủ toàn bộ vi phạm ràng buộc cứng, toàn bộ cảnh báo mềm kèm theo và tải trực / khoảng nghỉ hiện tại.
- **Danh sách mẫu 13 quân nhân chuẩn & Công cụ `deploy.cmd` (`js/constants.js`, `deploy.cmd`, `scripts/deploy.js`):** Chuẩn hóa 13 người mẫu gồm 3 SQ (1 GĐ Chẵn, 1 GĐ Lẻ, 1 TC), 5 QNCN (2 GĐ Chẵn, 2 GĐ Lẻ, 1 TC) và 5 Chiến sĩ (toàn bộ Tiêu chuẩn); bổ sung `deploy.cmd` tự kiểm tra tăng tiến SemVer, đồng bộ version, chạy kiểm thử và `git push`. Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.7.0` và `tests/verify.js` lên **41/41 PASS**.

## [1.6.1] - 2026-12-07

### Tối ưu thao tác phân công nhanh & Nhắc trùng ca ngày liền kề
- **Bấm trực tiếp vào tên để phân công ngay (`js/ui.js`, `css/styles.css`):** Trong hộp thoại chọn người ở Menu `1. Lịch gác`, tên từng ứng viên đủ điều kiện chuyển thành nút bấm 1 chạm giúp chọn nhanh không cần kéo sang cột cuối.
- **Nhắc & không đề xuất khi trùng ca ngày liền kề (`js/scheduler.js`, `js/advisory.js`, `js/ui.js`, `js/app.js`):** Phát hiện trùng đúng khung giờ với ngày hôm trước hoặc hôm sau (bao gồm qua ranh giới ngày cuối tháng trước → ngày mùng 1 tháng mới), tăng phạt trong bộ tối ưu tự động và đẩy ứng viên xuống section **Không đề xuất / Không đủ điều kiện** kèm nhắc màu cam + nút **Vẫn chọn**.
- **Tinh gọn cột Lý do cho giao diện Mobile (`js/advisory.js`, `js/ui.js`, `css/styles.css`):** Rút ngắn nhãn lý do xuống pill 2–3 từ (`Miễn GĐ lẻ`, `SQ chỉ Ca 7–11`, `Trùng Ca 2`, `Nghỉ < 4h`, `Thiếu 1.2 ca`...) và chỉ mở câu giải thích đầy đủ khi bấm vào pill, tránh kéo dài hàng trên màn hình nhỏ. Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.6.1` và `tests/verify.js` lên **38/38 PASS**.

## [1.6.0] - 2026-12-07

### Tối ưu chọn người, Nhóm đối tượng SQ/QNCN/CS, Luật Khu GĐ Ca 5–11 & Lịch nghỉ linh hoạt
- **Hộp thoại chọn người gọn 1 hàng/người (`js/ui.js`, `js/advisory.js`, `css/styles.css`):** Chuyển danh sách ứng viên ở Menu `1. Lịch gác` sang bảng 1 hàng/người gồm 5 cột (`Tên`, `Nhóm`, `Điểm ưu tiên`, nút mở `Lý do` tại chỗ, nút `Phân công`); hiển thị sẵn section **Không đủ điều kiện** ngay bên dưới thay vì ẩn trong `<details>`, kèm ghi chú rõ quy tắc ngày chẵn/lẻ của ca đang chọn.
- **Nhóm đối tượng song song (`Sĩ quan` / `QNCN` / `Chiến sĩ`) & Luật Khu GĐ Ca 5–Ca 11 (`js/constants.js`, `js/scheduler.js`, `js/state.js`):**
  - Sĩ quan chỉ đảm nhiệm **Ca 7–Ca 11**; QNCN và Chiến sĩ đảm nhiệm đủ 11 ca.
  - Chuẩn hóa luật Khu GĐ: miễn trực từ **Ca 5 đến hết Ca 11** (`15:30` ngày D → hết `06:00` sáng D+1) vào ngày chẵn/lẻ tương ứng (kèm migration tự động 1 lần `familyRestV2Migrated` cho dữ liệu cũ từ `v1.5.1` và lưu lại ngay khi tải trạng thái).
- **Tick chọn ca đảm nhiệm & Định mức theo từng ca khả dụng (`index.html`, `js/ui.js`, `js/app.js`, `js/scheduler.js`, `js/export.js`):** Thêm mục mở rộng chọn từng ca đảm nhiệm (có nút chọn nhanh *Chỉ đêm*, *Bỏ sáng*, *Bỏ chiều*) trong Form Thêm và Modal Sửa quân nhân, cột `Đối tượng` (sửa được trong Batch Edit) + badge `Ca đảm nhiệm` bấm mở nhanh trên bảng, đồng bộ Xuất/Nhập CSV quân nhân; thuật toán tính định mức công bằng (`targetBySlot`, `targetShifts`, `targetHours`, `targetWeekend`) theo đúng từng ca khả dụng của mỗi quân nhân.
- **Nghỉ phép / Công tác mở 1 đầu & cho phép Sửa (`js/state.js`, `js/ui.js`, `js/app.js`, `js/export.js`):** Hỗ trợ nhập chỉ `Từ ngày` hoặc chỉ `Đến ngày` cho các đợt nghỉ chưa rõ ngày kết thúc, và bổ sung nút **Sửa** mở hộp thoại chỉnh sửa trực tiếp thay vì phải xóa đi nhập lại.
- **Cập nhật PWA & Kiểm thử:** Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.6.0`, cập nhật tài liệu `README.md`, `docs/ARCHITECTURE.md`, `docs/USER_GUIDE.md` và mở rộng `tests/verify.js` lên **37/37 PASS**.

## [1.5.1] - 2026-12-06

### Gia cố mã hóa đầu-cuối Web Crypto (`LG-ENC-V2`)
- **Tăng cường KDF & Domain Separation (`js/crypto.js`):** Nâng số vòng lặp `PBKDF2-HMAC-SHA256` mặc định từ `210.000` lên **`600.000` vòng** (theo khuyến nghị mới nhất của OWASP) kết hợp **Domain Separation** (`lich-gac-dpne03::e2ee::v2::`), sinh mới Salt 16 bytes & IV 12 bytes ngẫu nhiên cho mỗi lần sao lưu `AES-256-GCM`.
- **Tương thích ngược & Nâng cấp tự động:** Giữ nguyên khả năng giải mã các bản sao lưu `LG-ENC-V1` cũ và tự động nâng cấp lên `LG-ENC-V2` ở lần đẩy lên Google Drive kế tiếp. Nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.5.1` và `tests/verify.js` lên **31/31 PASS**.

## [1.5.0] - 2026-12-06

### Đồng bộ Google Drive mã hóa đầu-cuối (Web Crypto) & Auto-Sync nền
- **Lớp mã hóa đầu-cuối Web Crypto (`js/crypto.js`):** Mã hóa toàn bộ trạng thái ứng dụng ngay trên thiết bị bằng `PBKDF2-HMAC-SHA256` (210.000 vòng lặp, salt ngẫu nhiên 16 bytes) kết hợp `AES-256-GCM` (IV ngẫu nhiên 12 bytes, tự phát hiện sai mật khẩu hoặc dữ liệu bị sửa đổi), đóng gói định dạng `LG-ENC-V1` trước khi gửi lên Google Drive.
- **Đồng bộ Google Drive `appDataFolder` & Gia hạn phiên vĩnh viễn (`js/sync.js`):** Tái sử dụng OAuth Client & Cloudflare Worker của hệ sinh thái ĐPNE03, tách biệt hoàn toàn bằng tên tệp riêng (`lich_gac_backup_enc.json`) và tiền tố `localStorage` riêng (`lich_gac_gd_*`). Hỗ trợ đồng bộ thông minh 1 chạm, đẩy/tải thủ công, hộp thoại xử lý xung đột 2 chiều và tự vô hiệu hóa an toàn khi mở bằng `file://`.
- **Cơ chế Auto-Sync nền (theo mô hình AI-Fuel-Tracker):** Tự động warm-up Worker và đồng bộ ngầm tối thiểu mỗi **1 giờ** khi mở app, có mạng trở lại (`online`), quay lại tab (`visibilitychange`) hoặc kiểm tra định kỳ 15 phút; tự nhường quyền cho thao tác đồng bộ thủ công (`beginManualSync`/`endManualSync`) và dừng an toàn kèm cảnh báo trên Tab `4. Thông tin` nếu phát hiện xung đột.
- **Cập nhật PWA & Kiểm thử:** Bổ sung `./js/crypto.js`, `./js/sync.js` vào `PRECACHE_URLS`, nâng `CACHE_NAME` lên `lich-gac-dpne03-v1.5.0` và mở rộng `tests/verify.js` lên **30/30 PASS**.

## [1.4.0] - 2026-12-06

### Quản lý Quân nhân nâng cao, Batch Edit & CSV tiếng Việt v2
- **Vòng đời trạng thái & Unique ID bất biến (`js/personnel.js`):** Tách trạng thái `Đang gác (active)`, `Ngừng gác (inactive)` và `Đã xóa (deleted)` độc lập với nhóm gốc (`GĐ Chẵn`, `GĐ Lẻ`, `Tiêu chuẩn`). Quân nhân `Inactive` tự động đẩy xuống nhóm cuối bảng và được loại trừ khi tạo lịch mới nhưng vẫn giữ nguyên nhóm cũ khi kích hoạt lại.
- **Xóa mềm, Hard Delete an toàn trên App & tự dọn mẫu khi Import lần đầu:** Bấm **Xóa** chuyển sang xóa mềm để bảo toàn lịch sử các tháng cũ; nút **Xóa vĩnh viễn** chỉ xuất hiện trong mục `Hiện đã xóa (N)` kèm kiểm tra số ca lịch sử và lưu `lastPersonnelSeq` chống tái sử dụng ID cũ. Khi nhập CSV lần đầu trên danh sách mẫu mặc định (`p01`–`p13`), hệ thống tự động Hard Delete danh sách mẫu và cấp mã mới từ `QN001`.
- **Chế độ `Sửa nhanh trên bảng (Batch Edit)` phân biệt Tap vs Swipe trên Mobile:** Chạm (Tap `≤ 8 px`, không cuộn) mở ô sửa trực tiếp (`<select>`/`<input>`) và gom toàn bộ chỉnh sửa vào 1 bước Undo; vuốt (Swipe) kéo bảng ngang/dọc mượt mà không bật nhầm bàn phím ảo.
- **File CSV quân nhân tiếng Việt, cảnh báo trùng tên & mở rộng `member.meta`:** Xuất cột tiếng Việt có dòng trống + tiêu đề phân tách rõ `NHÓM NGỪNG GÁC` và `ĐÃ XÓA` ở cuối file; hộp thoại xem trước nhập CSV và thêm mới cảnh báo trùng tên (cho chọn khôi phục/gộp người cũ hoặc cấp ID mới); sẵn sàng lưu và đồng bộ các trường mở rộng (`Đơn vị`, `Năm sinh`, `Chức vụ` và cột tự thêm). Nâng `tests/verify.js` lên **25/25 PASS** và cập nhật `CACHE_NAME` lên `lich-gac-dpne03-v1.4.0`.

## [1.3.0] - 2026-12-06

### Nhận diện mới & Nâng cấp Tổng thể UI/UX
- **Thiết kế mới Bộ Logo & Icon PWA (`Khiên Trực`):** Thay thế toàn bộ bộ biểu tượng `assets/` (`icon.svg`, `favicon-32.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) bằng biểu tượng khiên khắc rãnh âm chữ `L`/kim đồng hồ không dùng `<text>`, sắc nét từ `16 px` đến `512 px`, đồng bộ bảng màu `#0f172a`/`#1e3a8a`/`#2dd4bf`.
- **Bộ biểu tượng SVG Offline (`js/icons.js`) & Hệ thống Thiết kế (`PRODUCT.md`, `DESIGN.md`):** Thay thế toàn bộ emoji/Unicode trong giao diện bằng biểu tượng SVG nét mảnh đồng nhất (`stroke-width="1.75"`, 100% offline UMD), chuẩn hóa token màu Sáng/Tối đạt tương phản WCAG AA `≥ 4.5:1`, áp dụng `tabular-nums` cho toàn bộ số liệu và tinh gọn bố cục mobile/desktop.
- **Khả năng tiếp cận (WCAG 2.2 AA) & Tác nghiệp nhanh:** Bổ sung `:focus-visible`, khóa/trả focus chuẩn trong Modal (`Tab`/`Shift+Tab`/`Esc`), điều hướng & mở ô ca trực bằng bàn phím (`Enter`/`Space`), đánh dấu dòng **Hôm nay** + nút nhảy nhanh, thẻ Empty State tạo lịch nhanh cho tháng trống, bấm xem chi tiết ngày trực ngay trên ô Heatmap Tab `2. Tổng hợp`, báo lỗi form nội tuyến, tối ưu vùng chạm cảm ứng, chuyển động tôn trọng `prefers-reduced-motion` và cập nhật `CACHE_NAME` Service Worker lên `lich-gac-dpne03-v1.3.0`.
- **Tinh gọn câu chữ giao diện & đồng bộ tài liệu (`unslop`):** Thống nhất tên nút/thao tác (`Tạo lịch`, `Cân đối`, `Đổi ca (2 click)`), chuyển tiêu đề sang câu ngắn gọn rõ nghĩa, cập nhật `docs/USER_GUIDE.md`, `docs/ARCHITECTURE.md`, `README.md`, `GEMINI.md` và nâng số phiên bản toàn hệ thống lên `v1.3.0` (`2026-12-06`).

## [1.2.0] - 2026-11-28

### Tối ưu Giao diện Mobile & Thuật toán Liên tháng
- **Gom nút Sao lưu & Xuất/In sang Tab `4. Thông tin`:** Chuyển các nút *CSV Tổng hợp*, *Sao lưu JSON*, *Nhập JSON* và *In lịch* từ thanh trên cùng xuống khối riêng ở đầu Tab `4. Thông tin`.
- **Topbar gọn nhẹ cho Mobile:** Rút gọn nhãn nút (`Tạo lịch`, `Cân đối`, icon `↶`/`↷` cho Hoàn tác/Làm lại trên màn hình nhỏ) và gộp nút chuyển giao diện Sáng/Tối lên hàng tiêu đề.
- **KPI siêu gọn & Tự ẩn:** Thu nhỏ dải KPI thành 4 ô mảnh, ẩn hoàn toàn khi đang ở Tab `3. Quản lý` và `4. Thông tin`, kèm tự cuộn lên đầu trang khi chuyển tab trên mobile.
- **Khối Expandable tại Tab `3. Quản lý`:** Form thêm quân nhân và thêm lịch nghỉ chỉ bung ra khi bấm `+ Thêm`; hai khối *Quản lý Nghỉ phép & Công tác* và *Cấu hình Ca trực & Thời gian nghỉ* mặc định thu gọn dạng thẻ mở rộng.
- **Cân bằng Cuối tuần (T7/CN) Liên tháng & Ranh giới chuyển tháng:** Tự động kiểm tra dữ liệu tháng liền trước (nếu có) để bù trừ số ca cuối tuần cho người trực nhiều/ít ở tháng trước, kiểm tra đủ giờ nghỉ qua ranh giới ngày cuối tháng trước → ngày mùng 1 tháng mới, hiển thị cột Cuối tuần (T7/CN) tại Tab `2. Tổng hợp`, nâng `tests/verify.js` lên 17/17 PASS và tăng `CACHE_NAME` Service Worker lên `lich-gac-dpne03-v1.2.0`.
- **Sửa tách cột CSV trên Excel Việt Nam:** Chuyển dấu phân cách xuất CSV sang `;` (chuẩn Regional Settings Việt Nam) kết hợp UTF-8 BOM, đồng thời nâng cấp bộ nhập CSV tự động nhận diện `;`, `,` và `Tab`.

## [1.1.0] - 2026-11-28

### Tính năng mới & Cải tiến UI/UX
- **Sửa lỗi Mobile UI/UX:** Chuyển màu nền header các nhóm ca sang màu đặc 100% (opaque solid) kết hợp phân tầng `z-index` chuẩn chống overlap khi cuộn; sửa triệt để lỗi tràn ngang tại Menu `3. Quản lý` trên màn hình nhỏ.
- **Điều hướng thích ứng:** Rút gọn 4 nút (`1. Lịch gác`, `2. Tổng hợp`, `3. Quản lý`, `4. Thông tin`); ghim cố định ở đầu trang (`sticky top`) trên Desktop/Landscape và cố định dưới đáy (`fixed bottom`) trên Mobile/Portrait.
- **PWA & Bộ icon đồng bộ (`Lịch Gác` / `ĐPNE03`):** Bổ sung `manifest.json`, `sw.js`, `js/pwa.js` và bộ icon `assets/` (`icon.svg`, `favicon-32.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`), banner thông báo tự động tải lại sau 3 giây khi có bản cập nhật mới, cùng banner gợi ý Lưu trang trên iOS Safari và Lưu ứng dụng trên Android.
- **Xuất/Nhập CSV độc lập từng menu:** Thêm nút xuất CSV riêng cho từng phân hệ (Lịch gác, Tổng hợp theo khung giờ, Định mức công bằng, Quân nhân, Nghỉ phép) và tính năng **Nhập CSV quân nhân** phục vụ sửa hàng loạt trên Excel.
- **Tùy chỉnh giờ các ca trực:** Cho phép sửa trực tiếp giờ bắt đầu/kết thúc, phân loại và cờ miễn Khu GĐ cho từng ca (`customSlots`), đồng bộ toán học qua nửa đêm và tương thích ngược dữ liệu `v1.0.0`.
- **Thông tin & Tài liệu:** Thêm Tab `4. Thông tin` (Tác giả `ĐPNE03`, phiên bản `v1.1.0`), tài liệu hướng dẫn `GEMINI.md` cho AI agent, thư mục `docs/` (`ARCHITECTURE.md`, `USER_GUIDE.md`) và mở rộng bộ kiểm thử `tests/verify.js` (15/15 PASS).

## [1.0.0] - 2026-11-28

### Tính năng mới
- **Ứng dụng SPA Offline-First:** Chạy trực tiếp trên trình duyệt hoặc GitHub Pages không cần backend, lưu trữ bền vững qua `LocalStorage` kết hợp sao lưu `IndexedDB`.
- **Quân số mở & Thời gian thực hiện gác:** Mặc định 13 quân nhân (4 Khu GĐ ngày chẵn, 5 Khu GĐ ngày lẻ, 4 Tiêu chuẩn); hỗ trợ thêm/sửa/xóa và đặt `Ngày bắt đầu gác` (`dutyStartDate`) / `Ngày kết thúc gác` (`dutyEndDate`) cho từng người.
- **Quy tắc nghiệp vụ & Cấu hình ca linh hoạt:**
  - Áp dụng miễn trực khung `15:30–21:30` (Ca 5 & Ca 6) theo ngày chẵn/lẻ cho nhóm Khu gia đình.
  - Hỗ trợ bật đủ **11 ca/ngày (24/24)** hoặc chuyển nhanh **6 ca/ngày** / tùy chỉnh từng ca, kèm ngưỡng thời gian nghỉ tối thiểu (tính chính xác cả ranh giới qua nửa đêm Ca 11 → Ca 1).
- **Nghỉ phép & Công tác không tính thiếu ca:** Chặn phân ca vào ngày nghỉ và tự động quy đổi định mức theo số ngày khả dụng thực tế (`ActiveDays`).
- **Bộ tối ưu công bằng 2 giai đoạn (Greedy + Local Search):** Cân bằng đồng thời tổng số ca, tổng giờ trực, ca đêm và độ phân bổ đều trên từng khung giờ riêng lẻ.
- **Bảng tổng hợp các ca đã gác theo khung giờ × quân nhân:** Hỗ trợ xem theo Tháng hiện tại hoặc Tích lũy nhiều tháng, kèm dòng Trung bình và Min–Max để so sánh minh bạch, tránh hơn thua.
- **Đổi ca 2 click & Gợi ý thay ca đột xuất:** Kiểm tra ràng buộc tức thời, cho phép ghi đè quản trị có cảnh báo, xếp hạng ứng viên bằng điểm ưu tiên kèm giải thích tiếng Việt và cân bằng lại các ca sau từ ngày $D+1$.
- **Hoàn tác / Làm lại & Xuất nhập dữ liệu:** Undo/Redo (50 bước), sao lưu/khôi phục JSON, xuất báo cáo CSV (UTF-8 BOM chuẩn Excel) và giao diện Sáng/Tối.
- **GitHub Pages & Kiểm thử tự động:** Tích hợp `.nojekyll`, `.github/workflows/pages.yml` và bộ kiểm thử `tests/verify.js` (11/11 PASS).
