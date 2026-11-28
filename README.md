# Lịch Gác — Điều Phối Ca Trực Thông Minh (v1.2.0 · ĐPNE03)

Ứng dụng web đơn trang (SPA / PWA) chạy **100% offline-first trực tiếp trên trình duyệt** và **GitHub Pages**, không cần máy chủ backend. Lưu trữ bền vững qua `LocalStorage` kết hợp sao lưu `IndexedDB`, hỗ trợ xuất/nhập JSON & CSV độc lập cho từng phân hệ.

---

## 1. Tính năng nổi bật (v1.2.0)

- **PWA & Tự động cập nhật thông minh:** Cài được như ứng dụng trên Android, có banner gợi ý Lưu ra màn hình chính trên iOS Safari, bộ icon đồng bộ `Lịch Gác / ĐPNE03` và banner tự động tải lại sau **3 giây** khi có phiên bản mới.
- **Giao diện tối ưu cho Mobile & Desktop:**
  - Thanh điều khiển trên cùng siêu gọn (`Tạo lịch`, `Cân đối`, `Hoàn tác/Làm lại`), dải KPI mảnh và tự ẩn tại Tab `3. Quản lý` và `4. Thông tin`; các nút CSV Tổng hợp / Sao lưu JSON / Nhập JSON / In lịch được gom gọn về Tab `4. Thông tin`.
  - Desktop/Landscape: Thanh điều hướng 4 mục (`1. Lịch gác`, `2. Tổng hợp`, `3. Quản lý`, `4. Thông tin`) ghim cố định ở đầu trang; Mobile/Portrait: ghim **cố định dưới đáy màn hình**.
  - Tab `3. Quản lý` sử dụng các khối **Expandable** (thu gọn mặc định, bấm mới bung form/chi tiết), tiêu đề cột bảng dùng nền đặc chống chồng lấp khi cuộn.
- **Cân bằng Cuối tuần (T7/CN) Liên tháng & Ranh giới chuyển tháng:** Khi sinh lịch mới, thuật toán tự động đọc dữ liệu tháng liền trước (nếu đã lưu) để bù trừ chênh lệch ca cuối tuần và đảm bảo đủ giờ nghỉ qua ranh giới ngày cuối tháng trước → ngày mùng 1 tháng mới.
- **Quân số mở & Xuất/Nhập CSV hàng loạt:** Mặc định 13 người (4 Khu GĐ chẵn, 5 Khu GĐ lẻ, 4 Tiêu chuẩn), thêm/bớt linh hoạt, đặt `Ngày bắt đầu/kết thúc gác`, hỗ trợ **Xuất CSV** & **Nhập CSV quân nhân** sửa hàng loạt trên Excel.
- **Tùy chỉnh khung giờ từng ca trực:** Bật đủ 11 ca (24/24) hoặc 6 ca/ngày, chỉnh trực tiếp **giờ bắt đầu, giờ kết thúc, phân loại, miễn Khu GĐ** cho từng ca.
- **Nghỉ phép & Công tác không tính thiếu ca:** Tự động chặn phân ca vào ngày nghỉ và quy đổi định mức theo tỷ lệ `ActiveDays`.
- **Bảng Tổng Hợp Theo Từng Khung Giờ × Quân Nhân:** Đối chiếu minh bạch theo Tháng hiện tại hoặc Tích lũy nhiều tháng, kèm Trung bình và Min–Max giúp tránh hơn thua.
- **Đổi ca 2 click & Gợi ý thay ca đột xuất:** Kiểm tra ràng buộc tức thời, xếp hạng ứng viên kèm lời giải thích tiếng Việt và nút **Cân bằng lại các ca sau** từ ngày `D + 1`.

---

## 2. Tài liệu chi tiết

- [GEMINI.md](GEMINI.md) — Hướng dẫn nhanh kiến trúc và quy ước dành cho AI Agent tiếp tục phát triển.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Mô hình dữ liệu, toán học định mức công bằng và vòng đời PWA.
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — Hướng dẫn thao tác chi tiết và cách cài PWA trên iOS / Android.

---

## 3. Cách chạy & kiểm thử cục bộ

1. **Mở trực tiếp:** Mở file `index.html` bằng trình duyệt bất kỳ (hoặc truy cập link GitHub Pages).
2. **Chạy kiểm thử tự động (Node.js):**
   ```bash
   node tests/verify.js
   ```
