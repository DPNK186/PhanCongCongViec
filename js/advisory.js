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

  function getMemberShiftsExcluding(state, entries, memberId, excludeKeys, year, month) {
    var excluded = {};
    if (Array.isArray(excludeKeys)) {
      for (var i = 0; i < excludeKeys.length; i++) excluded[excludeKeys[i]] = true;
    }
    var list = [];
    if (year && month && state && state.schedules) {
      var prevInfo = Scheduler.getPrevMonth ? Scheduler.getPrevMonth(year, month) : (month <= 1 ? { year: year - 1, month: 12 } : { year: year, month: month - 1 });
      var prevSch = state.schedules[State.getMonthKey(prevInfo.year, prevInfo.month)];
      if (prevSch && prevSch.entries) {
        var prevLastDay = State.getDaysInMonth(prevInfo.year, prevInfo.month);
        var prevKeys = Object.keys(prevSch.entries);
        for (var pk = 0; pk < prevKeys.length; pk++) {
          var pEnt = prevSch.entries[prevKeys[pk]];
          if (pEnt && pEnt.memberId === memberId && pEnt.day === prevLastDay) {
            var pSlot = Scheduler.getSlotById(pEnt.slotId, state);
            if (pSlot) list.push({ day: 0, slot: pSlot });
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
      case 'rank_slot_restricted': return 'SQ chỉ Ca 7–11';
      case 'slot_not_allowed': return 'Không gác Ca ' + (slot ? slot.id : '');
      case 'overlap': return 'Trùng giờ';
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

  function getCandidateRecommendations(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var entries = params.entries || State.getMonthSchedule(state, year, month).entries || {};
    var day = params.day;
    var slotId = params.slotId;
    var excludeMemberId = params.excludeMemberId || null;

    var slot = Scheduler.getSlotById(slotId, state);
    var stats = Scheduler.computeFairnessStats({
      state: state,
      year: year,
      month: month,
      entriesOverride: entries
    });
    var minRestHours = state.settings && typeof state.settings.minRestHours === 'number'
      ? state.settings.minRestHours
      : 4;
    var targetKey = State.entryKey(day, slotId);

    var eligible = [];
    var ineligible = [];
    var slotAvg = stats.slotStats[slotId] ? stats.slotStats[slotId].avgCount : 0;

    for (var i = 0; i < state.personnel.length; i++) {
      var member = state.personnel[i];
      var mStat = stats.memberMap[member.id];
      var memberSlots = getMemberShiftsExcluding(state, entries, member.id, [targetKey], year, month);
      var check = Scheduler.checkHardConstraints({
        member: member,
        day: day,
        slot: slot,
        year: year,
        month: month,
        absences: state.absences || [],
        memberSlots: memberSlots,
        minRestHours: minRestHours
      });

      var isExcludedCurrent = excludeMemberId && member.id === excludeMemberId;
      if (isExcludedCurrent) {
        ineligible.push({
          member: member,
          stats: mStat,
          score: -999,
          hardViolations: [{ code: 'current_holder', label: 'Đang giữ ca này / vừa báo bận đột xuất' }],
          softWarnings: check.softWarnings,
          minGapMinutes: check.minGapMinutes,
          shortReason: 'Đang giữ ca này',
          rationale: 'Đang giữ ca hoặc vừa được rút khỏi ca này.'
        });
        continue;
      }

      if (check.hardViolations.length > 0) {
        var shortViol = getShortViolationLabel(check.hardViolations[0], slot, minRestHours)
          + (check.hardViolations.length > 1 ? ' (+' + (check.hardViolations.length - 1) + ')' : '');
        ineligible.push({
          member: member,
          stats: mStat,
          score: -500,
          hardViolations: check.hardViolations,
          softWarnings: check.softWarnings,
          minGapMinutes: check.minGapMinutes,
          shortReason: shortViol,
          rationale: 'Không đủ điều kiện: ' + check.hardViolations.map(function (v) { return v.label; }).join('; ') + '.'
        });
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
        ineligible.push({
          member: member,
          stats: mStat,
          score: -100,
          isSoftDemoted: true,
          hardViolations: [],
          softWarnings: check.softWarnings,
          minGapMinutes: check.minGapMinutes,
          shortReason: 'Trùng Ca ' + slot.id,
          rationale: 'Không đề xuất: ' + sameSlotWarn.label + '. Đã chuyển xuống danh sách bên dưới để tránh trùng khung giờ liên tiếp (vẫn có thể chọn nếu cần).'
        });
        continue;
      }

      var shiftDeficit = mStat.targetShifts - mStat.actualShifts;
      var hoursDeficit = mStat.targetHours - mStat.actualHours;
      var slotDeficit = (mStat.targetBySlot[slotId] || 0) - mStat.bySlot[slotId].count;

      var catDeficit = 0;
      if (slot.category === 'night') catDeficit = mStat.targetNight - mStat.actualNight;
      else if (slot.category === 'evening') catDeficit = mStat.targetEvening - mStat.actualEvening;
      else catDeficit = mStat.targetDay - mStat.actualDay;

      var restHours = check.minGapMinutes === Infinity ? 48 : (check.minGapMinutes / 60);
      var restBonus = Math.min(24, restHours) * 1.2;

      var softPenalty = 0;
      for (var sw = 0; sw < check.softWarnings.length; sw++) {
        var code = check.softWarnings[sw].code;
        if (code === 'same_day_multiple') softPenalty += 22;
        else if (code === 'consecutive_night') softPenalty += 15;
        else if (code === 'short_recovery') softPenalty += 8;
      }

      var rawScore = 50
        + shiftDeficit * 32
        + hoursDeficit * 8
        + slotDeficit * 22
        + catDeficit * 16
        + restBonus
        - softPenalty;
      var priorityScore = Math.round(rawScore * 10) / 10;

      var reasons = [];
      if (shiftDeficit > 0.25) {
        reasons.push('đang thấp hơn định mức chuẩn ' + shiftDeficit.toFixed(1) + ' ca (đã trừ phép/công tác & thời gian nghỉ)');
      } else if (shiftDeficit >= -0.25) {
        reasons.push('đang bám sát định mức chuẩn (' + mStat.actualShifts + '/' + mStat.targetShifts.toFixed(1) + ' ca)');
      } else {
        reasons.push('đang cao hơn định mức ' + Math.abs(shiftDeficit).toFixed(1) + ' ca nhưng khả dụng hợp lệ');
      }

      var mySlotCount = mStat.bySlot[slotId].count;
      if (mySlotCount < slotAvg - 0.1) {
        reasons.push('ít ca khung ' + slot.label + ' hơn mặt bằng (' + mySlotCount + ' so với TB ' + slotAvg.toFixed(1) + ')');
      }
      if (slot.category === 'night' && (mStat.targetNight - mStat.actualNight) > 0.2) {
        reasons.push('tải ca đêm đang thấp (' + mStat.actualNight + '/' + mStat.targetNight.toFixed(1) + ')');
      }
      if (check.minGapMinutes === Infinity) {
        reasons.push('đang có quỹ thời gian nghỉ hoàn toàn trống');
      } else {
        reasons.push('khoảng nghỉ với ca gần nhất đạt ' + restHours.toFixed(1) + 'h');
      }
      if (slot.isFamilyRestWindow && member.group !== 'standard') {
        reasons.push('không vướng quy định khu gia đình ngày ' + (day % 2 === 0 ? 'chẵn' : 'lẻ'));
      }

      var rationale = 'Đề xuất phân công ' + member.name + ' vào ca ' + slot.label
        + ' ngày ' + State.pad2(day) + '/' + State.pad2(month) + ': '
        + reasons.join(', ') + '.';
      if (check.softWarnings.length > 0) {
        rationale += ' Lưu ý: ' + check.softWarnings.map(function (w) { return w.label.toLowerCase(); }).join(', ') + '.';
      }

      var shortReason = (shiftDeficit > 0.25
        ? 'Thiếu ' + shiftDeficit.toFixed(1) + ' ca'
        : (shiftDeficit >= -0.25 ? 'Đạt ĐM' : 'Dư ' + Math.abs(shiftDeficit).toFixed(1) + ' ca'))
        + (check.softWarnings.length > 0 ? ' · ' + check.softWarnings.length + ' lưu ý' : '');

      eligible.push({
        member: member,
        stats: mStat,
        score: priorityScore,
        shiftDeficit: shiftDeficit,
        slotDeficit: slotDeficit,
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

    return {
      day: day,
      slot: slot,
      eligible: eligible,
      ineligible: ineligible
    };
  }

  return {
    validateManualAssignment: validateManualAssignment,
    validateSwap: validateSwap,
    getCandidateRecommendations: getCandidateRecommendations
  };
});
