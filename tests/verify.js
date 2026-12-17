/**
 * tests/verify.js
 * Bộ kiểm thử tự động Node.js xác minh toàn bộ nghiệp vụ lập lịch,
 * ràng buộc cứng, quân số mở, công bằng quy đổi, tổng hợp theo khung giờ,
 * chỉnh sửa giờ các ca trực, gợi ý thay ca, đổi ca và xuất/nhập CSV/JSON.
 */
'use strict';

var assert = require('assert');
var Constants = require('../js/constants.js');
var State = require('../js/state.js');
var Personnel = require('../js/personnel.js');
var Scheduler = require('../js/scheduler.js');
var Advisory = require('../js/advisory.js');
var Tasks = require('../js/tasks.js');
var Export = require('../js/export.js');
var Crypto = require('../js/crypto.js');
var TokenStore = require('../js/tokenStore.js');
var Sync = require('../js/sync.js');

var passed = 0;
var failed = 0;
var asyncQueue = [];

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

function testAsync(name, fn) {
  asyncQueue.push({ name: name, fn: fn });
}

function assertAllHardConstraintsClean(state, year, month, entries) {
  var activeSlots = Scheduler.getActiveSlots(state.settings.activeSlotIds, state);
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

      var otherSlots = [];
      var allKeys = Object.keys(entries);
      for (var k = 0; k < allKeys.length; k++) {
        if (allKeys[k] === key) continue;
        var oe = entries[allKeys[k]];
        if (oe && oe.memberId === mem.id) {
          otherSlots.push({ day: oe.day, slot: Scheduler.getSlotById(oe.slotId, state) });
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

  var s11 = Scheduler.getSlotById(11, st);
  var s1 = Scheduler.getSlotById(1, st);
  assert.strictEqual(Scheduler.getGapMinutes(5, s11, 6, s1), 0);
});

// 3. Phân bổ công bằng theo từng khung giờ riêng lẻ (chỉ đánh giá trên người đảm nhiệm ca đó)
test('3. Per-slot fairness distribution across active slots', function () {
  var st = State.createDefaultState(2026, 11);
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  var allSlotIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (var f = 0; f < allSlotIds.length; f++) {
    var sid = allSlotIds[f];
    for (var m = 0; m < res.stats.members.length; m++) {
      var mem = res.stats.members[m];
      if (!mem.eligibleDaysBySlot || !(mem.eligibleDaysBySlot[sid] > 0)) continue;
      var diff = Math.abs(mem.bySlot[sid].count - mem.targetBySlot[sid]);
      assert(diff <= 2.3, 'Slot ' + sid + ' for ' + mem.name + ' deviates too far from target: actual=' + mem.bySlot[sid].count + ', target=' + mem.targetBySlot[sid].toFixed(2));
    }
  }
});

// 4. Quy đổi định mức khi có Nghỉ phép (15 ngày), Công tác (10 ngày) & khoảng nghỉ chồng lấn/vắt qua tháng
test('4. Prorated fairness with heavy leave/duty and overlapping cross-month ranges', function () {
  var st = State.createDefaultState(2026, 4);
  st.absences = [
    { id: 'a1', memberId: 'p01', type: 'leave', startDate: '2026-03-28', endDate: '2026-04-15', note: 'Vắt tháng' },
    { id: 'a2', memberId: 'p01', type: 'leave', startDate: '2026-04-10', endDate: '2026-04-15', note: 'Chồng lấn' },
    { id: 'a3', memberId: 'p10', type: 'duty',  startDate: '2026-04-01', endDate: '2026-04-10', note: 'Công tác 10 ngày' }
  ];

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 4 });
  assertAllHardConstraintsClean(st, 2026, 4, res.entries);

  var p01 = res.stats.memberMap['p01'];
  var p02 = res.stats.memberMap['p02'];
  var p10 = res.stats.memberMap['p10'];
  var p11 = res.stats.memberMap['p11'];

  assert.strictEqual(p01.leaveDays, 15);
  assert.strictEqual(p01.activeDays, 15);
  assert.strictEqual(p10.dutyDays, 10);
  assert.strictEqual(p10.activeDays, 20);
  assert.strictEqual(p11.activeDays, 30);

  // So sánh định mức quy đổi trong cùng nhóm GĐ (p01 vs p02 cùng family_even; p10 vs p11 cùng standard)
  assert(Math.abs(p10.targetShifts - p11.targetShifts * (20 / 30)) < 0.01);
  assert(p01.targetShifts < p02.targetShifts * 0.6 && p01.targetShifts > p02.targetShifts * 0.4);
  assert(Math.abs(p01.deltaShifts) <= 1.5, 'p01 should not be penalized or overloaded: ' + p01.deltaShifts);
  assert(Math.abs(p10.deltaShifts) <= 1.5, 'p10 should match prorated quota: ' + p10.deltaShifts);
});

// 5. Quân số mở: Thêm / Bớt quân nhân + Ngày bắt đầu / Kết thúc gác
test('5. Open roster add/remove and dutyStartDate/dutyEndDate active windows', function () {
  var st = State.createDefaultState(2026, 5);
  st.personnel.push({ id: 'p14', name: 'Quân nhân Mới 14', group: 'standard', dutyStartDate: '2026-05-16', dutyEndDate: '', note: '' });
  st.personnel.push({ id: 'p15', name: 'Quân nhân Mới 15', group: 'standard', dutyStartDate: '2026-06-01', dutyEndDate: '', note: '' });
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

  for (var i = 0; i < p14.assignedEntries.length; i++) {
    assert(p14.assignedEntries[i].day >= 16, 'p14 scheduled before dutyStartDate');
  }
  for (var j = 0; j < p02.assignedEntries.length; j++) {
    assert(p02.assignedEntries[j].day <= 10, 'p02 scheduled after dutyEndDate');
  }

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
  var st = State.createDefaultState(2026, 2);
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

// 8. Kiểm tra đổi ca 2 chiều
test('8. Peer-to-peer swap validation catches all hard constraints', function () {
  var st = State.createDefaultState(2026, 11);
  st.absences.push({ id: 'ab_swap', memberId: 'p10', type: 'leave', startDate: '2026-11-04', endDate: '2026-11-04', note: '' });
  st.personnel[10].dutyEndDate = '2026-11-03';

  var entries = {};
  entries[State.entryKey(2, 1)] = { day: 2, slotId: 1, memberId: 'p01', locked: false };
  entries[State.entryKey(2, 5)] = { day: 2, slotId: 5, memberId: 'p12', locked: false };

  var swapFamily = Advisory.validateSwap({
    state: st, year: 2026, month: 11, entries: entries,
    cellA: { day: 2, slotId: 1 }, cellB: { day: 2, slotId: 5 }
  });
  assert.strictEqual(swapFamily.valid, false);
  assert(swapFamily.allHardViolations.some(function (v) { return v.code === 'family_even'; }));

  entries[State.entryKey(3, 1)] = { day: 3, slotId: 1, memberId: 'p10', locked: false };
  entries[State.entryKey(4, 1)] = { day: 4, slotId: 1, memberId: 'p12', locked: false };
  var swapLeave = Advisory.validateSwap({
    state: st, year: 2026, month: 11, entries: entries,
    cellA: { day: 3, slotId: 1 }, cellB: { day: 4, slotId: 1 }
  });
  assert.strictEqual(swapLeave.valid, false);
  assert(swapLeave.allHardViolations.some(function (v) { return v.code === 'leave'; }));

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

// 12. Tùy chỉnh thời gian các ca trực (bao gồm ca qua nửa đêm) & đồng bộ Scheduler
test('12. Editable custom shift times including cross-midnight recalculation', function () {
  var st = State.createDefaultState(2026, 11);
  // Đổi Ca 8 thành 23:00 - 01:30 (2.5h) và kiểm tra từ chối thời lượng lỗi (>12h)
  var badRes = State.updateCustomSlot(st.settings, 8, { startTime: '06:00', endTime: '20:00' });
  assert.strictEqual(badRes.ok, false);

  var okRes = State.updateCustomSlot(st.settings, 8, { startTime: '23:00', endTime: '01:30' });
  assert.strictEqual(okRes.ok, true);
  st.settings.customSlots = okRes.customSlots;

  var slot8 = Scheduler.getSlotById(8, st);
  assert.strictEqual(slot8.label, '23:00 - 01:30');
  assert.strictEqual(slot8.hours, 2.5);
  assert.strictEqual(slot8.startMin, 1380);
  assert.strictEqual(slot8.endMin, 1530);

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res.entries);
  // Tổng giờ ngày tăng thêm +1.0h (1.5h -> 2.5h) => 30 * 25.0 = 750h
  assert.strictEqual(Math.round(res.stats.totalScheduledHours), 750);
});

// 13. Tương thích ngược dữ liệu cũ v1.0.0 chưa có customSlots
test('13. Backward compatibility sanitizing legacy v1.0.0 state missing customSlots', function () {
  var legacy = State.createDefaultState(2026, 11);
  delete legacy.settings.customSlots;
  var clean = State.sanitizeState(legacy);
  assert(Array.isArray(clean.settings.customSlots));
  assert.strictEqual(clean.settings.customSlots.length, 11);
  assert.strictEqual(clean.settings.customSlots[0].label, '06:00 - 09:00');
});

// 14. Xuất CSV độc lập theo từng menu đều có UTF-8 BOM & đúng cấu trúc
test('14. Independent per-menu CSV builders include UTF-8 BOM and expected sections', function () {
  var st = State.createDefaultState(2026, 11);
  st.absences.push({ id: 'a_csv', memberId: 'p01', type: 'leave', startDate: '2026-11-02', endDate: '2026-11-03', note: 'Việc riêng' });
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  State.setMonthSchedule(st, 2026, 11, { entries: res.entries, generatedAt: '2026-11-01', warnings: [] });

  var csvSch = Export.buildScheduleCSV({ state: st, year: 2026, month: 11, stats: res.stats });
  var csvSlotM = Export.buildSlotComparisonCSV({ state: st, year: 2026, month: 11, stats: res.stats, scope: 'month' });
  var csvSlotC = Export.buildSlotComparisonCSV({ state: st, year: 2026, month: 11, stats: res.stats, scope: 'cumulative' });
  var csvFair = Export.buildFairnessCSV({ state: st, year: 2026, month: 11, stats: res.stats });
  var csvPers = Export.buildPersonnelCSV(st);
  var csvAbs = Export.buildAbsencesCSV(st);

  var all = [csvSch, csvSlotM, csvSlotC, csvFair, csvPers, csvAbs];
  for (var i = 0; i < all.length; i++) {
    assert.strictEqual(all[i].charCodeAt(0), 0xFEFF);
  }
  assert(csvSch.indexOf('LỊCH GÁC THÁNG 11/2026') !== -1);
  assert(csvSlotC.indexOf('Tích lũy') !== -1);
  assert(csvFair.indexOf('BẢNG ĐỊNH MỨC QUY ĐỔI') !== -1);
  assert(csvPers.indexOf('id;Họ và tên;Đối tượng;Nhóm;Ca đảm nhiệm;Trạng thái;Bắt đầu gác;Kết thúc gác;Ghi chú') !== -1);
  assert(csvAbs.indexOf('Việc riêng') !== -1);
});

// 15. Nhập CSV quân nhân mass edit (hỗ trợ cả dấu ',' lẫn ';', alias tiếng Việt, ngày DD/MM/YYYY, dấu phẩy trong ngoặc kép)
test('15. Personnel CSV mass-edit import updates existing IDs and adds new profiles safely', function () {
  var st = State.createDefaultState(2026, 11);
  var csvInput = '\uFEFFid,name,group,dutyStartDate,dutyEndDate,note\r\n'
    + 'p01,"Nguyễn Văn An (Sửa)",family_even,01/11/2026,20/11/2026,"Ghi chú, có dấu phẩy"\r\n'
    + ',Trần Mới Bổ Sung,GĐ Chẵn,15/11/2026,,Tân binh\r\n';

  var parsed = Export.parsePersonnelCSV(csvInput, st.personnel);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.updatedCount, 1);
  assert.strictEqual(parsed.addedCount, 1);
  assert.strictEqual(parsed.personnel.length, 14);
  assert.strictEqual(parsed.personnel[0].name, 'Nguyễn Văn An (Sửa)');
  assert.strictEqual(parsed.personnel[0].dutyStartDate, '2026-11-01');
  assert.strictEqual(parsed.personnel[0].dutyEndDate, '2026-11-20');
  assert.strictEqual(parsed.personnel[0].note, 'Ghi chú, có dấu phẩy');
  assert.strictEqual(parsed.personnel[13].group, 'family_even');
  assert.strictEqual(parsed.personnel[13].dutyStartDate, '2026-11-15');

  // Kiểm tra thêm nhập lại từ file CSV phân cách bằng ';' (mặc định Excel VN), có giá trị chứa ';' được bọc ngoặc kép
  var exportedSemi = Export.buildPersonnelCSV(st).replace('Nguyễn Văn An', '"Nguyễn Văn An (Excel ;)"');
  var parsedSemi = Export.parsePersonnelCSV(exportedSemi, st.personnel);
  assert.strictEqual(parsedSemi.ok, true);
  assert.strictEqual(parsedSemi.personnel[0].name, 'Nguyễn Văn An (Excel ;)');
});

// 16. Cân bằng cuối tuần (T7/CN) liên tháng dựa trên dữ liệu tháng liền trước
test('16. Cross-month weekend fairness compensates overloaded members from previous month', function () {
  var st = State.createDefaultState(2026, 11);
  // Tạo lịch tháng 10/2026 giả lập bị lệch nặng cuối tuần: p10 trực rất nhiều ca T7/CN, p11 trực 0 ca T7/CN
  var octEntries = {};
  var octDays = State.getDaysInMonth(2026, 10);
  var slots = Scheduler.getActiveSlots(st.settings.activeSlotIds, st);
  var nonP10P11 = st.personnel.filter(function (m) { return m.id !== 'p10' && m.id !== 'p11'; });
  var cursor = 0;

  for (var d = 1; d <= octDays; d++) {
    var isWk = Scheduler.isWeekendDay(2026, 10, d);
    for (var s = 0; s < slots.length; s++) {
      var sl = slots[s];
      var chosenId = nonP10P11[cursor % nonP10P11.length].id;
      cursor++;
      if (isWk && s === 0) {
        chosenId = 'p10'; // p10 trực ca 1 của tất cả 9 ngày cuối tuần tháng 10
      } else if (!isWk && s === 1 && d <= 9) {
        chosenId = 'p11'; // p11 chỉ trực ngày thường
      }
      octEntries[State.entryKey(d, sl.id)] = { day: d, slotId: sl.id, memberId: chosenId, locked: false };
    }
  }
  State.setMonthSchedule(st, 2026, 10, { entries: octEntries, generatedAt: '2026-10-31', warnings: [] });

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res.entries);
  assert.strictEqual(res.usedPrevMonth, true);
  assert.strictEqual(res.prevMonthKey, '2026-10');

  var p10 = res.stats.memberMap['p10'];
  var p11 = res.stats.memberMap['p11'];
  assert(p10.actualWeekend < p11.actualWeekend,
    'Expected p10 (overworked weekends in Oct) to have fewer weekend shifts than p11 in Nov: p10=' + p10.actualWeekend + ', p11=' + p11.actualWeekend);
});

// 17. Kiểm tra khoảng nghỉ ranh giới chuyển tháng (ngày cuối tháng trước -> mùng 1 tháng mới)
test('17. Cross-month boundary enforces minRestHours from last day of previous month', function () {
  var st = State.createDefaultState(2026, 11);
  st.settings.minRestHours = 4;
  // p10 gác Ca 11 (04:00-06:00) vào ngày 31/10/2026 -> ngày 01/11/2026 không được xếp Ca 1 (nghỉ 0h) hay Ca 2 (nghỉ 3h < 4h)
  var octEntries = {};
  octEntries[State.entryKey(31, 11)] = { day: 31, slotId: 11, memberId: 'p10', locked: true };
  State.setMonthSchedule(st, 2026, 10, { entries: octEntries, generatedAt: '2026-10-31', warnings: [] });

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res.entries);

  var novDay1Slot1 = res.entries[State.entryKey(1, 1)];
  var novDay1Slot2 = res.entries[State.entryKey(1, 2)];
  assert.notStrictEqual(novDay1Slot1.memberId, 'p10', 'p10 must not work Slot 1 on Nov 1 right after Slot 11 on Oct 31');
  assert.notStrictEqual(novDay1Slot2.memberId, 'p10', 'p10 must not work Slot 2 on Nov 1 (only 3h rest < 4h)');
});

