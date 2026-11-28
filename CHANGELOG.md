# Changelog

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
