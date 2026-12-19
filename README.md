# Lịch Gác (v2.2.0 · ĐPNE03)

Ứng dụng web đơn trang (SPA / PWA) chạy 100% ngoại tuyến trên trình duyệt và GitHub Pages, không cần máy chủ backend. Dữ liệu lưu trong `LocalStorage`, sao lưu tự động sang `IndexedDB`, đồng bộ đa thiết bị qua **Google Drive (`appDataFolder`) mã hóa đầu-cuối Web Crypto**, và xuất/nhập được qua JSON hoặc CSV cho từng phân hệ.

---

## 1. Tính năng nổi bật (v2.2.0)

- **Tối ưu hiệu năng, CLS, SEO `100` & PWA (v2.2.0):**
  - **Khắc phục tự reload lần đầu & tối ưu Service Worker (`js/pwa.js`, `sw.js`, `manifest.json`):** Chỉ reload trong `controllerchange` khi nâng cấp từ bản SW cũ (`hadController`), trì hoãn đăng ký SW sau `window.load`/idle, chuyển tài nguyên tĩnh sang **Stale-While-Revalidate** (HTML navigate giữ **Network-First**) và tách riêng icon manifest `any` / `maskable`.
  - **Khử CLS & Lazy Tab Rendering (`index.html`, `css/styles.css`, `js/ui.js`, `js/app.js`, `js/sync.js`):** Bổ sung khung KPI giữ chỗ, khóa `min-height`/`min-width`, chuyển banner cài đặt sang nổi không đẩy layout, thêm `defer` cho 14 `<script>`, chỉ render DOM của tab đang mở (giảm ~50% DOM khởi tạo & số requests) và trì hoãn warmup Google Drive Sync nền.
  - **SEO `100` & Accessibility WCAG 2.2 AA (`index.html`, `js/ui.js`, `css/styles.css`):** Sửa link-text mô tả GitHub, nâng độ tương phản Dark Mode ≥ `4.5:1`, hoàn thiện ARIA Tabs (`aria-controls`, `role="tabpanel"`), `scope="col"` cho bảng chính và chuẩn hóa cấp heading `h2`/`h3` trong modal/settings.

- **Menu `3. Công việc` — Phân công thông minh & Theo dõi công bằng Tuần/Tháng (v2.1.0):**
  - **Đầu mục công việc linh hoạt:** Người dùng tự thêm đầu mục (*Tưới cây*, *Quét dọn*...) ngay khi giao việc hoặc trong trình quản lý đầu mục; tự động gợi ý khi tên nhập bị **trùng hoặc gần giống** tiếng Việt (có/không dấu).
  - **Gợi ý người đảm nhiệm 3 tầng (`js/tasks.js`):** Đối chiếu với Lịch gác (theo khung giờ *Sáng/Trưa/Chiều/Tối/Hiện tại* kể cả ca qua đêm hoặc *Cả ngày*), *Nghỉ phép*, *Công tác* để tránh cắt trùng; ưu tiên người chưa được cắt trong ngày/tuần và ưu tiên **Chiến sĩ hơn QNCN**; **Sĩ quan** tách thành danh mục riêng ở dưới cùng (không gợi ý tự động nhưng vẫn giao việc và tổng hợp đầy đủ).
  - **Tổng hợp Ngày / Tuần (T2–CN) / Tháng & Xuất CSV:** Lưu vết phân công theo từng ngày, theo dõi số lượt & chi tiết công việc theo tuần/tháng để tăng cường công bằng và xuất báo cáo CSV UTF-8 BOM.
  - **Thanh điều hướng Mobile 5 tab gọn gàng:** Trên màn hình nhỏ bỏ đánh số, chỉ tab đang **Active** hiện tên đầy đủ, các tab khác hiển thị viết tắt **`LG` / `TH` / `CV` / `QL` / `TT`** kèm icon.

