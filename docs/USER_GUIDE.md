# Hướng dẫn sử dụng Lịch Gác (ĐPNE03)

## 1. Bố cục điều hướng
- **Trên máy tính và màn hình ngang:** Thanh 4 nút (`1. Lịch gác`, `2. Tổng hợp`, `3. Quản lý`, `4. Thông tin`) ghim cố định ở đầu trang khi cuộn bảng lịch.
- **Trên điện thoại và màn hình dọc:** Thanh 4 nút chuyển xuống cạnh dưới màn hình để bấm nhanh bằng một tay.

---

## 2. Quy trình lập lịch và điều phối hàng tháng

### Bước 1: Kiểm tra quân số, nghỉ phép và giờ ca (`3. Quản lý`)
1. **Quân số mở:** Bấm **+ Thêm quân nhân** để thêm người mới, hoặc bấm **Sửa** để đặt **Ngày bắt đầu gác** và **Ngày kết thúc gác** khi có người chuyển đến hoặc thôi gác giữa tháng. Giữ lại người cũ giúp bảo toàn lịch sử thống kê các tháng trước.
2. **Sửa hàng loạt bằng Excel:**
   - Bấm **Xuất CSV** để tải file danh sách quân nhân.
   - Mở bằng Excel hoặc Google Sheets, sửa tên, nhóm (`family_even`, `family_odd`, `standard` hoặc `GĐ Chẵn`, `GĐ Lẻ`, `Tiêu chuẩn`), ngày bắt đầu/kết thúc gác (`YYYY-MM-DD` hoặc `DD/MM/YYYY`), rồi lưu dạng CSV UTF-8.
   - Bấm **Nhập CSV** để cập nhật toàn bộ danh sách. Bấm `Ctrl+Z` để hoàn tác nếu cần.
3. **Nghỉ phép và công tác:** Nhập khoảng ngày nghỉ cho từng quân nhân. Hệ thống không xếp ca vào ngày nghỉ và tự trừ ngày nghỉ khỏi định mức.
4. **Cấu hình ca trực:** Chọn nhanh **11 ca/ngày** hoặc **6 ca/ngày**, bật/tắt từng ca, hoặc sửa trực tiếp **Giờ bắt đầu**, **Giờ kết thúc**, **Phân loại** và cờ **Miễn GĐ**.

### Bước 2: Tạo lịch và điều chỉnh (`1. Lịch gác`)
- Bấm **Tạo lịch** trên thanh công cụ (hoặc nút **Tạo lịch tháng này ngay** ở thẻ hướng dẫn khi tháng còn trống).
- Bấm **Hôm nay** để chuyển nhanh về tháng hiện tại và cuộn tới dòng ngày hôm nay.
- **Xử lý việc đột xuất:** Bấm vào ô ca trực (hoặc chọn ô bằng phím `Tab` rồi nhấn `Enter`), bấm **Rút khỏi ca (Việc đột xuất)**, chọn ứng viên có điểm ưu tiên cao nhất trong danh sách gợi ý, rồi bấm **Cân đối từ ngày...** nếu muốn chia lại phần cuối tháng.
- **Đổi ca trực tiếp:** Bật **Đổi ca (2 click)**, bấm ca thứ nhất, rồi bấm ca thứ hai để kiểm tra quy định và xác nhận.

### Bước 3: Đối chiếu công bằng (`2. Tổng hợp`)
- Xem bảng **Tổng hợp ca theo khung giờ và quân nhân** theo **Tháng hiện tại** hoặc **Tích lũy các tháng**.
- Bấm hoặc chạm trực tiếp vào từng ô trong bảng (trên cả điện thoại và máy tính) để mở hộp thoại xem danh sách ngày đã trực khung giờ đó.
- Mỗi bảng có nút **Xuất CSV** riêng ở góc trên bên phải.

---

## 3. Cài đặt thành ứng dụng trên điện thoại (PWA)
- **Trên Android (Chrome hoặc Edge):** Mở trang GitHub Pages, bấm nút **Lưu ứng dụng** trên banner gợi ý, hoặc mở menu trình duyệt và chọn **Cài đặt ứng dụng**.
- **Trên iPhone và iPad (iOS Safari):** Mở trang trên Safari, bấm nút **Chia sẻ (Share)** ở thanh dưới, chọn **Thêm vào MH chính (Add to Home Screen)**, rồi bấm **Thêm**.
- Khi có phiên bản mới, ứng dụng hiện thông báo ở đầu trang và tự tải lại sau 3 giây.
