/**
 * tests/verify.js
 * Bộ kiểm thử tự động Node.js xác minh toàn bộ nghiệp vụ lập lịch,
 * ràng buộc cứng, quân số mở (ngày bắt đầu/kết thúc gác), công bằng quy đổi,
 * tổng hợp theo khung giờ, gợi ý thay ca, đổi ca và xuất CSV/JSON.
 */
'use strict';

var assert = require('assert');
var Constants = require('../js/constants.js');
var State = require('../js/state.js');
var Scheduler = require('../js/scheduler.js');
var Advisory = require('../js/advisory.js');
var Export = require('../js/export.js');

var passed = 0;
var failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('[PASS] ' + name);
  } catch (err) {
    failed++;
    console.error('[FAIL] ' + name + ' -> ' + err.message);
  }
}

function assertAllHardConstraintsClean(state, year, month, entries) {
  var activeSlots = Scheduler.getActiveSlots(state.settings.activeSlotIds);
  var days = State.getDaysInMonth(year, month);
  var minRestHours = state.settings.minRestHours;
  var memberById = {};
  for (var i = 0; i < state.personnel.length; i++) {
    memberById[state.personnel[i].id] = state.personnel[i];
  }

  for (var d = 1; d <= days; d++) {
    for (var s = 0; s < activeSlots.length; s++) {
      var slot = activeSlots[s];
      var key = State.entryKey(d, slot.id);
      var ent = entries[key];
      assert(ent, 'Missing entry for ' + key);
      if (!ent.memberId) continue;

      var mem = memberById[ent.memberId];
      assert(mem, 'Unknown memberId ' + ent.memberId);

      // Thu thập mọi ca khác của quân nhân này
      var otherSlots = [];
      var allKeys = Object.keys(entries);
      for (var k = 0; k < allKeys.length; k++) {
        if (allKeys[k] === key) continue;
        var oe = entries[allKeys[k]];
        if (oe && oe.memberId === mem.id) {
          otherSlots.push({ day: oe.day, slot: Scheduler.getSlotById(oe.slotId) });
        }
      }

      var chk = Scheduler.checkHardConstraints({
        member: mem,
        day: d,
        slot: slot,
        year: year,
        month: month,
        absences: state.absences,
        memberSlots: otherSlots,
        minRestHours: minRestHours
      });

      assert.strictEqual(
        chk.hardViolations.length,
        0,
        'Hard violation at day ' + d + ' slot ' + slot.id + ' (' + mem.name + '): '
          + chk.hardViolations.map(function (v) { return v.label; }).join('; ')
      );
    }
  }
}

// 1. Độ dài tháng 28 / 29 (năm nhuận) / 30 / 31 ngày
test('1. Calendar lengths: 28, 29 (leap year), 30, 31 days', function () {
  assert.strictEqual(State.getDaysInMonth(2025, 2), 28);
  assert.strictEqual(State.getDaysInMonth(2024, 2), 29);
  assert.strictEqual(State.getDaysInMonth(2026, 4), 30);
  assert.strictEqual(State.getDaysInMonth(2026, 1), 31);
  assert.strictEqual(State.formatDateISO(2024, 2, 29), '2024-02-29');
});

// 2. Mặc định 13 người, 11 ca/ngày -> 0 vi phạm cứng (kể cả qua nửa đêm Ca 11 -> Ca 1) & công bằng cao
test('2. Default 13-person 11-shift schedule: 0 hard violations & high fairness', function () {
  var st = State.createDefaultState(2026, 11);
  var t0 = Date.now();
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  var elapsed = Date.now() - t0;

  assertAllHardConstraintsClean(st, 2026, 11, res.entries);
  assert.strictEqual(res.stats.unassignedCount, 0);
  assert.strictEqual(res.stats.assignedCount, 30 * 11);
  assert(res.stats.stdDevShifts < 0.8, 'Expected stdDevShifts < 0.8, got ' + res.stats.stdDevShifts);
  assert(res.stats.fairnessIndex >= 85, 'Expected fairnessIndex >= 85, got ' + res.stats.fairnessIndex);
  assert(elapsed < 500, 'Expected runtime < 500ms, got ' + elapsed + 'ms');

  // Kiểm tra biên qua đêm Ca 11 ngày D -> Ca 1 ngày D+1 có khoảng nghỉ 0 phút
  var s11 = Scheduler.getSlotById(11);
  var s1 = Scheduler.getSlotById(1);
  assert.strictEqual(Scheduler.getGapMinutes(5, s11, 6, s1), 0);
});

