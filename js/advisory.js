/**
 * advisory.js
 * Kiểm tra hợp lệ đổi ca 2 chiều, gán ca thủ công và hệ thống gợi ý ứng viên thay thế
 * thông minh bằng tiếng Việt khi có việc đột xuất (đồng bộ với giờ ca tùy chỉnh).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./constants.js'),
      require('./state.js'),
      require('./scheduler.js')
    );
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Advisory = factory(
      root.GuardApp.Constants,
      root.GuardApp.State,
      root.GuardApp.Scheduler
    );
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, State, Scheduler) {
  'use strict';

  function getMemberShiftsExcluding(state, entries, memberId, excludeKeys, year, month, ignoreUnlockedAfterDay) {
    var excluded = {};
    if (Array.isArray(excludeKeys)) {
      for (var i = 0; i < excludeKeys.length; i++) excluded[excludeKeys[i]] = true;
    }
    var hasCutoff = typeof ignoreUnlockedAfterDay === 'number' && ignoreUnlockedAfterDay > 0;
    var list = [];
    if (year && month && state && state.schedules) {
      var prevInfo = Scheduler.getPrevMonth ? Scheduler.getPrevMonth(year, month) : (month <= 1 ? { year: year - 1, month: 12 } : { year: year, month: month - 1 });
      var prevSch = state.schedules[State.getMonthKey(prevInfo.year, prevInfo.month)];
      if (prevSch && prevSch.entries) {
        var prevLastDay = State.getDaysInMonth(prevInfo.year, prevInfo.month);
        var prevKeys = Object.keys(prevSch.entries);
        for (var pk = 0; pk < prevKeys.length; pk++) {
          var pEnt = prevSch.entries[prevKeys[pk]];
          if (pEnt && pEnt.memberId === memberId && pEnt.day >= prevLastDay - 5 && pEnt.day <= prevLastDay) {
            var pSlot = Scheduler.getSlotById(pEnt.slotId, state);
            if (pSlot) list.push({ day: pEnt.day - prevLastDay, slot: pSlot });
          }
        }
      }
    }
    var keys = Object.keys(entries || {});
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (excluded[key]) continue;
      var ent = entries[key];
      if (!ent || ent.memberId !== memberId) continue;
      if (hasCutoff && ent.day > ignoreUnlockedAfterDay && !ent.locked) continue;
      var slot = Scheduler.getSlotById(ent.slotId, state);
      if (slot) list.push({ day: ent.day, slot: slot });
    }
    return list;
  }

  function findMember(personnel, memberId) {
    for (var i = 0; i < personnel.length; i++) {
      if (personnel[i].id === memberId) return personnel[i];
    }
    return null;
  }

  function validateManualAssignment(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var entries = params.entries || State.getMonthSchedule(state, year, month).entries || {};
    var day = params.day;
    var slotId = params.slotId;
    var memberId = params.memberId;

    var slot = Scheduler.getSlotById(slotId, state);
    var member = findMember(state.personnel || [], memberId);
    var minRestHours = state.settings && typeof state.settings.minRestHours === 'number'
      ? state.settings.minRestHours
      : 4;

    var targetKey = State.entryKey(day, slotId);
    var memberSlots = getMemberShiftsExcluding(state, entries, memberId, [targetKey], year, month);

    var check = Scheduler.checkHardConstraints({
      state: state,
      member: member,
      day: day,
      slot: slot,
      year: year,
      month: month,
      absences: state.absences || [],
      memberSlots: memberSlots,
      minRestHours: minRestHours
    });

    return {
      valid: check.hardViolations.length === 0,
      member: member,
      slot: slot,
      hardViolations: check.hardViolations,
      softWarnings: check.softWarnings,
      minGapMinutes: check.minGapMinutes
    };
  }

  function validateSwap(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var entries = params.entries || State.getMonthSchedule(state, year, month).entries || {};
    var cellA = params.cellA;
    var cellB = params.cellB;

    var keyA = State.entryKey(cellA.day, cellA.slotId);
    var keyB = State.entryKey(cellB.day, cellB.slotId);
    var entA = entries[keyA];
    var entB = entries[keyB];

    if (!entA || !entB || !entA.memberId || !entB.memberId) {
      return {
        valid: false,
        allHardViolations: [{ code: 'empty_cell', label: 'Cả 2 ca được chọn đổi phải đều đã có người trực.' }],
        allSoftWarnings: [],
        summaryText: 'Không thể đổi ca vì một trong hai ô chưa có người trực.'
      };
    }

    if (entA.memberId === entB.memberId) {
      return {
        valid: false,
        allHardViolations: [{ code: 'same_person', label: 'Hai ca đang thuộc cùng một quân nhân.' }],
        allSoftWarnings: [],
        summaryText: 'Hai ca đang thuộc cùng một quân nhân, không cần đổi.'
      };
    }

    var memberA = findMember(state.personnel || [], entA.memberId);
    var memberB = findMember(state.personnel || [], entB.memberId);
    var slotA = Scheduler.getSlotById(cellA.slotId, state);
    var slotB = Scheduler.getSlotById(cellB.slotId, state);
    var minRestHours = state.settings && typeof state.settings.minRestHours === 'number'
      ? state.settings.minRestHours
      : 4;

    var shiftsA = getMemberShiftsExcluding(state, entries, memberA.id, [keyA, keyB], year, month);
    var shiftsB = getMemberShiftsExcluding(state, entries, memberB.id, [keyA, keyB], year, month);

    var checkAonB = Scheduler.checkHardConstraints({
      state: state,
      member: memberA,
      day: cellB.day,
      slot: slotB,
      year: year,
      month: month,
      absences: state.absences || [],
      memberSlots: shiftsA,
      minRestHours: minRestHours
    });
    var checkBonA = Scheduler.checkHardConstraints({
      state: state,
      member: memberB,
      day: cellA.day,
      slot: slotA,
      year: year,
      month: month,
      absences: state.absences || [],
      memberSlots: shiftsB,
      minRestHours: minRestHours
    });

    var allHard = [];
    for (var i = 0; i < checkAonB.hardViolations.length; i++) {
      allHard.push({
        memberName: memberA.name,
        code: checkAonB.hardViolations[i].code,
        label: memberA.name + ' (nhận ca ' + State.pad2(cellB.day) + '/' + State.pad2(month) + ' ' + slotB.label + '): ' + checkAonB.hardViolations[i].label
      });
    }
    for (var j = 0; j < checkBonA.hardViolations.length; j++) {
      allHard.push({
        memberName: memberB.name,
        code: checkBonA.hardViolations[j].code,
        label: memberB.name + ' (nhận ca ' + State.pad2(cellA.day) + '/' + State.pad2(month) + ' ' + slotA.label + '): ' + checkBonA.hardViolations[j].label
      });
    }

    var allSoft = [];
    for (var si = 0; si < checkAonB.softWarnings.length; si++) {
      allSoft.push({
        memberName: memberA.name,
        label: memberA.name + ': ' + checkAonB.softWarnings[si].label
      });
    }
    for (var sj = 0; sj < checkBonA.softWarnings.length; sj++) {
      allSoft.push({
        memberName: memberB.name,
        label: memberB.name + ': ' + checkBonA.softWarnings[sj].label
      });
    }

    var beforeStats = Scheduler.computeFairnessStats({ state: state, year: year, month: month, entriesOverride: entries });
    var simEntries = State.cloneDeep(entries);
    simEntries[keyA] = Object.assign({}, entA, { memberId: memberB.id });
    simEntries[keyB] = Object.assign({}, entB, { memberId: memberA.id });
    var afterStats = Scheduler.computeFairnessStats({ state: state, year: year, month: month, entriesOverride: simEntries });

    return {
      valid: allHard.length === 0,
      memberA: memberA,
      memberB: memberB,
      slotA: slotA,
      slotB: slotB,
      personAValidation: checkAonB,
      personBValidation: checkBonA,
      allHardViolations: allHard,
      allSoftWarnings: allSoft,
      fairnessBefore: beforeStats.fairnessIndex,
      fairnessAfter: afterStats.fairnessIndex,
      hoursDeltaA: slotB.hours - slotA.hours,
      hoursDeltaB: slotA.hours - slotB.hours,
      summaryText: allHard.length === 0
        ? 'Đổi ca hợp lệ, không vi phạm quy định trực gác hay khu gia đình.'
        : 'Cảnh báo: Đổi ca này vi phạm ' + allHard.length + ' quy tắc bắt buộc.'
    };
  }

  function getShortViolationLabel(v, slot, minRestHours) {
    if (!v) return 'Không hợp lệ';
    switch (v.code) {
      case 'family_even': return 'Miễn GĐ chẵn';
      case 'family_odd': return 'Miễn GĐ lẻ';
      case 'family_even_weekend': return 'Miễn GĐ chẵn (cuối tuần)';
      case 'family_odd_weekend': return 'Miễn GĐ lẻ (cuối tuần)';
      case 'family_even_next_morning': return 'Miễn GĐ chẵn (hôm sau)';
      case 'family_odd_next_morning': return 'Miễn GĐ lẻ (hôm sau)';
      case 'rank_slot_restricted': return 'Đối tượng không gác Ca ' + (slot ? slot.id : '');
      case 'group_slot_restricted': return 'Nhóm không gác Ca ' + (slot ? slot.id : '');
      case 'slot_not_allowed': return 'Không gác Ca ' + (slot ? slot.id : '');
      case 'overlap': return 'Trùng giờ';
      case 'back_to_back': return '2 ca liền kề';
      case 'max_daily_shifts': return 'Đủ 2 ca/ngày';
      case 'min_rest_gap': return 'Nghỉ < ' + minRestHours + 'h';
      case 'leave': return 'Nghỉ phép';
      case 'duty': return 'Công tác';
      case 'inactive': return 'Ngừng gác';
      case 'deleted': return 'Đã xóa';
      case 'before_start': return 'Chưa đến lịch';
      case 'after_end': return 'Hết hạn gác';
      case 'current_holder': return 'Đang giữ ca';
      default: return v.label || 'Không đủ ĐK';
    }
  }

  var NOT_ASSIGNED_CODES = {
    rank_slot_restricted: true,
    group_slot_restricted: true,
    slot_not_allowed: true,
    inactive: true,
    deleted: true,
    before_start: true,
    after_end: true
  };

  function buildFullDetailItems(hardViolations, softWarnings, mStat, minGapMinutes, scopeLabel) {
    var items = [];
    for (var i = 0; i < hardViolations.length; i++) {
      items.push({ kind: 'hard', text: hardViolations[i].label });
    }
    for (var j = 0; j < softWarnings.length; j++) {
      items.push({ kind: 'soft', text: softWarnings[j].label });
    }
    if (mStat) {
      var pct = mStat.targetShifts > 0
        ? Math.round((mStat.actualShifts / mStat.targetShifts) * 100)
        : (mStat.actualShifts === 0 ? 100 : 0);
      var restTxt = minGapMinutes === Infinity
        ? 'trống (chưa có ca cận kề)'
        : ((minGapMinutes / 60).toFixed(1) + 'h');
      items.push({
        kind: 'info',
        text: (scopeLabel || 'Tải trực') + ': ' + mStat.actualShifts + '/' + mStat.targetShifts.toFixed(1) + ' ca (' + pct + '%) · Nghỉ gần nhất: ' + restTxt
      });
    }
    return items;
  }

  function formatFullRationale(prefix, hardViolations, softWarnings, mStat, minGapMinutes, scopeLabel) {
    var parts = [];
    if (hardViolations.length > 0) {
      parts.push(prefix + ': ' + hardViolations.map(function (v) { return v.label; }).join('; ') + '.');
    } else if (prefix) {
      parts.push(prefix + '.');
    }
    if (softWarnings.length > 0) {
      parts.push('Lưu ý khác: ' + softWarnings.map(function (w) { return w.label; }).join('; ') + '.');
    }
    if (mStat) {
      var pct = mStat.targetShifts > 0
        ? Math.round((mStat.actualShifts / mStat.targetShifts) * 100)
        : (mStat.actualShifts === 0 ? 100 : 0);
      var restTxt = minGapMinutes === Infinity ? 'trống' : ((minGapMinutes / 60).toFixed(1) + 'h');
      parts.push((scopeLabel || 'Tải trực') + ': ' + mStat.actualShifts + '/' + mStat.targetShifts.toFixed(1) + ' ca (' + pct + '%), nghỉ gần nhất ' + restTxt + '.');
    }
    return parts.join(' ');
  }

  function getCandidateRecommendations(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var entries = params.entries || State.getMonthSchedule(state, year, month).entries || {};
    var day = params.day;
    var slotId = params.slotId;
    var excludeMemberId = params.excludeMemberId || null;

    var slot = Scheduler.getSlotById(slotId, state);
    var cutoffISO = State.formatDateISO(year, month, day);

    // Chỉ lấy dữ liệu từ đầu tháng đến hết ngày đang cắt gác (bỏ toàn bộ phần tương lai chưa gác)
    var entriesUpToDay = {};
    var allEntryKeys = Object.keys(entries || {});
    for (var ek = 0; ek < allEntryKeys.length; ek++) {
      var eObj = entries[allEntryKeys[ek]];
      if (eObj && eObj.day <= day) {
        entriesUpToDay[allEntryKeys[ek]] = eObj;
      }
    }

    var stats = Scheduler.computeFairnessStats({
      state: state,
      year: year,
      month: month,
      entriesOverride: entriesUpToDay,
      untilDateISO: cutoffISO
    });

    // Kiểm tra tháng liền trước (nếu có lịch đã lưu) để cộng dồn tải trực khi gợi ý
    var prevInfo = Scheduler.getPrevMonth ? Scheduler.getPrevMonth(year, month) : (month <= 1 ? { year: year - 1, month: 12 } : { year: year, month: month - 1 });
    var prevSch = state && state.schedules ? state.schedules[State.getMonthKey(prevInfo.year, prevInfo.month)] : null;
    var hasPrevData = false;
    if (prevSch && prevSch.entries) {
      var prevKList = Object.keys(prevSch.entries);
      for (var pk = 0; pk < prevKList.length; pk++) {
        if (prevSch.entries[prevKList[pk]] && prevSch.entries[prevKList[pk]].memberId) {
          hasPrevData = true;
          break;
        }
      }
    }
    var prevStats = hasPrevData
      ? Scheduler.computeFairnessStats({
        state: state,
        year: prevInfo.year,
        month: prevInfo.month,
        entriesOverride: prevSch.entries
      })
      : null;

    var scopeLabel = 'Tải trực đến ' + State.pad2(day) + '/' + State.pad2(month)
      + (hasPrevData ? (' (+ T' + State.pad2(prevInfo.month) + ')') : '');

    var minRestHours = state.settings && typeof state.settings.minRestHours === 'number'
      ? state.settings.minRestHours
      : 4;
    var targetKey = State.entryKey(day, slotId);

    var eligible = [];
    var ineligible = [];
    var notAssigned = [];
    var slotAvg = (stats.slotStats[slotId] ? stats.slotStats[slotId].avgCount : 0)
      + (prevStats && prevStats.slotStats[slotId] ? prevStats.slotStats[slotId].avgCount : 0);

    for (var i = 0; i < state.personnel.length; i++) {
      var member = state.personnel[i];
      var curM = stats.memberMap[member.id];
      var prevM = prevStats && prevStats.memberMap ? prevStats.memberMap[member.id] : null;
      var mStat = {
        actualShifts: curM.actualShifts + (prevM ? prevM.actualShifts : 0),
        targetShifts: curM.targetShifts + (prevM ? prevM.targetShifts : 0),
        actualHours: curM.actualHours + (prevM ? prevM.actualHours : 0),
        targetHours: curM.targetHours + (prevM ? prevM.targetHours : 0),
        actualDay: curM.actualDay + (prevM ? prevM.actualDay : 0),
        targetDay: curM.targetDay + (prevM ? prevM.targetDay : 0),
        actualEvening: curM.actualEvening + (prevM ? prevM.actualEvening : 0),
        targetEvening: curM.targetEvening + (prevM ? prevM.targetEvening : 0),
        actualNight: curM.actualNight + (prevM ? prevM.actualNight : 0),
        targetNight: curM.targetNight + (prevM ? prevM.targetNight : 0),
        slotCount: (curM.bySlot[slotId] ? curM.bySlot[slotId].count : 0)
          + (prevM && prevM.bySlot[slotId] ? prevM.bySlot[slotId].count : 0),
        targetSlotVal: (curM.targetBySlot[slotId] || 0)
          + (prevM && prevM.targetBySlot ? (prevM.targetBySlot[slotId] || 0) : 0)
      };

      // Chỉ xét các ca <= day (và các ca > day đã khóa tay), bỏ qua ca tương lai chưa khóa
      var memberSlots = getMemberShiftsExcluding(state, entries, member.id, [targetKey], year, month, day);
      var check = Scheduler.checkHardConstraints({
        state: state,
        member: member,
        day: day,
        slot: slot,
        year: year,
        month: month,
        absences: state.absences || [],
        memberSlots: memberSlots,
        minRestHours: minRestHours
      });

      var shiftDeficit = mStat.targetShifts - mStat.actualShifts;
      var hoursDeficit = mStat.targetHours - mStat.actualHours;
      var targetSlotVal = mStat.targetSlotVal;
      var slotDeficit = targetSlotVal - mStat.slotCount;
      var shiftProgressGap = mStat.targetShifts > 0 ? (shiftDeficit / mStat.targetShifts) : 0;

      var isExcludedCurrent = excludeMemberId && member.id === excludeMemberId;
      if (isExcludedCurrent) {
        var curViol = [{ code: 'current_holder', label: 'Đang giữ ca này / vừa báo bận đột xuất' }];
        ineligible.push({
          member: member,
          stats: mStat,
          score: -999,
          shiftProgressGap: shiftProgressGap,
          hardViolations: curViol,
          softWarnings: check.softWarnings,
          minGapMinutes: check.minGapMinutes,
          shortReason: 'Đang giữ ca',
          detailItems: buildFullDetailItems(curViol, check.softWarnings, mStat, check.minGapMinutes, scopeLabel),
          rationale: formatFullRationale('Đang giữ ca hoặc vừa được rút khỏi ca này', curViol, check.softWarnings, mStat, check.minGapMinutes, scopeLabel)
        });
        continue;
      }

      if (check.hardViolations.length > 0) {
        var isNotAssigned = false;
        for (var hv = 0; hv < check.hardViolations.length; hv++) {
          if (NOT_ASSIGNED_CODES[check.hardViolations[hv].code]) {
            isNotAssigned = true;
            break;
          }
        }
        var totalIssues = check.hardViolations.length + check.softWarnings.length;
        var shortViol = getShortViolationLabel(check.hardViolations[0], slot, minRestHours)
          + (totalIssues > 1 ? ' (+' + (totalIssues - 1) + ')' : '');
        var entryObj = {
          member: member,
          stats: mStat,
          score: -500 - check.hardViolations.length * 20 - check.softWarnings.length * 5 + shiftProgressGap * 10,
          shiftProgressGap: shiftProgressGap,
          isNotAssigned: isNotAssigned,
          hardViolations: check.hardViolations,
          softWarnings: check.softWarnings,
          minGapMinutes: check.minGapMinutes,
          shortReason: shortViol,
          detailItems: buildFullDetailItems(check.hardViolations, check.softWarnings, mStat, check.minGapMinutes, scopeLabel),
          rationale: formatFullRationale(
            isNotAssigned ? 'Không đảm nhiệm ca này' : 'Không đủ điều kiện',
            check.hardViolations,
            check.softWarnings,
            mStat,
            check.minGapMinutes,
            scopeLabel
          )
        };
        if (isNotAssigned) {
          notAssigned.push(entryObj);
        } else {
          ineligible.push(entryObj);
        }
        continue;
      }

      var sameSlotWarn = null;
      for (var swCheck = 0; swCheck < check.softWarnings.length; swCheck++) {
        if (check.softWarnings[swCheck].code === 'consecutive_same_slot') {
          sameSlotWarn = check.softWarnings[swCheck];
          break;
        }
      }
      if (sameSlotWarn) {
        var softCount = check.softWarnings.length;
        ineligible.push({
          member: member,
          stats: mStat,
          score: -100 - (softCount - 1) * 5 + shiftProgressGap * 10,
          shiftProgressGap: shiftProgressGap,
          isSoftDemoted: true,
          hardViolations: [],
          softWarnings: check.softWarnings,
          minGapMinutes: check.minGapMinutes,
          shortReason: 'Trùng Ca ' + slot.id + (softCount > 1 ? ' (+' + (softCount - 1) + ')' : ''),
          detailItems: buildFullDetailItems([], check.softWarnings, mStat, check.minGapMinutes, scopeLabel),
          rationale: formatFullRationale(
            'Không đề xuất: ' + sameSlotWarn.label + ' (vẫn có thể chọn nếu cần)',
            [],
            check.softWarnings,
            mStat,
            check.minGapMinutes,
            scopeLabel
          )
        });
        continue;
      }

      var hoursProgressGap = mStat.targetHours > 0 ? (hoursDeficit / mStat.targetHours) : 0;
      var slotProgressGap = targetSlotVal > 0 ? (slotDeficit / targetSlotVal) : 0;

      var catDeficit = 0;
      var targetCat = 0;
      if (slot.category === 'night') {
        targetCat = mStat.targetNight;
        catDeficit = mStat.targetNight - mStat.actualNight;
      } else if (slot.category === 'evening') {
        targetCat = mStat.targetEvening;
        catDeficit = mStat.targetEvening - mStat.actualEvening;
      } else {
        targetCat = mStat.targetDay;
        catDeficit = mStat.targetDay - mStat.actualDay;
      }
      var catProgressGap = targetCat > 0 ? (catDeficit / targetCat) : 0;

      var restHours = check.minGapMinutes === Infinity ? 48 : (check.minGapMinutes / 60);
      // Giới hạn restBonus tối đa +6 điểm để tránh thiên vị SQ (vốn ít ca hơn nên luôn có khoảng nghỉ dài)
      var restBonus = Math.min(12, restHours) * 0.5;

      var softPenalty = 0;
      var weekSameSlotWarn = null;
      for (var sw = 0; sw < check.softWarnings.length; sw++) {
        var swItem = check.softWarnings[sw];
        var code = swItem.code;
        if (code === 'same_day_multiple') softPenalty += 22;
        else if (code === 'consecutive_night') softPenalty += 15;
        else if (code === 'short_recovery') softPenalty += 8;
        else if (code === 'same_slot_in_week') {
          weekSameSlotWarn = swItem;
          var wCnt = swItem.count || 1;
          softPenalty += 18 * wCnt + (swItem.minDist && swItem.minDist <= 3 ? 6 : 0);
        }
      }

      var rawScore = 50
        + shiftProgressGap * 45
        + hoursProgressGap * 12
        + slotProgressGap * 24
        + catProgressGap * 14
        + restBonus
        - softPenalty;
      var priorityScore = Math.round(rawScore * 10) / 10;

      var completionPct = mStat.targetShifts > 0
        ? Math.round((mStat.actualShifts / mStat.targetShifts) * 100)
        : 100;

      var reasons = [];
      if (shiftDeficit > 0.25) {
        reasons.push('mới đạt ' + completionPct + '% định mức (' + mStat.actualShifts + '/' + mStat.targetShifts.toFixed(1) + ' ca, thiếu ' + shiftDeficit.toFixed(1) + ' ca)');
      } else if (shiftDeficit >= -0.25) {
        reasons.push('đang bám sát định mức ' + completionPct + '% (' + mStat.actualShifts + '/' + mStat.targetShifts.toFixed(1) + ' ca)');
      } else {
        reasons.push('đã đạt ' + completionPct + '% định mức (' + mStat.actualShifts + '/' + mStat.targetShifts.toFixed(1) + ' ca) nhưng khả dụng hợp lệ');
      }

      var mySlotCount = mStat.slotCount;
      if (mySlotCount < slotAvg - 0.1) {
        reasons.push('ít ca khung ' + slot.label + ' hơn mặt bằng nhóm đảm nhiệm (' + mySlotCount + ' so với TB ' + slotAvg.toFixed(1) + ')');
      }
      if (slot.category === 'night' && (mStat.targetNight - mStat.actualNight) > 0.2) {
        reasons.push('tải ca đêm đang thấp (' + mStat.actualNight + '/' + mStat.targetNight.toFixed(1) + ')');
      }
      if (check.minGapMinutes === Infinity) {
        reasons.push('đang có quỹ thời gian nghỉ hoàn toàn trống');
      } else {
        reasons.push('khoảng nghỉ với ca gần nhất đạt ' + restHours.toFixed(1) + 'h');
      }
      var isWkAdv = Scheduler.isWeekendDay(year, month, day);
      if ((slot.isFamilyRestWindow || (isWkAdv && slot.isFamilyWeekendRest)) && member.group !== 'standard') {
        reasons.push('không vướng quy định khu gia đình ' + (isWkAdv ? 'cuối tuần ' : '') + 'ngày ' + (day % 2 === 0 ? 'chẵn' : 'lẻ'));
      }

      var rationale = 'Đề xuất phân công ' + member.name + ' vào ca ' + slot.label
        + ' ngày ' + State.pad2(day) + '/' + State.pad2(month) + ' (' + scopeLabel + '): '
        + reasons.join(', ') + '.';
      if (check.softWarnings.length > 0) {
        rationale += ' Lưu ý: ' + check.softWarnings.map(function (w) { return w.label.toLowerCase(); }).join(', ') + '.';
      }

      var shortReason = completionPct + '% ĐM'
        + (weekSameSlotWarn ? ' · Đã gác Ca ' + slot.id + ' tuần này' : '')
        + (check.softWarnings.length > (weekSameSlotWarn ? 1 : 0) ? ' · +' + (check.softWarnings.length - (weekSameSlotWarn ? 1 : 0)) + ' lưu ý' : '');

      eligible.push({
        member: member,
        stats: mStat,
        score: priorityScore,
        shiftDeficit: shiftDeficit,
        slotDeficit: slotDeficit,
        completionPct: completionPct,
        minGapMinutes: check.minGapMinutes,
        hardViolations: [],
        softWarnings: check.softWarnings,
        shortReason: shortReason,
        rationale: rationale
      });
    }

    eligible.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return b.minGapMinutes - a.minGapMinutes;
    });

    ineligible.sort(function (a, b) {
      return b.score - a.score;
    });

    notAssigned.sort(function (a, b) {
      return b.score - a.score;
    });

    return {
      day: day,
      slot: slot,
      eligible: eligible,
      ineligible: ineligible,
      notAssigned: notAssigned
    };
  }

  return {
    validateManualAssignment: validateManualAssignment,
    validateSwap: validateSwap,
    getCandidateRecommendations: getCandidateRecommendations
  };
});