// 18. Quản lý trạng thái Active / Inactive / Soft-Delete & Unique ID không tái sử dụng
test('18. Personnel status lifecycle, soft-delete history preservation & non-reused Unique ID', function () {
  var st = State.createDefaultState(2026, 11);
  var resOct = Scheduler.generateSchedule({ state: st, year: 2026, month: 10 });
  State.setMonthSchedule(st, 2026, 10, { entries: resOct.entries, generatedAt: '2026-10-01', warnings: [] });

  Personnel.setMemberStatus(st.personnel, 'p02', 'inactive');
  Personnel.softDeleteMember(st.personnel, 'p03');

  // Kiểm tra giữ nguyên group gốc và không mất lịch sử tháng 10
  var p02 = st.personnel.find(function (m) { return m.id === 'p02'; });
  var p03 = st.personnel.find(function (m) { return m.id === 'p03'; });
  assert.strictEqual(p02.group, 'family_odd');
  assert.strictEqual(p02.status, 'inactive');
  assert.strictEqual(p03.status, 'deleted');

  var sanitized = State.sanitizeState(st);
  var octStats = Scheduler.computeFairnessStats({ state: sanitized, year: 2026, month: 10 });
  assert(octStats.memberMap['p03'].actualShifts > 0, 'Soft-deleted member p03 must keep October history');

  // Kiểm tra Unique ID mới không trùng với bất kỳ mã nào (kể cả đã xóa)
  var nextId = Personnel.nextPersonnelId(sanitized.personnel);
  assert.strictEqual(nextId, 'QN014');
});

// 19. Sắp xếp phân tầng Active -> Inactive -> Deleted & loại trừ khi lập lịch mới
test('19. Personnel display sorting and scheduler exclusion for inactive/deleted members', function () {
  var st = State.createDefaultState(2026, 11);
  Personnel.setMemberStatus(st.personnel, 'p01', 'inactive');
  Personnel.softDeleteMember(st.personnel, 'p05');

  var sorted = Personnel.sortPersonnelForDisplay(st.personnel);
  assert.strictEqual(sorted.active.length, 11);
  assert.strictEqual(sorted.inactive.length, 1);
  assert.strictEqual(sorted.deleted.length, 1);
  assert.strictEqual(sorted.inactive[0].id, 'p01');
  assert.strictEqual(sorted.deleted[0].id, 'p05');

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res.entries);
  assert.strictEqual(res.stats.memberMap['p01'].actualShifts, 0);
  assert.strictEqual(res.stats.memberMap['p05'].actualShifts, 0);
});

// 20. Phát hiện trùng tên xuyên suốt Active, Inactive và Deleted
test('20. Duplicate name detection matches active, inactive and deleted records', function () {
  var st = State.createDefaultState(2026, 11);
  Personnel.softDeleteMember(st.personnel, 'p01');
  var matches = Personnel.findDuplicateNames(st.personnel, '  nguyễn   văn an ');
  assert.strictEqual(matches.length, 1);
  assert.strictEqual(matches[0].id, 'p01');
  assert.strictEqual(matches[0].status, 'deleted');
});

// 21. Xuất/Nhập CSV Tiếng Việt có dòng phân cách Inactive/Deleted và bảo toàn cột mở rộng meta
test('21. Vietnamese CSV v2 export with section separators and extensible meta round-trip', function () {
  var st = State.createDefaultState(2026, 11);
  st.personnel[0].meta = { unit: 'Trung đội 1', birthYear: '1997', position: 'Tiểu đội trưởng', customTag: 'A1' };
  Personnel.setMemberStatus(st.personnel, 'p02', 'inactive');
  Personnel.softDeleteMember(st.personnel, 'p03');

  var csv = Export.buildPersonnelCSV(st);
  assert(csv.indexOf('GĐ Chẵn') !== -1, 'CSV should use Vietnamese group labels');
  assert(csv.indexOf('Ngừng gác') !== -1, 'CSV should use Vietnamese status labels');
  assert(csv.indexOf('# --- NHÓM NGỪNG GÁC (INACTIVE) ---') !== -1, 'CSV should separate inactive section');
  assert(csv.indexOf('# --- ĐÃ XÓA (GIỮ MÃ ID VÀ LỊCH SỬ) ---') !== -1, 'CSV should separate deleted section');
  assert(csv.indexOf('Trung đội 1') !== -1 && csv.indexOf('A1') !== -1, 'CSV should include meta & custom columns');

  // Nhập lại CSV trên trạng thái rỗng để kiểm chứng round-trip 100%
  var parsed = Export.parsePersonnelCSV(csv, []);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.personnel.length, 13);
  var p01 = parsed.personnel.find(function (m) { return m.id === 'p01'; });
  var p02 = parsed.personnel.find(function (m) { return m.id === 'p02'; });
  var p03 = parsed.personnel.find(function (m) { return m.id === 'p03'; });
  assert.strictEqual(p01.meta.unit, 'Trung đội 1');
  assert.strictEqual(p01.meta.birthYear, '1997');
  assert.strictEqual(p01.meta.customTag, 'A1');
  assert.strictEqual(p02.status, 'inactive');
  assert.strictEqual(p03.status, 'deleted');
});

// 22. Batch Edit áp dụng hàng loạt an toàn & kiểm tra hợp lệ ngày/tên
test('22. Batch Edit applies multiple inline updates atomically and validates errors', function () {
  var st = State.createDefaultState(2026, 11);
  var okRes = Personnel.applyBatchChanges(st.personnel, {
    p01: { group: 'standard', status: 'inactive', note: 'Tạm rút trực' },
    p10: { name: 'Ngô Văn Khánh (B2)', dutyStartDate: '2026-11-05', dutyEndDate: '2026-11-25' }
  });
  assert.strictEqual(okRes.ok, true);
  assert.strictEqual(okRes.updatedCount, 2);
  var u1 = okRes.personnel.find(function (m) { return m.id === 'p01'; });
  assert.strictEqual(u1.group, 'standard');
  assert.strictEqual(u1.status, 'inactive');

  var badRes = Personnel.applyBatchChanges(st.personnel, {
    p02: { dutyStartDate: '2026-11-20', dutyEndDate: '2026-11-10' }
  });
  assert.strictEqual(badRes.ok, false);
});

// 23. Nhập CSV xử lý trùng tên theo lựa chọn người dùng (gộp hồ sơ cũ vs tạo ID mới)
test('23. CSV import duplicate name resolution supports merging existing record or creating new ID', function () {
  var st = State.createDefaultState(2026, 11);
  Personnel.softDeleteMember(st.personnel, 'p01');

  var incomingCsv = '\uFEFFHọ và tên;Nhóm;Trạng thái;Đơn vị\r\nNguyễn Văn An;Tiêu chuẩn;Đang gác;Trung đội 2\r\n';
  var parsed = Export.parsePersonnelCSV(incomingCsv, st.personnel);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.duplicateWarnings.length, 1);
  assert.strictEqual(parsed.duplicateWarnings[0].matches[0].id, 'p01');

  // Chọn gộp / khôi phục p01
  var rowIdx = parsed.duplicateWarnings[0].rowIndex;
  var resMap = {};
  resMap[rowIdx] = { mode: 'merge', targetId: 'p01' };
  var merged = Export.applyPersonnelImportPlan(st.personnel, parsed.parsedRows, resMap);
  assert.strictEqual(merged.mergedCount, 1);
  assert.strictEqual(merged.addedCount, 0);
  var restored = merged.personnel.find(function (m) { return m.id === 'p01'; });
  assert.strictEqual(restored.status, 'active');
  assert.strictEqual(restored.group, 'standard');
  assert.strictEqual(restored.meta.unit, 'Trung đội 2');

  // Chọn tạo mới (cấp Unique ID mới)
  var resNew = {};
  resNew[rowIdx] = { mode: 'create_new' };
  var created = Export.applyPersonnelImportPlan(st.personnel, parsed.parsedRows, resNew);
  assert.strictEqual(created.addedCount, 1);
  assert.strictEqual(created.personnel.length, 14);
  assert.strictEqual(created.personnel[13].id, 'QN014');
});

