# Hướng dẫn sử dụng Lịch Gác (ĐPNE03)

## 1. Bố cục điều hướng
- **Trên máy tính và màn hình ngang:** Thanh 5 nút (`1. Lịch gác`, `2. Tổng hợp`, `3. Công việc`, `4. Quản lý`, `5. Thông tin`) ghim cố định ở đầu trang khi cuộn bảng lịch.
- **Trên điện thoại và màn hình dọc:** Thanh 5 nút chuyển xuống cạnh dưới màn hình, bỏ đánh số; **chỉ tab đang mở (Active) hiển thị tên đầy đủ**, các tab còn lại thu gọn viết tắt (`LG`, `TH`, `CV`, `QL`, `TT`) kèm icon ở trên để dễ bấm bằng một tay.

---

## 2. Quy trình lập lịch và điều phối hàng tháng

### Bước 1: Kiểm tra quân số, nghỉ phép và giờ ca (`4. Quản lý`)
1. **Quân số mở, Đối tượng & Ca đảm nhiệm:** Bấm **+ Thêm quân nhân** để thêm người mới, chọn **Đối tượng** (`Sĩ quan` chỉ gác Ca 7–11; `QNCN` và `Chiến sĩ` gác đủ 11 ca) và **Nhóm khu gia đình** (GĐ lẻ nghỉ Ca 5–Ca 11 ngày lẻ đến hết 06:00 sáng ngày chẵn; GĐ chẵn tương tự vào ngày chẵn). Mở rộng mục **Chọn ca đảm nhiệm** (hoặc bấm trực tiếp vào badge số ca trên bảng) để tick/bỏ tick từng ca cho quân nhân bận công việc sáng/chiều.
2. **Sửa hàng loạt bằng Excel:**
   - Bấm **Xuất CSV** để tải file danh sách quân nhân (gồm cột `Đối tượng`, `Nhóm`, `Ca đảm nhiệm`, trạng thái và các trường mở rộng).
   - Mở bằng Excel hoặc Google Sheets, chỉnh sửa thông tin rồi lưu dạng CSV UTF-8.
   - Bấm **Nhập CSV** để cập nhật toàn bộ danh sách. Bấm `Ctrl+Z` để hoàn tác nếu cần.
3. **Nghỉ phép và công tác (hỗ trợ mở 1 đầu & Sửa):** Nhập khoảng ngày nghỉ cho từng quân nhân — có thể **chỉ nhập Từ ngày** (bỏ trống Đến ngày nếu chưa rõ ngày về) hoặc chỉ nhập Đến ngày. Bấm nút **Sửa** ngay trên từng đợt nghỉ để điều chỉnh thông tin hoặc bổ sung ngày kết thúc khi cần.
4. **Cấu hình ca trực:** Chọn nhanh **11 ca/ngày** hoặc **6 ca/ngày**, bật/tắt từng ca, hoặc sửa trực tiếp **Giờ bắt đầu**, **Giờ kết thúc**, **Phân loại** và cờ **Miễn GĐ** (mặc định bật cho Ca 5–Ca 11).

### Bước 2: Tạo lịch và điều chỉnh (`1. Lịch gác`)
- Bấm **Tạo lịch** trên thanh công cụ (hoặc nút **Tạo lịch tháng này ngay** ở thẻ hướng dẫn khi tháng còn trống).
- Bấm **Hôm nay** để chuyển nhanh về tháng hiện tại và cuộn tới dòng ngày hôm nay.
- **Phân công nhanh & xử lý việc đột xuất:** Bấm vào ô ca trực (hoặc nhấn `Enter`), hệ thống mở bảng chọn người dạng **1 hàng/người** (`Tên`, `Nhóm`, `Điểm ưu tiên`, nút pill mở `Lý do`, nút `Phân công`) — bạn có thể **bấm trực tiếp vào tên** ứng viên hợp lệ để phân công ngay. Người vừa trực cùng ca ở ngày liền kề hoặc không đủ điều kiện được tự động đẩy xuống section bên dưới (có thể bấm **Vẫn chọn** hoặc **Ghi đè** khi thật sự cần thiết). Bấm **Cân đối từ ngày...** để chia lại phần cuối tháng.
- **Đổi ca trực tiếp:** Bật **Đổi ca (2 click)**, bấm ca thứ nhất, rồi bấm ca thứ hai để kiểm tra quy định và xác nhận.

### Bước 3: Đối chiếu công bằng (`2. Tổng hợp`)
- Dùng dropdown **Phân nhóm** để xem theo **Đối tượng (SQ / QNCN / CS)** *(mặc định)*, **Nhóm Khu GĐ**, **Ca đảm nhiệm** hoặc **Tất cả**, với chỉ số công bằng và `TB / Min–Max` riêng cho từng nhóm (tự loại bỏ người nghỉ trọn kỳ và người không đảm nhiệm ca).
- Dùng dropdown **Xem cá nhân** để xem thẻ tổng hợp riêng cho **1 quân nhân cụ thể** kèm **so sánh chênh lệch trực tiếp với tháng liền trước**.
- Bấm hoặc chạm trực tiếp vào từng ô trong bảng (trên cả điện thoại và máy tính) để mở hộp thoại xem danh sách ngày đã trực khung giờ đó.
- Mỗi bảng có nút **Xuất CSV** riêng ở góc trên bên phải.

### Bước 4: Phân công & theo dõi công việc (`3. Công việc`)
1. **Quản lý đầu mục & Giao việc nhanh:** Bấm **+ Giao việc** để chọn đầu mục có sẵn hoặc gõ tên công việc mới (hệ thống tự cảnh báo/gợi ý nếu trùng hoặc tương tự đầu mục đã có). Bấm **Đầu mục** để đổi tên, ẩn/khôi phục hoặc xóa đầu mục.
2. **Gợi ý người đảm nhiệm thông minh:** Chọn ngày và khung giờ đối chiếu lịch gác (*Cả ngày*, *Sáng/Trưa/Chiều/Tối*, hoặc *Giờ hiện tại*). Danh sách chọn người tự chia 3 nhóm:
   - **1. Đề xuất ưu tiên:** Chiến sĩ xếp trước QNCN, ưu tiên người chưa được cắt trong ngày/tuần và ít làm công việc đó nhất.
   - **2. Đang bận:** Người đang gác, nghỉ phép hoặc công tác được đánh dấu rõ để tránh cắt trùng (vẫn tích chọn được nếu cần).
   - **3. Sĩ quan (Danh mục riêng):** Tách riêng ở dưới cùng, không gợi ý tự động nhưng vẫn giao việc và thống kê bình thường.
3. **Theo dõi Tuần / Tháng & Xuất CSV:** Chuyển nhanh giữa **Theo Tuần (T2–CN)** và **Theo Tháng**, lọc theo đầu mục hoặc đối tượng, bấm vào tên quân nhân để xem lịch sử việc cá nhân và bấm **Xuất CSV công việc** để tải báo cáo Excel.

---

## 3. Cài đặt thành ứng dụng trên điện thoại (PWA)
- **Trên Android (Chrome hoặc Edge):** Mở trang GitHub Pages, bấm nút **Lưu ứng dụng** trên banner gợi ý, hoặc mở menu trình duyệt và chọn **Cài đặt ứng dụng**.
- **Trên iPhone và iPad (iOS Safari):** Mở trang trên Safari, bấm nút **Chia sẻ (Share)** ở thanh dưới, chọn **Thêm vào MH chính (Add to Home Screen)**, rồi bấm **Thêm**.
- Khi có phiên bản mới, ứng dụng hiện thông báo ở đầu trang và tự tải lại sau 3 giây.