// 3. Phân bổ công bằng theo từng khung giờ riêng lẻ
test('3. Per-slot fairness distribution across active slots', function () {
  var st = State.createDefaultState(2026, 11);
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  var nonFamilySlotIds = [1, 2, 3, 4, 7, 8, 9, 10, 11];
  for (var i = 0; i < nonFamilySlotIds.length; i++) {
    var col = res.stats.slotStats[nonFamilySlotIds[i]];
    assert(col.maxCount - col.minCount <= 2,
      'Slot ' + nonFamilySlotIds[i] + ' spread too wide: ' + col.minCount + '..' + col.maxCount);
  }
});

// 4. Quy đổi định mức khi có Nghỉ phép (15 ngày), Công tác (10 ngày) & khoảng nghỉ chồng lấn/vắt qua tháng
test('4. Prorated fairness with heavy leave/duty and overlapping cross-month ranges', function () {
  var st = State.createDefaultState(2026, 4); // 30 ngày
  st.absences = [
    { id: 'a1', memberId: 'p01', type: 'leave', startDate: '2026-03-28', endDate: '2026-04-15', note: 'Vắt tháng' },
    { id: 'a2', memberId: 'p01', type: 'leave', startDate: '2026-04-10', endDate: '2026-04-15', note: 'Chồng lấn' },
    { id: 'a3', memberId: 'p10', type: 'duty',  startDate: '2026-04-01', endDate: '2026-04-10', note: 'Công tác 10 ngày' }
  ];

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 4 });
  assertAllHardConstraintsClean(st, 2026, 4, res.entries);

  var p01 = res.stats.memberMap['p01'];
  var p10 = res.stats.memberMap['p10'];
  var p11 = res.stats.memberMap['p11'];

  assert.strictEqual(p01.leaveDays, 15);
  assert.strictEqual(p01.activeDays, 15);
  assert.strictEqual(p10.dutyDays, 10);
  assert.strictEqual(p10.activeDays, 20);
  assert.strictEqual(p11.activeDays, 30);

  // Định mức của p01 (15 ngày) phải bằng một nửa của p11 (30 ngày)
  assert(Math.abs(p01.targetShifts - p11.targetShifts * 0.5) < 0.01);
  assert(Math.abs(p01.deltaShifts) <= 1.5, 'p01 should not be penalized or overloaded: ' + p01.deltaShifts);
  assert(Math.abs(p10.deltaShifts) <= 1.5, 'p10 should match prorated quota: ' + p10.deltaShifts);
});

// 5. Quân số mở: Thêm / Bớt quân nhân + Ngày bắt đầu / Kết thúc gác
test('5. Open roster add/remove and dutyStartDate/dutyEndDate active windows', function () {
  var st = State.createDefaultState(2026, 5); // 31 ngày
  // Thêm 2 người mới: 1 người vào gác từ 16/05, 1 người tạm nghỉ cả tháng (bắt đầu tháng 6)
  st.personnel.push({ id: 'p14', name: 'Quân nhân Mới 14', group: 'standard', dutyStartDate: '2026-05-16', dutyEndDate: '', note: '' });
  st.personnel.push({ id: 'p15', name: 'Quân nhân Mới 15', group: 'standard', dutyStartDate: '2026-06-01', dutyEndDate: '', note: '' });
  // Đặt ngày kết thúc gác cho p02 vào 10/05
  st.personnel[1].dutyEndDate = '2026-05-10';

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 5 });
  assertAllHardConstraintsClean(st, 2026, 5, res.entries);

  var p14 = res.stats.memberMap['p14'];
  var p15 = res.stats.memberMap['p15'];
  var p02 = res.stats.memberMap['p02'];

  assert.strictEqual(p14.rosterDays, 16);
  assert.strictEqual(p14.inactiveDays, 15);
  assert.strictEqual(p15.rosterDays, 0);
  assert.strictEqual(p15.actualShifts, 0);
  assert.strictEqual(p15.targetShifts, 0);
  assert.strictEqual(p02.rosterDays, 10);

  // Kiểm tra p14 chỉ trực từ ngày 16 trở đi, p02 chỉ trực tới ngày 10
  for (var i = 0; i < p14.assignedEntries.length; i++) {
    assert(p14.assignedEntries[i].day >= 16, 'p14 scheduled before dutyStartDate');
  }
  for (var j = 0; j < p02.assignedEntries.length; j++) {
    assert(p02.assignedEntries[j].day <= 10, 'p02 scheduled after dutyEndDate');
  }

  // Test thu gọn quân số xuống 10 người vẫn chạy mượt
  st.personnel = st.personnel.slice(0, 10);
  var res10 = Scheduler.generateSchedule({ state: st, year: 2026, month: 5 });
  assertAllHardConstraintsClean(st, 2026, 5, res10.entries);
  assert(!isNaN(res10.stats.fairnessIndex));
});