// 24. Hard Delete trên app xóa hẳn hồ sơ, báo/xóa lịch sử & giữ lastPersonnelSeq không cấp trùng ID
test('24. Hard Delete removes member, clears history & preserves lastPersonnelSeq against ID reuse', function () {
  var st = State.createDefaultState(2026, 11);
  var newId = Personnel.nextPersonnelId(st.personnel, st.settings.lastPersonnelSeq);
  st.personnel.push({ id: newId, name: 'Nguyễn Thử Nghiệm', group: 'standard', status: 'deleted', dutyStartDate: '', dutyEndDate: '', note: '', meta: {} });
  st.schedules['2026-11'] = {
    entries: { '1_1': { day: 1, slotId: 1, memberId: newId, locked: false } },
    generatedAt: '2026-11-01',
    warnings: []
  };

  var hist = Personnel.countMemberShiftHistory(st, newId);
  assert.strictEqual(hist.totalShifts, 1);

  var delRes = Personnel.hardDeleteMember(st, newId);
  assert.strictEqual(delRes.ok, true);
  assert.strictEqual(delRes.clearedShifts, 1);
  assert.strictEqual(st.schedules['2026-11'].entries['1_1'].memberId, null);
  assert.strictEqual(st.personnel.find(function (m) { return m.id === newId; }), undefined);
  assert(st.settings.lastPersonnelSeq >= 14, 'lastPersonnelSeq must preserve deleted ID sequence');

  // Người mới tiếp theo không được dùng lại QN014
  var nextAfterDel = Personnel.nextPersonnelId(st.personnel, st.settings.lastPersonnelSeq);
  assert.strictEqual(nextAfterDel, 'QN015');
});

// 25. Import CSV lần đầu tự động Hard Delete danh sách mẫu (p01..p13) và cấp mã sạch QN001+
test('25. First-time CSV import auto hard-deletes default sample roster and assigns clean QN001+ IDs', function () {
  var st = State.createDefaultState(2026, 11);
  assert.strictEqual(Personnel.isDefaultSampleRoster(st.personnel), true);

  var unitCsv = '\uFEFFHọ và tên;Nhóm;Trạng thái;Đơn vị\r\nPhạm Văn Hùng;GĐ Chẵn;Đang gác;Đại đội 1\r\nTrần Quốc Bảo;Tiêu chuẩn;Đang gác;Đại đội 1\r\n';
  var parsed = Export.parsePersonnelCSV(unitCsv, st.personnel);
  assert.strictEqual(parsed.ok, true);

  var applied = Export.applyPersonnelImportPlan(st.personnel, parsed.parsedRows, {}, { replaceSampleRoster: true });
  assert.strictEqual(applied.purgedSampleCount, 13);
  assert.strictEqual(applied.personnel.length, 2);
  assert.strictEqual(applied.personnel[0].id, 'QN001');
  assert.strictEqual(applied.personnel[1].id, 'QN002');
  assert.strictEqual(applied.personnel[0].meta.unit, 'Đại đội 1');
});

// 26. Sync: Phân loại hành động đồng bộ (push/pull/up_to_date/conflict) & cô lập prefix localStorage
test('26. Sync classifySyncAction handles all states & isolates lich_gac_gd_ storage prefix', function () {
  var keyNames = Object.keys(Sync.KEYS);
  assert(keyNames.length >= 8, 'Sync.KEYS must be defined');
  for (var i = 0; i < keyNames.length; i++) {
    assert(Sync.KEYS[keyNames[i]].indexOf('lich_gac_gd_') === 0, 'Key ' + keyNames[i] + ' must have lich_gac_gd_ prefix');
  }

  assert.strictEqual(Sync.classifySyncAction({ hasCloud: false }).action, 'push');
  assert.strictEqual(Sync.classifySyncAction({
    hasCloud: true,
    cloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    lastCloudUpdatedAt: null,
    hasUnsyncedLocal: false,
    isLocalUntouched: true
  }).action, 'pull');
  assert.strictEqual(Sync.classifySyncAction({
    hasCloud: true,
    cloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    lastCloudUpdatedAt: null,
    hasUnsyncedLocal: true,
    isLocalUntouched: false
  }).action, 'conflict');
  assert.strictEqual(Sync.classifySyncAction({
    hasCloud: true,
    cloudUpdatedAt: '2026-12-06T12:00:00.000Z',
    lastCloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    hasUnsyncedLocal: false
  }).action, 'pull');
  assert.strictEqual(Sync.classifySyncAction({
    hasCloud: true,
    cloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    lastCloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    hasUnsyncedLocal: true
  }).action, 'push');
  assert.strictEqual(Sync.classifySyncAction({
    hasCloud: true,
    cloudUpdatedAt: '2026-12-06T12:00:00.000Z',
    lastCloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    hasUnsyncedLocal: true
  }).action, 'conflict');
  assert.strictEqual(Sync.classifySyncAction({
    hasCloud: true,
    cloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    lastCloudUpdatedAt: '2026-12-06T10:00:00.000Z',
    hasUnsyncedLocal: false
  }).action, 'up_to_date');
});

// 26b. Auto-Sync throttle 1 giờ (isAutoSyncDue) & cô lập key lastAutoSync / conflictPending
test('26b. Auto-Sync 1-hour throttle (isAutoSyncDue) respects lastAutoSync and lastSynced', function () {
  assert.strictEqual(Sync.AUTO_SYNC_INTERVAL_MS, 60 * 60 * 1000);
  assert(Sync.KEYS.lastAutoSync.indexOf('lich_gac_gd_') === 0);
  assert(Sync.KEYS.conflictPending.indexOf('lich_gac_gd_') === 0);

  var baseMs = Date.parse('2026-12-06T10:00:00.000Z');
  // Chưa từng sync -> cho phép chạy
  assert.strictEqual(Sync.isAutoSyncDue({ nowMs: baseMs, lastAutoSyncMs: 0, lastSyncedIso: null }), true);
  // Mới sync cách đây 30 phút -> bỏ qua
  assert.strictEqual(Sync.isAutoSyncDue({
    nowMs: baseMs + 30 * 60 * 1000,
    lastAutoSyncMs: baseMs,
    lastSyncedIso: null
  }), false);
  // Mới sync thủ công cách đây 45 phút (lastSyncedIso) -> bỏ qua
  assert.strictEqual(Sync.isAutoSyncDue({
    nowMs: baseMs + 45 * 60 * 1000,
    lastAutoSyncMs: 0,
    lastSyncedIso: '2026-12-06T10:00:00.000Z'
  }), false);
  // Đã qua đúng 60 phút -> cho phép chạy
  assert.strictEqual(Sync.isAutoSyncDue({
    nowMs: baseMs + 60 * 60 * 1000,
    lastAutoSyncMs: baseMs,
    lastSyncedIso: '2026-12-06T10:00:00.000Z'
  }), true);
});

// 27. Web Crypto: Mã hóa & giải mã AES-256-GCM + PBKDF2-SHA256 giữ nguyên tiếng Việt UTF-8 và tạo salt/IV ngẫu nhiên
testAsync('27. Web Crypto AES-256-GCM encrypt/decrypt round-trip with UTF-8 state & random salt/IV', function () {
  assert.strictEqual(Crypto.isSupported(), true, 'Node.js Web Crypto must be supported');
  var st = State.createDefaultState(2026, 12);
  st.personnel[0].note = 'Ghi chú tiếng Việt có dấu: ĐPNE03 — Trực gác 24/24!';

  return Promise.all([
    Crypto.encryptJSON(st, 'MatKhau@2026', { iterations: 10000, meta: { monthsCount: 0 } }),
    Crypto.encryptJSON(st, 'MatKhau@2026', { iterations: 10000, meta: { monthsCount: 0 } })
  ]).then(function (pair) {
    var env1 = pair[0];
    var env2 = pair[1];
    assert.strictEqual(Crypto.DEFAULT_ITERATIONS, 600000);
    assert.strictEqual(Crypto.isEncryptedEnvelope(env1), true);
    assert.strictEqual(env1.format, 'LG-ENC-V2');
    assert.strictEqual(env1.domainSeparated, true);
    assert.strictEqual(env1.alg, 'AES-256-GCM');
    assert.notStrictEqual(env1.salt, env2.salt, 'Each encryption must use a fresh random salt');
    assert.notStrictEqual(env1.iv, env2.iv, 'Each encryption must use a fresh random IV');
    assert.notStrictEqual(env1.ciphertext, env2.ciphertext, 'Ciphertext must differ across encryptions');
    assert.strictEqual(JSON.stringify(env1).indexOf('Nguyễn Văn An'), -1, 'Plaintext personnel name must not appear in envelope');

    return Crypto.decryptJSON(env1, 'MatKhau@2026');
  }).then(function (decrypted) {
    assert.strictEqual(decrypted.personnel.length, st.personnel.length);
    assert.strictEqual(decrypted.personnel[0].name, 'Nguyễn Văn An');
    assert.strictEqual(decrypted.personnel[0].note, 'Ghi chú tiếng Việt có dấu: ĐPNE03 — Trực gác 24/24!');
  });
});

// 28. Web Crypto: Từ chối mật khẩu quá ngắn khi mã hóa & từ chối sai mật khẩu khi giải mã
testAsync('28. Web Crypto rejects short passphrase & wrong passphrase on decrypt', function () {
  var sample = { hello: 'Lịch Gác' };
  return Crypto.encryptJSON(sample, '12345', { iterations: 10000 }).then(function () {
    throw new Error('Expected short passphrase to fail');
  }, function (err) {
    assert.strictEqual(err.code, 'INVALID_PASSPHRASE');
  }).then(function () {
    return Crypto.encryptJSON(sample, 'DungMatKhau123', { iterations: 10000 });
  }).then(function (env) {
    return Crypto.decryptJSON(env, 'SaiMatKhau999').then(function () {
      throw new Error('Expected wrong passphrase to fail');
    }, function (err) {
      assert.strictEqual(err.code, 'WRONG_PASSPHRASE_OR_CORRUPTED');
    });
  });
});

// 29. Web Crypto: Phát hiện sửa đổi ciphertext (AES-GCM authenticated integrity)
testAsync('29. Web Crypto detects tampered ciphertext via AES-GCM tag verification', function () {
  var sample = { personnel: [{ id: 'p01', name: 'Trần Văn A' }] };
  return Crypto.encryptJSON(sample, 'BaoMatCao#2026', { iterations: 10000 }).then(function (env) {
    var tampered = Object.assign({}, env);
    var firstChar = tampered.ciphertext.charAt(0);
    tampered.ciphertext = (firstChar === 'A' ? 'B' : 'A') + tampered.ciphertext.slice(1);
    return Crypto.decryptJSON(tampered, 'BaoMatCao#2026').then(function () {
      throw new Error('Expected tampered ciphertext to fail');
    }, function (err) {
      assert.strictEqual(err.code, 'WRONG_PASSPHRASE_OR_CORRUPTED');
    });
  });
});

// 30. Web Crypto: Domain separation tách biệt khóa LG-ENC-V2 khỏi LG-ENC-V1 & tương thích ngược giải mã V1
testAsync('30. Web Crypto domain separation isolates V2 key & preserves backward compatibility for LG-ENC-V1', function () {
  var payload = { version: 2, tag: 'legacy-check', note: 'ĐPNE03' };
  return Crypto.encryptJSON(payload, 'MatKhauChung123', { iterations: 10000, legacyV1: true }).then(function (v1Env) {
    assert.strictEqual(v1Env.format, 'LG-ENC-V1');
    assert.strictEqual(v1Env.domainSeparated, false);
    return Crypto.decryptJSON(v1Env, 'MatKhauChung123').then(function (decV1) {
      assert.strictEqual(decV1.tag, 'legacy-check');
      // Nếu giả mạo V1 thành V2 (bật domain separation) thì phải giải mã thất bại
      var fakeV2 = Object.assign({}, v1Env, { format: 'LG-ENC-V2', domainSeparated: true });
      return Crypto.decryptJSON(fakeV2, 'MatKhauChung123').then(function () {
        throw new Error('Expected V1 ciphertext decrypted as V2 to fail due to domain separation');
      }, function (err) {
        assert.strictEqual(err.code, 'WRONG_PASSPHRASE_OR_CORRUPTED');
      });
    });
  });
});

