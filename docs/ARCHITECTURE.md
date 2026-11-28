# Kiến trúc Kỹ thuật — Lịch Gác (ĐPNE03)

## 1. Kiến trúc Tổng thể (Offline-First SPA + PWA)

Ứng dụng vận hành hoàn toàn trên trình duyệt của người dùng (không phụ thuộc API server):
- **Tầng dữ liệu (`js/constants.js`, `js/state.js`):** Quản lý trạng thái bất biến qua `HistoryManager` (Undo/Redo 50 bước), tự động lưu vào `LocalStorage` và đồng bộ bản sao vào `IndexedDB`.
- **Tầng thuật toán (`js/scheduler.js`, `js/advisory.js`):** Thực thi kiểm tra ràng buộc cứng/mềm, tính định mức công bằng quy đổi, tối ưu lịch 2 giai đoạn và chấm điểm gợi ý thay ca.
- **Tầng trao đổi dữ liệu (`js/export.js`):** Đọc/ghi JSON sao lưu và xuất/nhập CSV chuẩn RFC-4180 có UTF-8 BOM (`\uFEFF`) để mở tiếng Việt chuẩn trên Microsoft Excel.
- **Tầng giao diện & PWA (`index.html`, `css/styles.css`, `js/ui.js`, `js/pwa.js`, `js/app.js`):** Kết xuất responsive thích ứng Desktop/Landscape (thanh điều hướng dính trên cùng) và Mobile/Portrait (thanh điều hướng cố định dưới đáy), kèm Service Worker offline và tự động cập nhật.

---

## 2. Mô hình Dữ liệu (`State`)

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
Mỗi ca được lưu `startTime` (`HH:MM`), `endTime` (`HH:MM`), `category` (`day` | `evening` | `night`) và `isFamilyRestWindow`.
- Mốc đầu ngày trực được neo theo `startTime` của Ca 1 (mặc định `06:00` = `360` phút).
- Mọi giờ nhỏ hơn mốc này được tự động cộng `1440` phút (hiểu là thuộc rạng sáng ngày hôm sau trong cùng ngày trực 24h), giúp `getGapMinutes` tính chính xác khoảng nghỉ qua nửa đêm (ví dụ Ca 11 kết thúc `06:00` sáng hôm sau giáp Ca 1 bắt đầu `06:00` của ngày trực kế tiếp có khoảng nghỉ = `0` phút).

---

## 3. Toán học Công bằng & Bộ Tối ưu

### 3.1. Định mức quy đổi (`computeFairnessStats`)
- $\text{RosterDays}_i$: số ngày trong tháng nằm trong `[dutyStartDate, dutyEndDate]`.
- $\text{AbsenceDays}_i$: số ngày duy nhất (đã khử trùng lặp) có `leave` hoặc `duty` nằm trong $\text{RosterDays}_i$.
- $\text{ActiveDays}_i = \text{RosterDays}_i - \text{AbsenceDays}_i$.
- Định mức chuẩn:
  $$\text{TargetShifts}_i = \text{TotalScheduledSlots} \times \frac{\text{ActiveDays}_i}{\sum_k \text{ActiveDays}_k}$$
- Với các ca gắn cờ `isFamilyRestWindow` (mặc định Ca 5 & Ca 6 `15:30–21:30`), định mức riêng tính theo số ngày hợp lệ không vướng miễn khu gia đình ($\text{EligibleEveningDays}_i$).

### 3.2. Bộ tối ưu 2 giai đoạn (`generateSchedule`)
1. **Khởi tạo Greedy theo chi phí:** Xếp các ca có ràng buộc chặt trước (`evening` → `night` → `day`), ưu tiên ứng viên không vi phạm ràng buộc cứng có mức tăng chi phí mục tiêu nhỏ nhất. Nếu thiếu quân số nghiêm trọng chỉ nới lỏng ngưỡng `min_rest_gap` (vẫn giữ cứng phép/công tác/ngoài TG gác/Khu GĐ/trùng giờ) và gắn cờ cảnh báo.
2. **Tinh chỉnh Local Search (~800–2.200 bước với PRNG cố định):** Thực hiện đổi người 1 ca hoặc hoán đổi chéo 2 ca trên các ô chưa khóa để cực tiểu hóa tổng phương sai số ca, cực đại độ lệch, phương sai giờ trực, ca đêm, ca từng khung giờ và phạt mệt mỏi.

---

## 4. Vòng đời PWA & Cập nhật Tự động (`sw.js`, `js/pwa.js`)

1. Service Worker precache toàn bộ giao diện, script và bộ icon `assets/`.
2. Khi có phiên bản mới trên GitHub Pages, `reg.installing` chuyển sang `installed` trong khi đang có `controller` cũ → `js/pwa.js` hiển thị banner đếm ngược `3 → 2 → 1` giây ở đầu trang.
3. Hết 3 giây (hoặc khi bấm **Tải lại ngay**), client gửi `{ type: 'SKIP_WAITING' }` tới worker mới và tự reload sạch trang 1 lần duy nhất.
