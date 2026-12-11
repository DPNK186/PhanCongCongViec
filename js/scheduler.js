/**
 * scheduler.js
 * Thuật toán lập lịch, kiểm tra ràng buộc cứng/mềm, tính định mức công bằng quy đổi
 * (hỗ trợ quân số mở, tùy chỉnh giờ từng ca, cân bằng cuối tuần T7/CN liên tháng,
 * kiểm tra ranh giới chuyển tháng) và bảng tổng hợp theo từng khung giờ × từng quân nhân.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants.js'), require('./state.js'));
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Scheduler = factory(root.GuardApp.Constants, root.GuardApp.State);
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, State) {
  'use strict';

  function getAllSlots(stateOrSlots) {
    if (Array.isArray(stateOrSlots) && stateOrSlots.length > 0) {
      return stateOrSlots;
    }
    if (stateOrSlots && stateOrSlots.settings && Array.isArray(stateOrSlots.settings.customSlots) && stateOrSlots.settings.customSlots.length > 0) {
      return stateOrSlots.settings.customSlots;
    }
    return Constants.TIME_SLOTS;
  }

  function getSlotById(slotId, stateOrSlots) {
    var slots = getAllSlots(stateOrSlots);
    for (var i = 0; i < slots.length; i++) {
      if (slots[i].id === slotId) return slots[i];
    }
    return null;
  }

  function getActiveSlots(activeSlotIds, stateOrSlots) {
    var allSlots = getAllSlots(stateOrSlots);
    var idSet = {};
    var ids = Array.isArray(activeSlotIds) && activeSlotIds.length > 0
      ? activeSlotIds
      : Constants.SHIFT_PRESETS.all11;
    for (var j = 0; j < ids.length; j++) {
      idSet[ids[j]] = true;
    }
    var list = [];
    for (var k = 0; k < allSlots.length; k++) {
      if (idSet[allSlots[k].id]) {
        list.push(allSlots[k]);
      }
    }
    return list;
  }

  function isWeekendDay(year, month, day) {
    var dow = new Date(year, month - 1, day).getDay();
    return dow === 0 || dow === 6;
  }

  function getPrevMonth(year, month) {
    if (month <= 1) return { year: year - 1, month: 12 };
    return { year: year, month: month - 1 };
  }

  function getAbsInterval(day, slot) {
    var base = (day - 1) * 1440;
    return {
      start: base + slot.startMin,
      end: base + slot.endMin
    };
  }

  function getGapMinutes(dayA, slotA, dayB, slotB) {
    var a = getAbsInterval(dayA, slotA);
    var b = getAbsInterval(dayB, slotB);
    if (a.start < b.end && b.start < a.end) {
      return -Math.min(a.end - b.start, b.end - a.start);
    }
    return a.start >= b.end ? (a.start - b.end) : (b.start - a.end);
  }

  function getRankAllowedSlotIds(rankKey, stateOrSlots) {
    var key = (Constants.RANKS && Constants.RANKS[rankKey]) ? rankKey : 'soldier';
    if (stateOrSlots && stateOrSlots.settings && stateOrSlots.settings.rankAllowedSlots && Array.isArray(stateOrSlots.settings.rankAllowedSlots[key]) && stateOrSlots.settings.rankAllowedSlots[key].length > 0) {
      return stateOrSlots.settings.rankAllowedSlots[key].slice();
    }
    if (Constants.DEFAULT_RANK_ALLOWED_SLOTS && Array.isArray(Constants.DEFAULT_RANK_ALLOWED_SLOTS[key])) {
      return Constants.DEFAULT_RANK_ALLOWED_SLOTS[key].slice();
    }
    var rankInfo = Constants.RANKS && Constants.RANKS[key];
    if (rankInfo && Array.isArray(rankInfo.defaultSlots)) {
      return rankInfo.defaultSlots.slice();
    }
    return Constants.SHIFT_PRESETS.all11.slice();
  }

  function getGroupAllowedSlotIds(groupKey, stateOrSlots) {
    var key = (Constants.GROUPS && Constants.GROUPS[groupKey]) ? groupKey : 'standard';
    if (stateOrSlots && stateOrSlots.settings && stateOrSlots.settings.groupAllowedSlots && Array.isArray(stateOrSlots.settings.groupAllowedSlots[key]) && stateOrSlots.settings.groupAllowedSlots[key].length > 0) {
      return stateOrSlots.settings.groupAllowedSlots[key].slice();
    }
    if (Constants.DEFAULT_GROUP_ALLOWED_SLOTS && Array.isArray(Constants.DEFAULT_GROUP_ALLOWED_SLOTS[key])) {
      return Constants.DEFAULT_GROUP_ALLOWED_SLOTS[key].slice();
    }
    return Constants.SHIFT_PRESETS.all11.slice();
  }

  function getMemberAllowedSlotIds(member, stateOrSlots) {
    var rankKey = (member && Constants.RANKS && Constants.RANKS[member.rank]) ? member.rank : 'soldier';
    var groupKey = (member && Constants.GROUPS && Constants.GROUPS[member.group]) ? member.group : 'standard';
    var rankIds = getRankAllowedSlotIds(rankKey, stateOrSlots);
    var groupIds = getGroupAllowedSlotIds(groupKey, stateOrSlots);

    var groupSet = {};
    for (var g = 0; g < groupIds.length; g++) groupSet[groupIds[g]] = true;

    var capIds = [];
    for (var r = 0; r < rankIds.length; r++) {
      if (groupSet[rankIds[r]]) capIds.push(rankIds[r]);
    }
    capIds.sort(function (a, b) { return a - b; });

    if (member && Array.isArray(member.allowedSlotIds) && member.allowedSlotIds.length > 0) {
      var capSet = {};
      for (var c = 0; c < capIds.length; c++) capSet[capIds[c]] = true;
      var filtered = [];
      var seen = {};
      for (var j = 0; j < member.allowedSlotIds.length; j++) {
        var sid = Number(member.allowedSlotIds[j]);
        if (capSet[sid] && !seen[sid]) {
          seen[sid] = true;
          filtered.push(sid);
        }
      }
      filtered.sort(function (a, b) { return a - b; });
      return filtered;
    }
    return capIds;
  }

  function isMemberAllowedSlot(member, slotId, stateOrSlots) {
    var allowed = getMemberAllowedSlotIds(member, stateOrSlots);
    return allowed.indexOf(Number(slotId)) !== -1;
  }

  function auditScheduleCell(params) {
    var state = params.state;
    var member = params.member;
    var day = params.day;
    var slot = params.slot;
    var year = params.year;
    var month = params.month;
    var todayISO = params.todayISO || '';

    var conflicts = [];
    var hasAbsenceConflict = false;
    var hasSlotConflict = false;

    if (!member || !slot) {
      return { hasConflict: false, hasAbsenceConflict: false, hasSlotConflict: false, conflicts: conflicts };
    }

    var dateStr = State.formatDateISO(year, month, day);

    // 1. Trùng lịch Nghỉ phép / Công tác (cảnh báo cả ngày đã qua lẫn tương lai)
    var ab = State.getMemberAbsenceOnDate((state && state.absences) || [], member.id, dateStr);
    if (ab) {
      hasAbsenceConflict = true;
      var isDuty = ab.type === 'duty';
      conflicts.push({
        code: 'absence_conflict',
        type: ab.type,
        shortLabel: isDuty ? 'Trùng CT' : 'Trùng Phép',
        label: 'Trùng lịch ' + (isDuty ? 'Công tác' : 'Nghỉ phép') + (ab.note ? ' (' + ab.note + ')' : ''),
        severity: 'danger'
      });
    }

    // 2. Ngoài ca đảm nhiệm (chỉ cảnh báo từ ngày hôm nay trở đi, không cảnh báo ngày đã qua)
    if (todayISO && dateStr >= todayISO) {
      if (!isMemberAllowedSlot(member, slot.id, state)) {
        hasSlotConflict = true;
        var rankKey = (Constants.RANKS && Constants.RANKS[member.rank]) ? member.rank : 'soldier';
        var rankInfo = Constants.RANKS && Constants.RANKS[rankKey];
        var groupKey = (Constants.GROUPS && Constants.GROUPS[member.group]) ? member.group : 'standard';
        var groupInfo = Constants.GROUPS && Constants.GROUPS[groupKey];
        var rankSlots = getRankAllowedSlotIds(rankKey, state);
        var groupSlots = getGroupAllowedSlotIds(groupKey, state);
        var cfLabel = 'Ca ' + slot.id + ' không nằm trong ca đảm nhiệm hiện tại của quân nhân';
        if (rankSlots.indexOf(slot.id) === -1 && rankInfo) {
          cfLabel = rankInfo.label + ' không đảm nhiệm Ca ' + slot.id + ' theo cấu hình đối tượng';
        } else if (groupSlots.indexOf(slot.id) === -1 && groupInfo) {
          cfLabel = groupInfo.label + ' không đảm nhiệm Ca ' + slot.id + ' theo cấu hình nhóm';
        }
        conflicts.push({
          code: 'slot_not_allowed_future',
          shortLabel: 'Ngoài ca',
          label: cfLabel,
          severity: 'warn'
        });
      }
    }

    return {
      hasConflict: conflicts.length > 0,
      hasAbsenceConflict: hasAbsenceConflict,
      hasSlotConflict: hasSlotConflict,
      conflicts: conflicts
    };
  }

  function computeGroupFairnessSummary(membersList, activeSlots, stateOrSlots, isCumulative) {
    var list = Array.isArray(membersList) ? membersList : [];
    var slots = Array.isArray(activeSlots) ? activeSlots : getAllSlots(stateOrSlots);
    var eligibleMembers = [];
    var sumSqShifts = 0;
    var maxAbsDelta = 0;

    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m) continue;
      var tShifts = isCumulative ? (m.totalTargetShifts || 0) : (m.targetShifts || 0);
      var aDays = isCumulative ? (m.totalActiveDays || 0) : (m.activeDays || 0);
      if (aDays > 0 && tShifts > 0) {
        eligibleMembers.push(m);
        var d = m.deltaShifts || 0;
        sumSqShifts += d * d;
        if (Math.abs(d) > maxAbsDelta) maxAbsDelta = Math.abs(d);
      }
    }

    var nElig = eligibleMembers.length;
    var stdDevShifts = nElig > 0 ? Math.sqrt(sumSqShifts / nElig) : 0;
    var fairnessIndex = nElig > 0
      ? Math.max(0, Math.min(100, Math.round((100 - stdDevShifts * 15 - maxAbsDelta * 3) * 10) / 10))
      : 100;

    var slotStats = {};
    for (var s = 0; s < slots.length; s++) {
      var sid = slots[s].id;
      var sumC = 0;
      var sumH = 0;
      var eligCnt = 0;
      var minC = Infinity;
      var maxC = 0;
      for (var j = 0; j < list.length; j++) {
        var row = list[j];
        if (!row) continue;
        var eligDays = row.eligibleDaysBySlot ? (row.eligibleDaysBySlot[sid] || 0) : 0;
        if (eligDays > 0) {
          var c = (row.bySlot && row.bySlot[sid]) ? row.bySlot[sid].count : 0;
          var h = (row.bySlot && row.bySlot[sid]) ? row.bySlot[sid].hours : 0;
          sumC += c;
          sumH += h;
          eligCnt++;
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
        }
      }
      if (minC === Infinity) minC = 0;
      slotStats[sid] = {
        slotId: sid,
        eligibleCount: eligCnt,
        totalCount: sumC,
        totalHours: sumH,
        avgCount: eligCnt > 0 ? sumC / eligCnt : 0,
        avgHours: eligCnt > 0 ? sumH / eligCnt : 0,
        minCount: minC,
        maxCount: maxC
      };
    }

    return {
      memberCount: list.length,
      eligibleMemberCount: nElig,
      stdDevShifts: stdDevShifts,
      maxAbsDeltaShifts: maxAbsDelta,
      fairnessIndex: fairnessIndex,
      slotStats: slotStats
    };
  }

  function getFamilyExemptReason(member, day, slot, isWeekendOrYear, month) {
    if (!member || !slot) return null;
    if (member.group !== 'family_even' && member.group !== 'family_odd') return null;
    var isOfficer = member.rank === 'officer';
    var isWk = false;
    if (typeof isWeekendOrYear === 'boolean') {
      isWk = isWeekendOrYear;
    } else if (typeof isWeekendOrYear === 'number' && typeof month === 'number') {
      isWk = isWeekendDay(isWeekendOrYear, month, day);
    }
    var isSameDayExempt = isWk
      ? (slot.isFamilyWeekendRest || isOfficer)
      : (slot.isFamilyRestWindow || isOfficer);
    if (isSameDayExempt) {
      if (member.group === 'family_even' && day % 2 === 0) {
        return (isWk && !slot.isFamilyRestWindow) ? 'family_even_weekend' : 'family_even';
      }
      if (member.group === 'family_odd' && day % 2 !== 0) {
        return (isWk && !slot.isFamilyRestWindow) ? 'family_odd_weekend' : 'family_odd';
      }
    }
    if (slot.isFamilyNextMorningRest) {
      if (member.group === 'family_odd' && day % 2 === 0) return 'family_odd_next_morning';
      if (member.group === 'family_even' && day % 2 !== 0) return 'family_even_next_morning';
    }
    return null;
  }

  function isFamilyExemptOnSlot(member, day, slot, isWeekendOrYear, month) {
    return getFamilyExemptReason(member, day, slot, isWeekendOrYear, month) !== null;
  }

  function checkHardConstraints(params) {
    var state = params.state || null;
    var member = params.member;
    var day = params.day;
    var slot = params.slot;
    var year = params.year;
    var month = params.month;
    var absences = params.absences || [];
    var memberSlots = params.memberSlots || [];
    var minRestHours = typeof params.minRestHours === 'number' ? params.minRestHours : 4;

    var hardViolations = [];
    var softWarnings = [];

    if (!member || !slot) {
      hardViolations.push({ code: 'invalid', label: 'Dữ liệu quân nhân hoặc ca trực không hợp lệ' });
      return { hardViolations: hardViolations, softWarnings: softWarnings, minGapMinutes: 0 };
    }

    var dateStr = State.formatDateISO(year, month, day);

    var dutyStatus = State.getMemberDutyStatusOnDate(member, dateStr);
    if (!dutyStatus.inRoster) {
      if (dutyStatus.reason === 'deleted') {
        hardViolations.push({
          code: 'deleted',
          label: 'Quân nhân đã bị xóa khỏi danh sách gác'
        });
      } else if (dutyStatus.reason === 'inactive') {
        hardViolations.push({
          code: 'inactive',
          label: 'Đang ở trạng thái ngừng gác (Inactive)'
        });
      } else if (dutyStatus.reason === 'before_start') {
        hardViolations.push({
          code: 'before_start',
          label: 'Chưa đến ngày bắt đầu gác (' + State.formatDateVN(member.dutyStartDate) + ')'
        });
      } else {
        hardViolations.push({
          code: 'after_end',
          label: 'Đã kết thúc thời gian gác (' + State.formatDateVN(member.dutyEndDate) + ')'
        });
      }
    }

    var ab = State.getMemberAbsenceOnDate(absences, member.id, dateStr);
    if (ab) {
      hardViolations.push({
        code: ab.type,
        label: ab.type === 'duty' ? 'Đang đi công tác' : 'Đang nghỉ phép'
      });
    }

    var rankKey = (Constants.RANKS && Constants.RANKS[member.rank]) ? member.rank : 'soldier';
    var rankInfo = Constants.RANKS && Constants.RANKS[rankKey];
    var rankAllowed = getRankAllowedSlotIds(rankKey, state);
    var groupKey = (Constants.GROUPS && Constants.GROUPS[member.group]) ? member.group : 'standard';
    var groupInfo = Constants.GROUPS && Constants.GROUPS[groupKey];
    var groupAllowed = getGroupAllowedSlotIds(groupKey, state);

    if (rankAllowed.indexOf(slot.id) === -1) {
      hardViolations.push({
        code: 'rank_slot_restricted',
        label: (rankInfo ? rankInfo.label : 'Đối tượng') + ' không đảm nhiệm Ca ' + slot.id
      });
    } else if (groupAllowed.indexOf(slot.id) === -1) {
      hardViolations.push({
        code: 'group_slot_restricted',
        label: (groupInfo ? groupInfo.label : 'Nhóm') + ' không đảm nhiệm Ca ' + slot.id
      });
    } else if (Array.isArray(member.allowedSlotIds) && member.allowedSlotIds.length > 0 && member.allowedSlotIds.indexOf(slot.id) === -1) {
      hardViolations.push({
        code: 'slot_not_allowed',
        label: 'Không đảm nhiệm Ca ' + slot.id + ' (đã bỏ chọn)'
      });
    }

    var isWkDay = isWeekendDay(year, month, day);
    var famExempt = getFamilyExemptReason(member, day, slot, isWkDay);
    if (famExempt === 'family_even') {
      hardViolations.push({
        code: 'family_even',
        label: 'Miễn trực khu gia đình ngày chẵn (Ca ' + slot.id + ': ' + slot.label + ')'
      });
    } else if (famExempt === 'family_odd') {
      hardViolations.push({
        code: 'family_odd',
        label: 'Miễn trực khu gia đình ngày lẻ (Ca ' + slot.id + ': ' + slot.label + ')'
      });
    } else if (famExempt === 'family_even_weekend') {
      hardViolations.push({
        code: 'family_even_weekend',
        label: 'Miễn trực cuối tuần ngày chẵn (Khu GĐ ngày chẵn - Ca ' + slot.id + ': ' + slot.label + ')'
      });
    } else if (famExempt === 'family_odd_weekend') {
      hardViolations.push({
        code: 'family_odd_weekend',
        label: 'Miễn trực cuối tuần ngày lẻ (Khu GĐ ngày lẻ - Ca ' + slot.id + ': ' + slot.label + ')'
      });
    } else if (famExempt === 'family_odd_next_morning') {
      hardViolations.push({
        code: 'family_odd_next_morning',
        label: 'Miễn Ca ' + slot.id + ' sáng ngày chẵn hôm sau (Khu GĐ ngày lẻ)'
      });
    } else if (famExempt === 'family_even_next_morning') {
      hardViolations.push({
        code: 'family_even_next_morning',
        label: 'Miễn Ca ' + slot.id + ' sáng ngày lẻ hôm sau (Khu GĐ ngày chẵn)'
      });
    }

    var minGapMinutes = Infinity;
    var sameDayCount = 0;
    var hasOverlap = false;
    var hasConsecutiveNight = false;
    var hasPrevSameSlot = false;
    var hasNextSameSlot = false;
    var sameSlotInWeekCount = 0;
    var minSameSlotWeekDist = Infinity;

    for (var i = 0; i < memberSlots.length; i++) {
      var ex = memberSlots[i];
      if (!ex || !ex.slot) continue;
      var gap = getGapMinutes(day, slot, ex.day, ex.slot);
      if (gap < 0) {
        hasOverlap = true;
      } else if (gap < minGapMinutes) {
        minGapMinutes = gap;
      }
      if (ex.day === day) {
        sameDayCount++;
      }
      if (slot.category === 'night' && ex.slot.category === 'night' && Math.abs(ex.day - day) === 1) {
        hasConsecutiveNight = true;
      }
      if (ex.slot.id === slot.id) {
        var dayDist = Math.abs(ex.day - day);
        if (ex.day === day - 1) hasPrevSameSlot = true;
        else if (ex.day === day + 1) hasNextSameSlot = true;
        else if (dayDist >= 2 && dayDist <= 6) {
          sameSlotInWeekCount++;
          if (dayDist < minSameSlotWeekDist) minSameSlotWeekDist = dayDist;
        }
      }
    }

    if (hasOverlap) {
      hardViolations.push({
        code: 'overlap',
        label: 'Trùng khung giờ với một ca khác'
      });
    }

    if (sameDayCount >= 2) {
      hardViolations.push({
        code: 'max_daily_shifts',
        label: 'Đã trực đủ tối đa 2 ca trong ngày'
      });
    }

    var minRestMin = minRestHours * 60;
    if (!hasOverlap && minGapMinutes === 0) {
      hardViolations.push({
        code: 'back_to_back',
        label: 'Hai ca nối đuôi liên tiếp (0h nghỉ)'
      });
    } else if (!hasOverlap && minGapMinutes < minRestMin) {
      hardViolations.push({
        code: 'min_rest_gap',
        label: 'Khoảng nghỉ chưa đủ ' + minRestHours + 'h (chỉ có ' + (minGapMinutes / 60).toFixed(1) + 'h)'
      });
    }

    if (sameDayCount >= 1) {
      softWarnings.push({
        code: 'same_day_multiple',
        label: 'Trực ' + (sameDayCount + 1) + ' ca trong cùng ngày'
      });
    }
    if (hasPrevSameSlot || hasNextSameSlot) {
      var sameSlotDesc = hasPrevSameSlot && hasNextSameSlot
        ? 'Trùng Ca ' + slot.id + ' với cả ngày hôm trước và hôm sau'
        : (hasPrevSameSlot
          ? 'Trùng Ca ' + slot.id + ' ngày hôm trước'
          : 'Trùng Ca ' + slot.id + ' ngày hôm sau');
      softWarnings.push({
        code: 'consecutive_same_slot',
        label: sameSlotDesc
      });
    }
    if (sameSlotInWeekCount > 0) {
      softWarnings.push({
        code: 'same_slot_in_week',
        count: sameSlotInWeekCount,
        minDist: minSameSlotWeekDist,
        label: 'Đã trực Ca ' + slot.id + ' trong tuần (' + sameSlotInWeekCount + ' lần, gần nhất cách ' + minSameSlotWeekDist + ' ngày)'
      });
    }
    if (hasConsecutiveNight) {
      softWarnings.push({
        code: 'consecutive_night',
        label: 'Trực ca đêm 2 ngày liên tiếp'
      });
    }
    if (!hasOverlap && minGapMinutes >= minRestMin && minGapMinutes < 480) {
      softWarnings.push({
        code: 'short_recovery',
        label: 'Thời gian hồi sức ngắn (' + (minGapMinutes / 60).toFixed(1) + 'h)'
      });
    }

    return {
      hardViolations: hardViolations,
      softWarnings: softWarnings,
      minGapMinutes: minGapMinutes
    };
  }

  function resolveEffectiveDays(year, month, daysInMonth, untilDateISO) {
    if (!untilDateISO) return daysInMonth;
    var parsed = State.parseDateISO(untilDateISO);
    if (!parsed) return daysInMonth;
    if (year < parsed.year || (year === parsed.year && month < parsed.month)) {
      return daysInMonth;
    }
    if (year > parsed.year || (year === parsed.year && month > parsed.month)) {
      return 0;
    }
    return Math.min(daysInMonth, Math.max(0, parsed.day));
  }

  function computeFairnessStats(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var untilDateISO = params.untilDateISO || null;
    var scheduleObj = params.entriesOverride
      ? { entries: params.entriesOverride }
      : State.getMonthSchedule(state, year, month);
    var entries = (scheduleObj && scheduleObj.entries) || {};

    var personnel = state.personnel || [];
    var absences = state.absences || [];
    var settings = state.settings || Constants.DEFAULT_SETTINGS;
    var allSlots = getAllSlots(state);
    var activeSlots = getActiveSlots(settings.activeSlotIds, allSlots);
    var activeSlotIdSet = {};
    for (var s = 0; s < activeSlots.length; s++) {
      activeSlotIdSet[activeSlots[s].id] = true;
    }

    var daysInMonth = State.getDaysInMonth(year, month);
    var effectiveDays = resolveEffectiveDays(year, month, daysInMonth, untilDateISO);
    var availability = State.getMonthAvailabilitySummary(personnel, absences, year, month);

    var isWeekendByDay = {};
    var weekendDayCount = 0;
    for (var wd = 1; wd <= effectiveDays; wd++) {
      var wk = isWeekendDay(year, month, wd);
      isWeekendByDay[wd] = wk;
      if (wk) weekendDayCount++;
    }

    var totalScheduledSlots = effectiveDays * activeSlots.length;
    var totalWeekendSlots = weekendDayCount * activeSlots.length;
    var totalScheduledHours = 0;
    var totalDaySlots = 0;
    var totalEveningSlots = 0;
    var totalNightSlots = 0;

    for (var sl = 0; sl < activeSlots.length; sl++) {
      var slotObj = activeSlots[sl];
      totalScheduledHours += slotObj.hours * effectiveDays;
      if (slotObj.category === 'day') totalDaySlots += effectiveDays;
      else if (slotObj.category === 'evening') totalEveningSlots += effectiveDays;
      else totalNightSlots += effectiveDays;
    }

    var totalActiveDays = 0;
    var totalActiveWeekendDays = 0;
    var totalEligibleEveningDays = 0;
    var totalEligibleWeekendSlotDays = 0;
    var eligibleEveningDaysByMember = {};
    var activeWeekendDaysByMember = {};
    var eligibleWeekendSlotDaysByMember = {};
    var eligibleDaysByMemberSlot = {};
    var totalEligibleDaysBySlot = {};
    var periodAvByMember = {};

    for (var sInit = 0; sInit < activeSlots.length; sInit++) {
      totalEligibleDaysBySlot[activeSlots[sInit].id] = 0;
    }

    for (var i = 0; i < personnel.length; i++) {
      var m = personnel[i];
      var av = availability[m.id];

      var allowedIds = getMemberAllowedSlotIds(m, state);
      var allowedSet = {};
      for (var al = 0; al < allowedIds.length; al++) {
        allowedSet[allowedIds[al]] = true;
      }

      var memSlotEligible = {};
      for (var msInit = 0; msInit < activeSlots.length; msInit++) {
        memSlotEligible[activeSlots[msInit].id] = 0;
      }

      var pRoster = 0;
      var pInactive = 0;
      var pLeave = 0;
      var pDuty = 0;
      var pAbsence = 0;
      var pActive = 0;
      var eveDays = 0;
      var wkDays = 0;
      var wkSlotDays = 0;

      for (var d = 1; d <= effectiveDays; d++) {
        if (av.inactiveDates.has(d)) {
          pInactive++;
          continue;
        }
        pRoster++;
        if (av.leaveDates.has(d)) {
          pLeave++;
          pAbsence++;
          continue;
        }
        if (av.dutyDates.has(d)) {
          pDuty++;
          pAbsence++;
          continue;
        }
        pActive++;
        var isWk = isWeekendByDay[d];
        if (isWk) wkDays++;
        var exemptDay = (m.group === 'family_even' && d % 2 === 0) || (m.group === 'family_odd' && d % 2 !== 0);
        if (!exemptDay) eveDays++;

        for (var asIdx = 0; asIdx < activeSlots.length; asIdx++) {
          var actSlot = activeSlots[asIdx];
          if (!allowedSet[actSlot.id]) continue;
          if (isFamilyExemptOnSlot(m, d, actSlot, isWk)) continue;
          memSlotEligible[actSlot.id] += 1;
          totalEligibleDaysBySlot[actSlot.id] += 1;
          if (isWk) wkSlotDays += 1;
        }
      }
      periodAvByMember[m.id] = {
        rosterDays: pRoster,
        inactiveDays: pInactive,
        leaveDays: pLeave,
        dutyDays: pDuty,
        absenceDays: pAbsence,
        activeDays: pActive
      };
      totalActiveDays += pActive;
      eligibleDaysByMemberSlot[m.id] = memSlotEligible;
      eligibleEveningDaysByMember[m.id] = eveDays;
      activeWeekendDaysByMember[m.id] = wkDays;
      eligibleWeekendSlotDaysByMember[m.id] = wkSlotDays;
      totalEligibleEveningDays += eveDays;
      totalActiveWeekendDays += wkDays;
      totalEligibleWeekendSlotDays += wkSlotDays;
    }

    var memberMap = {};
    var membersList = [];
    for (var p = 0; p < personnel.length; p++) {
      var mem = personnel[p];
      var memAv = periodAvByMember[mem.id];
      var memSlotElig = eligibleDaysByMemberSlot[mem.id] || {};
      var wkRatio = totalEligibleWeekendSlotDays > 0
        ? (eligibleWeekendSlotDaysByMember[mem.id] / totalEligibleWeekendSlotDays)
        : (totalActiveWeekendDays > 0 ? (activeWeekendDaysByMember[mem.id] / totalActiveWeekendDays) : 0);

      var bySlot = {};
      var targetBySlot = {};
      var targetShifts = 0;
      var targetHours = 0;
      var targetDay = 0;
      var targetEvening = 0;
      var targetNight = 0;

      for (var k = 0; k < allSlots.length; k++) {
        var tSlot = allSlots[k];
        bySlot[tSlot.id] = { count: 0, hours: 0, days: [] };
        if (activeSlotIdSet[tSlot.id]) {
          var denom = totalEligibleDaysBySlot[tSlot.id] || 0;
          var tVal = denom > 0 ? (effectiveDays * ((memSlotElig[tSlot.id] || 0) / denom)) : 0;
          targetBySlot[tSlot.id] = tVal;
          targetShifts += tVal;
          targetHours += tVal * tSlot.hours;
          if (tSlot.category === 'day') targetDay += tVal;
          else if (tSlot.category === 'evening') targetEvening += tVal;
          else targetNight += tVal;
        } else {
          targetBySlot[tSlot.id] = 0;
        }
      }

      var item = {
        member: mem,
        memberId: mem.id,
        name: mem.name,
        group: mem.group,
        rank: mem.rank || 'soldier',
        allowedSlotIds: getMemberAllowedSlotIds(mem, state),
        eligibleDaysBySlot: memSlotElig,
        totalDaysInMonth: effectiveDays,
        fullDaysInMonth: daysInMonth,
        rosterDays: memAv.rosterDays,
        inactiveDays: memAv.inactiveDays,
        leaveDays: memAv.leaveDays,
        dutyDays: memAv.dutyDays,
        absenceDays: memAv.absenceDays,
        activeDays: memAv.activeDays,
        activeWeekendDays: activeWeekendDaysByMember[mem.id],
        eligibleEveningDays: eligibleEveningDaysByMember[mem.id],
        targetShifts: targetShifts,
        targetHours: targetHours,
        targetDay: targetDay,
        targetEvening: targetEvening,
        targetNight: targetNight,
        targetWeekend: totalWeekendSlots * wkRatio,
        targetBySlot: targetBySlot,
        actualShifts: 0,
        actualHours: 0,
        actualDay: 0,
        actualEvening: 0,
        actualNight: 0,
        actualWeekend: 0,
        bySlot: bySlot,
        assignedEntries: [],
        forcedCount: 0,
        relaxedRestCount: 0,
        deltaShifts: 0,
        deltaHours: 0,
        deltaNight: 0,
        deltaWeekend: 0
      };
      memberMap[mem.id] = item;
      membersList.push(item);
    }

    var assignedCount = 0;
    var unassignedCount = 0;
    var warningCount = 0;

    for (var day = 1; day <= effectiveDays; day++) {
      var isWkDay = isWeekendByDay[day];
      for (var sIdx = 0; sIdx < activeSlots.length; sIdx++) {
        var aSlot = activeSlots[sIdx];
        var key = State.entryKey(day, aSlot.id);
        var ent = entries[key];
        if (!ent || !ent.memberId || !memberMap[ent.memberId]) {
          unassignedCount++;
          continue;
        }
        assignedCount++;
        var ms = memberMap[ent.memberId];
        ms.actualShifts += 1;
        ms.actualHours += aSlot.hours;
        if (aSlot.category === 'day') ms.actualDay += 1;
        else if (aSlot.category === 'evening') ms.actualEvening += 1;
        else ms.actualNight += 1;
        if (isWkDay) ms.actualWeekend += 1;

        ms.bySlot[aSlot.id].count += 1;
        ms.bySlot[aSlot.id].hours += aSlot.hours;
        ms.bySlot[aSlot.id].days.push(day);
        ms.assignedEntries.push({ day: day, slot: aSlot, entry: ent });

        if (ent.forced) {
          ms.forcedCount += 1;
          warningCount += 1;
        }
        if (ent.relaxedRest) {
          ms.relaxedRestCount += 1;
          warningCount += 1;
        }
      }
    }

    var activeMembers = [];
    var sumSqShifts = 0;
    var sumSqHours = 0;
    var maxAbsDeltaShifts = 0;
    var maxAbsDeltaHours = 0;

    for (var idx = 0; idx < membersList.length; idx++) {
      var st = membersList[idx];
      st.deltaShifts = st.actualShifts - st.targetShifts;
      st.deltaHours = st.actualHours - st.targetHours;
      st.deltaNight = st.actualNight - st.targetNight;
      st.deltaWeekend = st.actualWeekend - st.targetWeekend;

      if (st.activeDays > 0 && st.targetShifts > 0) {
        activeMembers.push(st);
        sumSqShifts += st.deltaShifts * st.deltaShifts;
        sumSqHours += st.deltaHours * st.deltaHours;
        if (Math.abs(st.deltaShifts) > maxAbsDeltaShifts) maxAbsDeltaShifts = Math.abs(st.deltaShifts);
        if (Math.abs(st.deltaHours) > maxAbsDeltaHours) maxAbsDeltaHours = Math.abs(st.deltaHours);
      }
    }

    var nActive = activeMembers.length;
    var stdDevShifts = nActive > 0 ? Math.sqrt(sumSqShifts / nActive) : 0;
    var stdDevHours = nActive > 0 ? Math.sqrt(sumSqHours / nActive) : 0;
    var fairnessIndex = nActive > 0
      ? Math.max(0, Math.min(100, Math.round((100 - stdDevShifts * 15 - maxAbsDeltaShifts * 3) * 10) / 10))
      : 100;

    var slotStats = {};
    for (var si = 0; si < allSlots.length; si++) {
      var slotDef = allSlots[si];
      var totalSlotCount = 0;
      var totalSlotHours = 0;
      var eligibleSlotCount = 0;
      var eligibleSlotHours = 0;
      var eligibleMemberCount = 0;
      var minC = Infinity;
      var maxC = 0;
      for (var mi = 0; mi < membersList.length; mi++) {
        var mItem = membersList[mi];
        var cnt = mItem.bySlot[slotDef.id].count;
        var hrs = mItem.bySlot[slotDef.id].hours;
        totalSlotCount += cnt;
        totalSlotHours += hrs;
        var eligD = mItem.eligibleDaysBySlot ? (mItem.eligibleDaysBySlot[slotDef.id] || 0) : 0;
        if (eligD > 0) {
          eligibleMemberCount++;
          eligibleSlotCount += cnt;
          eligibleSlotHours += hrs;
          if (cnt < minC) minC = cnt;
          if (cnt > maxC) maxC = cnt;
        }
      }
      if (minC === Infinity) minC = 0;
      slotStats[slotDef.id] = {
        slotId: slotDef.id,
        eligibleCount: eligibleMemberCount,
        totalCount: totalSlotCount,
        totalHours: totalSlotHours,
        avgCount: eligibleMemberCount > 0 ? eligibleSlotCount / eligibleMemberCount : 0,
        avgHours: eligibleMemberCount > 0 ? eligibleSlotHours / eligibleMemberCount : 0,
        minCount: minC,
        maxCount: maxC
      };
    }

    return {
      year: year,
      month: month,
      daysInMonth: daysInMonth,
      effectiveDays: effectiveDays,
      untilDateISO: untilDateISO,
      allSlots: allSlots,
      activeSlots: activeSlots,
      totalScheduledSlots: totalScheduledSlots,
      totalWeekendSlots: totalWeekendSlots,
      totalScheduledHours: totalScheduledHours,
      totalActiveDays: totalActiveDays,
      activeMemberCount: nActive,
      assignedCount: assignedCount,
      unassignedCount: unassignedCount,
      coveragePercent: totalScheduledSlots > 0 ? Math.round((assignedCount / totalScheduledSlots) * 1000) / 10 : 100,
      warningCount: warningCount,
      stdDevShifts: stdDevShifts,
      stdDevHours: stdDevHours,
      maxAbsDeltaShifts: maxAbsDeltaShifts,
      maxAbsDeltaHours: maxAbsDeltaHours,
      fairnessIndex: fairnessIndex,
      members: membersList,
      memberMap: memberMap,
      slotStats: slotStats
    };
  }

  function computeCumulativeSlotSummary(state, monthKeys, opts) {
    var options = opts || {};
    var untilDateISO = options.untilDateISO || null;
    var keys = Array.isArray(monthKeys) && monthKeys.length > 0
      ? monthKeys.slice()
      : Object.keys(state.schedules || {}).sort();
    var currentMk = State.getMonthKey(state.currentYear, state.currentMonth);
    if (keys.indexOf(currentMk) === -1) {
      keys.push(currentMk);
      keys.sort();
    }

    var allSlots = getAllSlots(state);
    var personnel = state.personnel || [];
    var aggMap = {};
    var aggList = [];

    for (var i = 0; i < personnel.length; i++) {
      var m = personnel[i];
      var bySlot = {};
      var eligBySlot = {};
      for (var s = 0; s < allSlots.length; s++) {
        bySlot[allSlots[s].id] = { count: 0, hours: 0, dates: [], isoDates: [] };
        eligBySlot[allSlots[s].id] = 0;
      }
      var row = {
        member: m,
        memberId: m.id,
        name: m.name,
        group: m.group,
        rank: m.rank || 'soldier',
        allowedSlotIds: getMemberAllowedSlotIds(m, state),
        eligibleDaysBySlot: eligBySlot,
        totalActiveDays: 0,
        totalLeaveDays: 0,
        totalDutyDays: 0,
        totalInactiveDays: 0,
        totalTargetShifts: 0,
        totalTargetHours: 0,
        actualShifts: 0,
        actualHours: 0,
        actualDay: 0,
        actualEvening: 0,
        actualNight: 0,
        actualWeekend: 0,
        bySlot: bySlot,
        deltaShifts: 0,
        deltaHours: 0
      };
      aggMap[m.id] = row;
      aggList.push(row);
    }

    var monthsIncluded = [];
    for (var k = 0; k < keys.length; k++) {
      var parsed = State.parseMonthKey(keys[k]);
      if (!parsed) continue;
      if (untilDateISO) {
        var mDays = State.getDaysInMonth(parsed.year, parsed.month);
        if (resolveEffectiveDays(parsed.year, parsed.month, mDays, untilDateISO) === 0) continue;
      }
      monthsIncluded.push(keys[k]);
      var mStats = computeFairnessStats({
        state: state,
        year: parsed.year,
        month: parsed.month,
        untilDateISO: untilDateISO
      });
      for (var mi = 0; mi < mStats.members.length; mi++) {
        var ms = mStats.members[mi];
        var targetRow = aggMap[ms.memberId];
        if (!targetRow) continue;
        targetRow.totalActiveDays += ms.activeDays;
        targetRow.totalLeaveDays += ms.leaveDays;
        targetRow.totalDutyDays += ms.dutyDays;
        targetRow.totalInactiveDays += ms.inactiveDays;
        targetRow.totalTargetShifts += ms.targetShifts;
        targetRow.totalTargetHours += ms.targetHours;
        targetRow.actualShifts += ms.actualShifts;
        targetRow.actualHours += ms.actualHours;
        targetRow.actualDay += ms.actualDay;
        targetRow.actualEvening += ms.actualEvening;
        targetRow.actualNight += ms.actualNight;
        targetRow.actualWeekend += ms.actualWeekend;

        for (var sl = 0; sl < allSlots.length; sl++) {
          var sid = allSlots[sl].id;
          targetRow.bySlot[sid].count += ms.bySlot[sid].count;
          targetRow.bySlot[sid].hours += ms.bySlot[sid].hours;
          targetRow.eligibleDaysBySlot[sid] += (ms.eligibleDaysBySlot ? (ms.eligibleDaysBySlot[sid] || 0) : 0);
          var dList = ms.bySlot[sid].days;
          for (var di = 0; di < dList.length; di++) {
            targetRow.bySlot[sid].dates.push(State.pad2(dList[di]) + '/' + State.pad2(parsed.month));
            targetRow.bySlot[sid].isoDates.push(State.formatDateISO(parsed.year, parsed.month, dList[di]));
          }
        }
      }
    }

    var activeCount = 0;
    for (var r = 0; r < aggList.length; r++) {
      var it = aggList[r];
      it.deltaShifts = it.actualShifts - it.totalTargetShifts;
      it.deltaHours = it.actualHours - it.totalTargetHours;
      if (it.totalActiveDays > 0 && it.totalTargetShifts > 0) activeCount++;
    }

    var slotStats = {};
    for (var sIdx = 0; sIdx < allSlots.length; sIdx++) {
      var sDef = allSlots[sIdx];
      var sumC = 0;
      var sumH = 0;
      var eligSumC = 0;
      var eligSumH = 0;
      var eligCnt = 0;
      var minC = Infinity;
      var maxC = 0;
      for (var pIdx = 0; pIdx < aggList.length; pIdx++) {
        var item = aggList[pIdx];
        var c = item.bySlot[sDef.id].count;
        var h = item.bySlot[sDef.id].hours;
        sumC += c;
        sumH += h;
        if ((item.eligibleDaysBySlot[sDef.id] || 0) > 0) {
          eligCnt++;
          eligSumC += c;
          eligSumH += h;
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
        }
      }
      if (minC === Infinity) minC = 0;
      slotStats[sDef.id] = {
        slotId: sDef.id,
        eligibleCount: eligCnt,
        totalCount: sumC,
        totalHours: sumH,
        avgCount: eligCnt > 0 ? eligSumC / eligCnt : 0,
        avgHours: eligCnt > 0 ? eligSumH / eligCnt : 0,
        minCount: minC,
        maxCount: maxC
      };
    }

    return {
      monthsIncluded: monthsIncluded,
      activeMemberCount: activeCount,
      members: aggList,
      slotStats: slotStats
    };
  }

  /* ===================== THUẬT TOÁN TỐI ƯU LẬP LỊCH (2 GIAI ĐOẠN) ===================== */

  function createRng(seed) {
    var s = (seed || 1337) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var W_TOTAL     = 36;
  var W_MAX       = 20;
  var W_HOURS     = 8;
  var W_NIGHT     = 20;
  var W_EVE       = 10;
  var W_DAY       = 8;
  var W_SLOT      = 28;
  var W_SLOT_BAND = 190;
  var W_SLOT_ZERO = 90;
  var W_WEEKEND   = 22;

  function computeSingleMemberCost(tracker, activeSlots) {
    var cost = 0;
    var dTotal   = tracker.actualShifts - tracker.targetShifts;
    var dHours   = tracker.actualHours - tracker.targetHours;
    var dNight   = tracker.actualNight - tracker.targetNight;
    var dEve     = tracker.actualEvening - tracker.targetEvening;
    var dDay     = tracker.actualDay - tracker.targetDay;
    var dWeekend = tracker.actualWeekend - tracker.targetWeekend;

    cost += W_TOTAL * dTotal * dTotal;
    cost += W_HOURS * dHours * dHours;
    cost += W_NIGHT * dNight * dNight;
    cost += W_EVE * dEve * dEve;
    cost += W_DAY * dDay * dDay;
    cost += W_WEEKEND * dWeekend * dWeekend;

    for (var s = 0; s < activeSlots.length; s++) {
      var sid = activeSlots[s].id;
      var cnt = tracker.slotCounts[sid] || 0;
      var tgt = tracker.targetBySlot[sid] || 0;
      var dSlot = cnt - tgt;
      cost += W_SLOT * dSlot * dSlot;

      var absD = Math.abs(dSlot);
      if (tgt > 0 && absD > 0.85) {
        var over = absD - 0.85;
        cost += W_SLOT_BAND * over * over;
      }
      if (cnt === 0 && tgt >= 0.8) {
        cost += W_SLOT_ZERO;
      }
    }

    var list = tracker.shifts;
    list.sort(function (a, b) {
      if (a.day !== b.day) return a.day - b.day;
      return a.slot.startMin - b.slot.startMin;
    });

    var daysBySlot = {};
    if (tracker.boundaryShifts && tracker.boundaryShifts.length > 0) {
      for (var bs = 0; bs < tracker.boundaryShifts.length; bs++) {
        var bItem = tracker.boundaryShifts[bs];
        if (!daysBySlot[bItem.slot.id]) daysBySlot[bItem.slot.id] = [];
        daysBySlot[bItem.slot.id].push(bItem.day);
      }
    }

    for (var i = 0; i < list.length; i++) {
      var curItem = list[i];
      if (!daysBySlot[curItem.slot.id]) daysBySlot[curItem.slot.id] = [];
      daysBySlot[curItem.slot.id].push(curItem.day);

      if (curItem.relaxedRest) cost += 400;
      if (i > 0) {
        var prev = list[i - 1];
        var curr = curItem;
        if (prev.day === curr.day) {
          cost += 95;
        }
        if (prev.slot.category === 'night' && curr.slot.category === 'night' && curr.day - prev.day === 1) {
          cost += 32;
        }
        var gap = getGapMinutes(prev.day, prev.slot, curr.day, curr.slot);
        if (gap === 0) cost += 450;
        else if (gap < 480) cost += 16;
        else if (gap < 720) cost += 4;
      }
    }

    // Phạt lặp cùng khung ca trong ngày liền kề và trong cùng tuần (cửa sổ 7 ngày)
    var slotKeys = Object.keys(daysBySlot);
    for (var sk = 0; sk < slotKeys.length; sk++) {
      var dArr = daysBySlot[slotKeys[sk]];
      if (dArr.length < 2) continue;
      dArr.sort(function (a, b) { return a - b; });
      for (var di = 1; di < dArr.length; di++) {
        var dDiff = dArr[di] - dArr[di - 1];
        if (dDiff === 1) cost += 180;
        else if (dDiff === 2) cost += 65;
        else if (dDiff === 3) cost += 38;
        else if (dDiff >= 4 && dDiff <= 6) cost += 20;

        if (di >= 2 && (dArr[di] - dArr[di - 2]) <= 6) {
          cost += 120;
        }
      }
    }

    // Kiểm tra ranh giới chuyển tháng (từ ngày cuối tháng trước sang ngày 1 tháng mới)
    if (tracker.boundaryShifts && tracker.boundaryShifts.length > 0 && list.length > 0 && list[0].day === 1) {
      var bList = tracker.boundaryShifts;
      var firstCurr = list[0];
      for (var bi = 0; bi < bList.length; bi++) {
        var bShift = bList[bi];
        if (bShift.day !== 0) continue;
        if (bShift.slot.category === 'night' && firstCurr.slot.category === 'night') {
          cost += 32;
        }
        var bGap = getGapMinutes(bShift.day, bShift.slot, firstCurr.day, firstCurr.slot);
        if (bGap < 480) cost += 18;
        else if (bGap < 720) cost += 5;
      }
    }

    return cost;
  }

  function getTrackerAllShiftsForCheck(tracker) {
    if (tracker.boundaryShifts && tracker.boundaryShifts.length > 0) {
      return tracker.boundaryShifts.concat(tracker.shifts);
    }
    return tracker.shifts;
  }

  function addShiftToTracker(tracker, day, slot, relaxedRest, isWk) {
    tracker.actualShifts += 1;
    tracker.actualHours += slot.hours;
    if (slot.category === 'day') tracker.actualDay += 1;
    else if (slot.category === 'evening') tracker.actualEvening += 1;
    else tracker.actualNight += 1;
    if (isWk) tracker.actualWeekend += 1;
    tracker.slotCounts[slot.id] = (tracker.slotCounts[slot.id] || 0) + 1;
    tracker.shifts.push({ day: day, slot: slot, relaxedRest: Boolean(relaxedRest) });
  }

  function removeShiftFromTracker(tracker, day, slot, isWk) {
    tracker.actualShifts -= 1;
    tracker.actualHours -= slot.hours;
    if (slot.category === 'day') tracker.actualDay -= 1;
    else if (slot.category === 'evening') tracker.actualEvening -= 1;
    else tracker.actualNight -= 1;
    if (isWk) tracker.actualWeekend = Math.max(0, tracker.actualWeekend - 1);
    tracker.slotCounts[slot.id] = Math.max(0, (tracker.slotCounts[slot.id] || 0) - 1);
    for (var i = 0; i < tracker.shifts.length; i++) {
      if (tracker.shifts[i].day === day && tracker.shifts[i].slot.id === slot.id) {
        tracker.shifts.splice(i, 1);
        break;
      }
    }
  }

  function computeMaxAbsDeltaCost(trackersList) {
    var maxAbs = 0;
    for (var i = 0; i < trackersList.length; i++) {
      if (trackersList[i].activeDays > 0) {
        var ad = Math.abs(trackersList[i].actualShifts - trackersList[i].targetShifts);
        if (ad > maxAbs) maxAbs = ad;
      }
    }
    return W_MAX * maxAbs * maxAbs;
  }

  function generateSchedule(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var fromDay = params.fromDay || 1;
    var keepLocked = params.keepLocked !== false;
    var existingEntries = params.existingEntries || State.getMonthSchedule(state, year, month).entries || {};
    var seed = params.seed || (year * 100 + month);

    var personnel = state.personnel || [];
    var absences = state.absences || [];
    var settings = state.settings || Constants.DEFAULT_SETTINGS;
    var minRestHours = typeof settings.minRestHours === 'number' ? settings.minRestHours : 4;
    var allSlots = getAllSlots(state);
    var activeSlots = getActiveSlots(settings.activeSlotIds, allSlots);
    var daysInMonth = State.getDaysInMonth(year, month);

    var isWeekendByDay = {};
    for (var dIdx = 1; dIdx <= daysInMonth; dIdx++) {
      isWeekendByDay[dIdx] = isWeekendDay(year, month, dIdx);
    }

    var baseStats = computeFairnessStats({
      state: state,
      year: year,
      month: month,
      entriesOverride: {}
    });

    // Kiểm tra dữ liệu tháng liền trước (nếu có) để bù trừ ca cuối tuần T7/CN & giữ khoảng nghỉ chuyển tháng
    var prevInfo = getPrevMonth(year, month);
    var prevKey = State.getMonthKey(prevInfo.year, prevInfo.month);
    var prevSchedule = state.schedules && state.schedules[prevKey];
    var hasPrevData = false;
    if (prevSchedule && prevSchedule.entries) {
      var prevEKeys = Object.keys(prevSchedule.entries);
      for (var pe = 0; pe < prevEKeys.length; pe++) {
        if (prevSchedule.entries[prevEKeys[pe]] && prevSchedule.entries[prevEKeys[pe]].memberId) {
          hasPrevData = true;
          break;
        }
      }
    }

    var prevStats = null;
    var boundaryByMember = {};
    var adjustedWeekendTargets = {};

    if (hasPrevData) {
      prevStats = computeFairnessStats({
        state: state,
        year: prevInfo.year,
        month: prevInfo.month,
        entriesOverride: prevSchedule.entries
      });

      var prevLastDay = State.getDaysInMonth(prevInfo.year, prevInfo.month);
      var prevKeys = Object.keys(prevSchedule.entries);
      for (var pk = 0; pk < prevKeys.length; pk++) {
        var pEnt = prevSchedule.entries[prevKeys[pk]];
        if (pEnt && pEnt.memberId && pEnt.day >= prevLastDay - 5 && pEnt.day <= prevLastDay) {
          var pSlot = getSlotById(pEnt.slotId, state);
          if (pSlot) {
            if (!boundaryByMember[pEnt.memberId]) boundaryByMember[pEnt.memberId] = [];
            boundaryByMember[pEnt.memberId].push({ day: pEnt.day - prevLastDay, slot: pSlot, relaxedRest: false });
          }
        }
      }

      // Tính định mức cuối tuần điều chỉnh (bù trừ chênh lệch dư/thiếu tháng trước) và chuẩn hóa tổng
      var sumRawWk = 0;
      for (var pi = 0; pi < personnel.length; pi++) {
        var pm = personnel[pi];
        var curMs = baseStats.memberMap[pm.id];
        if (!curMs || curMs.targetWeekend <= 0) {
          adjustedWeekendTargets[pm.id] = 0;
          continue;
        }
        var prevMs = prevStats.memberMap[pm.id];
        var prevDeltaWk = (prevMs && prevMs.activeDays > 0) ? prevMs.deltaWeekend : 0;
        var rawTarget = Math.max(0, curMs.targetWeekend - prevDeltaWk);
        adjustedWeekendTargets[pm.id] = rawTarget;
        sumRawWk += rawTarget;
      }

      if (sumRawWk > 0) {
        var scaleWk = baseStats.totalWeekendSlots / sumRawWk;
        for (var pj = 0; pj < personnel.length; pj++) {
          adjustedWeekendTargets[personnel[pj].id] *= scaleWk;
        }
      }
    }

    var memberById = {};
    var trackers = {};
    var trackersList = [];

    for (var i = 0; i < personnel.length; i++) {
      var m = personnel[i];
      memberById[m.id] = m;
      var ms = baseStats.memberMap[m.id];
      var slotCounts = {};
      for (var s = 0; s < allSlots.length; s++) {
        slotCounts[allSlots[s].id] = 0;
      }
      var tr = {
        member: m,
        memberId: m.id,
        activeDays: ms.activeDays,
        targetShifts: ms.targetShifts,
        targetHours: ms.targetHours,
        targetDay: ms.targetDay,
        targetEvening: ms.targetEvening,
        targetNight: ms.targetNight,
        targetWeekend: hasPrevData ? adjustedWeekendTargets[m.id] : ms.targetWeekend,
        targetBySlot: ms.targetBySlot,
        actualShifts: 0,
        actualHours: 0,
        actualDay: 0,
        actualEvening: 0,
        actualNight: 0,
        actualWeekend: 0,
        slotCounts: slotCounts,
        shifts: [],
        boundaryShifts: boundaryByMember[m.id] || [],
        individualCost: 0
      };
      trackers[m.id] = tr;
      trackersList.push(tr);
    }

    var newEntries = {};
    var mutableCells = [];
    var warnings = [];

    // Cắt tuần tự theo đúng thứ tự Ca 1 -> Ca 11 trong từng ngày (từ fromDay đến hết tháng)
    var orderedSlots = activeSlots.slice().sort(function (a, b) {
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return a.id - b.id;
    });

    for (var day = 1; day <= daysInMonth; day++) {
      var dayWk = isWeekendByDay[day];
      for (var sIdx = 0; sIdx < orderedSlots.length; sIdx++) {
        var slot = orderedSlots[sIdx];
        var key = State.entryKey(day, slot.id);
        var prevEnt = existingEntries[key];
        var isPreserved = false;

        if (day < fromDay) {
          isPreserved = true;
        } else if (keepLocked && prevEnt && prevEnt.locked && prevEnt.memberId && memberById[prevEnt.memberId]) {
          isPreserved = true;
        }

        if (isPreserved && prevEnt && prevEnt.memberId && memberById[prevEnt.memberId]) {
          newEntries[key] = {
            day: day,
            slotId: slot.id,
            memberId: prevEnt.memberId,
            locked: Boolean(prevEnt.locked),
            draft: Boolean(prevEnt.draft && !prevEnt.locked),
            forced: Boolean(prevEnt.forced),
            relaxedRest: Boolean(prevEnt.relaxedRest),
            note: prevEnt.note || ''
          };
          addShiftToTracker(trackers[prevEnt.memberId], day, slot, prevEnt.relaxedRest, dayWk);
        } else if (day < fromDay) {
          newEntries[key] = {
            day: day,
            slotId: slot.id,
            memberId: null,
            locked: Boolean(prevEnt && prevEnt.locked),
            draft: false,
            forced: false,
            relaxedRest: false,
            note: ''
          };
        } else {
          mutableCells.push({ day: day, slot: slot, key: key, isWeekend: dayWk });
        }
      }
    }

    for (var t = 0; t < trackersList.length; t++) {
      trackersList[t].individualCost = computeSingleMemberCost(trackersList[t], activeSlots);
    }

    for (var cIdx = 0; cIdx < mutableCells.length; cIdx++) {
      var cell = mutableCells[cIdx];
      var bestMemberId = null;
      var bestDelta = Infinity;
      var bestRelaxed = false;
      var dayProgress = cell.day / daysInMonth;

      for (var pIdx = 0; pIdx < personnel.length; pIdx++) {
        var cand = personnel[pIdx];
        var tr = trackers[cand.id];
        var check = checkHardConstraints({
          state: state,
          member: cand,
          day: cell.day,
          slot: cell.slot,
          year: year,
          month: month,
          absences: absences,
          memberSlots: getTrackerAllShiftsForCheck(tr),
          minRestHours: minRestHours
        });
        if (check.hardViolations.length > 0) continue;

        // Chấm điểm tuần tự theo tiến độ ngày hiện tại (từng ca từng ngày, rà soát đủ quy tắc)
        var expTotal = tr.targetShifts * dayProgress;
        var expSlot = (tr.targetBySlot[cell.slot.id] || 0) * dayProgress;
        var expCat = (cell.slot.category === 'night'
          ? tr.targetNight
          : (cell.slot.category === 'evening' ? tr.targetEvening : tr.targetDay)) * dayProgress;
        var actCat = cell.slot.category === 'night'
          ? tr.actualNight
          : (cell.slot.category === 'evening' ? tr.actualEvening : tr.actualDay);
        var dTotalAfter = (tr.actualShifts + 1) - expTotal;
        var dSlotAfter = ((tr.slotCounts[cell.slot.id] || 0) + 1) - expSlot;
        var dCatAfter = (actCat + 1) - expCat;
        var delta = W_TOTAL * dTotalAfter * dTotalAfter
          + W_SLOT * dSlotAfter * dSlotAfter
          + 14 * dCatAfter * dCatAfter
          + (tr.actualShifts + 1 - tr.targetShifts) * 4;
        if (cell.isWeekend) {
          var dWkAfter = (tr.actualWeekend + 1) - tr.targetWeekend * dayProgress;
          delta += W_WEEKEND * dWkAfter * dWkAfter;
        }

        var curShifts = getTrackerAllShiftsForCheck(tr);
        for (var gs = 0; gs < curShifts.length; gs++) {
          var exS = curShifts[gs];
          if (exS.day === cell.day) delta += 180;
          if (cell.slot.category === 'night' && exS.slot.category === 'night' && Math.abs(exS.day - cell.day) === 1) {
            delta += 40;
          }
          if (exS.slot.id === cell.slot.id) {
            var dd = Math.abs(exS.day - cell.day);
            if (dd === 1) delta += 260;
            else if (dd === 2) delta += 80;
            else if (dd === 3) delta += 45;
            else if (dd <= 6) delta += 25;
          }
          var gGap = getGapMinutes(exS.day, exS.slot, cell.day, cell.slot);
          if (gGap >= 0 && gGap < 480) delta += 24;
        }

        if (delta < bestDelta) {
          bestDelta = delta;
          bestMemberId = cand.id;
          bestRelaxed = false;
        }
      }

      if (!bestMemberId) {
        var bestFallbackGap = -1;
        var bestFallbackDelta = Infinity;
        for (var fIdx = 0; fIdx < personnel.length; fIdx++) {
          var fCand = personnel[fIdx];
          var fTr = trackers[fCand.id];
          var fCheck = checkHardConstraints({
            state: state,
            member: fCand,
            day: cell.day,
            slot: cell.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: getTrackerAllShiftsForCheck(fTr),
            minRestHours: minRestHours
          });
          var onlyRestViolation = fCheck.hardViolations.length === 1 && (fCheck.hardViolations[0].code === 'min_rest_gap' || fCheck.hardViolations[0].code === 'back_to_back');
          if (!onlyRestViolation) continue;

          var prevC = fTr.individualCost;
          addShiftToTracker(fTr, cell.day, cell.slot, true, cell.isWeekend);
          var nextC = computeSingleMemberCost(fTr, activeSlots);
          var fDelta = (nextC - prevC);
          removeShiftFromTracker(fTr, cell.day, cell.slot, cell.isWeekend);

          if (fCheck.minGapMinutes > bestFallbackGap ||
             (fCheck.minGapMinutes === bestFallbackGap && fDelta < bestFallbackDelta)) {
            bestFallbackGap = fCheck.minGapMinutes;
            bestFallbackDelta = fDelta;
            bestMemberId = fCand.id;
            bestRelaxed = true;
          }
        }
      }

      if (bestMemberId) {
        var chosenTr = trackers[bestMemberId];
        addShiftToTracker(chosenTr, cell.day, cell.slot, bestRelaxed, cell.isWeekend);
        chosenTr.individualCost = computeSingleMemberCost(chosenTr, activeSlots);
        newEntries[cell.key] = {
          day: cell.day,
          slotId: cell.slot.id,
          memberId: bestMemberId,
          locked: false,
          draft: true,
          forced: false,
          relaxedRest: bestRelaxed,
          note: ''
        };
        if (bestRelaxed) {
          warnings.push('Ngày ' + State.pad2(cell.day) + '/' + State.pad2(month) + ' ca ' + cell.slot.label + ': thiếu quân số đạt chuẩn nghỉ ' + minRestHours + 'h, đã chọn khoảng nghỉ lớn nhất.');
        }
      } else {
        newEntries[cell.key] = {
          day: cell.day,
          slotId: cell.slot.id,
          memberId: null,
          locked: false,
          draft: false,
          forced: false,
          relaxedRest: false,
          note: 'Thiếu quân số khả dụng'
        };
        warnings.push('Ngày ' + State.pad2(cell.day) + '/' + State.pad2(month) + ' ca ' + cell.slot.label + ': không có quân nhân khả dụng.');
      }
    }

    var rng = createRng(seed);
    var assignedMutable = [];
    for (var mc = 0; mc < mutableCells.length; mc++) {
      if (newEntries[mutableCells[mc].key].memberId) {
        assignedMutable.push(mutableCells[mc]);
      }
    }

    if (assignedMutable.length > 1 && personnel.length > 1) {
      // Repair Pass: xử lý triệt để các ô bị relaxedRest sau khi cắt tuần tự Ca 1 -> Ca 11
      for (var repPass = 0; repPass < 2; repPass++) {
        var repairedAny = false;
        for (var rIdx = 0; rIdx < assignedMutable.length; rIdx++) {
          var rCell = assignedMutable[rIdx];
          var rEnt = newEntries[rCell.key];
          if (!rEnt || !rEnt.memberId || !rEnt.relaxedRest) continue;
          var rTr = trackers[rEnt.memberId];
          var fixedRelaxed = false;

          // 1) Thử chuyển trực tiếp sang người khác hợp lệ hoàn toàn
          for (var rp = 0; rp < personnel.length && !fixedRelaxed; rp++) {
            var rCand = personnel[rp];
            if (rCand.id === rEnt.memberId) continue;
            var rCandTr = trackers[rCand.id];
            var rChk = checkHardConstraints({
              state: state, member: rCand, day: rCell.day, slot: rCell.slot,
              year: year, month: month, absences: absences,
              memberSlots: getTrackerAllShiftsForCheck(rCandTr), minRestHours: minRestHours
            });
            if (rChk.hardViolations.length === 0) {
              removeShiftFromTracker(rTr, rCell.day, rCell.slot, rCell.isWeekend);
              addShiftToTracker(rCandTr, rCell.day, rCell.slot, false, rCell.isWeekend);
              rTr.individualCost = computeSingleMemberCost(rTr, activeSlots);
              rCandTr.individualCost = computeSingleMemberCost(rCandTr, activeSlots);
              rEnt.memberId = rCand.id;
              rEnt.relaxedRest = false;
              fixedRelaxed = true;
              repairedAny = true;
            }
          }

          // 2) Thử hoán đổi với 1 ô khác (ưu tiên cùng ngày) để giải phóng người đạt chuẩn nghỉ
          for (var swI = 0; swI < assignedMutable.length && !fixedRelaxed; swI++) {
            var oCell = assignedMutable[swI];
            if (oCell.key === rCell.key) continue;
            var oEnt = newEntries[oCell.key];
            if (!oEnt || !oEnt.memberId || oEnt.memberId === rEnt.memberId) continue;
            var oTr = trackers[oEnt.memberId];
            var oRel = oEnt.relaxedRest;

            removeShiftFromTracker(rTr, rCell.day, rCell.slot, rCell.isWeekend);
            removeShiftFromTracker(oTr, oCell.day, oCell.slot, oCell.isWeekend);

            var cRO = checkHardConstraints({
              state: state, member: rTr.member, day: oCell.day, slot: oCell.slot,
              year: year, month: month, absences: absences,
              memberSlots: getTrackerAllShiftsForCheck(rTr), minRestHours: minRestHours
            });
            var cOR = checkHardConstraints({
              state: state, member: oTr.member, day: rCell.day, slot: rCell.slot,
              year: year, month: month, absences: absences,
              memberSlots: getTrackerAllShiftsForCheck(oTr), minRestHours: minRestHours
            });

            if (cRO.hardViolations.length === 0 && cOR.hardViolations.length === 0) {
              addShiftToTracker(rTr, oCell.day, oCell.slot, false, oCell.isWeekend);
              addShiftToTracker(oTr, rCell.day, rCell.slot, false, rCell.isWeekend);
              rTr.individualCost = computeSingleMemberCost(rTr, activeSlots);
              oTr.individualCost = computeSingleMemberCost(oTr, activeSlots);
              var tmpRId = rEnt.memberId;
              rEnt.memberId = oEnt.memberId;
              oEnt.memberId = tmpRId;
              rEnt.relaxedRest = false;
              oEnt.relaxedRest = false;
              fixedRelaxed = true;
              repairedAny = true;
            } else {
              addShiftToTracker(rTr, rCell.day, rCell.slot, true, rCell.isWeekend);
              addShiftToTracker(oTr, oCell.day, oCell.slot, oRel, oCell.isWeekend);
            }
          }

          // 3) Thử 2-step chain repair (chuyển oCell sang người thứ 3 p3 để giải phóng oTr vào rCell)
          for (var chI = 0; chI < assignedMutable.length && !fixedRelaxed; chI++) {
            var chCell = assignedMutable[chI];
            if (chCell.key === rCell.key || Math.abs(chCell.day - rCell.day) > 1) continue;
            var chEnt = newEntries[chCell.key];
            if (!chEnt || !chEnt.memberId || chEnt.memberId === rEnt.memberId) continue;
            var chTr = trackers[chEnt.memberId];
            var chRel = chEnt.relaxedRest;

            removeShiftFromTracker(chTr, chCell.day, chCell.slot, chCell.isWeekend);
            var chkChOnR = checkHardConstraints({
              state: state, member: chTr.member, day: rCell.day, slot: rCell.slot,
              year: year, month: month, absences: absences,
              memberSlots: getTrackerAllShiftsForCheck(chTr), minRestHours: minRestHours
            });
            if (chkChOnR.hardViolations.length === 0) {
              for (var p3i = 0; p3i < personnel.length && !fixedRelaxed; p3i++) {
                var p3 = personnel[p3i];
                if (p3.id === chEnt.memberId || p3.id === rEnt.memberId) continue;
                var p3Tr = trackers[p3.id];
                var chkP3OnCh = checkHardConstraints({
                  state: state, member: p3, day: chCell.day, slot: chCell.slot,
                  year: year, month: month, absences: absences,
                  memberSlots: getTrackerAllShiftsForCheck(p3Tr), minRestHours: minRestHours
                });
                if (chkP3OnCh.hardViolations.length === 0) {
                  removeShiftFromTracker(rTr, rCell.day, rCell.slot, rCell.isWeekend);
                  addShiftToTracker(chTr, rCell.day, rCell.slot, false, rCell.isWeekend);
                  addShiftToTracker(p3Tr, chCell.day, chCell.slot, false, chCell.isWeekend);
                  rTr.individualCost = computeSingleMemberCost(rTr, activeSlots);
                  chTr.individualCost = computeSingleMemberCost(chTr, activeSlots);
                  p3Tr.individualCost = computeSingleMemberCost(p3Tr, activeSlots);
                  rEnt.memberId = chTr.memberId;
                  rEnt.relaxedRest = false;
                  chEnt.memberId = p3.id;
                  chEnt.relaxedRest = false;
                  fixedRelaxed = true;
                  repairedAny = true;
                }
              }
            }
            if (!fixedRelaxed) {
              addShiftToTracker(chTr, chCell.day, chCell.slot, chRel, chCell.isWeekend);
            }
          }
        }
        if (!repairedAny) break;
      }

      var iterations = Math.min(3000, Math.max(1200, assignedMutable.length * 10));
      var currentMaxCost = computeMaxAbsDeltaCost(trackersList);

      for (var it = 0; it < iterations; it++) {
        if (rng() < 0.45) {
          var cPick = assignedMutable[Math.floor(rng() * assignedMutable.length)];
          var entA = newEntries[cPick.key];
          var oldId = entA.memberId;
          var candMember = personnel[Math.floor(rng() * personnel.length)];
          var newId = candMember.id;
          if (newId === oldId) continue;

          var trOld = trackers[oldId];
          var trNew = trackers[newId];

          var chkNew = checkHardConstraints({
            state: state,
            member: candMember,
            day: cPick.day,
            slot: cPick.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: getTrackerAllShiftsForCheck(trNew),
            minRestHours: minRestHours
          });
          if (chkNew.hardViolations.length > 0) continue;

          var beforePair = trOld.individualCost + trNew.individualCost + currentMaxCost;
          removeShiftFromTracker(trOld, cPick.day, cPick.slot, cPick.isWeekend);
          addShiftToTracker(trNew, cPick.day, cPick.slot, false, cPick.isWeekend);
          var newCostOld = computeSingleMemberCost(trOld, activeSlots);
          var newCostNew = computeSingleMemberCost(trNew, activeSlots);
          var nextMaxCost = computeMaxAbsDeltaCost(trackersList);
          var afterPair = newCostOld + newCostNew + nextMaxCost;

          if (afterPair < beforePair - 1e-6) {
            trOld.individualCost = newCostOld;
            trNew.individualCost = newCostNew;
            currentMaxCost = nextMaxCost;
            entA.memberId = newId;
            entA.relaxedRest = false;
          } else {
            removeShiftFromTracker(trNew, cPick.day, cPick.slot, cPick.isWeekend);
            addShiftToTracker(trOld, cPick.day, cPick.slot, entA.relaxedRest, cPick.isWeekend);
          }
        } else {
          var cell1 = assignedMutable[Math.floor(rng() * assignedMutable.length)];
          var cell2 = assignedMutable[Math.floor(rng() * assignedMutable.length)];
          if (cell1.key === cell2.key) continue;

          var e1 = newEntries[cell1.key];
          var e2 = newEntries[cell2.key];
          if (e1.memberId === e2.memberId) continue;

          var m1 = memberById[e1.memberId];
          var m2 = memberById[e2.memberId];
          var tr1 = trackers[m1.id];
          var tr2 = trackers[m2.id];

          var beforeSwap = tr1.individualCost + tr2.individualCost + currentMaxCost;
          var oldRelaxed1 = e1.relaxedRest;
          var oldRelaxed2 = e2.relaxedRest;

          removeShiftFromTracker(tr1, cell1.day, cell1.slot, cell1.isWeekend);
          removeShiftFromTracker(tr2, cell2.day, cell2.slot, cell2.isWeekend);

          var chk1on2 = checkHardConstraints({
            state: state,
            member: m1,
            day: cell2.day,
            slot: cell2.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: getTrackerAllShiftsForCheck(tr1),
            minRestHours: minRestHours
          });
          var chk2on1 = checkHardConstraints({
            state: state,
            member: m2,
            day: cell1.day,
            slot: cell1.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: getTrackerAllShiftsForCheck(tr2),
            minRestHours: minRestHours
          });

          if (chk1on2.hardViolations.length > 0 || chk2on1.hardViolations.length > 0) {
            addShiftToTracker(tr1, cell1.day, cell1.slot, oldRelaxed1, cell1.isWeekend);
            addShiftToTracker(tr2, cell2.day, cell2.slot, oldRelaxed2, cell2.isWeekend);
            continue;
          }

          addShiftToTracker(tr1, cell2.day, cell2.slot, false, cell2.isWeekend);
          addShiftToTracker(tr2, cell1.day, cell1.slot, false, cell1.isWeekend);
          var c1 = computeSingleMemberCost(tr1, activeSlots);
          var c2 = computeSingleMemberCost(tr2, activeSlots);
          var swapMaxCost = computeMaxAbsDeltaCost(trackersList);
          var afterSwap = c1 + c2 + swapMaxCost;

          if (afterSwap < beforeSwap - 1e-6) {
            tr1.individualCost = c1;
            tr2.individualCost = c2;
            currentMaxCost = swapMaxCost;
            e1.memberId = m2.id;
            e2.memberId = m1.id;
            e1.relaxedRest = false;
            e2.relaxedRest = false;
          } else {
            removeShiftFromTracker(tr1, cell2.day, cell2.slot, cell2.isWeekend);
            removeShiftFromTracker(tr2, cell1.day, cell1.slot, cell1.isWeekend);
            addShiftToTracker(tr1, cell1.day, cell1.slot, oldRelaxed1, cell1.isWeekend);
            addShiftToTracker(tr2, cell2.day, cell2.slot, oldRelaxed2, cell2.isWeekend);
          }
        }
      }

      // Targeted Slot-Balancing Pass: kéo độ lệch từng khung ca về sát định mức (max - min <= 1)
      var mutableBySlot = {};
      for (var msb = 0; msb < assignedMutable.length; msb++) {
        var mcCell = assignedMutable[msb];
        if (!mutableBySlot[mcCell.slot.id]) mutableBySlot[mcCell.slot.id] = [];
        mutableBySlot[mcCell.slot.id].push(mcCell);
      }

      for (var pass = 0; pass < 3; pass++) {
        var improvedAny = false;
        for (var asI = 0; asI < activeSlots.length; asI++) {
          var targetSid = activeSlots[asI].id;
          var slotCells = mutableBySlot[targetSid] || [];
          if (slotCells.length === 0) continue;

          var overList = [];
          var underList = [];
          for (var ti = 0; ti < trackersList.length; ti++) {
            var tItem = trackersList[ti];
            var tGoal = tItem.targetBySlot[targetSid] || 0;
            if (tGoal <= 0) continue;
            var tDiff = (tItem.slotCounts[targetSid] || 0) - tGoal;
            if (tDiff > 0.55) overList.push({ tr: tItem, diff: tDiff });
            else if (tDiff < -0.55 || ((tItem.slotCounts[targetSid] || 0) === 0 && tGoal >= 0.8)) {
              underList.push({ tr: tItem, diff: tDiff });
            }
          }
          if (overList.length === 0 || underList.length === 0) continue;
          overList.sort(function (a, b) { return b.diff - a.diff; });
          underList.sort(function (a, b) { return a.diff - b.diff; });

          for (var oi = 0; oi < overList.length; oi++) {
            var trHi = overList[oi].tr;
            var fixedThisHi = false;
            for (var ui = 0; ui < underList.length && !fixedThisHi; ui++) {
              var trLo = underList[ui].tr;
              if (trHi.memberId === trLo.memberId) continue;

              // 1) Thử Move trực tiếp 1 ô của targetSid từ trHi -> trLo
              for (var sc = 0; sc < slotCells.length && !fixedThisHi; sc++) {
                var hiCell = slotCells[sc];
                var hiEnt = newEntries[hiCell.key];
                if (!hiEnt || hiEnt.memberId !== trHi.memberId) continue;

                var chkLo = checkHardConstraints({
                  state: state,
                  member: trLo.member,
                  day: hiCell.day,
                  slot: hiCell.slot,
                  year: year,
                  month: month,
                  absences: absences,
                  memberSlots: getTrackerAllShiftsForCheck(trLo),
                  minRestHours: minRestHours
                });
                if (chkLo.hardViolations.length > 0) continue;

                var bMove = trHi.individualCost + trLo.individualCost + currentMaxCost;
                var prevRel = hiEnt.relaxedRest;
                removeShiftFromTracker(trHi, hiCell.day, hiCell.slot, hiCell.isWeekend);
                addShiftToTracker(trLo, hiCell.day, hiCell.slot, false, hiCell.isWeekend);
                var cHiM = computeSingleMemberCost(trHi, activeSlots);
                var cLoM = computeSingleMemberCost(trLo, activeSlots);
                var mMax = computeMaxAbsDeltaCost(trackersList);
                if (cHiM + cLoM + mMax < bMove - 1e-6) {
                  trHi.individualCost = cHiM;
                  trLo.individualCost = cLoM;
                  currentMaxCost = mMax;
                  hiEnt.memberId = trLo.memberId;
                  hiEnt.relaxedRest = false;
                  fixedThisHi = true;
                  improvedAny = true;
                } else {
                  removeShiftFromTracker(trLo, hiCell.day, hiCell.slot, hiCell.isWeekend);
                  addShiftToTracker(trHi, hiCell.day, hiCell.slot, prevRel, hiCell.isWeekend);
                }
              }

              // 2) Thử Cross-slot Swap: đổi (day1, targetSid) của trHi lấy (day2, otherSlot) của trLo
              if (!fixedThisHi) {
                for (var sc2 = 0; sc2 < slotCells.length && !fixedThisHi; sc2++) {
                  var cHi = slotCells[sc2];
                  var eHi = newEntries[cHi.key];
                  if (!eHi || eHi.memberId !== trHi.memberId) continue;

                  for (var lc = 0; lc < assignedMutable.length && !fixedThisHi; lc++) {
                    var cLo = assignedMutable[lc];
                    if (cLo.slot.id === targetSid) continue;
                    var eLo = newEntries[cLo.key];
                    if (!eLo || eLo.memberId !== trLo.memberId) continue;

                    var bSw = trHi.individualCost + trLo.individualCost + currentMaxCost;
                    var rHi = eHi.relaxedRest;
                    var rLo = eLo.relaxedRest;
                    removeShiftFromTracker(trHi, cHi.day, cHi.slot, cHi.isWeekend);
                    removeShiftFromTracker(trLo, cLo.day, cLo.slot, cLo.isWeekend);

                    var chkHiOnLo = checkHardConstraints({
                      state: state,
                      member: trHi.member,
                      day: cLo.day,
                      slot: cLo.slot,
                      year: year,
                      month: month,
                      absences: absences,
                      memberSlots: getTrackerAllShiftsForCheck(trHi),
                      minRestHours: minRestHours
                    });
                    var chkLoOnHi = checkHardConstraints({
                      state: state,
                      member: trLo.member,
                      day: cHi.day,
                      slot: cHi.slot,
                      year: year,
                      month: month,
                      absences: absences,
                      memberSlots: getTrackerAllShiftsForCheck(trLo),
                      minRestHours: minRestHours
                    });

                    if (chkHiOnLo.hardViolations.length > 0 || chkLoOnHi.hardViolations.length > 0) {
                      addShiftToTracker(trHi, cHi.day, cHi.slot, rHi, cHi.isWeekend);
                      addShiftToTracker(trLo, cLo.day, cLo.slot, rLo, cLo.isWeekend);
                      continue;
                    }

                    addShiftToTracker(trHi, cLo.day, cLo.slot, false, cLo.isWeekend);
                    addShiftToTracker(trLo, cHi.day, cHi.slot, false, cHi.isWeekend);
                    var nCHi = computeSingleMemberCost(trHi, activeSlots);
                    var nCLo = computeSingleMemberCost(trLo, activeSlots);
                    var nMax = computeMaxAbsDeltaCost(trackersList);
                    if (nCHi + nCLo + nMax < bSw - 1e-6) {
                      trHi.individualCost = nCHi;
                      trLo.individualCost = nCLo;
                      currentMaxCost = nMax;
                      eHi.memberId = trLo.memberId;
                      eLo.memberId = trHi.memberId;
                      eHi.relaxedRest = false;
                      eLo.relaxedRest = false;
                      fixedThisHi = true;
                      improvedAny = true;
                    } else {
                      removeShiftFromTracker(trHi, cLo.day, cLo.slot, cLo.isWeekend);
                      removeShiftFromTracker(trLo, cHi.day, cHi.slot, cHi.isWeekend);
                      addShiftToTracker(trHi, cHi.day, cHi.slot, rHi, cHi.isWeekend);
                      addShiftToTracker(trLo, cLo.day, cLo.slot, rLo, cLo.isWeekend);
                    }
                  }
                }
              }
            }
          }
        }
        if (!improvedAny) break;
      }

      // Temporal Deconfliction Pass: hoán đổi cùng khung ca giữa 2 ngày khác nhau để tách
      // triệt để ca trùng liên tiếp, ca trùng trong tuần và trực nhiều ca cùng ngày mà không đổi tổng ca/khung ca
      for (var tPass = 0; tPass < 3; tPass++) {
        var tImproved = false;
        for (var tsI = 0; tsI < activeSlots.length; tsI++) {
          var tSid = activeSlots[tsI].id;
          var tCells = mutableBySlot[tSid] || [];
          if (tCells.length < 2) continue;

          for (var aIdx = 0; aIdx < tCells.length; aIdx++) {
            var ca = tCells[aIdx];
            var ea = newEntries[ca.key];
            if (!ea || !ea.memberId) continue;
            var trA = trackers[ea.memberId];

            // Kiểm tra nhanh xem ô ca có bị trùng cùng ca trong 6 ngày hoặc cùng ngày có >=2 ca không
            var hasIssueA = false;
            var allA = getTrackerAllShiftsForCheck(trA);
            for (var ia = 0; ia < allA.length; ia++) {
              var sA = allA[ia];
              if (sA.day === ca.day && sA.slot.id === ca.slot.id) continue;
              if (sA.day === ca.day) { hasIssueA = true; break; }
              if (sA.slot.id === tSid && Math.abs(sA.day - ca.day) <= 6) { hasIssueA = true; break; }
            }
            if (!hasIssueA) continue;

            var bestBIdx = -1;
            var bestGain = 1e-6;
            var bestCA = 0;
            var bestCB = 0;

            for (var bIdx = 0; bIdx < tCells.length; bIdx++) {
              if (bIdx === aIdx) continue;
              var cb = tCells[bIdx];
              var eb = newEntries[cb.key];
              if (!eb || !eb.memberId || eb.memberId === ea.memberId) continue;
              var trB = trackers[eb.memberId];

              var beforeT = trA.individualCost + trB.individualCost;
              var relA = ea.relaxedRest;
              var relB = eb.relaxedRest;
              removeShiftFromTracker(trA, ca.day, ca.slot, ca.isWeekend);
              removeShiftFromTracker(trB, cb.day, cb.slot, cb.isWeekend);

              var chkAB = checkHardConstraints({
                state: state, member: trA.member, day: cb.day, slot: cb.slot,
                year: year, month: month, absences: absences,
                memberSlots: getTrackerAllShiftsForCheck(trA), minRestHours: minRestHours
              });
              var chkBA = checkHardConstraints({
                state: state, member: trB.member, day: ca.day, slot: ca.slot,
                year: year, month: month, absences: absences,
                memberSlots: getTrackerAllShiftsForCheck(trB), minRestHours: minRestHours
              });

              if (chkAB.hardViolations.length === 0 && chkBA.hardViolations.length === 0) {
                addShiftToTracker(trA, cb.day, cb.slot, false, cb.isWeekend);
                addShiftToTracker(trB, ca.day, ca.slot, false, ca.isWeekend);
                var cAn = computeSingleMemberCost(trA, activeSlots);
                var cBn = computeSingleMemberCost(trB, activeSlots);
                var gain = beforeT - (cAn + cBn);
                if (gain > bestGain) {
                  bestGain = gain;
                  bestBIdx = bIdx;
                  bestCA = cAn;
                  bestCB = cBn;
                }
                removeShiftFromTracker(trA, cb.day, cb.slot, cb.isWeekend);
                removeShiftFromTracker(trB, ca.day, ca.slot, ca.isWeekend);
              }

              addShiftToTracker(trA, ca.day, ca.slot, relA, ca.isWeekend);
              addShiftToTracker(trB, cb.day, cb.slot, relB, cb.isWeekend);
            }

            if (bestBIdx !== -1) {
              var winB = tCells[bestBIdx];
              var winEB = newEntries[winB.key];
              var winTrB = trackers[winEB.memberId];
              removeShiftFromTracker(trA, ca.day, ca.slot, ca.isWeekend);
              removeShiftFromTracker(winTrB, winB.day, winB.slot, winB.isWeekend);
              addShiftToTracker(trA, winB.day, winB.slot, false, winB.isWeekend);
              addShiftToTracker(winTrB, ca.day, ca.slot, false, ca.isWeekend);
              trA.individualCost = bestCA;
              winTrB.individualCost = bestCB;
              var tmpM = ea.memberId;
              ea.memberId = winEB.memberId;
              winEB.memberId = tmpM;
              ea.relaxedRest = false;
              winEB.relaxedRest = false;
              tImproved = true;
            }
          }
        }
        if (!tImproved) break;
      }
    }

    var finalStats = computeFairnessStats({
      state: state,
      year: year,
      month: month,
      entriesOverride: newEntries
    });

    return {
      entries: newEntries,
      stats: finalStats,
      warnings: warnings,
      usedPrevMonth: hasPrevData,
      prevMonthKey: hasPrevData ? prevKey : null
    };
  }

  return {
    getAllSlots: getAllSlots,
    getSlotById: getSlotById,
    getActiveSlots: getActiveSlots,
    isWeekendDay: isWeekendDay,
    getPrevMonth: getPrevMonth,
    getPrevMonth: getPrevMonth,
    getAbsInterval: getAbsInterval,
    getGapMinutes: getGapMinutes,
    getRankAllowedSlotIds: getRankAllowedSlotIds,
    getGroupAllowedSlotIds: getGroupAllowedSlotIds,
    getMemberAllowedSlotIds: getMemberAllowedSlotIds,
    isMemberAllowedSlot: isMemberAllowedSlot,
    auditScheduleCell: auditScheduleCell,
    computeGroupFairnessSummary: computeGroupFairnessSummary,
    getFamilyExemptReason: getFamilyExemptReason,
    isFamilyExemptOnSlot: isFamilyExemptOnSlot,
    checkHardConstraints: checkHardConstraints,
    computeFairnessStats: computeFairnessStats,
    computeCumulativeSlotSummary: computeCumulativeSlotSummary,
    generateSchedule: generateSchedule
  };
});
