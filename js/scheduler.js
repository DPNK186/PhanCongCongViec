/**
 * scheduler.js
 * Thuật toán lập lịch, kiểm tra ràng buộc cứng/mềm, tính định mức công bằng quy đổi
 * (hỗ trợ quân số mở với ngày bắt đầu/kết thúc gác, nghỉ phép/công tác)
 * và bảng tổng hợp theo từng khung giờ × từng quân nhân.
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

  var SLOT_BY_ID = {};
  for (var i = 0; i < Constants.TIME_SLOTS.length; i++) {
    SLOT_BY_ID[Constants.TIME_SLOTS[i].id] = Constants.TIME_SLOTS[i];
  }

  function getSlotById(slotId) {
    return SLOT_BY_ID[slotId] || null;
  }

  function getActiveSlots(activeSlotIds) {
    var idSet = {};
    var ids = Array.isArray(activeSlotIds) && activeSlotIds.length > 0
      ? activeSlotIds
      : Constants.SHIFT_PRESETS.all11;
    for (var j = 0; j < ids.length; j++) {
      idSet[ids[j]] = true;
    }
    var list = [];
    for (var k = 0; k < Constants.TIME_SLOTS.length; k++) {
      if (idSet[Constants.TIME_SLOTS[k].id]) {
        list.push(Constants.TIME_SLOTS[k]);
      }
    }
    return list;
  }

  /**
   * Mốc thời gian tuyệt đối theo phút kể từ 00:00 ngày 1 của tháng.
   */
  function getAbsInterval(day, slot) {
    var base = (day - 1) * 1440;
    return {
      start: base + slot.startMin,
      end: base + slot.endMin
    };
  }

  /**
   * Khoảng nghỉ tính bằng phút giữa 2 ca bất kỳ trong tháng (trả về < 0 nếu giao nhau).
   */
  function getGapMinutes(dayA, slotA, dayB, slotB) {
    var a = getAbsInterval(dayA, slotA);
    var b = getAbsInterval(dayB, slotB);
    if (a.start < b.end && b.start < a.end) {
      return -Math.min(a.end - b.start, b.end - a.start);
    }
    return a.start >= b.end ? (a.start - b.end) : (b.start - a.end);
  }

  function isFamilyExemptOnSlot(member, day, slot) {
    if (!member || !slot || !slot.isFamilyRestWindow) return false;
    if (member.group === 'family_even' && day % 2 === 0) return true;
    if (member.group === 'family_odd' && day % 2 !== 0) return true;
    return false;
  }

  /**
   * Kiểm tra toàn bộ ràng buộc cứng & cảnh báo mềm khi phân công member vào (day, slot).
   * memberSlots: mảng các ca hiện có của member [{ day, slot }] (đã loại trừ ô đang xét).
   */
  function checkHardConstraints(params) {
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

    // 1. Thời gian thực hiện gác [dutyStartDate, dutyEndDate]
    var dutyStatus = State.getMemberDutyStatusOnDate(member, dateStr);
    if (!dutyStatus.inRoster) {
      if (dutyStatus.reason === 'before_start') {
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

    // 2. Nghỉ phép / Công tác
    var ab = State.getMemberAbsenceOnDate(absences, member.id, dateStr);
    if (ab) {
      hardViolations.push({
        code: ab.type,
        label: ab.type === 'duty' ? 'Đang đi công tác' : 'Đang nghỉ phép'
      });
    }

    // 3. Quy định khu gia đình ngày chẵn / lẻ cho khung 15:30 - 21:30
    if (slot.isFamilyRestWindow) {
      if (member.group === 'family_even' && day % 2 === 0) {
        hardViolations.push({
          code: 'family_even',
          label: 'Miễn trực khu gia đình ngày chẵn (15:30–21:30)'
        });
      } else if (member.group === 'family_odd' && day % 2 !== 0) {
        hardViolations.push({
          code: 'family_odd',
          label: 'Miễn trực khu gia đình ngày lẻ (15:30–21:30)'
        });
      }
    }

    // 4. Trùng giờ & Khoảng nghỉ tối thiểu (tính chính xác cả qua nửa đêm)
    var minGapMinutes = Infinity;
    var sameDayCount = 0;
    var hasOverlap = false;
    var hasConsecutiveNight = false;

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
    }

    if (hasOverlap) {
      hardViolations.push({
        code: 'overlap',
        label: 'Trùng khung giờ với một ca khác'
      });
    }

    var minRestMin = minRestHours * 60;
    if (!hasOverlap && minGapMinutes < minRestMin) {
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

  /**
   * Tính toán đầy đủ thống kê công bằng & bảng phân bổ theo từng khung giờ trong tháng.
   */
  function computeFairnessStats(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var scheduleObj = params.entriesOverride
      ? { entries: params.entriesOverride }
      : State.getMonthSchedule(state, year, month);
    var entries = (scheduleObj && scheduleObj.entries) || {};

    var personnel = state.personnel || [];
    var absences = state.absences || [];
    var settings = state.settings || Constants.DEFAULT_SETTINGS;
    var activeSlots = getActiveSlots(settings.activeSlotIds);
    var activeSlotIdSet = {};
    for (var s = 0; s < activeSlots.length; s++) {
      activeSlotIdSet[activeSlots[s].id] = true;
    }

    var daysInMonth = State.getDaysInMonth(year, month);
    var availability = State.getMonthAvailabilitySummary(personnel, absences, year, month);

    // Đếm tổng định mức ca & giờ của tháng theo cấu hình ca hoạt động
    var totalScheduledSlots = daysInMonth * activeSlots.length;
    var totalScheduledHours = 0;
    var totalDaySlots = 0;
    var totalEveningSlots = 0;
    var totalNightSlots = 0;

    for (var sl = 0; sl < activeSlots.length; sl++) {
      var slotObj = activeSlots[sl];
      totalScheduledHours += slotObj.hours * daysInMonth;
      if (slotObj.category === 'day') totalDaySlots += daysInMonth;
      else if (slotObj.category === 'evening') totalEveningSlots += daysInMonth;
      else totalNightSlots += daysInMonth;
    }

    // Tổng ngày khả dụng toàn đơn vị và ngày hợp lệ ca chiều/tối (15:30-21:30)
    var totalActiveDays = 0;
    var totalEligibleEveningDays = 0;
    var eligibleEveningDaysByMember = {};

    for (var i = 0; i < personnel.length; i++) {
      var m = personnel[i];
      var av = availability[m.id];
      totalActiveDays += av.activeDays;

      var eveDays = 0;
      for (var d = 1; d <= daysInMonth; d++) {
        if (av.unavailableDates.has(d)) continue;
        if (m.group === 'family_even' && d % 2 === 0) continue;
        if (m.group === 'family_odd' && d % 2 !== 0) continue;
        eveDays++;
      }
      eligibleEveningDaysByMember[m.id] = eveDays;
      totalEligibleEveningDays += eveDays;
    }

    // Khởi tạo cấu trúc thống kê từng quân nhân
    var memberMap = {};
    var membersList = [];
    for (var p = 0; p < personnel.length; p++) {
      var mem = personnel[p];
      var memAv = availability[mem.id];
      var ratio = totalActiveDays > 0 ? (memAv.activeDays / totalActiveDays) : 0;
      var eveRatio = totalEligibleEveningDays > 0
        ? (eligibleEveningDaysByMember[mem.id] / totalEligibleEveningDays)
        : ratio;

      var bySlot = {};
      var targetBySlot = {};
      for (var k = 0; k < Constants.TIME_SLOTS.length; k++) {
        var tSlot = Constants.TIME_SLOTS[k];
        bySlot[tSlot.id] = { count: 0, hours: 0, days: [] };
        if (activeSlotIdSet[tSlot.id]) {
          targetBySlot[tSlot.id] = tSlot.isFamilyRestWindow
            ? (daysInMonth * eveRatio)
            : (daysInMonth * ratio);
        } else {
          targetBySlot[tSlot.id] = 0;
        }
      }

      var item = {
        member: mem,
        memberId: mem.id,
        name: mem.name,
        group: mem.group,
        totalDaysInMonth: daysInMonth,
        rosterDays: memAv.rosterDays,
        inactiveDays: memAv.inactiveDays,
        leaveDays: memAv.leaveDays,
        dutyDays: memAv.dutyDays,
        absenceDays: memAv.absenceDays,
        activeDays: memAv.activeDays,
        eligibleEveningDays: eligibleEveningDaysByMember[mem.id],
        targetShifts: totalScheduledSlots * ratio,
        targetHours: totalScheduledHours * ratio,
        targetDay: totalDaySlots * ratio,
        targetEvening: totalEveningSlots * eveRatio,
        targetNight: totalNightSlots * ratio,
        targetBySlot: targetBySlot,
        actualShifts: 0,
        actualHours: 0,
        actualDay: 0,
        actualEvening: 0,
        actualNight: 0,
        bySlot: bySlot,
        assignedEntries: [],
        forcedCount: 0,
        relaxedRestCount: 0,
        deltaShifts: 0,
        deltaHours: 0,
        deltaNight: 0
      };
      memberMap[mem.id] = item;
      membersList.push(item);
    }

    // Tổng hợp thực tế từ entries trong tháng
    var assignedCount = 0;
    var unassignedCount = 0;
    var warningCount = 0;

    for (var day = 1; day <= daysInMonth; day++) {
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

    // Tính chênh lệch và chỉ số công bằng trên nhóm quân nhân có ngày hoạt động > 0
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

      if (st.activeDays > 0) {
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

    // Thống kê theo từng cột khung giờ (Avg, Min, Max trên quân nhân hoạt động)
    var slotStats = {};
    for (var si = 0; si < Constants.TIME_SLOTS.length; si++) {
      var slotDef = Constants.TIME_SLOTS[si];
      var totalSlotCount = 0;
      var totalSlotHours = 0;
      var minC = Infinity;
      var maxC = 0;
      for (var mi = 0; mi < membersList.length; mi++) {
        var mItem = membersList[mi];
        var cnt = mItem.bySlot[slotDef.id].count;
        totalSlotCount += cnt;
        totalSlotHours += mItem.bySlot[slotDef.id].hours;
        if (mItem.activeDays > 0) {
          if (cnt < minC) minC = cnt;
          if (cnt > maxC) maxC = cnt;
        }
      }
      if (minC === Infinity) minC = 0;
      slotStats[slotDef.id] = {
        slotId: slotDef.id,
        totalCount: totalSlotCount,
        totalHours: totalSlotHours,
        avgCount: nActive > 0 ? totalSlotCount / nActive : 0,
        avgHours: nActive > 0 ? totalSlotHours / nActive : 0,
        minCount: minC,
        maxCount: maxC
      };
    }

    return {
      year: year,
      month: month,
      daysInMonth: daysInMonth,
      activeSlots: activeSlots,
      totalScheduledSlots: totalScheduledSlots,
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

  /**
   * Tổng hợp tích lũy các ca đã gác theo từng khung giờ × từng quân nhân qua nhiều tháng đã lưu.
   */
  function computeCumulativeSlotSummary(state, monthKeys) {
    var keys = Array.isArray(monthKeys) && monthKeys.length > 0
      ? monthKeys.slice()
      : Object.keys(state.schedules || {}).sort();
    var currentMk = State.getMonthKey(state.currentYear, state.currentMonth);
    if (keys.indexOf(currentMk) === -1) {
      keys.push(currentMk);
      keys.sort();
    }

    var personnel = state.personnel || [];
    var aggMap = {};
    var aggList = [];

    for (var i = 0; i < personnel.length; i++) {
      var m = personnel[i];
      var bySlot = {};
      for (var s = 0; s < Constants.TIME_SLOTS.length; s++) {
        bySlot[Constants.TIME_SLOTS[s].id] = { count: 0, hours: 0, dates: [] };
      }
      var row = {
        member: m,
        memberId: m.id,
        name: m.name,
        group: m.group,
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
      monthsIncluded.push(keys[k]);
      var mStats = computeFairnessStats({
        state: state,
        year: parsed.year,
        month: parsed.month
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

        for (var sl = 0; sl < Constants.TIME_SLOTS.length; sl++) {
          var sid = Constants.TIME_SLOTS[sl].id;
          targetRow.bySlot[sid].count += ms.bySlot[sid].count;
          targetRow.bySlot[sid].hours += ms.bySlot[sid].hours;
          var dList = ms.bySlot[sid].days;
          for (var di = 0; di < dList.length; di++) {
            targetRow.bySlot[sid].dates.push(State.pad2(dList[di]) + '/' + State.pad2(parsed.month));
          }
        }
      }
    }

    var activeCount = 0;
    for (var r = 0; r < aggList.length; r++) {
      var it = aggList[r];
      it.deltaShifts = it.actualShifts - it.totalTargetShifts;
      it.deltaHours = it.actualHours - it.totalTargetHours;
      if (it.totalActiveDays > 0 || it.actualShifts > 0) activeCount++;
    }

    var slotStats = {};
    for (var sIdx = 0; sIdx < Constants.TIME_SLOTS.length; sIdx++) {
      var sDef = Constants.TIME_SLOTS[sIdx];
      var sumC = 0;
      var sumH = 0;
      var minC = Infinity;
      var maxC = 0;
      for (var pIdx = 0; pIdx < aggList.length; pIdx++) {
        var item = aggList[pIdx];
        var c = item.bySlot[sDef.id].count;
        sumC += c;
        sumH += item.bySlot[sDef.id].hours;
        if (item.totalActiveDays > 0 || item.actualShifts > 0) {
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
        }
      }
      if (minC === Infinity) minC = 0;
      slotStats[sDef.id] = {
        slotId: sDef.id,
        totalCount: sumC,
        totalHours: sumH,
        avgCount: activeCount > 0 ? sumC / activeCount : 0,
        avgHours: activeCount > 0 ? sumH / activeCount : 0,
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

  // Trọng số hàm mục tiêu công bằng
  var W_TOTAL = 28;
  var W_MAX   = 16;
  var W_HOURS = 8;
  var W_NIGHT = 20;
  var W_EVE   = 10;
  var W_DAY   = 8;
  var W_SLOT  = 16;

  function computeSingleMemberCost(tracker, activeSlots) {
    var cost = 0;
    var dTotal = tracker.actualShifts - tracker.targetShifts;
    var dHours = tracker.actualHours - tracker.targetHours;
    var dNight = tracker.actualNight - tracker.targetNight;
    var dEve   = tracker.actualEvening - tracker.targetEvening;
    var dDay   = tracker.actualDay - tracker.targetDay;

    cost += W_TOTAL * dTotal * dTotal;
    cost += W_HOURS * dHours * dHours;
    cost += W_NIGHT * dNight * dNight;
    cost += W_EVE * dEve * dEve;
    cost += W_DAY * dDay * dDay;

    for (var s = 0; s < activeSlots.length; s++) {
      var sid = activeSlots[s].id;
      var dSlot = tracker.slotCounts[sid] - tracker.targetBySlot[sid];
      cost += W_SLOT * dSlot * dSlot;
    }

    // Phạt mệt mỏi trên chuỗi ca đã sắp thứ tự thời gian của quân nhân
    var list = tracker.shifts;
    list.sort(function (a, b) {
      if (a.day !== b.day) return a.day - b.day;
      return a.slot.startMin - b.slot.startMin;
    });

    for (var i = 0; i < list.length; i++) {
      if (list[i].relaxedRest) cost += 150;
      if (i > 0) {
        var prev = list[i - 1];
        var curr = list[i];
        if (prev.day === curr.day) {
          cost += 22;
        }
        if (prev.slot.category === 'night' && curr.slot.category === 'night' && curr.day - prev.day === 1) {
          cost += 14;
        }
        var gap = getGapMinutes(prev.day, prev.slot, curr.day, curr.slot);
        if (gap < 480) cost += 10;
        else if (gap < 720) cost += 3;
      }
    }

    return cost;
  }

  function addShiftToTracker(tracker, day, slot, relaxedRest) {
    tracker.actualShifts += 1;
    tracker.actualHours += slot.hours;
    if (slot.category === 'day') tracker.actualDay += 1;
    else if (slot.category === 'evening') tracker.actualEvening += 1;
    else tracker.actualNight += 1;
    tracker.slotCounts[slot.id] = (tracker.slotCounts[slot.id] || 0) + 1;
    tracker.shifts.push({ day: day, slot: slot, relaxedRest: Boolean(relaxedRest) });
  }

  function removeShiftFromTracker(tracker, day, slot) {
    tracker.actualShifts -= 1;
    tracker.actualHours -= slot.hours;
    if (slot.category === 'day') tracker.actualDay -= 1;
    else if (slot.category === 'evening') tracker.actualEvening -= 1;
    else tracker.actualNight -= 1;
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

  /**
   * Sinh lịch tối ưu cho tháng (year, month).
   * - fromDay: mặc định 1; khi cân bằng lại các ca sau thì truyền D + 1 để giữ nguyên ngày 1..D.
   * - keepLocked: giữ các ô đã khóa tay (locked === true) nếu quân nhân vẫn tồn tại.
   */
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
    var activeSlots = getActiveSlots(settings.activeSlotIds);
    var daysInMonth = State.getDaysInMonth(year, month);

    // Tính định mức chuẩn ban đầu (dùng chung công thức công bằng)
    var baseStats = computeFairnessStats({
      state: state,
      year: year,
      month: month,
      entriesOverride: {}
    });

    var memberById = {};
    var trackers = {};
    var trackersList = [];

    for (var i = 0; i < personnel.length; i++) {
      var m = personnel[i];
      memberById[m.id] = m;
      var ms = baseStats.memberMap[m.id];
      var slotCounts = {};
      for (var s = 0; s < Constants.TIME_SLOTS.length; s++) {
        slotCounts[Constants.TIME_SLOTS[s].id] = 0;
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
        targetBySlot: ms.targetBySlot,
        actualShifts: 0,
        actualHours: 0,
        actualDay: 0,
        actualEvening: 0,
        actualNight: 0,
        slotCounts: slotCounts,
        shifts: [],
        individualCost: 0
      };
      trackers[m.id] = tr;
      trackersList.push(tr);
    }

    var newEntries = {};
    var mutableCells = [];
    var warnings = [];

    // Thứ tự ưu tiên ca trong ngày: ràng buộc khu GĐ (evening) -> đêm (night) -> ngày (day)
    var orderedSlots = activeSlots.slice().sort(function (a, b) {
      var rank = { evening: 0, night: 1, day: 2 };
      if (rank[a.category] !== rank[b.category]) return rank[a.category] - rank[b.category];
      return a.startMin - b.startMin;
    });

    // Bước 0: Ghi nhận các ô cố định (ngày < fromDay hoặc ô đã khóa tay)
    for (var day = 1; day <= daysInMonth; day++) {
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
            forced: Boolean(prevEnt.forced),
            relaxedRest: Boolean(prevEnt.relaxedRest),
            note: prevEnt.note || ''
          };
          addShiftToTracker(trackers[prevEnt.memberId], day, slot, prevEnt.relaxedRest);
        } else if (day < fromDay) {
          // Ô trống trước fromDay giữ nguyên trống
          newEntries[key] = {
            day: day,
            slotId: slot.id,
            memberId: null,
            locked: Boolean(prevEnt && prevEnt.locked),
            forced: false,
            relaxedRest: false,
            note: ''
          };
        } else {
          mutableCells.push({ day: day, slot: slot, key: key });
        }
      }
    }

    // Tính individualCost ban đầu
    for (var t = 0; t < trackersList.length; t++) {
      trackersList[t].individualCost = computeSingleMemberCost(trackersList[t], activeSlots);
    }

    // Bước 1: Greedy Cost-Minimizing Construction cho các ô mutableCells
    for (var cIdx = 0; cIdx < mutableCells.length; cIdx++) {
      var cell = mutableCells[cIdx];
      var bestMemberId = null;
      var bestDelta = Infinity;
      var bestRelaxed = false;

      // Đánh giá ứng viên đạt chuẩn 100% ràng buộc cứng
      for (var pIdx = 0; pIdx < personnel.length; pIdx++) {
        var cand = personnel[pIdx];
        var tr = trackers[cand.id];
        var check = checkHardConstraints({
          member: cand,
          day: cell.day,
          slot: cell.slot,
          year: year,
          month: month,
          absences: absences,
          memberSlots: tr.shifts,
          minRestHours: minRestHours
        });
        if (check.hardViolations.length > 0) continue;

        var prevCost = tr.individualCost;
        addShiftToTracker(tr, cell.day, cell.slot, false);
        var nextCost = computeSingleMemberCost(tr, activeSlots);
        var delta = (nextCost - prevCost) + computeMaxAbsDeltaCost(trackersList);
        removeShiftFromTracker(tr, cell.day, cell.slot);

        if (delta < bestDelta) {
          bestDelta = delta;
          bestMemberId = cand.id;
          bestRelaxed = false;
        }
      }

      // Dự phòng nếu thiếu quân số nghiêm trọng: chỉ nới lỏng ngưỡng giờ nghỉ, vẫn giữ cứng phép/công tác/GĐ/trùng giờ
      if (!bestMemberId) {
        var bestFallbackGap = -1;
        var bestFallbackDelta = Infinity;
        for (var fIdx = 0; fIdx < personnel.length; fIdx++) {
          var fCand = personnel[fIdx];
          var fTr = trackers[fCand.id];
          var fCheck = checkHardConstraints({
            member: fCand,
            day: cell.day,
            slot: cell.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: fTr.shifts,
            minRestHours: minRestHours
          });
          var onlyRestViolation = fCheck.hardViolations.length === 1 && fCheck.hardViolations[0].code === 'min_rest_gap';
          if (!onlyRestViolation) continue;

          var prevC = fTr.individualCost;
          addShiftToTracker(fTr, cell.day, cell.slot, true);
          var nextC = computeSingleMemberCost(fTr, activeSlots);
          var fDelta = (nextC - prevC);
          removeShiftFromTracker(fTr, cell.day, cell.slot);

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
        addShiftToTracker(chosenTr, cell.day, cell.slot, bestRelaxed);
        chosenTr.individualCost = computeSingleMemberCost(chosenTr, activeSlots);
        newEntries[cell.key] = {
          day: cell.day,
          slotId: cell.slot.id,
          memberId: bestMemberId,
          locked: false,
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
          forced: false,
          relaxedRest: false,
          note: 'Thiếu quân số khả dụng'
        };
        warnings.push('Ngày ' + State.pad2(cell.day) + '/' + State.pad2(month) + ' ca ' + cell.slot.label + ': không có quân nhân khả dụng.');
      }
    }

    // Bước 2: Local Search tinh chỉnh (chỉ tác động trên mutableCells đã có người)
    var rng = createRng(seed);
    var assignedMutable = [];
    for (var mc = 0; mc < mutableCells.length; mc++) {
      if (newEntries[mutableCells[mc].key].memberId) {
        assignedMutable.push(mutableCells[mc]);
      }
    }

    if (assignedMutable.length > 1 && personnel.length > 1) {
      var iterations = Math.min(2200, Math.max(800, assignedMutable.length * 8));
      var currentMaxCost = computeMaxAbsDeltaCost(trackersList);

      for (var it = 0; it < iterations; it++) {
        if (rng() < 0.45) {
          // Move A: Đổi người giữ 1 ca (reassignment)
          var cPick = assignedMutable[Math.floor(rng() * assignedMutable.length)];
          var entA = newEntries[cPick.key];
          var oldId = entA.memberId;
          var candMember = personnel[Math.floor(rng() * personnel.length)];
          var newId = candMember.id;
          if (newId === oldId) continue;

          var trOld = trackers[oldId];
          var trNew = trackers[newId];

          var chkNew = checkHardConstraints({
            member: candMember,
            day: cPick.day,
            slot: cPick.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: trNew.shifts,
            minRestHours: minRestHours
          });
          if (chkNew.hardViolations.length > 0) continue;

          var beforePair = trOld.individualCost + trNew.individualCost + currentMaxCost;
          removeShiftFromTracker(trOld, cPick.day, cPick.slot);
          addShiftToTracker(trNew, cPick.day, cPick.slot, false);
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
            removeShiftFromTracker(trNew, cPick.day, cPick.slot);
            addShiftToTracker(trOld, cPick.day, cPick.slot, entA.relaxedRest);
          }
        } else {
          // Move B: Hoán đổi 2 ca giữa 2 người khác nhau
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

          // Tạm rút 2 ca ra trước khi kiểm tra chéo
          removeShiftFromTracker(tr1, cell1.day, cell1.slot);
          removeShiftFromTracker(tr2, cell2.day, cell2.slot);

          var chk1on2 = checkHardConstraints({
            member: m1,
            day: cell2.day,
            slot: cell2.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: tr1.shifts,
            minRestHours: minRestHours
          });
          var chk2on1 = checkHardConstraints({
            member: m2,
            day: cell1.day,
            slot: cell1.slot,
            year: year,
            month: month,
            absences: absences,
            memberSlots: tr2.shifts,
            minRestHours: minRestHours
          });

          if (chk1on2.hardViolations.length > 0 || chk2on1.hardViolations.length > 0) {
            addShiftToTracker(tr1, cell1.day, cell1.slot, oldRelaxed1);
            addShiftToTracker(tr2, cell2.day, cell2.slot, oldRelaxed2);
            continue;
          }

          addShiftToTracker(tr1, cell2.day, cell2.slot, false);
          addShiftToTracker(tr2, cell1.day, cell1.slot, false);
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
            removeShiftFromTracker(tr1, cell2.day, cell2.slot);
            removeShiftFromTracker(tr2, cell1.day, cell1.slot);
            addShiftToTracker(tr1, cell1.day, cell1.slot, oldRelaxed1);
            addShiftToTracker(tr2, cell2.day, cell2.slot, oldRelaxed2);
          }
        }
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
      warnings: warnings
    };
  }

  return {
    getSlotById: getSlotById,
    getActiveSlots: getActiveSlots,
    getAbsInterval: getAbsInterval,
    getGapMinutes: getGapMinutes,
    isFamilyExemptOnSlot: isFamilyExemptOnSlot,
    checkHardConstraints: checkHardConstraints,
    computeFairnessStats: computeFairnessStats,
    computeCumulativeSlotSummary: computeCumulativeSlotSummary,
    generateSchedule: generateSchedule
  };
});
