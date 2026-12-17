# Kiến trúc kỹ thuật Lịch Gác (ĐPNE03)

## 1. Kiến trúc tổng thể (Offline-First SPA + PWA)

Ứng dụng chạy hoàn toàn trên trình duyệt của người dùng và không dùng máy chủ API:
- **Tầng dữ liệu (`js/constants.js`, `js/state.js`):** Quản lý trạng thái qua `HistoryManager` (Undo/Redo 50 bước), lưu vào `LocalStorage` và sao lưu vào `IndexedDB`.
- **Tầng thuật toán & nghiệp vụ (`js/scheduler.js`, `js/advisory.js`, `js/tasks.js`):** Kiểm tra ràng buộc cứng/mềm, tính định mức quy đổi, tối ưu lịch 2 giai đoạn, chấm điểm ứng viên thay ca và gợi ý/tổng hợp phân công công việc hàng ngày.
- **Tầng trao đổi dữ liệu (`js/export.js`):** Đọc/ghi JSON sao lưu và xuất/nhập CSV chuẩn RFC-4180 có UTF-8 BOM (`\uFEFF`) cho Microsoft Excel (bao gồm báo cáo tổng hợp & nhật ký công việc).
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
      "rank": "nco",
      "group": "family_even",
      "allowedSlotIds": null,
      "status": "active",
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
  },
  "taskCatalog": [
    { "id": "tk_...", "name": "Tưới cây", "note": "", "archived": false, "createdAt": "2026-12-17" }
  ],
  "taskAssignments": [
    { "id": "ta_...", "date": "2026-12-17", "taskId": "tk_...", "taskName": "Tưới cây", "memberIds": ["p09"], "timeSlotScope": "morning", "note": "", "createdAt": "..." }
  ]
}
```

### Quy ước thời gian các ca (`customSlots`)
Mỗi ca lưu `startTime` (`HH:MM`), `endTime` (`HH:MM`), `category` (`day` | `evening` | `night`) và `isFamilyRestWindow`.
- Mốc đầu ngày trực neo theo `startTime` của Ca 1 (mặc định `06:00` = `360` phút).
- Mọi giờ nhỏ hơn mốc này được cộng `1440` phút để tính là rạng sáng ngày hôm sau trong cùng chu kỳ trực 24h. Nhờ vậy, `getGapMinutes` tính đúng khoảng nghỉ qua nửa đêm (ví dụ Ca 11 kết thúc `06:00` sáng hôm sau giáp Ca 1 bắt đầu `06:00` ngày kế tiếp có khoảng nghỉ là `0` phút).

---

## 3. Toán học công bằng và bộ tối ưu

### 3.1. Định mức quy đổi (`computeFairnessStats`)
- **Phân loại song song (`rank` + `group` + `allowedSlotIds`):**
  - `rank`: `officer` (Sĩ quan — giới hạn trong **Ca 7–Ca 11**), `nco` (QNCN — đủ 11 ca), `soldier` (Chiến sĩ — đủ 11 ca).
  - `allowedSlotIds`: `null` (dùng mặc định theo `rank`) hoặc mảng ID ca do người dùng tick chọn (VD `[5,6,7,8,9,10,11]` cho quân nhân bận sáng).
  - `absences`: hỗ trợ khoảng đóng `[startDate, endDate]` và **mở 1 đầu** (chỉ `startDate` hoặc chỉ `endDate`).
- **Quy tắc Khu GĐ thống nhất (Ca 5–Ca 11):** Mặc định các ca từ **Ca 5 đến Ca 11** (`15:30` ngày D → hết `06:00` sáng D+1) gắn cờ `isFamilyRestWindow: true`. Người thuộc `family_even` / `family_odd` được miễn toàn bộ các ca này vào ngày chẵn / lẻ tương ứng (riêng Sĩ quan chỉ trực Ca 7–11 nên được miễn trọn phiên ngày chẵn/lẻ đến hết `06:00` sáng hôm sau).
- **Định mức quy đổi theo từng ca khả dụng (`computeFairnessStats`):**
  - Với mỗi quân nhân $i$ và mỗi ca hoạt động $s$, tính số ngày khả dụng $\text{EligibleDays}_{i,s}$ (loại ngày ngoài lịch/nghỉ phép/công tác, ca không đảm nhiệm và ngày miễn Khu GĐ).
  - Định mức từng ca: $\text{TargetBySlot}_{i,s} = \text{DaysInMonth} \times \frac{\text{EligibleDays}_{i,s}}{\sum_k \text{EligibleDays}_{k,s}}$.
  - Tổng định mức $\text{TargetShifts}_i = \sum_s \text{TargetBySlot}_{i,s}$ và $\text{TargetHours}_i = \sum_s (\text{TargetBySlot}_{i,s} \times \text{Hours}_s)$.

### 3.2. Bộ tối ưu 2 giai đoạn (`generateSchedule`)
1. **Khởi tạo Greedy theo chi phí:** Xếp các ca có ràng buộc chặt trước (`evening`, rồi `night`, rồi `day`), chọn ứng viên không vi phạm ràng buộc cứng có mức tăng chi phí mục tiêu nhỏ nhất. Khi thiếu quân số nghiêm trọng, thuật toán chỉ nới lỏng ngưỡng `min_rest_gap` (vẫn giữ cứng phép, công tác, ngoài thời gian gác, Khu GĐ và trùng giờ) rồi gắn cờ cảnh báo.
2. **Tinh chỉnh Local Search (800 đến 2.200 bước với PRNG cố định):** Đổi người 1 ca hoặc hoán đổi 2 ca trên các ô chưa khóa để giảm phương sai số ca, độ lệch tối đa, phương sai giờ trực, ca đêm, ca từng khung giờ và phạt mệt mỏi.

### 3.3. Nghiệp vụ phân công công việc & gợi ý (`js/tasks.js`)
1. **Chuẩn hóa & phát hiện trùng đầu mục tiếng Việt (`findSimilarTasks`):** Chuẩn hóa chữ thường không dấu (`NFD`, `đ -> d`), phát hiện trùng tuyệt đối (`exact`) và tương tự (`similar`) bằng khớp chuỗi con, độ trùng từ khóa Jaccard (`>= 0.5`) và khoảng cách Levenshtein (`>= 0.72`).
2. **Đối chiếu trạng thái bận (`getMemberAvailabilityForTask`):** Loại trừ người nghỉ phép/công tác (`State.getMemberAbsenceOnDate`), người ngừng gác/ngoài biên chế (`State.getMemberDutyStatusOnDate`) và người đang gác trùng khung giờ (`all_day`, `morning`, `noon`, `afternoon`, `evening`, hoặc `now` có xét ca đêm nối sang rạng sáng từ ngày D-1).
3. **Xếp hạng ứng viên 3 tầng (`suggestTaskAssignees`):**
   - `recommended`: Chiến sĩ (`soldier`) trước QNCN (`nco`), xếp theo `todayCount` → `weekCount` → `sameTaskMonthCount` → `monthCount` → ngày làm gần nhất → không vướng ca gác giờ khác trong ngày.
   - `busy`: Chiến sĩ/QNCN đang bận (hiển thị lý do rõ ràng, vẫn cho tích chọn khi bất khả kháng).
   - `officers`: Tách riêng toàn bộ Sĩ quan (`officer`) ở danh mục dưới cùng — không gợi ý tự động nhưng vẫn cho phép giao việc và thống kê.
4. **Tổng hợp tuần & tháng (`computeTaskSummary`):** Tính tổng hợp theo tuần lịch `Thứ 2 – Chủ Nhật` (`getWeekRange`) hoặc theo tháng (`getMonthRange`), đánh giá độ lệch công bằng riêng theo nhóm đối tượng.

---

## 4. Vòng đời PWA và cập nhật tự động (`sw.js`, `js/pwa.js`)

1. Service Worker precache toàn bộ giao diện, script và bộ icon `assets/`.
2. Khi có phiên bản mới trên GitHub Pages, `reg.installing` chuyển sang `installed` trong khi vẫn có `controller` cũ, và `js/pwa.js` mở banner đếm ngược 3 giây ở đầu trang.
3. Hết 3 giây (hoặc khi người dùng bấm **Tải lại ngay**), trang gửi `{ type: 'SKIP_WAITING' }` tới worker mới và tải lại 1 lần.

---

## 5. Đồng bộ Google Drive & Bảo mật phiên đăng nhập (`js/tokenStore.js`, `js/crypto.js`, `js/sync.js`)

1. **Lưu trữ Token theo IETF OAuth 2.0 Patterns C & D (`js/tokenStore.js`):**
   - **Access Token (Pattern C):** Chỉ giữ trong RAM closure của module, không ghi xuống `localStorage`/`sessionStorage`, tự hết hiệu lực trước ngưỡng 60 giây.
   - **Refresh Token (Pattern D — Offline PWA):** Mã hóa `AES-256-GCM` (IV 12 bytes ngẫu nhiên) bằng `CryptoKey` không thể xuất (`extractable: false`) lưu tại IndexedDB riêng biệt `GuardSchedulerAuthVault`. Tự động di trú dữ liệu legacy từ `localStorage` mà không bắt người dùng đăng nhập lại.
2. **Tuân thủ Google Identity Services (`js/sync.js`):**
   - Nạp lazy script `https://accounts.google.com/gsi/client` theo sự kiện `load` / `error` (không dùng polling `setInterval`), có `error_callback` xử lý popup bị chặn hoặc đóng ngang, và gọi `oauth2.revoke()` + `id.disableAutoSelect()` khi ngắt kết nối.
3. **Khuyến nghị Header CSP / COOP khi tự host (ngoài GitHub Pages):**
   - `Cross-Origin-Opener-Policy: same-origin-allow-popups` để popup GIS truyền kết quả qua `postMessage`.
   - `Content-Security-Policy`: cho phép `script-src 'self' https://accounts.google.com/gsi/client`, `frame-src https://accounts.google.com/gsi/`, `connect-src https://accounts.google.com/gsi/ https://www.googleapis.com https://fuel-tracker-dpne03.dpn-e103a.workers.dev`.