// 31. Sĩ quan chỉ gác Ca 7–11 & SQ Khu GĐ lẻ/chẵn nghỉ trọn phiên 24h đến 06:00 sáng hôm sau
test('31. Officers only guard slots 7-11 and respect full odd/even family rest through 06:00 next day', function () {
  var st = State.createDefaultState(2026, 11);
  // Mẫu mặc định: p01 = SQ GĐ chẵn, p02 = SQ GĐ lẻ, p03 = SQ Tiêu chuẩn
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res.entries);

  var keys = Object.keys(res.entries);
  for (var i = 0; i < keys.length; i++) {
    var ent = res.entries[keys[i]];
    if (!ent || !ent.memberId) continue;
    if (ent.memberId === 'p01' || ent.memberId === 'p02' || ent.memberId === 'p03') {
      assert(ent.slotId >= 7 && ent.slotId <= 11, 'Officer assigned outside slots 7-11: slot ' + ent.slotId);
    }
    if (ent.memberId === 'p01') {
      assert(ent.day % 2 !== 0, 'Even-family officer assigned on even day ' + ent.day + ' slot ' + ent.slotId);
    }
    if (ent.memberId === 'p02') {
      assert(ent.day % 2 === 0, 'Odd-family officer assigned on odd day ' + ent.day + ' slot ' + ent.slotId);
    }
  }

  // Định mức SQ (chỉ Ca 7-11) phải thấp hơn QNCN/CS cùng nhóm GĐ (gác đủ 11 ca)
  var p03Stat = res.stats.memberMap['p03'];
  var p09Stat = res.stats.memberMap['p09'];
  assert(p03Stat.targetShifts < p09Stat.targetShifts,
    'Officer targetShifts should be lower than soldier in same family group: ' + p03Stat.targetShifts + ' vs ' + p09Stat.targetShifts);
  assert.strictEqual(p03Stat.targetDay, 0);
  assert.strictEqual(p03Stat.targetEvening, 0);
});

// 32. Luật Khu GĐ Ca 5–Ca 11 cho QNCN/CS (nghỉ từ 15:30 đến hết 06:00 sáng hôm sau)
test('32. Family rest rule exempts slots 5-11 (15:30 to 06:00 next morning) for all ranks', function () {
  var st = State.createDefaultState(2026, 11);
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res.entries);

  var memberById = {};
  for (var i = 0; i < st.personnel.length; i++) memberById[st.personnel[i].id] = st.personnel[i];

  var keys = Object.keys(res.entries);
  for (var k = 0; k < keys.length; k++) {
    var ent = res.entries[keys[k]];
    if (!ent || !ent.memberId) continue;
    var mem = memberById[ent.memberId];
    if (ent.slotId >= 5 && ent.slotId <= 11) {
      if (mem.group === 'family_even') {
        assert(ent.day % 2 !== 0, 'family_even member assigned slot ' + ent.slotId + ' on even day ' + ent.day);
      } else if (mem.group === 'family_odd') {
        assert(ent.day % 2 === 0, 'family_odd member assigned slot ' + ent.slotId + ' on odd day ' + ent.day);
      }
    }
  }

  // Kiểm tra Advisory khi bấm chọn nhanh trên ngày lẻ (Ca 5–11 phải đẩy toàn bộ GĐ Lẻ xuống ineligible)
  for (var oddSlot = 5; oddSlot <= 11; oddSlot++) {
    var oddRec = Advisory.getCandidateRecommendations({
      state: st,
      year: 2026,
      month: 11,
      entries: {},
      day: 7,
      slotId: oddSlot
    });
    var oddInElig = oddRec.eligible.filter(function (c) { return c.member.group === 'family_odd'; });
    assert.strictEqual(oddInElig.length, 0, 'family_odd must be ineligible on odd day slot ' + oddSlot);
  }
});

// 33. Tùy chỉnh ca đảm nhiệm (allowedSlotIds): bỏ tick Ca 1–4 cho quân nhân bận sáng
test('33. Custom allowedSlotIds excludes unchecked slots in scheduling, fairness & advisory', function () {
  var st = State.createDefaultState(2026, 11);
  st.personnel[10].allowedSlotIds = [5, 6, 7, 8, 9, 10, 11]; // p11 bận sáng (bỏ Ca 1-4)

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });
  assertAllHardConstraintsClean(st, 2026, 11, res.entries);

  var p11Stat = res.stats.memberMap['p11'];
  for (var s = 1; s <= 4; s++) {
    assert.strictEqual(p11Stat.bySlot[s].count, 0, 'p11 must not be assigned unchecked slot ' + s);
    assert.strictEqual(p11Stat.targetBySlot[s], 0, 'p11 targetBySlot for unchecked slot ' + s + ' must be 0');
  }

  var recMorning = Advisory.getCandidateRecommendations({
    state: st,
    year: 2026,
    month: 11,
    entries: res.entries,
    day: 5,
    slotId: 1
  });
  var p11NA = recMorning.notAssigned.filter(function (item) { return item.member.id === 'p11'; });
  assert.strictEqual(p11NA.length, 1);
  assert(p11NA[0].hardViolations.some(function (v) { return v.code === 'slot_not_allowed'; }));
});

// 34. Migration dữ liệu v1.5.1 cũ tự động bật isFamilyRestWindow cho Ca 5–11
test('34. Legacy v1.5.1 settings migrate Ca 5-11 isFamilyRestWindow once while preserving custom times', function () {
  var legacySlots = JSON.parse(JSON.stringify(Constants.TIME_SLOTS));
  for (var i = 0; i < legacySlots.length; i++) {
    legacySlots[i].isFamilyRestWindow = (legacySlots[i].id === 5 || legacySlots[i].id === 6);
  }
  legacySlots[0].startTime = '06:30';
  var clean = State.sanitizeState({
    currentYear: 2026,
    currentMonth: 11,
    personnel: [{ id: 'p01', name: 'A', group: 'standard' }],
    settings: { activeSlotIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], customSlots: legacySlots }
  });
  assert.strictEqual(clean.settings.familyRestV2Migrated, true);
  assert.strictEqual(clean.settings.customSlots[0].startTime, '06:30');
  assert.strictEqual(clean.settings.customSlots[3].isFamilyRestWindow, false);
  for (var j = 4; j <= 10; j++) {
    assert.strictEqual(clean.settings.customSlots[j].isFamilyRestWindow, true, 'Slot ' + (j + 1) + ' should be migrated');
  }
  assert.strictEqual(clean.personnel[0].rank, 'soldier');
});

// 35. Lịch Nghỉ phép / Công tác mở 1 đầu (chỉ nhập Từ ngày hoặc chỉ nhập Đến ngày)
test('35. Open-ended absences (startDate only or endDate only) block scheduling and prorate correctly', function () {
  var st = State.createDefaultState(2026, 11);
  st.absences = [
    { id: 'ab_open_end', memberId: 'p10', type: 'leave', startDate: '2026-11-21', endDate: '', note: 'Nghỉ dài ngày chưa rõ ngày về' },
    { id: 'ab_open_start', memberId: 'p11', type: 'duty', startDate: '', endDate: '2026-11-05', note: 'Công tác đến 05/11' }
  ];
  var clean = State.sanitizeState(st);
  assert.strictEqual(clean.absences.length, 2);

  var res = Scheduler.generateSchedule({ state: clean, year: 2026, month: 11 });
  assertAllHardConstraintsClean(clean, 2026, 11, res.entries);

  var p10 = res.stats.memberMap['p10'];
  var p11 = res.stats.memberMap['p11'];
  assert.strictEqual(p10.leaveDays, 10);
  assert.strictEqual(p10.activeDays, 20);
  assert.strictEqual(p11.dutyDays, 5);
  assert.strictEqual(p11.activeDays, 25);

  var csvAbs = Export.buildAbsencesCSV(clean);
  assert(csvAbs.indexOf('Chưa xác định') !== -1);
  assert(csvAbs.indexOf('Không giới hạn') !== -1);
});

// 36. Xuất & Nhập CSV quân nhân bảo toàn Đối tượng (SQ/QNCN/CS) và Ca đảm nhiệm
test('36. Personnel CSV export/import round-trips rank and custom allowedSlotIds', function () {
  var st = State.createDefaultState(2026, 11);
  st.personnel[0].rank = 'officer';
  st.personnel[1].rank = 'nco';
  st.personnel[1].allowedSlotIds = [5, 6, 7, 8, 9, 10, 11];

  var csv = Export.buildPersonnelCSV(st);
  assert(csv.indexOf('Sĩ quan') !== -1);
  assert(csv.indexOf('5,6,7,8,9,10,11') !== -1);

  var parsed = Export.parsePersonnelCSV(csv, []);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.personnel[0].rank, 'officer');
  assert.strictEqual(parsed.personnel[1].rank, 'nco');
  assert.deepStrictEqual(parsed.personnel[1].allowedSlotIds, [5, 6, 7, 8, 9, 10, 11]);
});

// 37. Nhắc và đẩy xuống section dưới khi trùng ca ngày hôm trước (kể cả qua ranh giới chuyển tháng)
test('37. Advisory demotes candidate who guarded the same slot on previous day (including cross-month)', function () {
  var st = State.createDefaultState(2026, 12);
  var decEntries = {};
  decEntries[State.entryKey(5, 2)] = { day: 5, slotId: 2, memberId: 'p10', locked: true };

  var recDay6 = Advisory.getCandidateRecommendations({
    state: st,
    year: 2026,
    month: 12,
    entries: decEntries,
    day: 6,
    slotId: 2
  });
  var p10Elig = recDay6.eligible.filter(function (c) { return c.member.id === 'p10'; });
  var p10Inel = recDay6.ineligible.filter(function (c) { return c.member.id === 'p10'; });
  assert.strictEqual(p10Elig.length, 0, 'p10 guarded slot 2 on day 5 so should be demoted on day 6 slot 2');
  assert.strictEqual(p10Inel.length, 1);
  assert.strictEqual(p10Inel[0].isSoftDemoted, true);
  assert(p10Inel[0].shortReason.indexOf('Ca 2') !== -1);

  // Ranh giới chuyển tháng: p11 trực Ca 2 ngày 30/11 -> ngày 01/12 Ca 2 bị đẩy xuống dưới
  var novEntries = {};
  novEntries[State.entryKey(30, 2)] = { day: 30, slotId: 2, memberId: 'p11', locked: true };
  State.setMonthSchedule(st, 2026, 11, { entries: novEntries, generatedAt: '2026-11-30', warnings: [] });

  var recDay1 = Advisory.getCandidateRecommendations({
    state: st,
    year: 2026,
    month: 12,
    entries: {},
    day: 1,
    slotId: 2
  });
  var p11Elig = recDay1.eligible.filter(function (c) { return c.member.id === 'p11'; });
  var p11Inel = recDay1.ineligible.filter(function (c) { return c.member.id === 'p11'; });
  assert.strictEqual(p11Elig.length, 0, 'p11 guarded slot 2 on Nov 30 so should be demoted on Dec 1 slot 2');
  assert.strictEqual(p11Inel.length, 1);
  assert.strictEqual(p11Inel[0].isSoftDemoted, true);
});

// 38. Cảnh báo xung đột trên Lịch gác: trùng nghỉ (cả quá khứ + tương lai), sai ca đảm nhiệm (chỉ từ hôm nay trở đi)
test('38. auditScheduleCell warns absence conflicts on all dates and slot mismatch only from today onward', function () {
  var st = State.createDefaultState(2026, 12);
  // p09 bỏ Ca 1, và nghỉ phép ngày 05/12 (quá khứ) + ngày 10/12 (tương lai)
  var p09 = st.personnel.find(function (m) { return m.id === 'p09'; });
  p09.allowedSlotIds = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  st.absences.push({ id: 'ab_past', memberId: 'p09', type: 'leave', startDate: '2026-12-05', endDate: '2026-12-05', note: 'Phép' });

  var slot1 = Scheduler.getSlotById(1, st);
  var slot2 = Scheduler.getSlotById(2, st);
  var todayISO = '2026-12-08';

  // Quá khứ (05/12) trùng phép -> CÓ cảnh báo trùng phép, KHÔNG cảnh báo sai ca
  var pastBoth = Scheduler.auditScheduleCell({ state: st, member: p09, day: 5, slot: slot1, year: 2026, month: 12, todayISO: todayISO });
  assert.strictEqual(pastBoth.hasAbsenceConflict, true);
  assert.strictEqual(pastBoth.hasSlotConflict, false);

  // Quá khứ (06/12) không phép, sai ca 1 -> KHÔNG cảnh báo
  var pastSlotOnly = Scheduler.auditScheduleCell({ state: st, member: p09, day: 6, slot: slot1, year: 2026, month: 12, todayISO: todayISO });
  assert.strictEqual(pastSlotOnly.hasConflict, false);

  // Hôm nay (08/12) và tương lai (10/12) sai ca 1 -> CÓ cảnh báo sai ca
  var todaySlot = Scheduler.auditScheduleCell({ state: st, member: p09, day: 8, slot: slot1, year: 2026, month: 12, todayISO: todayISO });
  assert.strictEqual(todaySlot.hasSlotConflict, true);

  // Hôm nay (08/12) đúng ca 2 -> sạch
  var todayOk = Scheduler.auditScheduleCell({ state: st, member: p09, day: 8, slot: slot2, year: 2026, month: 12, todayISO: todayISO });
  assert.strictEqual(todayOk.hasConflict, false);
});

