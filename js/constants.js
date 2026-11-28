/**
 * constants.js
 * Định nghĩa hằng số nghiệp vụ: 11 khung giờ trực, phân nhóm quân nhân,
 * preset cấu hình ca (11 ca / 6 ca) và danh sách mặc định 13 người.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Constants = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORAGE_KEY = 'guard_scheduler_state_v2';
  var IDB_NAME = 'GuardSchedulerDB';
  var IDB_STORE = 'snapshots';
  var IDB_KEY = 'current_state';

  var GROUPS = {
    family_even: {
      id: 'family_even',
      label: 'Khu GĐ ngày chẵn',
      shortLabel: 'GĐ Chẵn',
      description: 'Miễn trực khung 15:30–21:30 (Ca 5 & Ca 6) vào ngày chẵn (ngày % 2 === 0)',
      badgeClass: 'badge-even'
    },
    family_odd: {
      id: 'family_odd',
      label: 'Khu GĐ ngày lẻ',
      shortLabel: 'GĐ Lẻ',
      description: 'Miễn trực khung 15:30–21:30 (Ca 5 & Ca 6) vào ngày lẻ (ngày % 2 !== 0)',
      badgeClass: 'badge-odd'
    },
    standard: {
      id: 'standard',
      label: 'Tiêu chuẩn',
      shortLabel: 'Tiêu chuẩn',
      description: 'Không áp dụng miễn trừ khu gia đình',
      badgeClass: 'badge-std'
    }
  };

  var CATEGORIES = {
    day: { id: 'day', label: 'Ban ngày', shortLabel: 'Ngày' },
    evening: { id: 'evening', label: 'Chiều - Tối', shortLabel: 'Chiều/Tối' },
    night: { id: 'night', label: 'Ban đêm', shortLabel: 'Đêm' }
  };

  /**
   * 11 khung giờ trong 1 ngày trực 24h (tính từ 06:00 ngày D đến 06:00 ngày D+1).
   * startMin / endMin tính theo phút kể từ 00:00 của ngày trực D (360..1800)
   * giúp tính chính xác khoảng nghỉ qua nửa đêm giữa Ca 11 ngày D và Ca 1 ngày D+1.
   */
  var TIME_SLOTS = [
    { id: 1,  label: '06:00 - 09:00', shortLabel: '06h-09h',   hours: 3.0, category: 'day',     startMin: 360,  endMin: 540,  isFamilyRestWindow: false },
    { id: 2,  label: '09:00 - 11:30', shortLabel: '09h-11h30', hours: 2.5, category: 'day',     startMin: 540,  endMin: 690,  isFamilyRestWindow: false },
    { id: 3,  label: '11:30 - 13:30', shortLabel: '11h30-13h30', hours: 2.0, category: 'day',   startMin: 690,  endMin: 810,  isFamilyRestWindow: false },
    { id: 4,  label: '13:30 - 15:30', shortLabel: '13h30-15h30', hours: 2.0, category: 'day',   startMin: 810,  endMin: 930,  isFamilyRestWindow: false },
    { id: 5,  label: '15:30 - 18:00', shortLabel: '15h30-18h', hours: 2.5, category: 'evening', startMin: 930,  endMin: 1080, isFamilyRestWindow: true  },
    { id: 6,  label: '18:00 - 21:30', shortLabel: '18h-21h30', hours: 3.5, category: 'evening', startMin: 1080, endMin: 1290, isFamilyRestWindow: true  },
    { id: 7,  label: '21:30 - 23:30', shortLabel: '21h30-23h30', hours: 2.0, category: 'night', startMin: 1290, endMin: 1410, isFamilyRestWindow: false },
    { id: 8,  label: '23:30 - 01:00', shortLabel: '23h30-01h', hours: 1.5, category: 'night',   startMin: 1410, endMin: 1500, isFamilyRestWindow: false },
    { id: 9,  label: '01:00 - 02:30', shortLabel: '01h-02h30', hours: 1.5, category: 'night',   startMin: 1500, endMin: 1590, isFamilyRestWindow: false },
    { id: 10, label: '02:30 - 04:00', shortLabel: '02h30-04h', hours: 1.5, category: 'night',   startMin: 1590, endMin: 1680, isFamilyRestWindow: false },
    { id: 11, label: '04:00 - 06:00', shortLabel: '04h-06h',   hours: 2.0, category: 'night',   startMin: 1680, endMin: 1800, isFamilyRestWindow: false }
  ];

  var SHIFT_PRESETS = {
    all11: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    sixShifts: [1, 3, 5, 6, 8, 10]
  };

  /**
   * Danh sách mặc định 13 quân nhân (4 GĐ chẵn, 5 GĐ lẻ, 4 Tiêu chuẩn).
   * Có thể thêm, sửa, xóa hoặc đặt ngày bắt đầu / kết thúc gác bất kỳ.
   */
  var DEFAULT_PERSONNEL = [
    { id: 'p01', name: 'Nguyễn Văn An',   group: 'family_even', dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p02', name: 'Trần Minh Bình',  group: 'family_even', dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p03', name: 'Lê Hoàng Cường',  group: 'family_even', dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p04', name: 'Phạm Quốc Dũng',  group: 'family_even', dutyStartDate: '', dutyEndDate: '', note: '' },

    { id: 'p05', name: 'Hoàng Đức Em',    group: 'family_odd',  dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p06', name: 'Vũ Thanh Phong',  group: 'family_odd',  dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p07', name: 'Đặng Xuân Giang', group: 'family_odd',  dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p08', name: 'Bùi Tuấn Hải',    group: 'family_odd',  dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p09', name: 'Đỗ Quang Huy',    group: 'family_odd',  dutyStartDate: '', dutyEndDate: '', note: '' },

    { id: 'p10', name: 'Ngô Văn Khánh',   group: 'standard',    dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p11', name: 'Dương Minh Long', group: 'standard',    dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p12', name: 'Lý Thành Nam',    group: 'standard',    dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p13', name: 'Trịnh Văn Quân',  group: 'standard',    dutyStartDate: '', dutyEndDate: '', note: '' }
  ];

  var ABSENCE_TYPES = {
    leave: { id: 'leave', label: 'Nghỉ phép', shortLabel: 'Phép' },
    duty:  { id: 'duty',  label: 'Công tác',  shortLabel: 'Công tác' }
  };

  var WEEKDAY_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  var DEFAULT_SETTINGS = {
    activeSlotIds: SHIFT_PRESETS.all11.slice(),
    minRestHours: 4,
    maxShiftsPerDay: 1,
    theme: 'light'
  };

  return {
    STORAGE_KEY: STORAGE_KEY,
    IDB_NAME: IDB_NAME,
    IDB_STORE: IDB_STORE,
    IDB_KEY: IDB_KEY,
    GROUPS: GROUPS,
    CATEGORIES: CATEGORIES,
    TIME_SLOTS: TIME_SLOTS,
    SHIFT_PRESETS: SHIFT_PRESETS,
    DEFAULT_PERSONNEL: DEFAULT_PERSONNEL,
    ABSENCE_TYPES: ABSENCE_TYPES,
    WEEKDAY_VI: WEEKDAY_VI,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS
  };
});
