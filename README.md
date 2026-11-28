# Điều Phối Ca Trực Thông Minh (Cắt Gác Công Bằng)

Ứng dụng web đơn trang (SPA) chạy **100% offline-first trực tiếp trên trình duyệt** (hoặc xuất bản tĩnh lên **GitHub Pages**), không cần máy chủ backend hay kết nối mạng. Lưu trữ bền vững bằng `LocalStorage` kết hợp sao lưu `IndexedDB`, hỗ trợ xuất/nhập JSON và xuất báo cáo CSV mở chuẩn tiếng Việt trong Excel.

---

## 1. Tính năng nổi bật

- **Quân số mở & Thời gian thực hiện gác:** Khởi tạo mặc định 13 người (4 Khu GĐ ngày chẵn, 5 Khu GĐ ngày lẻ, 4 Tiêu chuẩn), cho phép **thêm/sửa/xóa** linh hoạt và cấu hình **Ngày bắt đầu gác** / **Ngày kết thúc gác** cho từng người.
- **Quy tắc Khu gia đình chẵn/lẻ:**
  - `family_even`: Miễn trực khung `15:30 - 21:30` (Ca 5 & Ca 6) vào ngày chẵn (`ngày % 2 === 0`).
  - `family_odd`: Miễn trực khung `15:30 - 21:30` (Ca 5 & Ca 6) vào ngày lẻ (`ngày % 2 !== 0`).
- **Linh hoạt 11 ca (24/24) hoặc 6 ca/ngày:** Bật đủ 11 khung giờ hoặc chuyển nhanh sang chế độ 6 ca/ngày / tùy chọn từng khung giờ bằng checkbox, cùng thời gian nghỉ tối thiểu giữa 2 ca (mặc định 4 giờ, tính chính xác cả ranh giới qua nửa đêm Ca 11 → Ca 1).
- **Nghỉ phép & Công tác không tính thiếu ca:** Tự động chặn phân ca vào ngày nghỉ và quy đổi định mức theo tỷ lệ ngày khả dụng thực tế (`ActiveDays`).
- **Bảng Tổng Hợp Theo Từng Khung Giờ × Quân Nhân:** Đối chiếu minh bạch số ca và số giờ tại từng khung giờ (Tháng hiện tại hoặc Tích lũy nhiều tháng), kèm dòng Trung bình và Min–Max giúp tránh hơn thua.
- **Đổi ca trực tiếp 2 click & Gợi ý thay ca đột xuất:** Kiểm tra ràng buộc tức thời, xếp hạng ứng viên thay thế bằng điểm ưu tiên kèm lời giải thích tiếng Việt và nút **Cân bằng lại các ca sau** từ ngày `D + 1`.

---

## 2. Cách chạy & kiểm thử cục bộ

1. **Chạy trực tiếp (không cần cài đặt):** Mở trực tiếp file `index.html` bằng trình duyệt Chrome / Edge / Firefox.
2. **Chạy kiểm thử thuật toán (yêu cầu Node.js):**
   ```bash
   node tests/verify.js
   ```

---

## 3. Hướng dẫn đưa lên GitHub Pages (3 bước)

1. Tạo repository mới trên GitHub và đẩy toàn bộ mã nguồn trong thư mục này lên nhánh `main`.
2. Vào **Settings → Pages → Build and deployment**, ở mục **Source** chọn **GitHub Actions** (file workflow `.github/workflows/pages.yml` và `.nojekyll` đã được cấu hình sẵn).
3. Mở đường dẫn GitHub Pages được cấp trên máy tính của chỉ huy/trực ban để sử dụng.

---

## 4. Giải thích toán học Công bằng & Chấm điểm Gợi ý

### 4.1. Định mức công bằng quy đổi (Prorated Fair Targets)
Với mỗi quân nhân $i$ trong tháng có $N$ ngày:
- $\text{RosterDays}_i$: số ngày trong tháng nằm trong khoảng `[dutyStartDate, dutyEndDate]`.
- $\text{UnavailableDays}_i$: số ngày nghỉ phép hoặc công tác nằm trong $\text{RosterDays}_i$ (đã khử trùng lặp).
- $\text{ActiveDays}_i = \text{RosterDays}_i - \text{UnavailableDays}_i$.

Định mức ca trực chuẩn của quân nhân $i$:
$$\text{TargetShifts}_i = \text{TotalScheduledSlots} \times \frac{\text{ActiveDays}_i}{\sum_k \text{ActiveDays}_k}$$

Với các ca thuộc khung miễn khu gia đình (`15:30 - 21:30`, Ca 5 & Ca 6), mẫu số được tính theo số ngày không vướng lịch miễn khu gia đình của từng người ($\text{EligibleEveningDays}_i$) để đảm bảo nhóm tiêu chuẩn và các ngày trực hợp lệ được chia đều công bằng.

### 4.2. Hàm mục tiêu tối ưu (2 giai đoạn: Greedy + Local Search)
Bộ tối ưu cực tiểu hóa tổng chi phí mất cân bằng:
- Độ lệch tổng số ca so với $\text{TargetShifts}_i$ (bình phương và cực đại).
- Độ lệch tổng giờ trực so với $\text{TargetHours}_i$.
- Độ lệch theo nhóm ca Đêm / Chiều-Tối / Ngày và độ lệch tại **từng khung giờ riêng lẻ** (`Ca 1..Ca 11`).
- Phạt mệt mỏi: trực 2 ca cùng ngày, trực ca đêm 2 ngày liên tiếp, khoảng nghỉ ngắn (< 8h / < 12h).

### 4.3. Điểm ưu tiên gợi ý thay ca đột xuất (`Priority Score`)
$$\text{Score}_u = 50 + 32\Delta_{\text{ca}} + 8\Delta_{\text{giờ}} + 22\Delta_{\text{khung\_giờ}} + 16\Delta_{\text{nhóm\_ca}} + 1.2\min(24, \text{RestHours}_u) - \text{Penalty}_{\text{mệt\_mỏi}}$$
Trong đó các ứng viên vi phạm bất kỳ ràng buộc cứng nào (nghỉ phép, công tác, ngoài thời gian gác, khu gia đình chẵn/lẻ, trùng giờ, thiếu thời gian nghỉ tối thiểu) bị loại khỏi danh sách hợp lệ và tách riêng vào mục kiểm tra ghi đè quản trị.