// 39. Tính toán công bằng & TB/Min-Max từng ca loại bỏ người nghỉ cả tháng và người không đảm nhiệm ca
test('39. Fairness and per-slot stats exclude full-month leave/duty and non-assigned ranks', function () {
  var st = State.createDefaultState(2026, 11);
  // p13 nghỉ phép trọn tháng 11
  st.absences.push({ id: 'ab_full', memberId: 'p13', type: 'leave', startDate: '2026-11-01', endDate: '2026-11-30', note: 'Nghỉ cả tháng' });
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 11 });

  // Ca 1 chỉ do 5 QNCN + 4 CS khả dụng (loại 3 SQ + 1 CS nghỉ cả tháng) = 9 người đảm nhiệm
  assert.strictEqual(res.stats.slotStats[1].eligibleCount, 9);
  assert(res.stats.slotStats[1].minCount >= 1, 'Ca 1 minCount should not be dragged to 0 by Officers or full-month leave');

  var soldiers = res.stats.members.filter(function (m) { return m.rank === 'soldier'; });
  var soldierSum = Scheduler.computeGroupFairnessSummary(soldiers, res.stats.activeSlots, st, false);
  assert.strictEqual(soldierSum.memberCount, 5);
  assert.strictEqual(soldierSum.eligibleMemberCount, 4);
  assert(soldierSum.fairnessIndex >= 85);
});

// 40. Advisory 3 section (Gợi ý / Không đủ ĐK / Không đảm nhiệm), chi tiết đầy đủ & không thiên vị SQ
test('40. Advisory splits 3 sections, includes full hard+soft+load details, and avoids Officer rest bias', function () {
  var st = State.createDefaultState(2026, 12);
  // Kiểm tra danh sách mẫu 13 người: 3 SQ, 5 QNCN, 5 CS toàn bộ Tiêu chuẩn
  var defaultSoldiers = st.personnel.filter(function (m) { return m.rank === 'soldier'; });
  assert.strictEqual(defaultSoldiers.length, 5);
  assert(defaultSoldiers.every(function (m) { return m.group === 'standard'; }));

  // Ca 1 ngày 05/12: 3 Sĩ quan phải nằm ở section 3 (notAssigned), không nằm ở ineligible
  var recSlot1 = Advisory.getCandidateRecommendations({ state: st, year: 2026, month: 12, entries: {}, day: 5, slotId: 1 });
  assert.strictEqual(recSlot1.notAssigned.length, 3);
  assert(recSlot1.notAssigned.every(function (x) { return x.member.rank === 'officer'; }));

  // Kiểm tra chi tiết đầy đủ: p06 (QNCN GĐ lẻ) ngày 05/12 Ca 7 (vi phạm cứng family_odd) + trực Ca 7 ngày 04/12 (cảnh báo mềm consecutive_same_slot & consecutive_night)
  var entries = {};
  entries[State.entryKey(4, 7)] = { day: 4, slotId: 7, memberId: 'p06', locked: true };
  var recSlot7 = Advisory.getCandidateRecommendations({ state: st, year: 2026, month: 12, entries: entries, day: 5, slotId: 7 });
  var p06Inel = recSlot7.ineligible.find(function (x) { return x.member.id === 'p06'; });
  assert(p06Inel, 'p06 should be in section 2 (ineligible)');
  var hasHard = p06Inel.detailItems.some(function (d) { return d.kind === 'hard'; });
  var hasSoft = p06Inel.detailItems.some(function (d) { return d.kind === 'soft'; });
  var hasInfo = p06Inel.detailItems.some(function (d) { return d.kind === 'info'; });
  assert(hasHard && hasSoft && hasInfo, 'detailItems must include hard, soft and workload info lines');

  // Kiểm tra không thiên vị SQ: khi p03 (SQ TC) và p09 (CS TC) đều đang có 0 ca, điểm ưu tiên phải tương đương nhau
  var recClean7 = Advisory.getCandidateRecommendations({ state: st, year: 2026, month: 12, entries: {}, day: 4, slotId: 7 });
  var p03Elig = recClean7.eligible.find(function (x) { return x.member.id === 'p03'; });
  var p09Elig = recClean7.eligible.find(function (x) { return x.member.id === 'p09'; });
  assert(p03Elig && p09Elig);
  assert(Math.abs(p03Elig.score - p09Elig.score) < 1.0,
    'Officer and Soldier at equal 0% completion should have comparable scores: ' + p03Elig.score + ' vs ' + p09Elig.score);
});

// 41. Miễn Ca 1 sáng hôm sau cho Khu GĐ (GĐ Lẻ miễn ngày chẵn, GĐ Chẵn miễn ngày lẻ) & migrate v3
test('41. Family next-morning Ca 1 exemption (odd->even, even->odd) and v3 migration', function () {
  var st = State.createDefaultState(2026, 12);
  var slot1 = Scheduler.getSlotById(1, st);
  assert.strictEqual(slot1.isFamilyNextMorningRest, true);

  var pEven = st.personnel.find(function (m) { return m.rank === 'nco' && m.group === 'family_even'; });
  var pOdd = st.personnel.find(function (m) { return m.rank === 'nco' && m.group === 'family_odd'; });
  assert(pEven && pOdd);

  // GĐ Lẻ nghỉ đêm ngày lẻ -> miễn Ca 1 ngày chẵn (ngày 2), hợp lệ Ca 1 ngày lẻ (ngày 3)
  assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pOdd, 2, slot1), true);
  assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pOdd, 3, slot1), false);
  var chkOddEvenDay = Scheduler.checkHardConstraints({
    state: st, member: pOdd, day: 2, slot: slot1, year: 2026, month: 12, absences: [], memberSlots: [], minRestHours: 4
  });
  assert(chkOddEvenDay.hardViolations.some(function (v) { return v.code === 'family_odd_next_morning'; }));

  // GĐ Chẵn nghỉ đêm ngày chẵn -> miễn Ca 1 ngày lẻ (ngày 3), hợp lệ Ca 1 ngày chẵn (ngày 2)
  assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pEven, 3, slot1), true);
  assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pEven, 2, slot1), false);
  var chkEvenOddDay = Scheduler.checkHardConstraints({
    state: st, member: pEven, day: 3, slot: slot1, year: 2026, month: 12, absences: [], memberSlots: [], minRestHours: 4
  });
  assert(chkEvenOddDay.hardViolations.some(function (v) { return v.code === 'family_even_next_morning'; }));

  // Migrate dữ liệu cũ chưa có familyNextMorningV3Migrated
  var legacy = State.cloneDeep(st);
  delete legacy.settings.familyNextMorningV3Migrated;
  legacy.settings.customSlots[0].isFamilyNextMorningRest = false;
  var migrated = State.sanitizeState(legacy);
  assert.strictEqual(migrated.settings.familyNextMorningV3Migrated, true);
  assert.strictEqual(migrated.settings.customSlots[0].isFamilyNextMorningRest, true);
});

// 42. Tích chọn ca cho Đối tượng & Nhóm + lưu scheduleOrientation qua sanitizeState
test('42. Configurable rankAllowedSlots, groupAllowedSlots, and persisted scheduleOrientation', function () {
  var st = State.createDefaultState(2026, 12);
  st.settings.rankAllowedSlots.officer = [6, 7, 8, 9, 10, 11];
  st.settings.groupAllowedSlots.family_even = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  st.settings.scheduleOrientation = 'rows_slots';

  var clean = State.sanitizeState(st);
  assert.strictEqual(clean.settings.scheduleOrientation, 'rows_slots');
  assert.deepStrictEqual(clean.settings.rankAllowedSlots.officer, [6, 7, 8, 9, 10, 11]);
  assert.strictEqual(clean.settings.groupAllowedSlots.family_even.indexOf(1), -1);

  var officerStd = clean.personnel.find(function (m) { return m.rank === 'officer' && m.group === 'standard'; });
  var ncoEven = clean.personnel.find(function (m) { return m.rank === 'nco' && m.group === 'family_even'; });
  assert.strictEqual(Scheduler.isMemberAllowedSlot(officerStd, 6, clean), true);
  assert.strictEqual(Scheduler.isMemberAllowedSlot(ncoEven, 1, clean), false);
});

// 43. Advisory giảm điểm ưu tiên khi đã gác cùng ca trong tuần (kể cả qua ranh giới tháng)
test('43. Advisory penalizes candidates who already guarded the same slot within the week', function () {
  var st = State.createDefaultState(2026, 12);
  var entries = {};
  // p09 (CS TC) vừa gác Ca 1 ngày 02/12; p10 (CS TC) chưa gác Ca 1 tuần này
  entries[State.entryKey(2, 1)] = { day: 2, slotId: 1, memberId: 'p09', locked: true };
  // Cho p10 1 ca khác (Ca 2 ngày 02/12) để cùng tổng tải 1 ca
  entries[State.entryKey(2, 2)] = { day: 2, slotId: 2, memberId: 'p10', locked: true };

  var rec = Advisory.getCandidateRecommendations({ state: st, year: 2026, month: 12, entries: entries, day: 5, slotId: 1 });
  var p09Rec = rec.eligible.find(function (x) { return x.member.id === 'p09'; });
  var p10Rec = rec.eligible.find(function (x) { return x.member.id === 'p10'; });
  assert(p09Rec && p10Rec);
  assert(p09Rec.softWarnings.some(function (w) { return w.code === 'same_slot_in_week'; }), 'p09 should have same_slot_in_week warning');
  assert(p10Rec.score > p09Rec.score + 10, 'p10 should score significantly higher than p09 who guarded Ca 1 within the week');
});

// 44. Siết công bằng theo từng khung ca: cùng đối tượng & nhóm có max - min <= 1 và không bị 0 ca khi ĐM >= 1
test('44. Strict per-slot fairness: same rank+group peers have max-min <= 1 across slots', function () {
  var st = State.createDefaultState(2026, 12);
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 12 });
  assertAllHardConstraintsClean(st, 2026, 12, res.entries);
  assert.strictEqual(res.stats.unassignedCount, 0);

  // Kiểm tra 5 Chiến sĩ (cùng rank=soldier, group=standard -> cùng targetBySlot ở mọi ca)
  var soldiers = res.stats.members.filter(function (m) { return m.rank === 'soldier'; });
  for (var sid = 1; sid <= 11; sid++) {
    var counts = soldiers.map(function (m) { return m.bySlot[sid].count; });
    var minC = Math.min.apply(null, counts);
    var maxC = Math.max.apply(null, counts);
    assert(maxC - minC <= 1, 'Soldiers Ca ' + sid + ' spread > 1: min=' + minC + ', max=' + maxC + ' (' + counts.join(',') + ')');
  }

  // Kiểm tra cặp QNCN GĐ Chẵn (p04, p05) và QNCN GĐ Lẻ (p06, p07)
  var pairs = [
    [res.stats.memberMap['p04'], res.stats.memberMap['p05']],
    [res.stats.memberMap['p06'], res.stats.memberMap['p07']]
  ];
  for (var pi = 0; pi < pairs.length; pi++) {
    var a = pairs[pi][0];
    var b = pairs[pi][1];
    for (var s = 1; s <= 11; s++) {
      var diff = Math.abs(a.bySlot[s].count - b.bySlot[s].count);
      assert(diff <= 1, 'Peer QNCN Ca ' + s + ' diff > 1: ' + a.name + '=' + a.bySlot[s].count + ' vs ' + b.name + '=' + b.bySlot[s].count);
    }
  }

  // Kiểm tra không có quân nhân nào bị trùng cùng 1 ca ở 2 ngày liên tiếp (dDiff === 1)
  for (var cm = 0; cm < res.stats.members.length; cm++) {
    var mRow = res.stats.members[cm];
    for (var cs = 1; cs <= 11; cs++) {
      var daysList = mRow.bySlot[cs].days.slice().sort(function (x, y) { return x - y; });
      for (var di = 1; di < daysList.length; di++) {
        assert(daysList[di] - daysList[di - 1] > 1,
          'Consecutive same-slot detected: ' + mRow.name + ' Ca ' + cs + ' on days ' + daysList[di - 1] + ' & ' + daysList[di]);
      }
    }
  }
});

