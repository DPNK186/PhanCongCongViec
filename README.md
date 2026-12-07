# Lịch Gác (v1.6.1 · ĐPNE03)

Ứng dụng web đơn trang (SPA / PWA) chạy 100% ngoại tuyến trên trình duyệt và GitHub Pages, không cần máy chủ backend. Dữ liệu lưu trong `LocalStorage`, sao lưu tự động sang `IndexedDB`, đồng bộ đa thiết bị qua **Google Drive (`appDataFolder`) mã hóa đầu-cuối Web Crypto**, và xuất/nhập được qua JSON hoặc CSV cho từng phân hệ.

---

## 1. Tính năng nổi bật (v1.6.1)

- **Chọn người nhanh 1 chạm & Nhắc trùng ca ngày liền kề (v1.6.0–v1.6.1):**
  - Tại Menu `1. Lịch gác`, hộp thoại chọn người hiển thị dạng bảng gọn **1 hàng/quân nhân** (`Tên`, `Nhóm`, `Điểm ưu tiên`, nút pill mở `Lý do` gọn 2–3 từ, nút `Phân công`); **bấm trực tiếp vào tên** ứng viên hợp lệ là phân công ngay; danh sách **Không đề xuất / Không đủ điều kiện** luôn hiển thị sẵn ở 1 section riêng bên dưới.
  - **Nhắc trùng ca ngày liền kề:** Nếu quân nhân vừa trực đúng ca đó ngày hôm trước/hôm sau (kể cả qua ranh giới chuyển tháng), thuật toán tránh xếp trùng và hộp thoại tự đẩy xuống section dưới kèm nhắc màu cam.
  - Bổ sung nhóm đối tượng song song với Khu GĐ: **Sĩ quan (SQ)** chỉ gác **Ca 7–Ca 11**, **QNCN** và **Chiến sĩ (CS)** gác đủ 11 ca.
  - **Luật Khu GĐ mới (Ca 5–Ca 11, từ 15:30 đến hết 06:00 sáng hôm sau):** Người thuộc GĐ lẻ nghỉ Ca 5–Ca 11 ngày lẻ (SQ GĐ lẻ nghỉ trọn phiên ngày lẻ đến 06:00 sáng ngày chẵn); GĐ chẵn tương tự vào ngày chẵn.
  - **Chọn ca đảm nhiệm theo từng quân nhân & Định mức theo ca khả dụng:** Mục mở rộng tick chọn ca đảm nhiệm (có nút chọn nhanh cho người bận sáng/chiều) tại Menu `3. Quản lý`, đồng bộ Xuất/Nhập CSV và tự chia định mức công bằng theo từng ca khả dụng.
  - **Lịch Nghỉ phép / Công tác mở 1 đầu & cho phép Sửa:** Hỗ trợ nhập chỉ `Từ ngày` (chưa rõ ngày về) hoặc chỉ `Đến ngày`, và thêm nút **Sửa** trực tiếp từng đợt nghỉ đã thêm.

- **Đồng bộ Google Drive mã hóa đầu-cuối & Auto-Sync nền (v1.5.0–v1.5.1):** Tích hợp lớp mã hóa **Web Crypto API** (`PBKDF2-SHA256` **600.000 vòng** + **Domain Separation** + `AES-256-GCM`, Salt 16B & IV 12B ngẫu nhiên mỗi lần sao lưu, định dạng `LG-ENC-V2` tương thích ngược `LG-ENC-V1`) mã hóa toàn bộ dữ liệu trước khi tải lên thư mục riêng tư `appDataFolder` (`lich_gac_backup_enc.json`), gia hạn phiên tự động qua Cloudflare Worker, phát hiện xung đột 2 chiều có hộp thoại chọn bản giữ lại, và **Auto-Sync nền mỗi 1 giờ** (ưu tiên thao tác đồng bộ thủ công, dừng an toàn khi phát hiện xung đột).

- **Quản lý quân nhân trọn vòng đời & Batch Edit cho Mobile (v1.4.0):** Chuyển nhanh `Đang gác ⇄ Ngừng gác (Inactive)` tự đẩy xuống cuối bảng, xóa mềm bảo toàn lịch sử & Hard Delete an toàn trên app (không tái sử dụng Unique ID), chế độ **Sửa nhanh trên bảng** phân biệt Tap và Swipe trên điện thoại, cảnh báo trùng tên khi thêm mới/nhập CSV, tự động xóa danh sách mẫu khi Import CSV lần đầu và hỗ trợ cột mở rộng (`Đơn vị`, `Năm sinh`, `Chức vụ`...).

- **Logo Khiên Trực và giao diện chuẩn tác nghiệp (v1.3.0):** Bộ icon PWA mới sắc nét ở cỡ `16–512 px`, hệ thống icon SVG nội tuyến `js/icons.js` (không dùng emoji), hỗ trợ điều hướng bàn phím WCAG 2.2 AA (`:focus-visible`, khóa focus trong Modal, mở ô ca bằng `Enter`/`Space`), đánh dấu dòng **Hôm nay** kèm nút nhảy nhanh, thẻ hướng dẫn tạo lịch khi tháng trống và chạm ô Heatmap Tab `2. Tổng hợp` để xem ngày trực chi tiết.
- **PWA và tự động cập nhật:** Cài được như ứng dụng trên Android, có hướng dẫn lưu ra màn hình chính trên iOS Safari, và hiện banner tự tải lại sau 3 giây khi có bản mới.
- **Giao diện tối ưu cho Mobile và Desktop:**
  - Thanh trên cùng giữ các nút chính (`Tạo lịch`, `Cân đối`, `Hoàn tác`, `Làm lại`, `Hôm nay`), ẩn dải KPI ở Tab `3. Quản lý` và `4. Thông tin`, và gom nút xuất CSV tổng hợp, sao lưu/nhập JSON, in lịch vào Tab `4. Thông tin`.
  - Thanh điều hướng 4 mục (`1. Lịch gác`, `2. Tổng hợp`, `3. Quản lý`, `4. Thông tin`) ghim ở đầu trang trên Desktop/Landscape và cố định ở cạnh dưới trên Mobile/Portrait.
  - Tab `3. Quản lý` mặc định thu gọn khối Nghỉ phép và Cấu hình ca; tiêu đề cột bảng dùng nền đặc chống chồng chữ khi cuộn.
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