- **Tối ưu công bằng chặt theo từng khung ca, chống lặp ca trong tuần & Giao diện tác nghiệp linh hoạt (v1.8.0):**
  - **Chống lặp cùng ca trong tuần & Siết công bằng `max - min ≤ 1`:** Bổ sung phạt lặp cùng khung ca trong cửa sổ 7 ngày (kể cả qua ranh giới chuyển tháng) cho cả phân công tự động và gợi ý thay ca (`Advisory`), kết hợp phạt vượt biên định mức và vòng **Targeted Slot-Balancing Pass** (chuyển trực tiếp + hoán đổi chéo khung ca) giúp thu hẹp chênh lệch từng ca giữa các quân nhân cùng nhóm/định mức.
  - **Ma trận tích chọn ca theo Đối tượng & Nhóm + Miễn Ca 1 sáng hôm sau cho Khu GĐ:** Cho phép tích chọn ca đảm nhiệm trực tiếp cho từng Đối tượng (`SQ / QNCN / CS`) và từng Nhóm (`GĐ Chẵn / GĐ Lẻ / Tiêu chuẩn`) trong Cấu hình ca; mặc định **Khu GĐ ngày lẻ** miễn thêm **Ca 1 ngày chẵn hôm sau** và **Khu GĐ ngày chẵn** miễn thêm **Ca 1 ngày lẻ hôm sau** (tùy chỉnh được qua cờ `Miễn GĐ hôm sau`).
  - **Xoay bảng Lịch gác (`Ca dọc · Ngày ngang`) & Xem lịch gác theo ngày:** Bổ sung nút xoay bảng tại Tab `1. Lịch gác` (lưu cục bộ và đồng bộ Google Drive), nút **Xem theo ngày** mở modal 1 ngày theo Ca dọc tối ưu gọn trên 1 trang mobile, thẻ KPI **Cảnh báo** bấm mở danh sách cảnh báo để chọn thay thế ngay, thu gọn mặc định *Danh sách quân nhân* ở Tab `3. Quản lý`, và rút gọn thẻ *Kết nối Google Drive*.

- **Cảnh báo xung đột trực tiếp, Tổng hợp theo Section & Cá nhân so sánh tháng trước (v1.7.0):**
  - **Tự cảnh báo trên Ma trận Lịch gác:** Tự động nổi viền cảnh báo khi ca đã phân bị trùng lịch Nghỉ phép/Công tác (cả ngày đã qua lẫn tương lai) hoặc không nằm trong ca đảm nhiệm mới (tính từ ngày hôm nay trở đi, không cảnh báo ngày đã qua), kèm banner tóm tắt xung đột.
  - **Tab `2. Tổng hợp` nâng cấp toàn diện:** Chia Section theo dropdown (*Đối tượng SQ / QNCN / CS* mặc định, *Nhóm Khu GĐ*, *Tập ca đảm nhiệm*, *Tất cả*) với chỉ số công bằng và `TB / Min–Max` riêng từng nhóm (loại bỏ hoàn toàn người nghỉ trọn kỳ và người không đảm nhiệm ca); bổ sung chế độ **Xem tổng hợp cá nhân** cho 1 quân nhân kèm **so sánh chênh lệch trực tiếp với tháng liền trước**.
  - **Modal phân công 3 Section & Điểm ưu tiên chuẩn hóa:** Tách rõ *1. Gợi ý đủ điều kiện* (chuẩn hóa theo `% hoàn thành định mức`, không thiên vị SQ ít ca, có thanh lọc nhanh `Tất cả / SQ / QNCN / CS`), *2. Không đủ điều kiện*, và *3. Không đảm nhiệm* (màu xám dưới cùng vẫn cho bấm **Ghi đè** khi bất khả kháng); bấm **Chi tiết** hiển thị đầy đủ mọi vi phạm cứng, mọi cảnh báo mềm và tải trực hiện tại.
  - **Danh sách mẫu 13 người chuẩn & Công cụ `deploy.cmd`:** 3 Sĩ quan (1 GĐ Chẵn, 1 GĐ Lẻ, 1 TC), 5 QNCN (2 GĐ Chẵn, 2 GĐ Lẻ, 1 TC), 5 Chiến sĩ (toàn bộ Tiêu chuẩn); bổ sung `deploy.cmd` tăng version chuẩn SemVer & tự kiểm thử trước khi `git push`.

