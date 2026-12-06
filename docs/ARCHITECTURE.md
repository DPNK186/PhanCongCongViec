# Kiến trúc kỹ thuật Lịch Gác (ĐPNE03)

## 1. Kiến trúc tổng thể (Offline-First SPA + PWA)

Ứng dụng chạy hoàn toàn trên trình duyệt của người dùng và không dùng máy chủ API:
- **Tầng dữ liệu (`js/constants.js`, `js/state.js`):** Quản lý trạng thái qua `HistoryManager` (Undo/Redo 50 bước), lưu vào `LocalStorage` và sao lưu vào `IndexedDB`.
- **Tầng thuật toán (`js/scheduler.js`, `js/advisory.js`):** Kiểm tra ràng buộc cứng/mềm, tính định mức quy đổi, tối ưu lịch 2 giai đoạn và chấm điểm ứng viên thay ca.
- **Tầng trao đổi dữ liệu (`js/export.js`):** Đọc/ghi JSON sao lưu và xuất/nhập CSV chuẩn RFC-4180 có UTF-8 BOM (`\uFEFF`) cho Microsoft Excel.
- **Tầng giao diện và PWA (`index.html`, `css/styles.css`, `js/icons.js`, `js/ui.js`, `js/pwa.js`, `js/app.js`):** Dùng bộ icon SVG nội tuyến `js/icons.js` (100% offline), thanh điều hướng ghim trên cùng ở Desktop/Landscape và cố định dưới đáy ở Mobile/Portrait, kèm Service Worker tự động cập nhật.

---

## 2. Mô hình dữ liệu (`State`)

```json
{
  "version": 2,
  "currentYear": 2026,
  "currentMonth": 11,
  "personnel": [
    {
      "id": "p01",
      "name": "Nguyễn Văn An",
      "group": "family_even",
      "dutyStartDate": "",
      "dutyEndDate": "",
      "note": ""
    }
  ],
  "absences": [
    {
      "id": "ab_...",
      "memberId": "p01",
      "type": "leave",
      "startDate": "2026-11-10",
      "endDate": "2026-11-12",
      "note": "Phép năm"
    }
  ],
  "settings": {
    "activeSlotIds": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    "customSlots": [ ... ],
    "minRestHours": 4,
    "maxShiftsPerDay": 1,
    "theme": "light"
  },
  "schedules": {
    "2026-11": {
      "entries": { "1_1": { "day": 1, "slotId": 1, "memberId": "p01", "locked": false, "forced": false, "relaxedRest": false } },
      "generatedAt": "...",
      "warnings": []
    }
  }
}
```

### Quy ước thời gian các ca (`customSlots`)
Mỗi ca lưu `startTime` (`HH:MM`), `endTime` (`HH:MM`), `category` (`day` | `evening` | `night`) và `isFamilyRestWindow`.
- Mốc đầu ngày trực neo theo `startTime` của Ca 1 (mặc định `06:00` = `360` phút).
- Mọi giờ nhỏ hơn mốc này được cộng `1440` phút để tính là rạng sáng ngày hôm sau trong cùng chu kỳ trực 24h. Nhờ vậy, `getGapMinutes` tính đúng khoảng nghỉ qua nửa đêm (ví dụ Ca 11 kết thúc `06:00` sáng hôm sau giáp Ca 1 bắt đầu `06:00` ngày kế tiếp có khoảng nghỉ là `0` phút).

---

## 3. Toán học công bằng và bộ tối ưu

### 3.1. Định mức quy đổi (`computeFairnessStats`)
- $\text{RosterDays}_i$: số ngày trong tháng nằm trong `[dutyStartDate, dutyEndDate]`.
- $\text{AbsenceDays}_i$: số ngày duy nhất (đã khử trùng lặp) có `leave` hoặc `duty` nằm trong $\text{RosterDays}_i$.
- $\text{ActiveDays}_i = \text{RosterDays}_i - \text{AbsenceDays}_i$.
- Định mức chuẩn:
  $$\text{TargetShifts}_i = \text{TotalScheduledSlots} \times \frac{\text{ActiveDays}_i}{\sum_k \text{ActiveDays}_k}$$
- Với các ca gắn cờ `isFamilyRestWindow` (mặc định Ca 5 và Ca 6 `15:30–21:30`), định mức riêng tính theo số ngày hợp lệ không vướng miễn khu gia đình ($\text{EligibleEveningDays}_i$).

### 3.2. Bộ tối ưu 2 giai đoạn (`generateSchedule`)
1. **Khởi tạo Greedy theo chi phí:** Xếp các ca có ràng buộc chặt trước (`evening`, rồi `night`, rồi `day`), chọn ứng viên không vi phạm ràng buộc cứng có mức tăng chi phí mục tiêu nhỏ nhất. Khi thiếu quân số nghiêm trọng, thuật toán chỉ nới lỏng ngưỡng `min_rest_gap` (vẫn giữ cứng phép, công tác, ngoài thời gian gác, Khu GĐ và trùng giờ) rồi gắn cờ cảnh báo.
2. **Tinh chỉnh Local Search (800 đến 2.200 bước với PRNG cố định):** Đổi người 1 ca hoặc hoán đổi 2 ca trên các ô chưa khóa để giảm phương sai số ca, độ lệch tối đa, phương sai giờ trực, ca đêm, ca từng khung giờ và phạt mệt mỏi.

---

## 4. Vòng đời PWA và cập nhật tự động (`sw.js`, `js/pwa.js`)

1. Service Worker precache toàn bộ giao diện, script và bộ icon `assets/`.
2. Khi có phiên bản mới trên GitHub Pages, `reg.installing` chuyển sang `installed` trong khi vẫn có `controller` cũ, và `js/pwa.js` mở banner đếm ngược 3 giây ở đầu trang.
3. Hết 3 giây (hoặc khi người dùng bấm **Tải lại ngay**), trang gửi `{ type: 'SKIP_WAITING' }` tới worker mới và tải lại 1 lần.