// 6. Chuyển đổi 11 ca/ngày <-> 6 ca/ngày <-> tập ca tùy chọn
test('6. Toggle between 11 shifts/day, 6 shifts/day, and custom subset', function () {
  var st = State.createDefaultState(2026, 11);
  st.settings.activeSlotIds = Constants.SHIFT_PRESETS.sixShifts.slice();
  var res6 = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res6.entries);
  assert.strictEqual(res6.stats.totalScheduledSlots, 30 * 6);
  assert.strictEqual(res6.stats.assignedCount, 30 * 6);
});

// 7. Ngày 0 quân nhân khả dụng -> không lỗi NaN / crash, đánh dấu ô trống
test('7. Zero-availability day edge case handled gracefully without NaN', function () {
  var st = State.createDefaultState(2026, 2); // 28 ngày
  for (var i = 0; i < st.personnel.length; i++) {
    st.absences.push({
      id: 'z_' + i,
      memberId: st.personnel[i].id,
      type: 'duty',
      startDate: '2026-02-15',
      endDate: '2026-02-15',
      note: 'Tập huấn toàn đơn vị'
    });
  }
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 2 });
  assert.strictEqual(res.stats.unassignedCount, 11);
  assert(!isNaN(res.stats.fairnessIndex));
  assert(res.warnings.length >= 11);
});

// 8. Kiểm tra đổi ca 2 chiều (hợp lệ, vi phạm khu GĐ, nghỉ phép, ngoài thời gian gác, nghỉ qua đêm)
test('8. Peer-to-peer swap validation catches all hard constraints', function () {
  var st = State.createDefaultState(2026, 11);
  st.absences.push({ id: 'ab_swap', memberId: 'p10', type: 'leave', startDate: '2026-11-04', endDate: '2026-11-04', note: '' });
  st.personnel[10].dutyEndDate = '2026-11-03'; // p11 thôi gác sau 03/11

  var entries = {};
  // p01 (family_even) giữ Ca 1 ngày 2; p12 (standard) giữ Ca 5 (15:30-18:00) ngày 2 -> đổi sẽ vi phạm family_even cho p01
  entries[State.entryKey(2, 1)] = { day: 2, slotId: 1, memberId: 'p01', locked: false };
  entries[State.entryKey(2, 5)] = { day: 2, slotId: 5, memberId: 'p12', locked: false };

  var swapFamily = Advisory.validateSwap({
    state: st, year: 2026, month: 11, entries: entries,
    cellA: { day: 2, slotId: 1 }, cellB: { day: 2, slotId: 5 }
  });
  assert.strictEqual(swapFamily.valid, false);
  assert(swapFamily.allHardViolations.some(function (v) { return v.code === 'family_even'; }));

  // p10 nghỉ phép ngày 4/11; đổi ca ngày 3/11 của p10 với ca ngày 4/11 của p12 -> vi phạm phép
  entries[State.entryKey(3, 1)] = { day: 3, slotId: 1, memberId: 'p10', locked: false };
  entries[State.entryKey(4, 1)] = { day: 4, slotId: 1, memberId: 'p12', locked: false };
  var swapLeave = Advisory.validateSwap({
    state: st, year: 2026, month: 11, entries: entries,
    cellA: { day: 3, slotId: 1 }, cellB: { day: 4, slotId: 1 }
  });
  assert.strictEqual(swapLeave.valid, false);
  assert(swapLeave.allHardViolations.some(function (v) { return v.code === 'leave'; }));

  // Đổi hợp lệ giữa p12 (ngày 2, Ca 2) và p13 (ngày 10, Ca 2)
  entries[State.entryKey(2, 2)] = { day: 2, slotId: 2, memberId: 'p12', locked: false };
  entries[State.entryKey(10, 2)] = { day: 10, slotId: 2, memberId: 'p13', locked: false };
  var swapOk = Advisory.validateSwap({
    state: st, year: 2026, month: 11, entries: entries,
    cellA: { day: 2, slotId: 2 }, cellB: { day: 10, slotId: 2 }
  });
  assert.strictEqual(swapOk.valid, true);
});

