/**
 * state.js
 * Quản lý trạng thái ứng dụng, lịch sử Undo/Redo, lưu trữ LocalStorage + IndexedDB,
 * và các hàm xử lý ngày tháng chuẩn cục bộ (tránh lệch múi giờ UTC).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants.js'));
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.State = factory(root.GuardApp.Constants);
  }
})(typeof self !== 'undefined' ? self : this, function (Constants) {
  'use strict';

  function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /**
   * Số ngày trong tháng (month: 1..12). Tự động xử lý năm nhuận (tháng 2 có 28 hoặc 29 ngày).
   */
  function getDaysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function formatDateISO(year, month, day) {
    return year + '-' + pad2(month) + '-' + pad2(day);
  }

  function parseDateISO(str) {
    if (!str || typeof str !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
    if (!m) return null;
    var y = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10);
    var d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1 || d > getDaysInMonth(y, mo)) return null;
    return { year: y, month: mo, day: d };
  }

  function formatDateVN(isoStr) {
    var parsed = parseDateISO(isoStr);
    if (!parsed) return isoStr || '';
    return pad2(parsed.day) + '/' + pad2(parsed.month) + '/' + parsed.year;
  }

  function getMonthKey(year, month) {
    return year + '-' + pad2(month);
  }

  function parseMonthKey(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    if (!m) return null;
    return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  }

  function getWeekdayLabel(year, month, day) {
    var dow = new Date(year, month - 1, day).getDay();
    return Constants.WEEKDAY_VI[dow];
  }

  function generateId(prefix) {
    var rnd = Math.floor(Math.random() * 100000).toString(36);
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + rnd;
  }

  /**
   * Kiểm tra quân nhân có nằm trong khoảng thời gian thực hiện gác ở ngày dateStr hay không.
   * Nếu dutyStartDate rỗng -> không giới hạn đầu.
   * Nếu dutyEndDate rỗng -> không giới hạn cuối.
   */
  function getMemberDutyStatusOnDate(member, dateStr) {
    if (!member) return { inRoster: false, reason: 'missing_member' };
    var start = member.dutyStartDate || '';
    var end = member.dutyEndDate || '';
    if (start && dateStr < start) {
      return { inRoster: false, reason: 'before_start' };
    }
    if (end && dateStr > end) {
      return { inRoster: false, reason: 'after_end' };
    }
    return { inRoster: true, reason: null };
  }

  /**
   * Trả về bản ghi Nghỉ phép / Công tác (nếu có) của quân nhân vào ngày dateStr.
   */
  function getMemberAbsenceOnDate(absences, memberId, dateStr) {
    if (!Array.isArray(absences) || !memberId || !dateStr) return null;
    for (var i = 0; i < absences.length; i++) {
      var ab = absences[i];
      if (ab.memberId === memberId && ab.startDate <= dateStr && dateStr <= ab.endDate) {
        return ab;
      }
    }
    return null;
  }

  /**
   * Tổng hợp tính khả dụng của từng quân nhân trong tháng (year, month).
   * - Ngày ngoài [dutyStartDate, dutyEndDate] tính vào inactiveDays (không tính vào phép/công tác).
   * - Ngày trong khoảng gác nhưng có phép/công tác tính vào leaveDays / dutyDays (khử trùng lặp nếu nhiều đợt chồng nhau).
   * - activeDays = rosterDays - số ngày nghỉ phép/công tác trong khoảng đang gác.
   */
  function getMonthAvailabilitySummary(personnel, absences, year, month) {
    var totalDays = getDaysInMonth(year, month);
    var map = {};

    for (var i = 0; i < personnel.length; i++) {
      var m = personnel[i];
      var rosterDates = new Set();
      var inactiveDates = new Set();
      var leaveDates = new Set();
      var dutyDates = new Set();
      var absenceDates = new Set();
      var unavailableDates = new Set();

      for (var d = 1; d <= totalDays; d++) {
        var dateStr = formatDateISO(year, month, d);
        var dutyStatus = getMemberDutyStatusOnDate(m, dateStr);
        if (!dutyStatus.inRoster) {
          inactiveDates.add(d);
          unavailableDates.add(d);
          continue;
        }
        rosterDates.add(d);

        var ab = getMemberAbsenceOnDate(absences, m.id, dateStr);
        if (ab) {
          absenceDates.add(d);
          unavailableDates.add(d);
          if (ab.type === 'duty') {
            dutyDates.add(d);
          } else {
            leaveDates.add(d);
          }
        }
      }

      var activeDays = rosterDates.size - absenceDates.size;
      map[m.id] = {
        memberId: m.id,
        totalDaysInMonth: totalDays,
        rosterDays: rosterDates.size,
        inactiveDays: inactiveDates.size,
        leaveDays: leaveDates.size,
        dutyDays: dutyDates.size,
        absenceDays: absenceDates.size,
        activeDays: activeDays,
        rosterDates: rosterDates,
        inactiveDates: inactiveDates,
        leaveDates: leaveDates,
        dutyDates: dutyDates,
        absenceDates: absenceDates,
        unavailableDates: unavailableDates
      };
    }

    return map;
  }

  function entryKey(day, slotId) {
    return day + '_' + slotId;
  }

  function createDefaultState(year, month) {
    var now = new Date();
    var y = year || now.getFullYear();
    var m = month || (now.getMonth() + 1);
    return {
      version: 2,
      currentYear: y,
      currentMonth: m,
      personnel: cloneDeep(Constants.DEFAULT_PERSONNEL),
      absences: [],
      settings: cloneDeep(Constants.DEFAULT_SETTINGS),
      schedules: {}
    };
  }

  function sanitizePersonnel(list) {
    if (!Array.isArray(list)) return cloneDeep(Constants.DEFAULT_PERSONNEL);
    var seenIds = {};
    var validGroups = Constants.GROUPS;
    var result = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var id = String(item.id || generateId('p')).trim();
      while (seenIds[id]) {
        id = generateId('p');
      }
      seenIds[id] = true;
      var group = validGroups[item.group] ? item.group : 'standard';
      var start = parseDateISO(item.dutyStartDate) ? item.dutyStartDate.trim() : '';
      var end = parseDateISO(item.dutyEndDate) ? item.dutyEndDate.trim() : '';
      if (start && end && start > end) {
        var tmp = start;
        start = end;
        end = tmp;
      }
      result.push({
        id: id,
        name: String(item.name || ('Quân nhân ' + (i + 1))).trim() || ('Quân nhân ' + (i + 1)),
        group: group,
        dutyStartDate: start,
        dutyEndDate: end,
        note: String(item.note || '').trim()
      });
    }
    return result;
  }

  function sanitizeAbsences(list, personnel) {
    if (!Array.isArray(list)) return [];
    var memberIds = {};
    for (var i = 0; i < personnel.length; i++) {
      memberIds[personnel[i].id] = true;
    }
    var result = [];
    for (var j = 0; j < list.length; j++) {
      var ab = list[j] || {};
      if (!memberIds[ab.memberId]) continue;
      if (!parseDateISO(ab.startDate) || !parseDateISO(ab.endDate)) continue;
      var s = ab.startDate <= ab.endDate ? ab.startDate : ab.endDate;
      var e = ab.startDate <= ab.endDate ? ab.endDate : ab.startDate;
      result.push({
        id: String(ab.id || generateId('ab')),
        memberId: ab.memberId,
        type: ab.type === 'duty' ? 'duty' : 'leave',
        startDate: s,
        endDate: e,
        note: String(ab.note || '').trim()
      });
    }
    result.sort(function (a, b) {
      return a.startDate < b.startDate ? -1 : (a.startDate > b.startDate ? 1 : 0);
    });
    return result;
  }

  function sanitizeSettings(rawSettings) {
    var def = Constants.DEFAULT_SETTINGS;
    var s = rawSettings || {};
    var validSlotSet = {};
    for (var i = 0; i < Constants.TIME_SLOTS.length; i++) {
      validSlotSet[Constants.TIME_SLOTS[i].id] = true;
    }
    var slotIds = [];
    if (Array.isArray(s.activeSlotIds)) {
      var seen = {};
      for (var j = 0; j < s.activeSlotIds.length; j++) {
        var id = Number(s.activeSlotIds[j]);
        if (validSlotSet[id] && !seen[id]) {
          seen[id] = true;
          slotIds.push(id);
        }
      }
    }
    if (slotIds.length === 0) {
      slotIds = def.activeSlotIds.slice();
    }
    slotIds.sort(function (a, b) { return a - b; });

    var minRest = Number(s.minRestHours);
    if (isNaN(minRest) || minRest < 0 || minRest > 24) minRest = def.minRestHours;

    var maxPerDay = Number(s.maxShiftsPerDay);
    if (isNaN(maxPerDay) || maxPerDay < 1 || maxPerDay > 11) maxPerDay = def.maxShiftsPerDay;

    return {
      activeSlotIds: slotIds,
      minRestHours: minRest,
      maxShiftsPerDay: maxPerDay,
      theme: s.theme === 'dark' ? 'dark' : 'light'
    };
  }

  function sanitizeSchedules(rawSchedules, personnel) {
    if (!rawSchedules || typeof rawSchedules !== 'object') return {};
    var memberIds = {};
    for (var i = 0; i < personnel.length; i++) {
      memberIds[personnel[i].id] = true;
    }
    var result = {};
    var keys = Object.keys(rawSchedules);
    for (var k = 0; k < keys.length; k++) {
      var mk = keys[k];
      if (!parseMonthKey(mk)) continue;
      var sch = rawSchedules[mk] || {};
      var entries = {};
      if (sch.entries && typeof sch.entries === 'object') {
        var eKeys = Object.keys(sch.entries);
        for (var e = 0; e < eKeys.length; e++) {
          var ek = eKeys[e];
          var ent = sch.entries[ek];
          if (!ent || typeof ent !== 'object') continue;
          var day = Number(ent.day);
          var slotId = Number(ent.slotId);
          if (!day || !slotId) continue;
          entries[entryKey(day, slotId)] = {
            day: day,
            slotId: slotId,
            memberId: ent.memberId && memberIds[ent.memberId] ? ent.memberId : null,
            locked: Boolean(ent.locked),
            forced: Boolean(ent.forced),
            relaxedRest: Boolean(ent.relaxedRest),
            note: String(ent.note || '')
          };
        }
      }
      result[mk] = {
        entries: entries,
        generatedAt: sch.generatedAt || null,
        warnings: Array.isArray(sch.warnings) ? sch.warnings.slice() : []
      };
    }
    return result;
  }

  function sanitizeState(raw) {
    var base = createDefaultState();
    if (!raw || typeof raw !== 'object') return base;
    var y = Number(raw.currentYear);
    var m = Number(raw.currentMonth);
    if (!y || y < 2000 || y > 2100) y = base.currentYear;
    if (!m || m < 1 || m > 12) m = base.currentMonth;

    var personnel = sanitizePersonnel(raw.personnel);
    var absences = sanitizeAbsences(raw.absences, personnel);
    var settings = sanitizeSettings(raw.settings);
    var schedules = sanitizeSchedules(raw.schedules, personnel);

    return {
      version: 2,
      currentYear: y,
      currentMonth: m,
      personnel: personnel,
      absences: absences,
      settings: settings,
      schedules: schedules
    };
  }

  function getMonthSchedule(state, year, month) {
    var mk = getMonthKey(year, month);
    return state.schedules[mk] || { entries: {}, generatedAt: null, warnings: [] };
  }

  function setMonthSchedule(state, year, month, scheduleObj) {
    var mk = getMonthKey(year, month);
    state.schedules[mk] = scheduleObj;
  }

  /* ===================== STORAGE: LocalStorage + IndexedDB Mirror ===================== */

  function openIDB(callback) {
    if (typeof indexedDB === 'undefined') {
      if (callback) callback(null);
      return;
    }
    try {
      var req = indexedDB.open(Constants.IDB_NAME, 1);
      req.onupgradeneeded = function (evt) {
        var db = evt.target.result;
        if (!db.objectStoreNames.contains(Constants.IDB_STORE)) {
          db.createObjectStore(Constants.IDB_STORE);
        }
      };
      req.onsuccess = function (evt) {
        if (callback) callback(evt.target.result);
      };
      req.onerror = function () {
        if (callback) callback(null);
      };
    } catch (e) {
      if (callback) callback(null);
    }
  }

  function saveStateToIDB(state) {
    openIDB(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(Constants.IDB_STORE, 'readwrite');
        var store = tx.objectStore(Constants.IDB_STORE);
        store.put(cloneDeep(state), Constants.IDB_KEY);
      } catch (e) {
        // Bỏ qua lỗi IDB ở chế độ ẩn danh bị hạn chế
      }
    });
  }

  function loadStateFromIDB(callback) {
    openIDB(function (db) {
      if (!db) {
        if (callback) callback(null);
        return;
      }
      try {
        var tx = db.transaction(Constants.IDB_STORE, 'readonly');
        var store = tx.objectStore(Constants.IDB_STORE);
        var req = store.get(Constants.IDB_KEY);
        req.onsuccess = function () {
          if (req.result) {
            callback(sanitizeState(req.result));
          } else {
            callback(null);
          }
        };
        req.onerror = function () { callback(null); };
      } catch (e) {
        if (callback) callback(null);
      }
    });
  }

  function saveState(state) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(Constants.STORAGE_KEY, JSON.stringify(state));
      }
    } catch (e) {
      // LocalStorage đầy hoặc bị chặn
    }
    saveStateToIDB(state);
  }

  function loadState() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(Constants.STORAGE_KEY);
        if (raw) {
          return sanitizeState(JSON.parse(raw));
        }
      }
    } catch (e) {
      // Dữ liệu hỏng -> dùng mặc định
    }
    return createDefaultState();
  }

  /* ===================== UNDO / REDO HISTORY ===================== */

  function HistoryManager(limit) {
    this.limit = limit || 50;
    this.undoStack = [];
    this.redoStack = [];
  }

  HistoryManager.prototype.push = function (stateSnapshot) {
    this.undoStack.push(cloneDeep(stateSnapshot));
    if (this.undoStack.length > this.limit) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  };

  HistoryManager.prototype.canUndo = function () {
    return this.undoStack.length > 0;
  };

  HistoryManager.prototype.canRedo = function () {
    return this.redoStack.length > 0;
  };

  HistoryManager.prototype.undo = function (currentState) {
    if (!this.canUndo()) return null;
    this.redoStack.push(cloneDeep(currentState));
    return this.undoStack.pop();
  };

  HistoryManager.prototype.redo = function (currentState) {
    if (!this.canRedo()) return null;
    this.undoStack.push(cloneDeep(currentState));
    return this.redoStack.pop();
  };

  HistoryManager.prototype.clear = function () {
    this.undoStack = [];
    this.redoStack = [];
  };

  return {
    cloneDeep: cloneDeep,
    pad2: pad2,
    getDaysInMonth: getDaysInMonth,
    formatDateISO: formatDateISO,
    parseDateISO: parseDateISO,
    formatDateVN: formatDateVN,
    getMonthKey: getMonthKey,
    parseMonthKey: parseMonthKey,
    getWeekdayLabel: getWeekdayLabel,
    generateId: generateId,
    getMemberDutyStatusOnDate: getMemberDutyStatusOnDate,
    getMemberAbsenceOnDate: getMemberAbsenceOnDate,
    getMonthAvailabilitySummary: getMonthAvailabilitySummary,
    entryKey: entryKey,
    createDefaultState: createDefaultState,
    sanitizeState: sanitizeState,
    getMonthSchedule: getMonthSchedule,
    setMonthSchedule: setMonthSchedule,
    saveState: saveState,
    loadState: loadState,
    loadStateFromIDB: loadStateFromIDB,
    HistoryManager: HistoryManager
  };
});
