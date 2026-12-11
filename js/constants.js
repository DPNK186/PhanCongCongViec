/**
 * constants.js
 * Định nghĩa hằng số nghiệp vụ: thông tin phiên bản/tác giả, 11 khung giờ trực mặc định,
 * phân nhóm quân nhân, preset cấu hình ca (11 ca / 6 ca) và danh sách mặc định 13 người.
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

  var APP_NAME = 'Lịch Gác — Điều Phối Ca Trực';
  var APP_VERSION = '2.0.0';
  var APP_AUTHOR = 'ĐPNE03';
  var APP_RELEASE_DATE = '2026-12-11';
  var APP_REPO_URL = 'https://github.com/DPNK186/PhanCongCongViec';

  var STORAGE_KEY = 'guard_scheduler_state_v2';
  var IDB_NAME = 'GuardSchedulerDB';
  var IDB_STORE = 'snapshots';
  var IDB_KEY = 'current_state';

  var GROUPS = {
    family_even: {
      id: 'family_even',
      label: 'Khu GĐ ngày chẵn',
      shortLabel: 'GĐ Chẵn',
      description: 'Miễn trực Ca 5–Ca 11 ngày thường chẵn, nghỉ toàn bộ ngày chẵn cuối tuần (T7/CN) và miễn Ca 1 sáng ngày lẻ hôm sau',
      badgeClass: 'badge-even'
    },
    family_odd: {
      id: 'family_odd',
      label: 'Khu GĐ ngày lẻ',
      shortLabel: 'GĐ Lẻ',
      description: 'Miễn trực Ca 5–Ca 11 ngày thường lẻ, nghỉ toàn bộ ngày lẻ cuối tuần (T7/CN) và miễn Ca 1 sáng ngày chẵn hôm sau',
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

  var OFFICER_SLOT_IDS = [7, 8, 9, 10, 11];

  var RANKS = {
    officer: {
      id: 'officer',
      label: 'Sĩ quan',
      shortLabel: 'SQ',
      description: 'Chỉ đảm nhiệm Ca 7–Ca 11 (21:30–06:00)',
      defaultSlots: [7, 8, 9, 10, 11],
      restrictedToDefault: true,
      badgeClass: 'badge-rank-officer'
    },
    nco: {
      id: 'nco',
      label: 'QNCN',
      shortLabel: 'QNCN',
      description: 'Đảm nhiệm đủ 11 ca trực',
      defaultSlots: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      restrictedToDefault: false,
      badgeClass: 'badge-rank-nco'
    },
    soldier: {
      id: 'soldier',
      label: 'Chiến sĩ',
      shortLabel: 'CS',
      description: 'Đảm nhiệm đủ 11 ca trực',
      defaultSlots: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      restrictedToDefault: false,
      badgeClass: 'badge-rank-soldier'
    }
  };

  var CATEGORIES = {
    day: { id: 'day', label: 'Ban ngày', shortLabel: 'Ngày' },
    evening: { id: 'evening', label: 'Chiều - Tối', shortLabel: 'Chiều/Tối' },
    night: { id: 'night', label: 'Ban đêm', shortLabel: 'Đêm' }
  };

  /**
   * 11 khung giờ mặc định trong 1 ngày trực 24h (tính từ 06:00 ngày D đến 06:00 ngày D+1).
   * Người dùng có thể tùy chỉnh startTime / endTime / category / isFamilyRestWindow trong Cấu hình ca.
   */
  var TIME_SLOTS = [
    { id: 1,  startTime: '06:00', endTime: '09:00', label: '06:00 - 09:00', shortLabel: '06h-09h',     hours: 3.0, category: 'day',     startMin: 360,  endMin: 540,  isFamilyRestWindow: false, isFamilyWeekendRest: true, isFamilyNextMorningRest: true  },
    { id: 2,  startTime: '09:00', endTime: '11:30', label: '09:00 - 11:30', shortLabel: '09h-11h30',   hours: 2.5, category: 'day',     startMin: 540,  endMin: 690,  isFamilyRestWindow: false, isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 3,  startTime: '11:30', endTime: '13:30', label: '11:30 - 13:30', shortLabel: '11h30-13h30', hours: 2.0, category: 'day',     startMin: 690,  endMin: 810,  isFamilyRestWindow: false, isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 4,  startTime: '13:30', endTime: '15:30', label: '13:30 - 15:30', shortLabel: '13h30-15h30', hours: 2.0, category: 'day',     startMin: 810,  endMin: 930,  isFamilyRestWindow: false, isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 5,  startTime: '15:30', endTime: '18:00', label: '15:30 - 18:00', shortLabel: '15h30-18h',   hours: 2.5, category: 'evening', startMin: 930,  endMin: 1080, isFamilyRestWindow: true,  isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 6,  startTime: '18:00', endTime: '21:30', label: '18:00 - 21:30', shortLabel: '18h-21h30',   hours: 3.5, category: 'evening', startMin: 1080, endMin: 1290, isFamilyRestWindow: true,  isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 7,  startTime: '21:30', endTime: '23:30', label: '21:30 - 23:30', shortLabel: '21h30-23h30', hours: 2.0, category: 'night',   startMin: 1290, endMin: 1410, isFamilyRestWindow: true,  isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 8,  startTime: '23:30', endTime: '01:00', label: '23:30 - 01:00', shortLabel: '23h30-01h',   hours: 1.5, category: 'night',   startMin: 1410, endMin: 1500, isFamilyRestWindow: true,  isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 9,  startTime: '01:00', endTime: '02:30', label: '01:00 - 02:30', shortLabel: '01h-02h30',   hours: 1.5, category: 'night',   startMin: 1500, endMin: 1590, isFamilyRestWindow: true,  isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 10, startTime: '02:30', endTime: '04:00', label: '02:30 - 04:00', shortLabel: '02h30-04h',   hours: 1.5, category: 'night',   startMin: 1590, endMin: 1680, isFamilyRestWindow: true,  isFamilyWeekendRest: true, isFamilyNextMorningRest: false },
    { id: 11, startTime: '04:00', endTime: '06:00', label: '04:00 - 06:00', shortLabel: '04h-06h',     hours: 2.0, category: 'night',   startMin: 1680, endMin: 1800, isFamilyRestWindow: true,  isFamilyWeekendRest: true, isFamilyNextMorningRest: false }
  ];

  var SHIFT_PRESETS = {
    all11: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    day6: [1, 2, 3, 4, 5, 6],
    night5: [7, 8, 9, 10, 11],
    sixShifts: [1, 2, 3, 4, 5, 6]
  };

  /**
   * Danh sách mặc định 13 quân nhân:
   * - 3 Sĩ quan (1 GĐ chẵn, 1 GĐ lẻ, 1 Tiêu chuẩn) — chỉ đảm nhiệm Ca 7–Ca 11
   * - 5 QNCN (2 GĐ chẵn, 2 GĐ lẻ, 1 Tiêu chuẩn) — đảm nhiệm đủ 11 ca
   * - 5 Chiến sĩ (toàn bộ Tiêu chuẩn) — đảm nhiệm đủ 11 ca
   */
  var DEFAULT_PERSONNEL = [
    { id: 'p01', name: 'Nguyễn Văn An',   group: 'family_even', rank: 'officer', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p02', name: 'Trần Minh Bình',  group: 'family_odd',  rank: 'officer', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p03', name: 'Lê Hoàng Cường',  group: 'standard',    rank: 'officer', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },

    { id: 'p04', name: 'Phạm Quốc Dũng',  group: 'family_even', rank: 'nco',     allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p05', name: 'Hoàng Đức Em',    group: 'family_even', rank: 'nco',     allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p06', name: 'Vũ Thanh Phong',  group: 'family_odd',  rank: 'nco',     allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p07', name: 'Đặng Xuân Giang', group: 'family_odd',  rank: 'nco',     allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p08', name: 'Bùi Tuấn Hải',    group: 'standard',    rank: 'nco',     allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },

    { id: 'p09', name: 'Đỗ Quang Huy',    group: 'standard',    rank: 'soldier', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p10', name: 'Ngô Văn Khánh',   group: 'standard',    rank: 'soldier', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p11', name: 'Dương Minh Long', group: 'standard',    rank: 'soldier', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p12', name: 'Lý Thành Nam',    group: 'standard',    rank: 'soldier', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' },
    { id: 'p13', name: 'Trịnh Văn Quân',  group: 'standard',    rank: 'soldier', allowedSlotIds: null, dutyStartDate: '', dutyEndDate: '', note: '' }
  ];

  var ABSENCE_TYPES = {
    leave: { id: 'leave', label: 'Nghỉ phép', shortLabel: 'Phép' },
    duty:  { id: 'duty',  label: 'Công tác',  shortLabel: 'Công tác' }
  };

  var PERSONNEL_STATUSES = {
    active: {
      id: 'active',
      label: 'Đang gác',
      shortLabel: 'Đang gác',
      badgeClass: 'badge-ok'
    },
    inactive: {
      id: 'inactive',
      label: 'Ngừng gác',
      shortLabel: 'Inactive',
      badgeClass: 'badge-warn'
    },
    deleted: {
      id: 'deleted',
      label: 'Đã xóa',
      shortLabel: 'Đã xóa',
      badgeClass: 'badge-danger'
    }
  };

  /**
   * Danh mục trường thông tin mở rộng cho quân nhân (lưu trong member.meta).
   * Dễ dàng bổ sung thêm trường mới trong tương lai mà không cần migrate schema.
   */
  var PERSONNEL_EXTRA_FIELDS = [
    { key: 'unit', label: 'Đơn vị', placeholder: 'VD: Trung đội 1', aliases: ['unit', 'đơn vị', 'don vi'] },
    { key: 'birthYear', label: 'Năm sinh', placeholder: 'VD: 1998', aliases: ['birthyear', 'năm sinh', 'nam sinh'] },
    { key: 'position', label: 'Chức vụ', placeholder: 'VD: Tiểu đội trưởng', aliases: ['position', 'chức vụ', 'chuc vu'] }
  ];

  var WEEKDAY_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  var DEFAULT_RANK_ALLOWED_SLOTS = {
    officer: [7, 8, 9, 10, 11],
    nco: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    soldier: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  };

  var DEFAULT_GROUP_ALLOWED_SLOTS = {
    family_even: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    family_odd: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    standard: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  };

  var DEFAULT_SETTINGS = {
    activeSlotIds: SHIFT_PRESETS.all11.slice(),
    customSlots: JSON.parse(JSON.stringify(TIME_SLOTS)),
    rankAllowedSlots: JSON.parse(JSON.stringify(DEFAULT_RANK_ALLOWED_SLOTS)),
    groupAllowedSlots: JSON.parse(JSON.stringify(DEFAULT_GROUP_ALLOWED_SLOTS)),
    scheduleOrientation: 'rows_days',
    summaryUntilToday: false,
    minRestHours: 4,
    maxShiftsPerDay: 1,
    theme: 'light',
    familyRestV2Migrated: true,
    familyNextMorningV3Migrated: true,
    familyWeekendV4Migrated: true
  };

  /**
   * Cấu hình đồng bộ Google Drive (appDataFolder) kết hợp Cloudflare Worker OAuth proxy.
   * Dùng chung OAuth Client công khai & Worker với hệ sinh thái ĐPNE03 nhưng tách biệt hoàn toàn
   * bằng tên tệp backup riêng và prefix LocalStorage riêng (lich_gac_gd_).
   */
  var SYNC_CONFIG = {
    googleClientId: '425147321997-ojjgks40prnbj1npse9c7o4jqjms4gp9.apps.googleusercontent.com',
    oauthWorkerUrl: 'https://fuel-tracker-dpne03.dpn-e103a.workers.dev',
    scopes: 'https://www.googleapis.com/auth/drive.appdata',
    backupFileName: 'lich_gac_backup_enc.json',
    storagePrefix: 'lich_gac_gd_',
    minPassphraseLength: 6
  };

  return {
    APP_NAME: APP_NAME,
    APP_VERSION: APP_VERSION,
    APP_AUTHOR: APP_AUTHOR,
    APP_RELEASE_DATE: APP_RELEASE_DATE,
    APP_REPO_URL: APP_REPO_URL,
    STORAGE_KEY: STORAGE_KEY,
    IDB_NAME: IDB_NAME,
    IDB_STORE: IDB_STORE,
    IDB_KEY: IDB_KEY,
    GROUPS: GROUPS,
    RANKS: RANKS,
    OFFICER_SLOT_IDS: OFFICER_SLOT_IDS,
    CATEGORIES: CATEGORIES,
    TIME_SLOTS: TIME_SLOTS,
    SHIFT_PRESETS: SHIFT_PRESETS,
    DEFAULT_PERSONNEL: DEFAULT_PERSONNEL,
    ABSENCE_TYPES: ABSENCE_TYPES,
    PERSONNEL_STATUSES: PERSONNEL_STATUSES,
    PERSONNEL_EXTRA_FIELDS: PERSONNEL_EXTRA_FIELDS,
    WEEKDAY_VI: WEEKDAY_VI,
    DEFAULT_RANK_ALLOWED_SLOTS: DEFAULT_RANK_ALLOWED_SLOTS,
    DEFAULT_GROUP_ALLOWED_SLOTS: DEFAULT_GROUP_ALLOWED_SLOTS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    SYNC_CONFIG: SYNC_CONFIG
  };
});