// 45. Tổng hợp đến hết Hôm nay (untilDateISO) & lưu cấu hình summaryUntilToday
test('45. Summary until today filters month/cumulative stats accurately and persists setting', function () {
  var st = State.createDefaultState(2026, 12);
  st.settings.summaryUntilToday = true;
  var clean = State.sanitizeState(st);
  assert.strictEqual(clean.settings.summaryUntilToday, true);

  var resNov = Scheduler.generateSchedule({ state: clean, year: 2026, month: 11 });
  State.setMonthSchedule(clean, 2026, 11, { entries: resNov.entries, generatedAt: null, warnings: [] });
  var resDec = Scheduler.generateSchedule({ state: clean, year: 2026, month: 12 });
  State.setMonthSchedule(clean, 2026, 12, { entries: resDec.entries, generatedAt: null, warnings: [] });
  var resJan = Scheduler.generateSchedule({ state: clean, year: 2027, month: 1 });
  State.setMonthSchedule(clean, 2027, 1, { entries: resJan.entries, generatedAt: null, warnings: [] });

  // Mốc cắt ngày 09/12/2026
  var decUntil = Scheduler.computeFairnessStats({ state: clean, year: 2026, month: 12, untilDateISO: '2026-12-09' });
  assert.strictEqual(decUntil.effectiveDays, 9);
  assert.strictEqual(decUntil.totalScheduledSlots, 9 * 11);
  assert.strictEqual(decUntil.assignedCount, 9 * 11);

  // Tháng quá khứ (11/2026) giữ nguyên 30 ngày
  var novUntil = Scheduler.computeFairnessStats({ state: clean, year: 2026, month: 11, untilDateISO: '2026-12-09' });
  assert.strictEqual(novUntil.effectiveDays, 30);
  assert.strictEqual(novUntil.assignedCount, 30 * 11);

  // Tháng tương lai (01/2027) -> 0 ngày
  var janUntil = Scheduler.computeFairnessStats({ state: clean, year: 2027, month: 1, untilDateISO: '2026-12-09' });
  assert.strictEqual(janUntil.effectiveDays, 0);
  assert.strictEqual(janUntil.assignedCount, 0);

  // Tích lũy đến 09/12/2026 chỉ gồm 2026-11 (30 ngày) và 2026-12 (9 ngày), loại 2027-01
  var cumUntil = Scheduler.computeCumulativeSlotSummary(clean, ['2026-11', '2026-12', '2027-01'], { untilDateISO: '2026-12-09' });
  assert.deepStrictEqual(cumUntil.monthsIncluded, ['2026-11', '2026-12']);
  var totalShiftsCum = cumUntil.members.reduce(function (acc, m) { return acc + m.actualShifts; }, 0);
  assert.strictEqual(totalShiftsCum, (30 + 9) * 11);
});

// 46. Advisory bỏ qua ca tương lai chưa khóa (> day) và cộng dồn tải tháng trước + tháng này đến ngày day
test('46. Advisory ignores unlocked future shifts after target day and incorporates previous month load', function () {
  var st = State.createDefaultState(2026, 12);
  // Tạo lịch tháng trước (11/2026) nơi p09 gác ít hơn p10
  var prevEntries = {};
  for (var pd = 1; pd <= 5; pd++) {
    prevEntries[State.entryKey(pd, 2)] = { day: pd, slotId: 2, memberId: 'p10', locked: true };
  }
  State.setMonthSchedule(st, 2026, 11, { entries: prevEntries, generatedAt: null, warnings: [] });

  // Tháng 12/2026: trước ngày 10, p09 và p10 đều có 0 ca.
  // Nhưng sau ngày 10 (ngày 11..15) có nhiều ca CHƯA KHÓA gán cho p09 (kể cả ngày 11 Ca 1 liền kề!)
  var curEntries = {};
  for (var fd = 11; fd <= 15; fd++) {
    curEntries[State.entryKey(fd, 1)] = { day: fd, slotId: 1, memberId: 'p09', locked: false };
  }

  var rec = Advisory.getCandidateRecommendations({
    state: st,
    year: 2026,
    month: 12,
    entries: curEntries,
    day: 10,
    slotId: 1
  });

  // p09 KHÔNG bị hạ vì ca chưa khóa ngày 11, và điểm của p09 phải CAO HƠN p10 (do tháng trước p10 gác nhiều hơn 5 ca)
  var p09Rec = rec.eligible.find(function (x) { return x.member.id === 'p09'; });
  var p10Rec = rec.eligible.find(function (x) { return x.member.id === 'p10'; });
  assert(p09Rec, 'p09 must remain eligible because day 11 shift is unlocked future shift');
  assert(p10Rec, 'p10 must be eligible');
  assert.strictEqual(p09Rec.stats.actualShifts, 0, 'Unlocked future shifts after day 10 must not count into p09 load');
  assert.strictEqual(p10Rec.stats.actualShifts, 5, 'Previous month load (5 shifts) must count into p10 load');
  assert(p09Rec.score > p10Rec.score, 'p09 should rank higher than p10 due to lower combined prev+cur load');
});

// 47. Cấm 2 ca nối đuôi (gap === 0) kể cả khi minRestHours = 0 & tối đa 2 ca/ngày khi Tạo lịch / Cân đối
test('47. Enforces max 2 shifts/day and blocks back-to-back shifts even when minRestHours is 0', function () {
  var st = State.createDefaultState(2026, 12);
  st.settings.minRestHours = 0;

  var s8 = Scheduler.getSlotById(8, st);
  var s9 = Scheduler.getSlotById(9, st);
  var s11 = Scheduler.getSlotById(11, st);
  var s1 = Scheduler.getSlotById(1, st);
  var p09 = st.personnel.find(function (m) { return m.id === 'p09'; });

  // Ca 8 -> Ca 9 (gap = 0) phải bị chặn cứng bởi back_to_back ngay cả khi minRestHours = 0
  var chkBack = Scheduler.checkHardConstraints({
    state: st, member: p09, day: 11, slot: s9, year: 2026, month: 12,
    absences: [], memberSlots: [{ day: 11, slot: s8 }], minRestHours: 0
  });
  assert(chkBack.hardViolations.some(function (v) { return v.code === 'back_to_back'; }), 'Expected back_to_back violation for Ca 8 -> Ca 9');

  // Ca thứ 3 trong cùng ngày (đã có Ca 1 và Ca 8) phải bị chặn cứng bởi max_daily_shifts
  var chkThird = Scheduler.checkHardConstraints({
    state: st, member: p09, day: 11, slot: s11, year: 2026, month: 12,
    absences: [], memberSlots: [{ day: 11, slot: s1 }, { day: 11, slot: s8 }], minRestHours: 0
  });
  assert(chkThird.hardViolations.some(function (v) { return v.code === 'max_daily_shifts'; }), 'Expected max_daily_shifts violation for 3rd shift in same day');

  // Tạo lịch & Cân đối từ ngày 11 với minRestHours = 0: không có ai > 2 ca/ngày và không có 2 ca nối đuôi
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 12, fromDay: 1 });
  assertAllHardConstraintsClean(st, 2026, 12, res.entries);
  var rebal = Scheduler.generateSchedule({ state: st, year: 2026, month: 12, fromDay: 11, existingEntries: res.entries });
  assertAllHardConstraintsClean(st, 2026, 12, rebal.entries);
  for (var i = 0; i < rebal.stats.members.length; i++) {
    var m = rebal.stats.members[i];
    var dayCounts = {};
    for (var j = 0; j < m.assignedEntries.length; j++) {
      var d = m.assignedEntries[j].day;
      dayCounts[d] = (dayCounts[d] || 0) + 1;
      assert(dayCounts[d] <= 2, m.name + ' has ' + dayCounts[d] + ' shifts on day ' + d);
    }
  }
});

// 48. TokenStore: Lưu Access Token chỉ trong RAM (Pattern C), tự xóa legacy plaintext keys & cô lập Vault DB
test('48. TokenStore keeps access token in memory only, enforces 60s buffer, and cleans legacy keys', function () {
  assert.strictEqual(TokenStore.VAULT_DB_NAME, 'GuardSchedulerAuthVault');
  var tsKeyNames = Object.keys(TokenStore.KEYS);
  assert(tsKeyNames.length >= 4);
  for (var i = 0; i < tsKeyNames.length; i++) {
    assert(TokenStore.KEYS[tsKeyNames[i]].indexOf('lich_gac_gd_') === 0, 'Key ' + tsKeyNames[i] + ' must have lich_gac_gd_ prefix');
  }

  var hadLs = Object.prototype.hasOwnProperty.call(global, 'localStorage');
  var prevLs = global.localStorage;
  var store = {};
  global.localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); },
    removeItem: function (k) { delete store[k]; }
  };

  try {
    store[TokenStore.KEYS.legacyAccessToken] = 'old_plain_access';
    store[TokenStore.KEYS.legacyExpiresAt] = String(Date.now() + 3600000);

    TokenStore.setAccessToken('tok_abc', 3600);
    assert.strictEqual(TokenStore.getAccessToken(), 'tok_abc');
    assert.strictEqual(store[TokenStore.KEYS.legacyAccessToken], undefined, 'Legacy plaintext access token must be deleted');
    assert.strictEqual(store[TokenStore.KEYS.legacyExpiresAt], undefined, 'Legacy expires_at must be deleted');

    // Hết hạn trong ngưỡng 60s trước thời điểm hết hạn thực tế
    assert.strictEqual(TokenStore.getAccessToken(Date.now() + 3550 * 1000), null);

    TokenStore.clearAccessToken();
    assert.strictEqual(TokenStore.getAccessToken(), null);
  } finally {
    TokenStore.clearAccessToken();
    if (hadLs) global.localStorage = prevLs;
    else delete global.localStorage;
  }
});

// 49. Sync: Không lưu plaintext token vào localStorage; logout gọi oauth2.revoke & id.disableAutoSelect
test('49. Sync omits plaintext token keys and calls GIS revoke + disableAutoSelect on logout', function () {
  assert.strictEqual(Sync.KEYS.accessToken, undefined, 'Sync.KEYS must not store plaintext accessToken');
  assert.strictEqual(Sync.KEYS.refreshToken, undefined, 'Sync.KEYS must not store plaintext refreshToken');
  assert(Sync.KEYS.hasRefreshVault && Sync.KEYS.hasRefreshVault.indexOf('lich_gac_gd_') === 0);

  var hadWin = Object.prototype.hasOwnProperty.call(global, 'window');
  var prevWin = global.window;
  var hadLs = Object.prototype.hasOwnProperty.call(global, 'localStorage');
  var prevLs = global.localStorage;

  var revokedToken = null;
  var disableAutoSelectCount = 0;
  var store = {};
  store[Sync.KEYS.loggedIn] = 'true';
  store[TokenStore.KEYS.hasRefreshVault] = 'true';

  global.localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); },
    removeItem: function (k) { delete store[k]; }
  };
  global.window = {
    google: {
      accounts: {
        oauth2: {
          revoke: function (tok, cb) {
            revokedToken = tok;
            if (typeof cb === 'function') cb();
          }
        },
        id: {
          disableAutoSelect: function () {
            disableAutoSelectCount++;
          }
        }
      }
    }
  };

  try {
    TokenStore.setAccessToken('live_tok', 3600);
    Sync.logout();
    assert.strictEqual(revokedToken, 'live_tok');
    assert.strictEqual(disableAutoSelectCount, 1);
    assert.strictEqual(TokenStore.getAccessToken(), null);
    assert.strictEqual(store[Sync.KEYS.loggedIn], undefined);
    assert.strictEqual(store[TokenStore.KEYS.hasRefreshVault], undefined);
  } finally {
    TokenStore.clearAccessToken();
    if (hadWin) global.window = prevWin;
    else delete global.window;
    if (hadLs) global.localStorage = prevLs;
    else delete global.localStorage;
  }
});

