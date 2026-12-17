/**
 * state.js
 * Quản lý trạng thái ứng dụng, lịch sử Undo/Redo, lưu trữ LocalStorage + IndexedDB,
 * chuẩn hóa khung giờ ca tùy chỉnh và các hàm xử lý ngày tháng chuẩn cục bộ.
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

  function shiftDateISO(isoStr, deltaDays) {
    var parsed = parseDateISO(isoStr);
    if (!parsed) return '';
    var dt = new Date(parsed.year, parsed.month - 1, parsed.day + Number(deltaDays || 0));
    return formatDateISO(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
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

  /* ===================== CUSTOM SHIFT TIME HELPERS ===================== */

  function parseTimeHHMM(str) {
    if (!str || typeof str !== 'string') return null;
    var m = /^(\d{1,2}):(\d{2})$/.exec(str.trim());
    if (!m) return null;
    var hh = parseInt(m[1], 10);
    var mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function formatShortTime(hhmm) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!m) return String(hhmm || '');
    return m[2] === '00' ? (m[1] + 'h') : (m[1] + 'h' + m[2]);
  }

  function computeSlotMinutes(startTime, endTime, dayStartMin) {
    var sMinRaw = parseTimeHHMM(startTime);
    var eMinRaw = parseTimeHHMM(endTime);
    if (sMinRaw === null || eMinRaw === null) return null;

    var anchor = typeof dayStartMin === 'number' ? dayStartMin : 360;
    var startMin = sMinRaw < anchor ? (sMinRaw + 1440) : sMinRaw;
    var endMin = eMinRaw <= sMinRaw ? (eMinRaw + 1440) : eMinRaw;
    if (endMin < startMin) endMin += 1440;
    if (startMin < anchor && endMin < anchor) {
      startMin += 1440;
      endMin += 1440;
    }

    var durationHours = Math.round(((endMin - startMin) / 60) * 100) / 100;
    if (durationHours <= 0 || durationHours > 12) return null;

    return {
      startMin: startMin,
      endMin: endMin,
      hours: durationHours
    };
  }

  /**
   * Chuẩn hóa danh sách 11 ca tùy chỉnh (tương thích ngược dữ liệu v1.0.0 chưa có customSlots).
   */
  function normalizeCustomSlots(rawSlots) {
    var rawById = {};
    if (Array.isArray(rawSlots)) {
      for (var i = 0; i < rawSlots.length; i++) {
        if (rawSlots[i] && rawSlots[i].id) {
          rawById[Number(rawSlots[i].id)] = rawSlots[i];
        }
      }
    }

    var firstRaw = rawById[1];
    var anchorCandidate = firstRaw && parseTimeHHMM(firstRaw.startTime);
    var dayStartMin = anchorCandidate !== null ? anchorCandidate : 360;

    var result = [];
    for (var j = 0; j < Constants.TIME_SLOTS.length; j++) {
      var def = Constants.TIME_SLOTS[j];
      var raw = rawById[def.id] || {};
      var sTime = parseTimeHHMM(raw.startTime) !== null ? raw.startTime.trim() : def.startTime;
      var eTime = parseTimeHHMM(raw.endTime) !== null ? raw.endTime.trim() : def.endTime;
      if (sTime.length === 4) sTime = '0' + sTime;
      if (eTime.length === 4) eTime = '0' + eTime;

      var calc = computeSlotMinutes(sTime, eTime, dayStartMin);
      if (!calc) {
        sTime = def.startTime;
        eTime = def.endTime;
        calc = computeSlotMinutes(sTime, eTime, dayStartMin) || {
          startMin: def.startMin,
          endMin: def.endMin,
          hours: def.hours
        };
      }

      var category = Constants.CATEGORIES[raw.category] ? raw.category : def.category;
      var isFam = typeof raw.isFamilyRestWindow === 'boolean' ? raw.isFamilyRestWindow : def.isFamilyRestWindow;
      var isFamWk = typeof raw.isFamilyWeekendRest === 'boolean' ? raw.isFamilyWeekendRest : Boolean(def.isFamilyWeekendRest);
      var isFamNext = typeof raw.isFamilyNextMorningRest === 'boolean' ? raw.isFamilyNextMorningRest : Boolean(def.isFamilyNextMorningRest);

      result.push({
        id: def.id,
        startTime: sTime,
        endTime: eTime,
        label: sTime + ' - ' + eTime,
        shortLabel: formatShortTime(sTime) + '-' + formatShortTime(eTime),
        hours: calc.hours,
        category: category,
        startMin: calc.startMin,
        endMin: calc.endMin,
        isFamilyRestWindow: isFam,
        isFamilyWeekendRest: isFamWk,
        isFamilyNextMorningRest: isFamNext
      });
    }
    return result;
  }

  function updateCustomSlot(settings, slotId, patch) {
    var current = normalizeCustomSlots(settings && settings.customSlots);
    var nextRaw = cloneDeep(current);
    var targetIdx = -1;
    for (var i = 0; i < nextRaw.length; i++) {
      if (nextRaw[i].id === Number(slotId)) {
        targetIdx = i;
        break;
      }
    }
    if (targetIdx === -1) {
      return { ok: false, error: 'Không tìm thấy ca trực cần cập nhật.' };
    }

    var item = nextRaw[targetIdx];
    var newStart = patch.startTime !== undefined ? String(patch.startTime).trim() : item.startTime;
    var newEnd = patch.endTime !== undefined ? String(patch.endTime).trim() : item.endTime;

    if (parseTimeHHMM(newStart) === null || parseTimeHHMM(newEnd) === null) {
      return { ok: false, error: 'Định dạng giờ không hợp lệ (HH:MM).' };
    }

    var anchor = parseTimeHHMM(targetIdx === 0 ? newStart : nextRaw[0].startTime);
    var check = computeSlotMinutes(newStart, newEnd, anchor);
    if (!check) {
      return { ok: false, error: 'Thời lượng ca phải lớn hơn 0 giờ và tối đa 12 giờ.' };
    }

    item.startTime = newStart;
    item.endTime = newEnd;
    if (patch.category !== undefined && Constants.CATEGORIES[patch.category]) {
      item.category = patch.category;
    }
    if (patch.isFamilyRestWindow !== undefined) {
      item.isFamilyRestWindow = Boolean(patch.isFamilyRestWindow);
    }
    if (patch.isFamilyWeekendRest !== undefined) {
      item.isFamilyWeekendRest = Boolean(patch.isFamilyWeekendRest);
    }
    if (patch.isFamilyNextMorningRest !== undefined) {
      item.isFamilyNextMorningRest = Boolean(patch.isFamilyNextMorningRest);
    }

    return {
      ok: true,
      customSlots: normalizeCustomSlots(nextRaw)
    };
  }

  /* ===================== DUTY WINDOW & ABSENCE HELPERS ===================== */

  function getMemberDutyStatusOnDate(member, dateStr) {
    if (!member) return { inRoster: false, reason: 'missing_member' };
    if (member.status === 'deleted') {
      return { inRoster: false, reason: 'deleted' };
    }
    if (member.status === 'inactive') {
      return { inRoster: false, reason: 'inactive' };
    }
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

  function getMemberAbsenceOnDate(absences, memberId, dateStr) {
    if (!Array.isArray(absences) || !memberId || !dateStr) return null;
    for (var i = 0; i < absences.length; i++) {
      var ab = absences[i];
      if (!ab || ab.memberId !== memberId) continue;
      var hasStart = Boolean(ab.startDate);
      var hasEnd = Boolean(ab.endDate);
      if (!hasStart && !hasEnd) continue;
      var afterStart = !hasStart || ab.startDate <= dateStr;
      var beforeEnd = !hasEnd || dateStr <= ab.endDate;
      if (afterStart && beforeEnd) {
        return ab;
      }
    }
    return null;
  }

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
      settings: {
        activeSlotIds: Constants.SHIFT_PRESETS.all11.slice(),
        customSlots: normalizeCustomSlots(Constants.TIME_SLOTS),
        rankAllowedSlots: cloneDeep(Constants.DEFAULT_RANK_ALLOWED_SLOTS),
        groupAllowedSlots: cloneDeep(Constants.DEFAULT_GROUP_ALLOWED_SLOTS),
        scheduleOrientation: 'rows_days',
        summaryUntilToday: false,
        minRestHours: Constants.DEFAULT_SETTINGS.minRestHours,
        maxShiftsPerDay: Constants.DEFAULT_SETTINGS.maxShiftsPerDay,
        theme: Constants.DEFAULT_SETTINGS.theme,
        familyRestV2Migrated: true,
        familyNextMorningV3Migrated: true
      },
      schedules: {},
      taskCatalog: [],
      taskAssignments: []
    };
  }

  function sanitizeAllowedSlotIds(rawIds, rank, settings) {
    if (!Array.isArray(rawIds) || rawIds.length === 0) return null;
    var rankKey = (Constants.RANKS && Constants.RANKS[rank]) ? rank : 'soldier';
    var rankInfo = Constants.RANKS && Constants.RANKS[rankKey];
    var customRankSlots = settings && settings.rankAllowedSlots && Array.isArray(settings.rankAllowedSlots[rankKey]) && settings.rankAllowedSlots[rankKey].length > 0
      ? settings.rankAllowedSlots[rankKey]
      : null;
    var defaultSlots = customRankSlots
      ? customRankSlots
      : (rankInfo && Array.isArray(rankInfo.defaultSlots)
        ? rankInfo.defaultSlots
        : Constants.SHIFT_PRESETS.all11);

    var validSet = {};
    for (var v = 0; v < Constants.TIME_SLOTS.length; v++) validSet[Constants.TIME_SLOTS[v].id] = true;

    var seen = {};
    var clean = [];
    for (var i = 0; i < rawIds.length; i++) {
      var id = Number(rawIds[i]);
      if (validSet[id] && !seen[id]) {
        seen[id] = true;
        clean.push(id);
      }
    }
    if (clean.length === 0) return null;
    clean.sort(function (a, b) { return a - b; });

    if (clean.length === defaultSlots.length) {
      var sameAsDefault = true;
      for (var k = 0; k < clean.length; k++) {
        if (clean[k] !== defaultSlots[k]) {
          sameAsDefault = false;
          break;
        }
      }
      if (sameAsDefault) return null;
    }
    return clean;
  }

  function sanitizeSlotMap(rawMap, defaultsMap, validSlotSet) {
    var out = {};
    var keys = Object.keys(defaultsMap || {});
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var rawArr = rawMap && Array.isArray(rawMap[k]) ? rawMap[k] : null;
      var clean = [];
      if (rawArr) {
        var seen = {};
        for (var j = 0; j < rawArr.length; j++) {
          var id = Number(rawArr[j]);
          if (validSlotSet[id] && !seen[id]) {
            seen[id] = true;
            clean.push(id);
          }
        }
      }
      if (clean.length === 0) {
        clean = defaultsMap[k].slice();
      }
      clean.sort(function (a, b) { return a - b; });
      out[k] = clean;
    }
    return out;
  }

  function sanitizePersonnel(list) {
    if (!Array.isArray(list)) return cloneDeep(Constants.DEFAULT_PERSONNEL);
    var seenIds = {};
    var validGroups = Constants.GROUPS;
    var validRanks = Constants.RANKS || {};
    var result = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var id = String(item.id || generateId('p')).trim();
      while (seenIds[id]) {
        id = generateId('p');
      }
      seenIds[id] = true;
      var group = validGroups[item.group] ? item.group : 'standard';
      var rank = validRanks[item.rank] ? item.rank : 'soldier';
      var allowedSlotIds = sanitizeAllowedSlotIds(item.allowedSlotIds, rank);
      var start = parseDateISO(item.dutyStartDate) ? item.dutyStartDate.trim() : '';
      var end = parseDateISO(item.dutyEndDate) ? item.dutyEndDate.trim() : '';
      if (start && end && start > end) {
        var tmp = start;
        start = end;
        end = tmp;
      }
      var status = (item.status === 'inactive' || item.status === 'deleted') ? item.status : 'active';
      var cleanMeta = {};
      if (item.meta && typeof item.meta === 'object') {
        var metaKeys = Object.keys(item.meta);
        for (var mk = 0; mk < metaKeys.length; mk++) {
          var key = String(metaKeys[mk] || '').trim();
          var val = item.meta[metaKeys[mk]];
          if (key && val !== null && val !== undefined && String(val).trim() !== '') {
            cleanMeta[key] = String(val).trim();
          }
        }
      }
      result.push({
        id: id,
        name: String(item.name || ('Quân nhân ' + (i + 1))).trim() || ('Quân nhân ' + (i + 1)),
        group: group,
        rank: rank,
        allowedSlotIds: allowedSlotIds,
        status: status,
        dutyStartDate: start,
        dutyEndDate: end,
        note: String(item.note || '').trim(),
        meta: cleanMeta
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
      var s = parseDateISO(ab.startDate) ? ab.startDate.trim() : '';
      var e = parseDateISO(ab.endDate) ? ab.endDate.trim() : '';
      if (!s && !e) continue;
      if (s && e && s > e) {
        var tmp = s;
        s = e;
        e = tmp;
      }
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
      var ka = a.startDate || a.endDate || '';
      var kb = b.startDate || b.endDate || '';
      return ka < kb ? -1 : (ka > kb ? 1 : 0);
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

    var lastSeq = parseInt(s.lastPersonnelSeq, 10);
    if (isNaN(lastSeq) || lastSeq < 0) lastSeq = 0;

    var normalizedSlots = normalizeCustomSlots(s.customSlots);
    if (!s.familyRestV2Migrated) {
      for (var fm = 0; fm < normalizedSlots.length; fm++) {
        if (normalizedSlots[fm].id >= 5 && normalizedSlots[fm].id <= 11) {
          normalizedSlots[fm].isFamilyRestWindow = true;
        }
      }
    }
    if (!s.familyNextMorningV3Migrated) {
      for (var fn = 0; fn < normalizedSlots.length; fn++) {
        normalizedSlots[fn].isFamilyNextMorningRest = normalizedSlots[fn].id === 1;
      }
    }
    if (!s.familyWeekendV4Migrated) {
      for (var fw = 0; fw < normalizedSlots.length; fw++) {
        normalizedSlots[fw].isFamilyWeekendRest = true;
      }
    }

    var rankAllowedSlots = sanitizeSlotMap(s.rankAllowedSlots, Constants.DEFAULT_RANK_ALLOWED_SLOTS, validSlotSet);
    var groupAllowedSlots = sanitizeSlotMap(s.groupAllowedSlots, Constants.DEFAULT_GROUP_ALLOWED_SLOTS, validSlotSet);
    var orientation = s.scheduleOrientation === 'rows_slots' ? 'rows_slots' : 'rows_days';

    return {
      activeSlotIds: slotIds,
      customSlots: normalizedSlots,
      rankAllowedSlots: rankAllowedSlots,
      groupAllowedSlots: groupAllowedSlots,
      scheduleOrientation: orientation,
      summaryUntilToday: Boolean(s.summaryUntilToday),
      minRestHours: minRest,
      maxShiftsPerDay: maxPerDay,
      theme: s.theme === 'dark' ? 'dark' : 'light',
      lastPersonnelSeq: lastSeq,
      familyRestV2Migrated: true,
      familyNextMorningV3Migrated: true,
      familyWeekendV4Migrated: true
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
          var validMemberId = ent.memberId && memberIds[ent.memberId] ? ent.memberId : null;
          var isLocked = Boolean(ent.locked);
          entries[entryKey(day, slotId)] = {
            day: day,
            slotId: slotId,
            memberId: validMemberId,
            locked: isLocked,
            draft: Boolean(ent.draft && !isLocked && validMemberId),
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

  var VALID_TASK_TIME_SCOPES = {
    all_day: true,
    morning: true,
    noon: true,
    afternoon: true,
    evening: true,
    now: true
  };

  function isValidTaskTimeScope(scope) {
    if (!scope || typeof scope !== 'string') return false;
    if (VALID_TASK_TIME_SCOPES[scope]) return true;
    return /^slot_(?:[1-9]|10|11)$/.test(scope);
  }

  function sanitizeTaskCatalog(rawCatalog) {
    if (!Array.isArray(rawCatalog)) return [];
    var seenIds = {};
    var out = [];
    for (var i = 0; i < rawCatalog.length; i++) {
      var item = rawCatalog[i];
      if (!item || typeof item !== 'object') continue;
      var name = String(item.name || '').trim().replace(/\s+/g, ' ');
      if (!name) continue;
      var id = String(item.id || generateId('tk')).trim();
      while (seenIds[id]) {
        id = generateId('tk');
      }
      seenIds[id] = true;
      out.push({
        id: id,
        name: name,
        note: String(item.note || '').trim(),
        archived: Boolean(item.archived),
        createdAt: String(item.createdAt || '').trim()
      });
    }
    return out;
  }

  function sanitizeTaskAssignments(rawAssignments, personnel, taskCatalog) {
    if (!Array.isArray(rawAssignments)) return [];
    var memberIdsMap = {};
    var pList = Array.isArray(personnel) ? personnel : [];
    for (var i = 0; i < pList.length; i++) {
      if (pList[i] && pList[i].id) memberIdsMap[pList[i].id] = true;
    }

    var catalogById = {};
    var cList = Array.isArray(taskCatalog) ? taskCatalog : [];
    for (var c = 0; c < cList.length; c++) {
      if (cList[c] && cList[c].id) catalogById[cList[c].id] = cList[c];
    }

    var seenAssignIds = {};
    var out = [];
    for (var j = 0; j < rawAssignments.length; j++) {
      var item = rawAssignments[j];
      if (!item || typeof item !== 'object') continue;
      var parsedDate = parseDateISO(item.date);
      if (!parsedDate) continue;
      var dateStr = formatDateISO(parsedDate.year, parsedDate.month, parsedDate.day);

      var taskId = String(item.taskId || '').trim();
      var catalogEntry = taskId ? catalogById[taskId] : null;
      var taskName = String(item.taskName || '').trim().replace(/\s+/g, ' ');
      if (!taskName && catalogEntry) {
        taskName = catalogEntry.name;
      }
      if (!taskName) continue;

      var cleanMembers = [];
      var seenMembers = {};
      if (Array.isArray(item.memberIds)) {
        for (var m = 0; m < item.memberIds.length; m++) {
          var mid = String(item.memberIds[m] || '').trim();
          if (mid && memberIdsMap[mid] && !seenMembers[mid]) {
            seenMembers[mid] = true;
            cleanMembers.push(mid);
          }
        }
      }

      var id = String(item.id || generateId('ta')).trim();
      while (seenAssignIds[id]) {
        id = generateId('ta');
      }
      seenAssignIds[id] = true;

      var scope = isValidTaskTimeScope(item.timeSlotScope) ? item.timeSlotScope : 'all_day';

      out.push({
        id: id,
        date: dateStr,
        taskId: taskId,
        taskName: taskName,
        memberIds: cleanMembers,
        timeSlotScope: scope,
        note: String(item.note || '').trim(),
        createdAt: String(item.createdAt || '').trim()
      });
    }

    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
    return out;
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
    var taskCatalog = sanitizeTaskCatalog(raw.taskCatalog);
    var taskAssignments = sanitizeTaskAssignments(raw.taskAssignments, personnel, taskCatalog);

    return {
      version: 2,
      currentYear: y,
      currentMonth: m,
      personnel: personnel,
      absences: absences,
      settings: settings,
      schedules: schedules,
      taskCatalog: taskCatalog,
      taskAssignments: taskAssignments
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
          var parsed = JSON.parse(raw);
          var needsPersist = !(parsed && parsed.settings && parsed.settings.familyRestV2Migrated && parsed.settings.familyNextMorningV3Migrated);
          var clean = sanitizeState(parsed);
          if (needsPersist) {
            saveState(clean);
          }
          return clean;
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
    shiftDateISO: shiftDateISO,
    getMonthKey: getMonthKey,
    parseMonthKey: parseMonthKey,
    getWeekdayLabel: getWeekdayLabel,
    generateId: generateId,
    parseTimeHHMM: parseTimeHHMM,
    formatShortTime: formatShortTime,
    normalizeCustomSlots: normalizeCustomSlots,
    updateCustomSlot: updateCustomSlot,
    sanitizeAllowedSlotIds: sanitizeAllowedSlotIds,
    getMemberDutyStatusOnDate: getMemberDutyStatusOnDate,
    getMemberAbsenceOnDate: getMemberAbsenceOnDate,
    getMonthAvailabilitySummary: getMonthAvailabilitySummary,
    entryKey: entryKey,
    createDefaultState: createDefaultState,
    sanitizeTaskCatalog: sanitizeTaskCatalog,
    sanitizeTaskAssignments: sanitizeTaskAssignments,
    sanitizeState: sanitizeState,
    getMonthSchedule: getMonthSchedule,
    setMonthSchedule: setMonthSchedule,
    saveState: saveState,
    loadState: loadState,
    loadStateFromIDB: loadStateFromIDB,
    HistoryManager: HistoryManager
  };
});
