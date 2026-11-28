# Hướng dẫn Sử dụng — Lịch Gác (ĐPNE03)

## 1. Bố cục Điều hướng
- **Trên máy tính / màn hình ngang:** Thanh 4 nút (`1. Lịch gác`, `2. Tổng hợp`, `3. Quản lý`, `4. Thông tin`) được ghim cố định ở phía trên khi bạn cuộn bảng lịch dài.
- **Trên điện thoại / màn hình dọc:** Thanh 4 nút chuyển xuống **cố định ở cạnh dưới màn hình** giống ứng dụng di động để thao tác một tay nhanh và không bao giờ bị mất khi cuộn.

---

## 2. Quy trình Lập lịch & Điều phối Hàng tháng

### Bước 1: Kiểm tra Quân số, Nghỉ phép & Giờ Ca (`3. Quản lý`)
1. **Quân số mở:** Thêm người mới, hoặc bấm **Sửa** để đặt **Ngày bắt đầu gác** / **Ngày kết thúc gác** khi có quân nhân chuyển đến/thôi gác giữa tháng (không nên xóa hẳn người cũ để bảo toàn lịch sử thống kê các tháng trước).
2. **Sửa hàng loạt bằng Excel (Mass Edit):**
   - Bấm **Xuất CSV quân nhân** để tải file `quan-nhan.csv`.
   - Mở bằng Excel/Google Sheets, chỉnh sửa hàng loạt tên, nhóm (`family_even` / `family_odd` / `standard` hoặc ghi `GĐ Chẵn` / `GĐ Lẻ` / `Tiêu chuẩn`), ngày bắt đầu/kết thúc gác (`YYYY-MM-DD` hoặc `DD/MM/YYYY`), lưu lại dạng CSV UTF-8.
   - Bấm **Nhập CSV quân nhân** để cập nhật toàn bộ danh sách (hỗ trợ Hoàn tác bằng `Ctrl+Z` nếu nhầm).
3. **Nghỉ phép & Công tác:** Nhập khoảng ngày nghỉ cho từng quân nhân. Ngày nghỉ được tự động miễn trực và trừ khỏi ngày công chuẩn (không bị tính thiếu ca).
4. **Cấu hình Ca trực:** Chọn nhanh **11 ca/ngày** hoặc **6 ca/ngày**, tick bật/tắt từng ca và có thể sửa trực tiếp **Giờ bắt đầu**, **Giờ kết thúc**, **Phân loại (Ngày/Chiều-Tối/Đêm)** hoặc cờ **Miễn GĐ** cho từng ca.

### Bước 2: Sinh lịch & Điều chỉnh (`1. Lịch gác`)
- Bấm **Sinh lịch tự động** trên thanh trên cùng.
- **Xử lý việc đột xuất:** Bấm vào ô ca trực bị khuyết/bận → bấm **Rút khỏi ca (Việc đột xuất)** → chọn ứng viên được chấm **Điểm ưu tiên cao nhất** trong bảng gợi ý → bấm **Cân bằng lại từ ngày D+1** nếu muốn chia lại phần cuối tháng.
- **Đổi ca trực tiếp:** Bật **Đổi ca trực tiếp (2 click)** → bấm ca 1 → bấm ca 2 → xem kiểm tra vi phạm & chênh lệch công bằng rồi xác nhận.

### Bước 3: Đối chiếu Công bằng (`2. Tổng hợp`)
- Xem **Bảng Tổng Hợp Theo Khung Giờ × Quân Nhân** theo chế độ **Tháng hiện tại** hoặc **Tích lũy các tháng đã lưu** (di chuột vào từng ô để xem danh sách ngày cụ thể đã gác khung giờ đó).
- Mỗi bảng đều có nút **Xuất CSV** độc lập ngay tại góc trên bên phải của phân khu đó.

---

## 3. Cài đặt thành Ứng dụng trên Điện thoại (PWA)
- **Trên Android (Chrome / Edge):** Mở trang GitHub Pages → bấm nút **Lưu ứng dụng** trên banner gợi ý (hoặc menu `⋮` → *Cài đặt ứng dụng*).
- **Trên iPhone / iPad (iOS Safari):** Mở trang trên **Safari** → bấm nút **Chia sẻ (Share)** ở thanh dưới → chọn **Thêm vào MH chính (Add to Home Screen)** → bấm **Thêm**.
- Khi tác giả cập nhật phiên bản mới, ứng dụng sẽ hiện banner thông báo và **tự động tải lại sau 3 giây** để bạn luôn có bản mới nhất.