// 50. Miễn toàn bộ ngày cuối tuần (T7/CN) cho GĐ Lẻ (ngày lẻ) & GĐ Chẵn (ngày chẵn) + Ca 1 hôm sau + migration v4
test('50. Family weekend full-day exemption (odd/even T7-CN + next morning Ca 1) and v4 migration', function () {
  var st = State.createDefaultState(2026, 12);
  // Tháng 12/2026: 05/12 là Thứ 7 (ngày lẻ, cuối tuần), 06/12 là Chủ nhật (ngày chẵn, cuối tuần), 07/12 là Thứ 2 (ngày lẻ, ngày thường), 08/12 là Thứ 3 (ngày chẵn, ngày thường)
  assert.strictEqual(Scheduler.isWeekendDay(2026, 12, 5), true);
  assert.strictEqual(Scheduler.isWeekendDay(2026, 12, 6), true);
  assert.strictEqual(Scheduler.isWeekendDay(2026, 12, 7), false);
  assert.strictEqual(Scheduler.isWeekendDay(2026, 12, 8), false);

  var pEven = st.personnel.find(function (m) { return m.rank === 'nco' && m.group === 'family_even'; });
  var pOdd = st.personnel.find(function (m) { return m.rank === 'nco' && m.group === 'family_odd'; });
  assert(pEven && pOdd);

  // GĐ Lẻ: nghỉ toàn bộ Ca 1-11 ngày T7 05/12 (lẻ, cuối tuần) và nghỉ Ca 1 ngày CN 06/12 (hôm sau)
  for (var s1 = 1; s1 <= 4; s1++) {
    var slotD = Scheduler.getSlotById(s1, st);
    assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pOdd, 5, slotD, true), true);
    assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pOdd, 7, slotD, false), false, 'Weekday odd day Ca ' + s1 + ' remains allowed for family_odd');
    var chkOddWk = Scheduler.checkHardConstraints({
      state: st, member: pOdd, day: 5, slot: slotD, year: 2026, month: 12, absences: [], memberSlots: [], minRestHours: 4
    });
    assert(chkOddWk.hardViolations.some(function (v) { return v.code === 'family_odd_weekend'; }), 'Expected family_odd_weekend on Sat 05/12 Ca ' + s1);
  }
  var chkOddNextMorn = Scheduler.checkHardConstraints({
    state: st, member: pOdd, day: 6, slot: Scheduler.getSlotById(1, st), year: 2026, month: 12, absences: [], memberSlots: [], minRestHours: 4
  });
  assert(chkOddNextMorn.hardViolations.some(function (v) { return v.code === 'family_odd_next_morning'; }));

  // GĐ Chẵn: nghỉ toàn bộ Ca 1-11 ngày CN 06/12 (chẵn, cuối tuần) và nghỉ Ca 1 ngày T2 07/12 (hôm sau)
  for (var s2 = 1; s2 <= 4; s2++) {
    var slotE = Scheduler.getSlotById(s2, st);
    assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pEven, 6, slotE, true), true);
    assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pEven, 8, slotE, false), false, 'Weekday even day Ca ' + s2 + ' remains allowed for family_even');
    var chkEvenWk = Scheduler.checkHardConstraints({
      state: st, member: pEven, day: 6, slot: slotE, year: 2026, month: 12, absences: [], memberSlots: [], minRestHours: 4
    });
    assert(chkEvenWk.hardViolations.some(function (v) { return v.code === 'family_even_weekend'; }), 'Expected family_even_weekend on Sun 06/12 Ca ' + s2);
  }
  var chkEvenNextMorn = Scheduler.checkHardConstraints({
    state: st, member: pEven, day: 7, slot: Scheduler.getSlotById(1, st), year: 2026, month: 12, absences: [], memberSlots: [], minRestHours: 4
  });
  assert(chkEvenNextMorn.hardViolations.some(function (v) { return v.code === 'family_even_next_morning'; }));

  // Sinh lịch tự động cả tháng 12/2026: không ai thuộc GĐ Lẻ gác ngày lẻ cuối tuần, không ai thuộc GĐ Chẵn gác ngày chẵn cuối tuần
  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 12 });
  assertAllHardConstraintsClean(st, 2026, 12, res.entries);
  var byId = {};
  for (var i = 0; i < st.personnel.length; i++) byId[st.personnel[i].id] = st.personnel[i];
  var eKeys = Object.keys(res.entries);
  for (var k = 0; k < eKeys.length; k++) {
    var ent = res.entries[eKeys[k]];
    if (!ent || !ent.memberId) continue;
    var m = byId[ent.memberId];
    if (Scheduler.isWeekendDay(2026, 12, ent.day)) {
      if (m.group === 'family_odd') {
        assert(ent.day % 2 === 0, 'family_odd must not guard any slot on odd weekend day ' + ent.day + ' (slot ' + ent.slotId + ')');
      } else if (m.group === 'family_even') {
        assert(ent.day % 2 !== 0, 'family_even must not guard any slot on even weekend day ' + ent.day + ' (slot ' + ent.slotId + ')');
      }
    }
  }

  // Advisory trên T7 05/12 Ca 2: toàn bộ GĐ Lẻ bị đẩy sang ineligible với nhãn cuối tuần
  var recWk = Advisory.getCandidateRecommendations({ state: st, year: 2026, month: 12, entries: {}, day: 5, slotId: 2 });
  assert.strictEqual(recWk.eligible.filter(function (c) { return c.member.group === 'family_odd'; }).length, 0);
  var oddInel = recWk.ineligible.find(function (c) { return c.member.id === pOdd.id; });
  assert(oddInel && oddInel.shortReason.indexOf('cuối tuần') !== -1);

  // Tùy chỉnh bỏ miễn cuối tuần cho Ca 2 (cho phép gác lại)
  var customRes = State.updateCustomSlot(st.settings, 2, { isFamilyWeekendRest: false });
  assert.strictEqual(customRes.ok, true);
  assert.strictEqual(Scheduler.isFamilyExemptOnSlot(pOdd, 5, customRes.customSlots[1], true), false);

  // Migration dữ liệu cũ chưa có familyWeekendV4Migrated
  var legacy = State.cloneDeep(st);
  delete legacy.settings.familyWeekendV4Migrated;
  legacy.settings.customSlots[1].isFamilyWeekendRest = false;
  var migrated = State.sanitizeState(legacy);
  assert.strictEqual(migrated.settings.familyWeekendV4Migrated, true);
  assert.strictEqual(migrated.settings.customSlots[1].isFamilyWeekendRest, true);
});

