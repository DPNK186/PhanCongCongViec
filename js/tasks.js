/**
 * tasks.js
 * Module quản lý đầu mục công việc và phân công công việc theo ngày:
 * - Phát hiện trùng / tương tự đầu mục công việc tiếng Việt
 * - Kiểm tra trùng lịch gác, nghỉ phép, công tác, ngừng gác
 * - Gợi ý & xếp hạng quân nhân đảm nhiệm (ưu tiên Chiến sĩ > QNCN, chưa cắt lên đầu)
 * - Tách riêng Sĩ quan thành danh mục dưới cùng (không gợi ý nhưng vẫn giao việc & tổng hợp)
 * - Tổng hợp theo Ngày, Tuần (T2–CN) và Tháng
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./constants.js'),
      require('./state.js'),
      require('./personnel.js'),
      require('./scheduler.js')
    );
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Tasks = factory(
      root.GuardApp.Constants,
      root.GuardApp.State,
      root.GuardApp.Personnel,
      root.GuardApp.Scheduler
    );
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, State, Personnel, Scheduler) {
  'use strict';

  var TASK_TIME_SCOPES = {
    all_day:   { id: 'all_day',   label: 'Cả ngày (tránh mọi ca gác)', shortLabel: 'Cả ngày',  startMin: 360,  endMin: 1800 },
    morning:   { id: 'morning',   label: 'Buổi sáng (06:00–11:30)',    shortLabel: 'Sáng',     startMin: 360,  endMin: 690  },
    noon:      { id: 'noon',      label: 'Buổi trưa (11:30–13:30)',    shortLabel: 'Trưa',     startMin: 690,  endMin: 810  },
    afternoon: { id: 'afternoon', label: 'Buổi chiều (13:30–18:00)',   shortLabel: 'Chiều',    startMin: 810,  endMin: 1080 },
    evening:   { id: 'evening',   label: 'Buổi tối (18:00–21:30)',     shortLabel: 'Tối',      startMin: 1080, endMin: 1290 },
    now:       { id: 'now',       label: 'Giờ hiện tại',               shortLabel: 'Hiện tại', startMin: null, endMin: null }
  };

  var TASK_TIME_SCOPE_ORDER = ['all_day', 'morning', 'noon', 'afternoon', 'evening', 'now'];

  function getTodayISO(nowDate) {
    var d = nowDate instanceof Date ? nowDate : new Date();
    return State.formatDateISO(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function getScopeInfo(scopeId, state) {
    if (TASK_TIME_SCOPES[scopeId]) return TASK_TIME_SCOPES[scopeId];
    var m = /^slot_(\d+)$/.exec(String(scopeId || ''));
    if (m && Scheduler) {
      var sid = parseInt(m[1], 10);
      var slot = Scheduler.getSlotById(sid, state);
      if (slot) {
        return {
          id: 'slot_' + sid,
          label: 'Ca ' + sid + ' (' + slot.shortLabel + ')',
          shortLabel: 'Ca ' + sid,
          startMin: slot.startMin,
          endMin: slot.endMin
        };
      }
    }
    return TASK_TIME_SCOPES.all_day;
  }

  /* ===================== VIETNAMESE TEXT NORMALIZATION & SIMILARITY ===================== */

  function normalizeVietnameseText(str) {
    var s = String(str || '').toLowerCase();
    if (typeof s.normalize === 'function') {
      s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    s = s.replace(/đ/g, 'd');
    s = s.replace(/[^a-z0-9\s]/g, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  function levenshteinDistance(a, b) {
    var la = a.length;
    var lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;

    var prev = [];
    var curr = [];
    var i;
    var j;
    for (j = 0; j <= lb; j++) {
      prev[j] = j;
    }
    for (i = 1; i <= la; i++) {
      curr[0] = i;
      var ca = a.charCodeAt(i - 1);
      for (j = 1; j <= lb; j++) {
        var cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        var del = prev[j] + 1;
        var ins = curr[j - 1] + 1;
        var sub = prev[j - 1] + cost;
        curr[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
      }
      var tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[lb];
  }

  function tokenJaccard(tokensA, tokensB) {
    if (tokensA.length === 0 || tokensB.length === 0) return 0;
    var setA = {};
    var setB = {};
    var unionCount = 0;
    var interCount = 0;
    var i;
    for (i = 0; i < tokensA.length; i++) {
      if (!setA[tokensA[i]]) {
        setA[tokensA[i]] = true;
        unionCount++;
      }
    }
    for (i = 0; i < tokensB.length; i++) {
      var tok = tokensB[i];
      if (!setB[tok]) {
        setB[tok] = true;
        if (setA[tok]) interCount++;
        else unionCount++;
      }
    }
    return unionCount > 0 ? (interCount / unionCount) : 0;
  }

  function findSimilarTasks(catalog, inputName, excludeTaskId) {
    var list = Array.isArray(catalog) ? catalog : [];
    var normInput = normalizeVietnameseText(inputName);
    if (!normInput) {
      return { exact: null, similar: [] };
    }

    var inputTokens = normInput.split(' ').filter(function (t) { return t.length > 0; });
    var exact = null;
    var similar = [];

    for (var i = 0; i < list.length; i++) {
      var task = list[i];
      if (!task || !task.name) continue;
      if (excludeTaskId && task.id === excludeTaskId) continue;

      var normTask = normalizeVietnameseText(task.name);
      if (!normTask) continue;

      if (normTask === normInput) {
        exact = task;
        continue;
      }

      if (task.archived) continue;

      var score = 0;
      var reason = '';

      if (normTask.indexOf(normInput) !== -1 || normInput.indexOf(normTask) !== -1) {
        var minLen = Math.min(normTask.length, normInput.length);
        var maxLenSub = Math.max(normTask.length, normInput.length);
        score = Math.max(score, 0.78 + 0.18 * (minLen / Math.max(1, maxLenSub)));
        reason = 'Chứa từ khóa tương đồng';
      }

      var taskTokens = normTask.split(' ').filter(function (t) { return t.length > 0; });
      var jacc = tokenJaccard(inputTokens, taskTokens);
      if (jacc >= 0.5) {
        var jScore = 0.65 + 0.3 * jacc;
        if (jScore > score) {
          score = jScore;
          reason = 'Trùng phần lớn từ khóa';
        }
      }

      var maxLen = Math.max(normTask.length, normInput.length);
      if (maxLen >= 4) {
        var dist = levenshteinDistance(normInput, normTask);
        var levSim = 1 - (dist / maxLen);
        if (levSim >= 0.72 && levSim > score) {
          score = levSim;
          reason = 'Gần giống tên đã có';
        }
      }

      if (score >= 0.65) {
        similar.push({
          task: task,
          score: Math.round(score * 100) / 100,
          reason: reason
        });
      }
    }

    similar.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.task.name.localeCompare(b.task.name, 'vi');
    });

    if (similar.length > 5) {
      similar = similar.slice(0, 5);
    }

    return {
      exact: exact,
      similar: similar
    };
  }

  /* ===================== TASK CATALOG CRUD ===================== */

  function ensureOrCreateTask(state, rawName, note) {
    if (!state) return { ok: false, error: 'Thiếu trạng thái ứng dụng.' };
    var cleanName = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      return { ok: false, error: 'Vui lòng nhập tên công việc.' };
    }
    if (!Array.isArray(state.taskCatalog)) {
      state.taskCatalog = [];
    }

    var match = findSimilarTasks(state.taskCatalog, cleanName, null);
    if (match.exact) {
      if (match.exact.archived) {
        match.exact.archived = false;
      }
      if (note !== undefined && String(note).trim() && !match.exact.note) {
        match.exact.note = String(note).trim();
      }
      return { ok: true, task: match.exact, created: false };
    }

    var newTask = {
      id: State.generateId('tk'),
      name: cleanName,
      note: String(note || '').trim(),
      archived: false,
      createdAt: getTodayISO()
    };
    state.taskCatalog.push(newTask);
    return { ok: true, task: newTask, created: true };
  }

  function renameTask(state, taskId, newName, newNote) {
    if (!state || !Array.isArray(state.taskCatalog)) {
      return { ok: false, error: 'Không tìm thấy danh mục công việc.' };
    }
    var cleanName = String(newName || '').trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      return { ok: false, error: 'Tên công việc không được để trống.' };
    }

    var dup = findSimilarTasks(state.taskCatalog, cleanName, taskId);
    if (dup.exact) {
      return { ok: false, error: 'Đã tồn tại đầu mục "' + dup.exact.name + '".' };
    }

    var target = null;
    for (var i = 0; i < state.taskCatalog.length; i++) {
      if (state.taskCatalog[i].id === taskId) {
        target = state.taskCatalog[i];
        break;
      }
    }
    if (!target) {
      return { ok: false, error: 'Không tìm thấy đầu mục cần sửa.' };
    }

    target.name = cleanName;
    if (newNote !== undefined) {
      target.note = String(newNote || '').trim();
    }

    if (Array.isArray(state.taskAssignments)) {
      for (var j = 0; j < state.taskAssignments.length; j++) {
        if (state.taskAssignments[j] && state.taskAssignments[j].taskId === taskId) {
          state.taskAssignments[j].taskName = cleanName;
        }
      }
    }
    return { ok: true, task: target };
  }

  function toggleArchiveTask(state, taskId, archived) {
    if (!state || !Array.isArray(state.taskCatalog)) return null;
    for (var i = 0; i < state.taskCatalog.length; i++) {
      if (state.taskCatalog[i].id === taskId) {
        state.taskCatalog[i].archived = Boolean(archived);
        return state.taskCatalog[i];
      }
    }
    return null;
  }

  function deleteTaskFromCatalog(state, taskId) {
    if (!state || !Array.isArray(state.taskCatalog)) return false;
    var before = state.taskCatalog.length;
    state.taskCatalog = state.taskCatalog.filter(function (t) { return t.id !== taskId; });
    return state.taskCatalog.length < before;
  }

  /* ===================== WEEK & MONTH RANGE HELPERS ===================== */

  function getWeekRange(isoDateStr) {
    var parsed = State.parseDateISO(isoDateStr);
    if (!parsed) {
      var today = new Date();
      parsed = { year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() };
    }
    var dt = new Date(parsed.year, parsed.month - 1, parsed.day);
    var dow = dt.getDay(); // 0=CN, 1=T2 ... 6=T7
    var offsetToMon = dow === 0 ? -6 : (1 - dow);
    var monday = new Date(parsed.year, parsed.month - 1, parsed.day + offsetToMon);

    var days = [];
    for (var i = 0; i < 7; i++) {
      var cur = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      days.push(State.formatDateISO(cur.getFullYear(), cur.getMonth() + 1, cur.getDate()));
    }
    var startISO = days[0];
    var endISO = days[6];
    var sParts = State.parseDateISO(startISO);
    var eParts = State.parseDateISO(endISO);
    var label = State.pad2(sParts.day) + '/' + State.pad2(sParts.month)
      + ' – ' + State.pad2(eParts.day) + '/' + State.pad2(eParts.month) + '/' + eParts.year;

    return {
      startISO: startISO,
      endISO: endISO,
      label: label,
      days: days
    };
  }

  function getMonthRange(year, month) {
    var totalDays = State.getDaysInMonth(year, month);
    return {
      startISO: State.formatDateISO(year, month, 1),
      endISO: State.formatDateISO(year, month, totalDays),
      label: 'Tháng ' + State.pad2(month) + '/' + year
    };
  }

  /* ===================== GUARD & ABSENCE AVAILABILITY ===================== */

  function getMemberGuardSlotsOnDate(state, memberId, dateStr) {
    var parsed = State.parseDateISO(dateStr);
    if (!parsed || !state) return [];
    var schedule = State.getMonthSchedule(state, parsed.year, parsed.month);
    var entries = (schedule && schedule.entries) || {};
    var activeIds = (state.settings && Array.isArray(state.settings.activeSlotIds) && state.settings.activeSlotIds.length > 0)
      ? state.settings.activeSlotIds
      : Constants.SHIFT_PRESETS.all11;
    var activeSlots = Scheduler ? Scheduler.getActiveSlots(activeIds, state) : [];

    var result = [];
    for (var i = 0; i < activeSlots.length; i++) {
      var slot = activeSlots[i];
      var ent = entries[State.entryKey(parsed.day, slot.id)];
      if (ent && ent.memberId === memberId) {
        result.push(slot);
      }
    }
    return result;
  }

  function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && bStart < aEnd;
  }

  function formatSlotsListLabel(slots) {
    return slots.map(function (s) {
      return 'Ca ' + s.id + ' (' + s.shortLabel + ')';
    }).join(', ');
  }

  function getMemberAvailabilityForTask(params) {
    var state = params.state;
    var member = params.member;
    var dateStr = params.dateStr;
    var timeSlotScope = params.timeSlotScope || 'all_day';
    var nowDate = params.nowDate instanceof Date ? params.nowDate : new Date();

    if (!member) {
      return {
        available: false,
        reasonCode: 'missing_member',
        label: 'Không hợp lệ',
        detail: '',
        conflictSlots: [],
        otherDayGuardSlots: []
      };
    }

    var dutyStatus = State.getMemberDutyStatusOnDate(member, dateStr);
    if (!dutyStatus.inRoster) {
      var dutyLabel = dutyStatus.reason === 'inactive'
        ? 'Ngừng gác'
        : (dutyStatus.reason === 'deleted' ? 'Đã xóa' : 'Ngoài TG gác');
      return {
        available: false,
        reasonCode: dutyStatus.reason || 'inactive',
        label: dutyLabel,
        detail: '',
        conflictSlots: [],
        otherDayGuardSlots: []
      };
    }

    var absence = State.getMemberAbsenceOnDate(state.absences || [], member.id, dateStr);
    if (absence) {
      var isDuty = absence.type === 'duty';
      return {
        available: false,
        reasonCode: isDuty ? 'duty' : 'leave',
        label: isDuty ? 'Đang công tác' : 'Đang nghỉ phép',
        detail: absence.note || '',
        conflictSlots: [],
        otherDayGuardSlots: []
      };
    }

    var dayGuardSlots = getMemberGuardSlotsOnDate(state, member.id, dateStr);
    var prevDateStr = State.shiftDateISO(dateStr, -1);
    var prevGuardSlots = prevDateStr ? getMemberGuardSlotsOnDate(state, member.id, prevDateStr) : [];

    var allSlots = Scheduler ? Scheduler.getAllSlots(state) : Constants.TIME_SLOTS;
    var dayStartMin = allSlots.length > 0 ? allSlots[0].startMin : 360;

    var conflictSlots = [];
    var otherDayGuardSlots = [];

    if (timeSlotScope === 'all_day') {
      if (dayGuardSlots.length > 0) {
        conflictSlots = dayGuardSlots.slice();
      }
    } else if (timeSlotScope === 'now') {
      var nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
      var i;
      if (nowMin < dayStartMin) {
        var guardMinPrev = nowMin + 1440;
        for (i = 0; i < prevGuardSlots.length; i++) {
          if (intervalsOverlap(prevGuardSlots[i].startMin, prevGuardSlots[i].endMin, guardMinPrev, guardMinPrev + 1)) {
            conflictSlots.push(prevGuardSlots[i]);
          }
        }
        for (i = 0; i < dayGuardSlots.length; i++) {
          if (intervalsOverlap(dayGuardSlots[i].startMin, dayGuardSlots[i].endMin, nowMin, nowMin + 1)) {
            conflictSlots.push(dayGuardSlots[i]);
          } else {
            otherDayGuardSlots.push(dayGuardSlots[i]);
          }
        }
      } else {
        for (i = 0; i < dayGuardSlots.length; i++) {
          if (intervalsOverlap(dayGuardSlots[i].startMin, dayGuardSlots[i].endMin, nowMin, nowMin + 1)) {
            conflictSlots.push(dayGuardSlots[i]);
          } else {
            otherDayGuardSlots.push(dayGuardSlots[i]);
          }
        }
        for (i = 0; i < prevGuardSlots.length; i++) {
          if (prevGuardSlots[i].endMin > 1440 && intervalsOverlap(prevGuardSlots[i].startMin - 1440, prevGuardSlots[i].endMin - 1440, nowMin, nowMin + 1)) {
            conflictSlots.push(prevGuardSlots[i]);
          }
        }
      }
    } else {
      var scopeInfo = getScopeInfo(timeSlotScope, state);
      var winStart = typeof scopeInfo.startMin === 'number' ? scopeInfo.startMin : 360;
      var winEnd = typeof scopeInfo.endMin === 'number' ? scopeInfo.endMin : 1800;

      for (var k = 0; k < dayGuardSlots.length; k++) {
        var sl = dayGuardSlots[k];
        if (intervalsOverlap(sl.startMin, sl.endMin, winStart, winEnd)) {
          conflictSlots.push(sl);
        } else {
          otherDayGuardSlots.push(sl);
        }
      }
      for (var p = 0; p < prevGuardSlots.length; p++) {
        var psl = prevGuardSlots[p];
        if (psl.endMin > 1440 && intervalsOverlap(psl.startMin - 1440, psl.endMin - 1440, winStart, winEnd)) {
          conflictSlots.push(psl);
        }
      }
    }

    if (conflictSlots.length > 0) {
      return {
        available: false,
        reasonCode: 'guard_conflict',
        label: 'Đang gác ' + formatSlotsListLabel(conflictSlots),
        detail: '',
        conflictSlots: conflictSlots,
        otherDayGuardSlots: otherDayGuardSlots
      };
    }

    return {
      available: true,
      reasonCode: null,
      label: otherDayGuardSlots.length > 0 ? ('Gác ' + formatSlotsListLabel(otherDayGuardSlots)) : 'Sẵn sàng',
      detail: '',
      conflictSlots: [],
      otherDayGuardSlots: otherDayGuardSlots
    };
  }

  /* ===================== SMART ASSIGNEE SUGGESTION ENGINE ===================== */

  function isSameTaskRef(assign, taskId, normTaskName) {
    if (!assign) return false;
    if (taskId && assign.taskId && assign.taskId === taskId) return true;
    if (normTaskName && normalizeVietnameseText(assign.taskName) === normTaskName) return true;
    return false;
  }

  function formatAssignReasonText(cand) {
    var parts = [];
    if (cand.todayCount === 0 && cand.weekCount === 0) {
      parts.push('Chưa cắt tuần này');
    } else if (cand.todayCount === 0) {
      parts.push('Chưa cắt hôm nay · ' + cand.weekCount + ' việc/tuần');
    } else {
      parts.push(cand.todayCount + ' việc hôm nay · ' + cand.weekCount + ' việc/tuần');
    }

    if (cand.sameTaskMonthCount > 0) {
      parts.push('Việc này: ' + cand.sameTaskMonthCount + ' lần/tháng');
    } else {
      parts.push(cand.monthCount + ' việc/tháng');
    }

    if (cand.availability.otherDayGuardSlots && cand.availability.otherDayGuardSlots.length > 0) {
      parts.push('Gác Ca ' + cand.availability.otherDayGuardSlots.map(function (s) { return s.id; }).join(',') + ' hôm nay');
    }
    return parts.join(' · ');
  }

  function suggestTaskAssignees(params) {
    var state = params.state || {};
    var dateStr = params.dateStr || getTodayISO();
    var taskId = params.taskId || '';
    var taskName = params.taskName || '';
    var timeSlotScope = params.timeSlotScope || 'all_day';
    var excludeAssignmentId = params.excludeAssignmentId || '';
    var nowDate = params.nowDate instanceof Date ? params.nowDate : new Date();

    var normTaskName = normalizeVietnameseText(taskName);
    var weekRange = getWeekRange(dateStr);
    var parsedDate = State.parseDateISO(dateStr);
    var monthRange = parsedDate
      ? getMonthRange(parsedDate.year, parsedDate.month)
      : { startISO: dateStr.slice(0, 7) + '-01', endISO: dateStr.slice(0, 7) + '-31' };

    var personnel = Array.isArray(state.personnel) ? state.personnel : [];
    var assignments = Array.isArray(state.taskAssignments) ? state.taskAssignments : [];

    var statsByMember = {};
    for (var i = 0; i < personnel.length; i++) {
      statsByMember[personnel[i].id] = {
        todayCount: 0,
        weekCount: 0,
        monthCount: 0,
        sameTaskMonthCount: 0,
        lastAssignedDate: ''
      };
    }

    for (var a = 0; a < assignments.length; a++) {
      var asg = assignments[a];
      if (!asg || (excludeAssignmentId && asg.id === excludeAssignmentId)) continue;
      var mIds = Array.isArray(asg.memberIds) ? asg.memberIds : [];
      var inWeek = asg.date >= weekRange.startISO && asg.date <= weekRange.endISO;
      var inMonth = asg.date >= monthRange.startISO && asg.date <= monthRange.endISO;
      var isToday = asg.date === dateStr;
      var isSameTask = isSameTaskRef(asg, taskId, normTaskName);

      for (var m = 0; m < mIds.length; m++) {
        var st = statsByMember[mIds[m]];
        if (!st) continue;
        if (isToday) st.todayCount++;
        if (inWeek) st.weekCount++;
        if (inMonth) {
          st.monthCount++;
          if (isSameTask) st.sameTaskMonthCount++;
        }
        if (asg.date <= dateStr && (!st.lastAssignedDate || asg.date > st.lastAssignedDate)) {
          st.lastAssignedDate = asg.date;
        }
      }
    }

    var recommended = [];
    var busy = [];
    var officers = [];

    for (var p = 0; p < personnel.length; p++) {
      var mem = personnel[p];
      if (!mem) continue;
      var status = Personnel ? Personnel.getMemberStatus(mem) : (mem.status || 'active');
      if (status === 'deleted') continue;

      var rank = Personnel ? Personnel.getMemberRank(mem) : (mem.rank || 'soldier');
      var avail = getMemberAvailabilityForTask({
        state: state,
        member: mem,
        dateStr: dateStr,
        timeSlotScope: timeSlotScope,
        nowDate: nowDate
      });
      var mStat = statsByMember[mem.id] || {
        todayCount: 0,
        weekCount: 0,
        monthCount: 0,
        sameTaskMonthCount: 0,
        lastAssignedDate: ''
      };

      var candidate = {
        member: mem,
        id: mem.id,
        name: mem.name,
        rank: rank,
        group: mem.group || 'standard',
        availability: avail,
        todayCount: mStat.todayCount,
        weekCount: mStat.weekCount,
        monthCount: mStat.monthCount,
        sameTaskMonthCount: mStat.sameTaskMonthCount,
        lastAssignedDate: mStat.lastAssignedDate,
        reasonText: ''
      };
      candidate.reasonText = formatAssignReasonText(candidate);

      if (rank === 'officer') {
        officers.push(candidate);
      } else if (avail.available) {
        recommended.push(candidate);
      } else {
        busy.push(candidate);
      }
    }

    var rankWeight = function (r) {
      if (r === 'soldier') return 0;
      if (r === 'nco') return 1;
      return 2;
    };

    recommended.sort(function (a, b) {
      var rw = rankWeight(a.rank) - rankWeight(b.rank);
      if (rw !== 0) return rw;
      if (a.todayCount !== b.todayCount) return a.todayCount - b.todayCount;
      if (a.weekCount !== b.weekCount) return a.weekCount - b.weekCount;
      if (a.sameTaskMonthCount !== b.sameTaskMonthCount) return a.sameTaskMonthCount - b.sameTaskMonthCount;
      if (a.monthCount !== b.monthCount) return a.monthCount - b.monthCount;
      if (a.lastAssignedDate !== b.lastAssignedDate) {
        if (!a.lastAssignedDate) return -1;
        if (!b.lastAssignedDate) return 1;
        return a.lastAssignedDate < b.lastAssignedDate ? -1 : 1;
      }
      var ga = a.availability.otherDayGuardSlots ? a.availability.otherDayGuardSlots.length : 0;
      var gb = b.availability.otherDayGuardSlots ? b.availability.otherDayGuardSlots.length : 0;
      if (ga !== gb) return ga - gb;
      return a.name.localeCompare(b.name, 'vi');
    });

    var busyOrder = { guard_conflict: 0, leave: 1, duty: 2, inactive: 3, before_start: 4, after_end: 5 };
    busy.sort(function (a, b) {
      var ba = busyOrder[a.availability.reasonCode] !== undefined ? busyOrder[a.availability.reasonCode] : 9;
      var bb = busyOrder[b.availability.reasonCode] !== undefined ? busyOrder[b.availability.reasonCode] : 9;
      if (ba !== bb) return ba - bb;
      var rw = rankWeight(a.rank) - rankWeight(b.rank);
      if (rw !== 0) return rw;
      return a.name.localeCompare(b.name, 'vi');
    });

    officers.sort(function (a, b) {
      if (a.availability.available !== b.availability.available) {
        return a.availability.available ? -1 : 1;
      }
      if (a.weekCount !== b.weekCount) return a.weekCount - b.weekCount;
      if (a.monthCount !== b.monthCount) return a.monthCount - b.monthCount;
      return a.name.localeCompare(b.name, 'vi');
    });

    return {
      dateStr: dateStr,
      timeSlotScope: timeSlotScope,
      weekRange: weekRange,
      recommended: recommended,
      busy: busy,
      officers: officers
    };
  }

  /* ===================== DAILY LOG & WEEKLY / MONTHLY SUMMARY ===================== */

  function getAssignmentsForDate(state, dateStr) {
    var personnel = (state && state.personnel) || [];
    var memberById = {};
    for (var i = 0; i < personnel.length; i++) {
      memberById[personnel[i].id] = personnel[i];
    }
    var list = (state && Array.isArray(state.taskAssignments)) ? state.taskAssignments : [];
    var out = [];
    for (var j = 0; j < list.length; j++) {
      var asg = list[j];
      if (!asg || asg.date !== dateStr) continue;
      var members = [];
      for (var m = 0; m < (asg.memberIds || []).length; m++) {
        if (memberById[asg.memberIds[m]]) {
          members.push(memberById[asg.memberIds[m]]);
        }
      }
      out.push({
        assignment: asg,
        scopeInfo: getScopeInfo(asg.timeSlotScope, state),
        members: members
      });
    }
    return out;
  }

  function computeTaskSummary(params) {
    var state = params.state || {};
    var scope = params.scope === 'month' ? 'month' : 'week';
    var anchorDateStr = params.anchorDateStr || getTodayISO();
    var parsedAnchor = State.parseDateISO(anchorDateStr);
    var year = params.year || (parsedAnchor ? parsedAnchor.year : new Date().getFullYear());
    var month = params.month || (parsedAnchor ? parsedAnchor.month : (new Date().getMonth() + 1));
    var taskFilterKey = String(params.taskFilterKey || '').trim();
    var rankFilter = String(params.rankFilter || 'all').trim();

    var period = scope === 'week'
      ? getWeekRange(anchorDateStr)
      : getMonthRange(year, month);

    var personnel = Array.isArray(state.personnel) ? state.personnel : [];
    var allAssignments = Array.isArray(state.taskAssignments) ? state.taskAssignments : [];

    var periodAssignments = [];
    var activeFilterNorm = taskFilterKey && taskFilterKey.indexOf('name:') === 0
      ? taskFilterKey.slice(5)
      : '';
    var activeFilterId = taskFilterKey && taskFilterKey.indexOf('id:') === 0
      ? taskFilterKey.slice(3)
      : '';

    var taskOptionsMap = {};
    for (var c = 0; c < (state.taskCatalog || []).length; c++) {
      var cat = state.taskCatalog[c];
      if (cat && !cat.archived) {
        taskOptionsMap['id:' + cat.id] = { key: 'id:' + cat.id, name: cat.name };
      }
    }

    for (var a = 0; a < allAssignments.length; a++) {
      var asg = allAssignments[a];
      if (!asg || asg.date < period.startISO || asg.date > period.endISO) continue;
      if (asg.taskId) {
        if (!taskOptionsMap['id:' + asg.taskId]) {
          taskOptionsMap['id:' + asg.taskId] = { key: 'id:' + asg.taskId, name: asg.taskName };
        }
      } else {
        var nk = 'name:' + normalizeVietnameseText(asg.taskName);
        if (!taskOptionsMap[nk]) {
          taskOptionsMap[nk] = { key: nk, name: asg.taskName };
        }
      }

      if (activeFilterId && asg.taskId !== activeFilterId) continue;
      if (activeFilterNorm && normalizeVietnameseText(asg.taskName) !== activeFilterNorm) continue;
      periodAssignments.push(asg);
    }

    var memberHasInPeriod = {};
    for (var pa = 0; pa < periodAssignments.length; pa++) {
      var ids = periodAssignments[pa].memberIds || [];
      for (var mi = 0; mi < ids.length; mi++) {
        memberHasInPeriod[ids[mi]] = true;
      }
    }

    var rows = [];
    var rowById = {};
    for (var p = 0; p < personnel.length; p++) {
      var mem = personnel[p];
      if (!mem) continue;
      var status = Personnel ? Personnel.getMemberStatus(mem) : (mem.status || 'active');
      if (status === 'deleted' && !memberHasInPeriod[mem.id]) continue;
      var rank = Personnel ? Personnel.getMemberRank(mem) : (mem.rank || 'soldier');
      if (rankFilter !== 'all' && rank !== rankFilter) continue;

      var row = {
        member: mem,
        id: mem.id,
        name: mem.name,
        rank: rank,
        status: status,
        totalCount: 0,
        byTask: {},
        lastDate: '',
        assignments: [],
        balanceStatus: rank === 'officer' ? 'officer_separate' : 'balanced',
        deltaFromAvg: 0
      };
      rowById[mem.id] = row;
      rows.push(row);
    }

    for (var j = 0; j < periodAssignments.length; j++) {
      var item = periodAssignments[j];
      var mList = item.memberIds || [];
      for (var mIdx = 0; mIdx < mList.length; mIdx++) {
        var r = rowById[mList[mIdx]];
        if (!r) continue;
        r.totalCount++;
        r.byTask[item.taskName] = (r.byTask[item.taskName] || 0) + 1;
        if (!r.lastDate || item.date > r.lastDate) {
          r.lastDate = item.date;
        }
        r.assignments.push(item);
      }
    }

    var groupStats = {
      soldier: { count: 0, total: 0, avg: 0 },
      nco: { count: 0, total: 0, avg: 0 },
      officer: { count: 0, total: 0, avg: 0 }
    };

    for (var g = 0; g < rows.length; g++) {
      var rg = rows[g];
      if (rg.status === 'deleted' || rg.status === 'inactive') continue;
      var gs = groupStats[rg.rank];
      if (gs) {
        gs.count++;
        gs.total += rg.totalCount;
      }
    }
    ['soldier', 'nco', 'officer'].forEach(function (rk) {
      if (groupStats[rk].count > 0) {
        groupStats[rk].avg = Math.round((groupStats[rk].total / groupStats[rk].count) * 10) / 10;
      }
    });

    for (var b = 0; b < rows.length; b++) {
      var rb = rows[b];
      if (rb.rank === 'officer') {
        rb.balanceStatus = 'officer_separate';
        rb.deltaFromAvg = 0;
        continue;
      }
      var avg = groupStats[rb.rank] ? groupStats[rb.rank].avg : 0;
      rb.deltaFromAvg = Math.round((rb.totalCount - avg) * 10) / 10;
      if (rb.status !== 'active') {
        rb.balanceStatus = 'inactive';
      } else if (rb.totalCount === 0 || rb.deltaFromAvg <= -0.8) {
        rb.balanceStatus = 'priority';
      } else if (rb.deltaFromAvg >= 1.2) {
        rb.balanceStatus = 'high';
      } else {
        rb.balanceStatus = 'balanced';
      }
    }

    var rankSortOrder = { soldier: 0, nco: 1, officer: 2 };
    rows.sort(function (a, b) {
      var ro = (rankSortOrder[a.rank] || 9) - (rankSortOrder[b.rank] || 9);
      if (ro !== 0) return ro;
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      return a.name.localeCompare(b.name, 'vi');
    });

    var taskOptions = Object.keys(taskOptionsMap).map(function (k) { return taskOptionsMap[k]; });
    taskOptions.sort(function (a, b) { return a.name.localeCompare(b.name, 'vi'); });

    return {
      scope: scope,
      period: period,
      assignments: periodAssignments,
      rows: rows,
      groupStats: groupStats,
      taskOptions: taskOptions
    };
  }

  return {
    TASK_TIME_SCOPES: TASK_TIME_SCOPES,
    TASK_TIME_SCOPE_ORDER: TASK_TIME_SCOPE_ORDER,
    getTodayISO: getTodayISO,
    getScopeInfo: getScopeInfo,
    normalizeVietnameseText: normalizeVietnameseText,
    levenshteinDistance: levenshteinDistance,
    findSimilarTasks: findSimilarTasks,
    ensureOrCreateTask: ensureOrCreateTask,
    renameTask: renameTask,
    toggleArchiveTask: toggleArchiveTask,
    deleteTaskFromCatalog: deleteTaskFromCatalog,
    getWeekRange: getWeekRange,
    getMonthRange: getMonthRange,
    getMemberGuardSlotsOnDate: getMemberGuardSlotsOnDate,
    getMemberAvailabilityForTask: getMemberAvailabilityForTask,
    suggestTaskAssignees: suggestTaskAssignees,
    getAssignmentsForDate: getAssignmentsForDate,
    computeTaskSummary: computeTaskSummary
  };
});