- **Chọn người nhanh 1 chạm & Nhắc trùng ca ngày liền kề (v1.6.0–v1.6.1):**
  - Tại Menu `1. Lịch gác`, hộp thoại chọn người hiển thị dạng bảng gọn **1 hàng/quân nhân** (`Tên`, `Nhóm`, `Điểm ưu tiên`, nút pill mở `Lý do` gọn 2–3 từ, nút `Phân công`); **bấm trực tiếp vào tên** ứng viên hợp lệ là phân công ngay; danh sách **Không đề xuất / Không đủ điều kiện** luôn hiển thị sẵn ở 1 section riêng bên dưới.
  - **Nhắc trùng ca ngày liền kề:** Nếu quân nhân vừa trực đúng ca đó ngày hôm trước/hôm sau (kể cả qua ranh giới chuyển tháng), thuật toán tránh xếp trùng và hộp thoại tự đẩy xuống section dưới kèm nhắc màu cam.
  - Bổ sung nhóm đối tượng song song với Khu GĐ: **Sĩ quan (SQ)** chỉ gác **Ca 7–Ca 11**, **QNCN** và **Chiến sĩ (CS)** gác đủ 11 ca.
  - **Luật Khu GĐ mới (Ca 5–Ca 11, từ 15:30 đến hết 06:00 sáng hôm sau):** Người thuộc GĐ lẻ nghỉ Ca 5–Ca 11 ngày lẻ (SQ GĐ lẻ nghỉ trọn phiên ngày lẻ đến 06:00 sáng ngày chẵn); GĐ chẵn tương tự vào ngày chẵn.
  - **Chọn ca đảm nhiệm theo từng quân nhân & Định mức theo ca khả dụng:** Mục mở rộng tick chọn ca đảm nhiệm (có nút chọn nhanh cho người bận sáng/chiều) tại Menu `4. Quản lý`, đồng bộ Xuất/Nhập CSV và tự chia định mức công bằng theo từng ca khả dụng.
  - **Lịch Nghỉ phép / Công tác mở 1 đầu & cho phép Sửa:** Hỗ trợ nhập chỉ `Từ ngày` (chưa rõ ngày về) hoặc chỉ `Đến ngày`, và thêm nút **Sửa** trực tiếp từng đợt nghỉ đã thêm.

- **Đồng bộ Google Drive mã hóa đầu-cuối & Auto-Sync nền (v1.5.0–v1.5.1):** Tích hợp lớp mã hóa **Web Crypto API** (`PBKDF2-SHA256` **600.000 vòng** + **Domain Separation** + `AES-256-GCM`, Salt 16B & IV 12B ngẫu nhiên mỗi lần sao lưu, định dạng `LG-ENC-V2` tương thích ngược `LG-ENC-V1`) mã hóa toàn bộ dữ liệu trước khi tải lên thư mục riêng tư `appDataFolder` (`lich_gac_backup_enc.json`), gia hạn phiên tự động qua Cloudflare Worker, phát hiện xung đột 2 chiều có hộp thoại chọn bản giữ lại, và **Auto-Sync nền mỗi 1 giờ** (ưu tiên thao tác đồng bộ thủ công, dừng an toàn khi phát hiện xung đột).

- **Quản lý quân nhân trọn vòng đời & Batch Edit cho Mobile (v1.4.0):** Chuyển nhanh `Đang gác ⇄ Ngừng gác (Inactive)` tự đẩy xuống cuối bảng, xóa mềm bảo toàn lịch sử & Hard Delete an toàn trên app (không tái sử dụng Unique ID), chế độ **Sửa nhanh trên bảng** phân biệt Tap và Swipe trên điện thoại, cảnh báo trùng tên khi thêm mới/nhập CSV, tự động xóa danh sách mẫu khi Import CSV lần đầu và hỗ trợ cột mở rộng (`Đơn vị`, `Năm sinh`, `Chức vụ`...).