// 51. Preset chọn nhanh tổng ca gác: 11 ca cả ngày, 6 ca ngày (Ca 1-6), 5 ca đêm (Ca 7-11)
test('51. Quick shift presets: all11, day6 (Ca 1-6), and night5 (Ca 7-11)', function () {
  assert.deepStrictEqual(Constants.SHIFT_PRESETS.all11, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepStrictEqual(Constants.SHIFT_PRESETS.day6, [1, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(Constants.SHIFT_PRESETS.night5, [7, 8, 9, 10, 11]);

  var stDay = State.createDefaultState(2026, 11);
  stDay.settings.activeSlotIds = Constants.SHIFT_PRESETS.day6.slice();
  var resDay = Scheduler.generateSchedule({ state: stDay, year: 2026, month: 11 });
  assertAllHardConstraintsClean(stDay, 2026, 11, resDay.entries);
  assert.strictEqual(resDay.stats.totalScheduledSlots, 30 * 6);
  assert.strictEqual(resDay.stats.assignedCount, 30 * 6);
  assert(!isNaN(resDay.stats.fairnessIndex));
  assert.strictEqual(resDay.stats.memberMap['p01'].targetShifts, 0);

  var stNight = State.createDefaultState(2026, 11);
  stNight.settings.activeSlotIds = Constants.SHIFT_PRESETS.night5.slice();
  var resNight = Scheduler.generateSchedule({ state: stNight, year: 2026, month: 11 });
  assertAllHardConstraintsClean(stNight, 2026, 11, resNight.entries);
  assert.strictEqual(resNight.stats.totalScheduledSlots, 30 * 5);
  assert.strictEqual(resNight.stats.assignedCount, 30 * 5);
  assert(!isNaN(resNight.stats.fairnessIndex));
  assert(resNight.stats.memberMap['p01'].actualShifts > 0);
});

// 52. Chế độ bản nháp (draft) cho Tạo lịch/Cân đối, duyệt khóa/từ chối và sanitizeState
test('52. Draft flag lifecycle for generated/rebalanced shifts, approve/reject, and sanitizeState', function () {
  var st = State.createDefaultState(2026, 12);
  var keyLocked = State.entryKey(1, 1);
  var initEntries = {};
  initEntries[keyLocked] = { day: 1, slotId: 1, memberId: 'p08', locked: true, draft: false, forced: false, relaxedRest: false, note: '' };
  State.setMonthSchedule(st, 2026, 12, {
    entries: initEntries,
    generatedAt: null,
    warnings: []
  });

  var res = Scheduler.generateSchedule({ state: st, year: 2026, month: 12, fromDay: 1, keepLocked: true });
  assert.strictEqual(res.entries[keyLocked].locked, true);
  assert.strictEqual(res.entries[keyLocked].draft, false, 'Locked preserved entry must remain non-draft');

  var keyDraft = State.entryKey(2, 1);
  assert(res.entries[keyDraft] && res.entries[keyDraft].memberId, 'Generated entry must have memberId');
  assert.strictEqual(res.entries[keyDraft].locked, false);
  assert.strictEqual(res.entries[keyDraft].draft, true, 'Newly generated entry must be marked draft');

  // Duyệt (Approve) -> locked: true, draft: false; Từ chối (Reject) -> memberId: null, draft: false
  res.entries[keyDraft].locked = true;
  res.entries[keyDraft].draft = false;
  var keyReject = State.entryKey(2, 2);
  res.entries[keyReject].memberId = null;
  res.entries[keyReject].locked = false;
  res.entries[keyReject].draft = false;

  // Thử trạng thái không nhất quán (locked: true + draft: true, hoặc memberId: null + draft: true) để sanitizeState tự chuẩn hóa
  var keyEdge1 = State.entryKey(3, 1);
  var keyEdge2 = State.entryKey(3, 2);
  res.entries[keyEdge1].locked = true;
  res.entries[keyEdge1].draft = true;
  res.entries[keyEdge2].memberId = null;
  res.entries[keyEdge2].draft = true;

  State.setMonthSchedule(st, 2026, 12, { entries: res.entries, generatedAt: null, warnings: [] });
  var clean = State.sanitizeState(st);
  var cleanEntries = State.getMonthSchedule(clean, 2026, 12).entries;

  assert.strictEqual(cleanEntries[keyDraft].locked, true);
  assert.strictEqual(cleanEntries[keyDraft].draft, false);
  assert.strictEqual(cleanEntries[keyReject].memberId, null);
  assert.strictEqual(cleanEntries[keyReject].draft, false);
  assert.strictEqual(cleanEntries[keyEdge1].draft, false, 'Locked entry cannot remain draft after sanitize');
  assert.strictEqual(cleanEntries[keyEdge2].draft, false, 'Empty entry cannot remain draft after sanitize');
  assert.strictEqual(cleanEntries[State.entryKey(4, 1)].draft, true, 'Unlocked assigned draft survives sanitizeState');
});

// 53. Tương thích ngược sanitizeState với taskCatalog và taskAssignments
test('53. Task data backward compatibility & sanitization in State.sanitizeState', function () {
  var legacy = State.createDefaultState(2026, 12);
  delete legacy.taskCatalog;
  delete legacy.taskAssignments;
  var cleanLegacy = State.sanitizeState(legacy);
  assert(Array.isArray(cleanLegacy.taskCatalog) && cleanLegacy.taskCatalog.length === 0);
  assert(Array.isArray(cleanLegacy.taskAssignments) && cleanLegacy.taskAssignments.length === 0);

  var dirty = State.createDefaultState(2026, 12);
  dirty.taskCatalog = [
    { id: 'tk1', name: '  Tưới   cây  ', note: 'Sáng' },
    { id: 'tk1', name: '   ' },
    { id: 'tk2', name: 'Quét dọn', archived: true }
  ];
  dirty.taskAssignments = [
    { id: 'ta1', date: '2026-12-17', taskId: 'tk1', taskName: '', memberIds: ['p09', 'p09', 'unknown_id'], timeSlotScope: 'morning' },
    { id: 'ta_bad_date', date: '2026-02-30', taskId: 'tk1', taskName: 'Tưới cây', memberIds: ['p09'] },
    { id: 'ta_bad_scope', date: '2026-12-18', taskId: 'tk2', taskName: 'Quét dọn', memberIds: ['p10'], timeSlotScope: 'invalid_scope' }
  ];
  var clean = State.sanitizeState(dirty);
  assert.strictEqual(clean.taskCatalog.length, 2);
  assert.strictEqual(clean.taskCatalog[0].name, 'Tưới cây');
  assert.strictEqual(clean.taskAssignments.length, 2);
  assert.strictEqual(clean.taskAssignments[0].taskName, 'Tưới cây');
  assert.deepStrictEqual(clean.taskAssignments[0].memberIds, ['p09']);
  assert.strictEqual(clean.taskAssignments[1].timeSlotScope, 'all_day');
});

// 54. Phát hiện đầu mục công việc trùng hoặc tương tự (tiếng Việt có/không dấu)
test('54. Vietnamese fuzzy duplicate and similarity detection for task catalog', function () {
  var st = State.createDefaultState(2026, 12);
  Tasks.ensureOrCreateTask(st, 'Tưới cây');
  Tasks.ensureOrCreateTask(st, 'Quét dọn sân đơn vị');
  Tasks.ensureOrCreateTask(st, 'Vệ sinh nhà ăn');

  var exactLower = Tasks.findSimilarTasks(st.taskCatalog, 'tưới cây');
  assert(exactLower.exact && exactLower.exact.name === 'Tưới cây');

  var exactNoDiacritic = Tasks.findSimilarTasks(st.taskCatalog, 'tuoi cay');
  assert(exactNoDiacritic.exact && exactNoDiacritic.exact.name === 'Tưới cây');

  var simSub = Tasks.findSimilarTasks(st.taskCatalog, 'Quét sân');
  assert.strictEqual(simSub.exact, null);
  assert(simSub.similar.some(function (s) { return s.task.name === 'Quét dọn sân đơn vị'; }), 'Should match Quét dọn sân đơn vị');

  var simTypo = Tasks.findSimilarTasks(st.taskCatalog, 'Tưới cây vườn rau');
  assert(simTypo.similar.some(function (s) { return s.task.name === 'Tưới cây'; }), 'Should suggest Tưới cây');

  var unrelated = Tasks.findSimilarTasks(st.taskCatalog, 'Kiểm tra kho đạn');
  assert.strictEqual(unrelated.exact, null);
  assert.strictEqual(unrelated.similar.length, 0);
});

// 55. Loại trừ người đang gác (kể cả ca đêm qua ngày), nghỉ phép, công tác và ngừng gác
test('55. Task availability excludes guard conflicts (window/all_day/overnight), leave, duty, and inactive', function () {
  var st = State.createDefaultState(2026, 12);
  // p09 gác Ca 2 (09:00-11:30) ngày 17/12; p10 gác Ca 11 (04:00-06:00) của ngày gác 16/12 (tức rạng sáng 17/12)
  // p11 nghỉ phép 17/12; p12 công tác 17/12; p08 (QNCN) ngừng gác
  var e16 = {};
  e16[State.entryKey(16, 11)] = { day: 16, slotId: 11, memberId: 'p10', locked: true };
  var e17 = {};
  e17[State.entryKey(17, 2)] = { day: 17, slotId: 2, memberId: 'p09', locked: true };
  State.setMonthSchedule(st, 2026, 12, { entries: Object.assign({}, e16, e17), generatedAt: null, warnings: [] });

  st.absences = [
    { id: 'ab1', memberId: 'p11', type: 'leave', startDate: '2026-12-17', endDate: '2026-12-17', note: '' },
    { id: 'ab2', memberId: 'p12', type: 'duty', startDate: '2026-12-17', endDate: '2026-12-17', note: '' }
  ];
  Personnel.setMemberStatus(st.personnel, 'p08', 'inactive');

  var p09 = st.personnel.find(function (m) { return m.id === 'p09'; });
  var p10 = st.personnel.find(function (m) { return m.id === 'p10'; });
  var p11 = st.personnel.find(function (m) { return m.id === 'p11'; });
  var p12 = st.personnel.find(function (m) { return m.id === 'p12'; });
  var p08 = st.personnel.find(function (m) { return m.id === 'p08'; });

  var av09Morning = Tasks.getMemberAvailabilityForTask({ state: st, member: p09, dateStr: '2026-12-17', timeSlotScope: 'morning' });
  assert.strictEqual(av09Morning.available, false);
  assert.strictEqual(av09Morning.reasonCode, 'guard_conflict');

  var av09Afternoon = Tasks.getMemberAvailabilityForTask({ state: st, member: p09, dateStr: '2026-12-17', timeSlotScope: 'afternoon' });
  assert.strictEqual(av09Afternoon.available, true);
  assert.strictEqual(av09Afternoon.otherDayGuardSlots.length, 1);

  var av09AllDay = Tasks.getMemberAvailabilityForTask({ state: st, member: p09, dateStr: '2026-12-17', timeSlotScope: 'all_day' });
  assert.strictEqual(av09AllDay.available, false);

  // Rạng sáng 04:30 ngày 17/12 trùng Ca 11 ngày gác 16/12 của p10
  var av10Now = Tasks.getMemberAvailabilityForTask({
    state: st,
    member: p10,
    dateStr: '2026-12-17',
    timeSlotScope: 'now',
    nowDate: new Date(2026, 11, 17, 4, 30, 0)
  });
  assert.strictEqual(av10Now.available, false);
  assert.strictEqual(av10Now.reasonCode, 'guard_conflict');

  assert.strictEqual(Tasks.getMemberAvailabilityForTask({ state: st, member: p11, dateStr: '2026-12-17', timeSlotScope: 'morning' }).reasonCode, 'leave');
  assert.strictEqual(Tasks.getMemberAvailabilityForTask({ state: st, member: p12, dateStr: '2026-12-17', timeSlotScope: 'morning' }).reasonCode, 'duty');
  assert.strictEqual(Tasks.getMemberAvailabilityForTask({ state: st, member: p08, dateStr: '2026-12-17', timeSlotScope: 'morning' }).reasonCode, 'inactive');
});

// 56. Thứ tự gợi ý: Chiến sĩ > QNCN; chưa cắt lên đầu; tách riêng Sĩ quan
test('56. Suggestion priority: Soldier > NCO, unassigned first, Officers separated at bottom', function () {
  var st = State.createDefaultState(2026, 12);
  var tk = Tasks.ensureOrCreateTask(st, 'Tưới cây').task;
  // Giao cho p09 (CS) 1 việc hôm 17/12, p10 (CS) 1 việc hôm 15/12 (cùng tuần), p11/p12/p13 (CS) chưa cắt tuần này
  st.taskAssignments = [
    { id: 'ta1', date: '2026-12-17', taskId: tk.id, taskName: tk.name, memberIds: ['p09'], timeSlotScope: 'morning', note: '', createdAt: '' },
    { id: 'ta2', date: '2026-12-15', taskId: tk.id, taskName: tk.name, memberIds: ['p10'], timeSlotScope: 'morning', note: '', createdAt: '' }
  ];

  var sug = Tasks.suggestTaskAssignees({
    state: st,
    dateStr: '2026-12-17',
    taskId: tk.id,
    taskName: tk.name,
    timeSlotScope: 'afternoon'
  });

  // Sĩ quan (p01, p02, p03) tuyệt đối không nằm trong recommended
  assert.strictEqual(sug.recommended.some(function (c) { return c.rank === 'officer'; }), false);
  assert.strictEqual(sug.officers.length, 3);

  // Top recommended phải là các CS chưa cắt tuần này (p11, p12, p13), trước p10 (1 việc/tuần), trước p09 (1 việc hôm nay)
  var recIds = sug.recommended.map(function (c) { return c.id; });
  var idx13 = recIds.indexOf('p13');
  var idx10 = recIds.indexOf('p10');
  var idx09 = recIds.indexOf('p09');
  var idxNco = recIds.indexOf('p04');
  assert(idx13 < idx10, 'Unassigned CS must rank before CS assigned this week');
  assert(idx10 < idx09, 'CS assigned earlier in week must rank before CS already assigned today');
  assert(idx09 < idxNco, 'All available Soldiers must rank before NCOs');
});

// 57. Giao việc cho Sĩ quan vẫn hợp lệ và thống kê đầy đủ theo Tuần (T2-CN) & Tháng
test('57. Manual Officer assignment and Weekly (Mon-Sun) / Monthly task summary', function () {
  var st = State.createDefaultState(2026, 12);
  var tk1 = Tasks.ensureOrCreateTask(st, 'Tưới cây').task;
  var tk2 = Tasks.ensureOrCreateTask(st, 'Kiểm tra kho').task;

  // Tuần chứa 17/12/2026 (Thứ 5) là 14/12 (T2) -> 20/12 (CN)
  var wr = Tasks.getWeekRange('2026-12-17');
  assert.strictEqual(wr.startISO, '2026-12-14');
  assert.strictEqual(wr.endISO, '2026-12-20');

  st.taskAssignments = [
    { id: 'a1', date: '2026-12-10', taskId: tk1.id, taskName: tk1.name, memberIds: ['p09'], timeSlotScope: 'morning', note: '', createdAt: '' },
    { id: 'a2', date: '2026-12-17', taskId: tk1.id, taskName: tk1.name, memberIds: ['p09', 'p10'], timeSlotScope: 'afternoon', note: '', createdAt: '' },
    { id: 'a3', date: '2026-12-17', taskId: tk2.id, taskName: tk2.name, memberIds: ['p01'], timeSlotScope: 'morning', note: 'Trực chỉ huy', createdAt: '' }
  ];

  var weekSum = Tasks.computeTaskSummary({ state: st, scope: 'week', anchorDateStr: '2026-12-17' });
  assert.strictEqual(weekSum.assignments.length, 2);
  var row09Week = weekSum.rows.find(function (r) { return r.id === 'p09'; });
  var row01Week = weekSum.rows.find(function (r) { return r.id === 'p01'; });
  assert.strictEqual(row09Week.totalCount, 1);
  assert.strictEqual(row01Week.totalCount, 1);
  assert.strictEqual(row01Week.balanceStatus, 'officer_separate');

  var monthSum = Tasks.computeTaskSummary({ state: st, scope: 'month', year: 2026, month: 12 });
  assert.strictEqual(monthSum.assignments.length, 3);
  var row09Month = monthSum.rows.find(function (r) { return r.id === 'p09'; });
  assert.strictEqual(row09Month.totalCount, 2);
});

// 58. Hard delete quân nhân đồng thời dọn dẹp taskAssignments & Export CSV công việc
test('58. Hard delete cleans taskAssignments and Export.buildTasksCSV produces valid UTF-8 BOM CSV', function () {
  var st = State.createDefaultState(2026, 12);
  var tk = Tasks.ensureOrCreateTask(st, 'Quét dọn').task;
  st.taskAssignments = [
    { id: 'x1', date: '2026-12-17', taskId: tk.id, taskName: tk.name, memberIds: ['p09', 'p10'], timeSlotScope: 'morning', note: '', createdAt: '' },
    { id: 'x2', date: '2026-12-17', taskId: tk.id, taskName: tk.name, memberIds: ['p09'], timeSlotScope: 'afternoon', note: '', createdAt: '' }
  ];

  var csv = Export.buildTasksCSV({ state: st, scope: 'week', anchorDateStr: '2026-12-17', year: 2026, month: 12 });
  assert.strictEqual(csv.charCodeAt(0), 0xFEFF);
  assert(csv.indexOf('Quét dọn') !== -1);
  assert(csv.indexOf('Đỗ Quang Huy') !== -1);

  Personnel.hardDeleteMember(st, 'p09');
  assert.strictEqual(st.taskAssignments.length, 1);
  assert.deepStrictEqual(st.taskAssignments[0].memberIds, ['p10']);
});

(function runAsyncTests() {
  var chain = Promise.resolve();
  for (var i = 0; i < asyncQueue.length; i++) {
    (function (item) {
      chain = chain.then(function () {
        return Promise.resolve().then(item.fn).then(function () {
          passed++;
          console.log('[PASS] ' + item.name);
        }, function (err) {
          failed++;
          console.error('[FAIL] ' + item.name + ' -> ' + (err && err.message ? err.message : String(err)));
        });
      });
    })(asyncQueue[i]);
  }
  chain.then(function () {
    console.log('\n--- KẾT QUẢ KIỂM THỬ: ' + passed + ' PASS / ' + failed + ' FAIL ---');
    if (failed > 0) {
      process.exit(1);
    }
  });
})();