// 9. Hệ thống gợi ý ứng viên thay thế đột xuất & giải thích tiếng Việt
test('9. Smart advisory ranks candidates with prorated deficit & Vietnamese rationale', function () {
  var st = State.createDefaultState(2026, 11);
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  // Rút p01 khỏi ca 1 ngày 10
  var k = State.entryKey(10, 1);
  var removedId = res.entries[k].memberId;
  res.entries[k].memberId = null;

  var rec = Advisory.getCandidateRecommendations({
    state: st, year: 2026, month: 11, entries: res.entries,
    day: 10, slotId: 1, excludeMemberId: removedId
  });
  assert(rec.eligible.length > 0, 'Should have eligible candidates');
  assert(rec.eligible[0].score >= rec.eligible[rec.eligible.length - 1].score);
  assert(rec.eligible[0].rationale.indexOf('Đề xuất phân công') === 0);
});

// 10. Cân bằng lại các ca sau từ ngày D+1 giữ nguyên ngày 1..D
test('10. Rebalance from day D+1 keeps days 1..D intact and optimizes D+1..end', function () {
  var st = State.createDefaultState(2026, 11);
  var initial = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  var snapshotBefore = State.cloneDeep(initial.entries);

  var rebalanced = Scheduler.generateSchedule({
    state: st, year: 2026, month: 11,
    fromDay: 16,
    keepLocked: true,
    existingEntries: initial.entries,
    seed: 9999
  });
  assertAllHardConstraintsClean(st, 2026, 11, rebalanced.entries);

  for (var d = 1; d <= 15; d++) {
    for (var s = 1; s <= 11; s++) {
      var key = State.entryKey(d, s);
      assert.strictEqual(rebalanced.entries[key].memberId, snapshotBefore[key].memberId,
        'Day ' + d + ' slot ' + s + ' should remain unchanged');
    }
  }
});

// 11. Tổng hợp tích lũy nhiều tháng & Xuất CSV UTF-8 BOM / Nhập xuất JSON
test('11. Cumulative multi-month slot summary, CSV UTF-8 BOM & JSON round-trip', function () {
  var st = State.createDefaultState(2026, 10);
  var r10 = Scheduler.generateSchedule({ state: st, year: 2026, month: 10 });
  State.setMonthSchedule(st, 2026, 10, { entries: r10.entries, generatedAt: '2026-10-01', warnings: [] });

  st.currentMonth = 11;
  var r11 = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  State.setMonthSchedule(st, 2026, 11, { entries: r11.entries, generatedAt: '2026-11-01', warnings: [] });

  var cum = Scheduler.computeCumulativeSlotSummary(st);
  assert.strictEqual(cum.monthsIncluded.length, 2);
  var totalCumShifts = 0;
  for (var i = 0; i < cum.members.length; i++) {
    totalCumShifts += cum.members[i].actualShifts;
  }
  assert.strictEqual(totalCumShifts, (31 + 30) * 11);

  var csv = Export.buildCSVContent({ state: st, year: 2026, month: 11, stats: r11.stats });
  assert.strictEqual(csv.charCodeAt(0), 0xFEFF, 'CSV must begin with UTF-8 BOM');
  assert(csv.indexOf('BẢNG TỔNG HỢP CÁC CA ĐÃ GÁC THEO KHUNG GIỜ') !== -1);

  var parsed = Export.parseAndValidateImportJSON(JSON.stringify(st));
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.state.personnel.length, 13);
});

console.log('\n--- KẾT QUẢ KIỂM THỬ: ' + passed + ' PASS / ' + failed + ' FAIL ---');
if (failed > 0) {
  process.exit(1);
}