- **Logo Khiên Trực và giao diện chuẩn tác nghiệp (v1.3.0):** Bộ icon PWA mới sắc nét ở cỡ `16–512 px`, hệ thống icon SVG nội tuyến `js/icons.js` (không dùng emoji), hỗ trợ điều hướng bàn phím WCAG 2.2 AA (`:focus-visible`, khóa focus trong Modal, mở ô ca bằng `Enter`/`Space`), đánh dấu dòng **Hôm nay** kèm nút nhảy nhanh, thẻ hướng dẫn tạo lịch khi tháng trống và chạm ô Heatmap Tab `2. Tổng hợp` để xem ngày trực chi tiết.
- **PWA và tự động cập nhật:** Cài được như ứng dụng trên Android, có hướng dẫn lưu ra màn hình chính trên iOS Safari, và hiện banner tự tải lại sau 3 giây khi có bản mới.
- **Giao diện tối ưu cho Mobile và Desktop:**
  - Thanh trên cùng giữ các nút chính (`Tạo lịch`, `Cân đối`, `Hoàn tác`, `Làm lại`, `Hôm nay`), ẩn dải KPI ở Tab `3. Công việc`, `4. Quản lý` và `5. Thông tin`, và gom nút xuất CSV tổng hợp, sao lưu/nhập JSON, in lịch vào Tab `5. Thông tin`.
  - Thanh điều hướng 5 mục (`1. Lịch gác`, `2. Tổng hợp`, `3. Công việc`, `4. Quản lý`, `5. Thông tin`) ghim ở đầu trang trên Desktop/Landscape và cố định ở cạnh dưới trên Mobile/Portrait (thu gọn viết tắt `LG`, `TH`, `CV`, `QL`, `TT` cho các tab không active).
  - Tab `4. Quản lý` mặc định thu gọn khối Nghỉ phép và Cấu hình ca; tiêu đề cột bảng dùng nền đặc chống chồng chữ khi cuộn.
- **Cân bằng cuối tuần (T7/CN) liên tháng:** Khi tạo lịch mới, thuật toán đọc tháng liền trước (nếu đã lưu) để bù trừ chênh lệch ca cuối tuần và giữ đủ giờ nghỉ qua ranh giới chuyển tháng.
- **Quân số mở và sửa hàng loạt qua Excel:** Mặc định 13 quân nhân (4 Khu GĐ chẵn, 5 Khu GĐ lẻ, 4 Tiêu chuẩn), cho phép thêm/bớt và đặt ngày bắt đầu/kết thúc gác. Hỗ trợ xuất và nhập CSV quân nhân để sửa hàng loạt trên Excel.
- **Tùy chỉnh giờ từng ca trực:** Chọn cấu hình 11 ca (24/24) hoặc 6 ca/ngày, bật/tắt từng ca, và sửa trực tiếp giờ bắt đầu, giờ kết thúc, phân loại hoặc cờ miễn Khu GĐ.
- **Nghỉ phép và công tác:** Chặn xếp ca vào ngày nghỉ và tự trừ khỏi định mức theo số ngày khả dụng (`ActiveDays`).
- **Đối chiếu theo từng khung giờ:** Xem bảng tổng hợp theo tháng hiện tại hoặc tích lũy nhiều tháng, kèm trung bình và Min–Max cho từng khung giờ.
- **Đổi ca 2 click và gợi ý thay ca đột xuất:** Kiểm tra ràng buộc tức thời, chấm điểm ứng viên kèm giải thích tiếng Việt và nút **Cân đối** lại phần cuối tháng từ ngày `D + 1`.

---

## 2. Tài liệu chi tiết

- [GEMINI.md](GEMINI.md): Quy tắc kiến trúc, kiểm thử và phát hành phiên bản.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): Mô hình dữ liệu, công thức định mức công bằng và vòng đời PWA.
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md): Hướng dẫn thao tác từng bước và cách cài PWA trên iOS/Android.

---

## 3. Cách chạy và kiểm thử cục bộ

1. **Mở trực tiếp:** Mở file `index.html` bằng trình duyệt bất kỳ hoặc truy cập link GitHub Pages.
2. **Chạy kiểm thử tự động (Node.js):**
   ```bash
   node tests/verify.js
   ```
