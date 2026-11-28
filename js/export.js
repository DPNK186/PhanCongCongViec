/**
 * export.js
 * Xuất/Nhập sao lưu JSON đầy đủ và xuất báo cáo CSV (UTF-8 BOM mở tiếng Việt chuẩn Excel),
 * gồm Ma trận lịch trực tháng, Bảng tổng hợp theo từng khung giờ × người và Bảng định mức.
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
    root.GuardApp.Export = factory(
      root.GuardApp.Constants,
      root.GuardApp.State,
      root.GuardApp.Scheduler
    );
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, State, Scheduler) {
  'use strict';

  function csvEscape(val) {
    var s = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function csvRow(arr) {
    return arr.map(csvEscape).join(',');
  }

  function triggerDownload(filename, content, mimeType) {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return false;
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return true;
  }

  function exportJSON(state) {
    var payload = Object.assign({}, state, {
      exportedAt: new Date().toISOString()
    });
    var now = new Date();
    var fname = 'lich-truc-backup-'
      + now.getFullYear() + '-'
      + State.pad2(now.getMonth() + 1) + '-'
      + State.pad2(now.getDate()) + '.json';
    return triggerDownload(fname, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  }

  function parseAndValidateImportJSON(jsonText) {
    try {
      var raw = JSON.parse(jsonText);
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.personnel)) {
        return {
          ok: false,
          error: 'Tệp JSON không đúng cấu trúc sao lưu của ứng dụng (thiếu danh sách personnel).'
        };
      }
      var clean = State.sanitizeState(raw);
      return { ok: true, state: clean };
    } catch (e) {
      return { ok: false, error: 'Lỗi đọc JSON: ' + e.message };
    }
  }

  function buildCSVContent(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var stats = params.stats || Scheduler.computeFairnessStats({ state: state, year: year, month: month });
    var schedule = State.getMonthSchedule(state, year, month);
    var entries = schedule.entries || {};
    var activeSlots = stats.activeSlots;
    var lines = [];

    lines.push(csvRow(['BÁO CÁO LỊCH TRỰC & PHÂN TÍCH CÔNG BẰNG THÁNG ' + State.pad2(month) + '/' + year]));
    lines.push(csvRow(['Quân số đơn vị', state.personnel.length, 'Quân số hoạt động tháng', stats.activeMemberCount, 'Chỉ số công bằng (%)', stats.fairnessIndex]));
    lines.push('');

    // Phần 1: Ma trận lịch trực
    lines.push(csvRow(['1. MA TRẬN LỊCH TRỰC THÁNG ' + State.pad2(month) + '/' + year]));
    var header1 = ['Ngày', 'Thứ', 'Chẵn/Lẻ'];
    for (var s = 0; s < activeSlots.length; s++) {
      header1.push('Ca ' + activeSlots[s].id + ' (' + activeSlots[s].label + ')');
    }
    header1.push('Nghỉ phép / Công tác / Ngoài lịch gác');
    lines.push(csvRow(header1));

    for (var day = 1; day <= stats.daysInMonth; day++) {
      var dateStr = State.formatDateISO(year, month, day);
      var row = [
        State.pad2(day) + '/' + State.pad2(month) + '/' + year,
        State.getWeekdayLabel(year, month, day),
        day % 2 === 0 ? 'Chẵn' : 'Lẻ'
      ];
      for (var si = 0; si < activeSlots.length; si++) {
        var ent = entries[State.entryKey(day, activeSlots[si].id)];
        var mStat = ent && ent.memberId ? stats.memberMap[ent.memberId] : null;
        var cellText = mStat ? mStat.name : 'CHƯA PHÂN';
        if (ent && ent.forced) cellText += ' [Ghi đè]';
        else if (ent && ent.relaxedRest) cellText += ' [Nghỉ ngắn]';
        row.push(cellText);
      }
      var absNotes = [];
      for (var pi = 0; pi < state.personnel.length; pi++) {
        var p = state.personnel[pi];
        var ds = State.getMemberDutyStatusOnDate(p, dateStr);
        if (!ds.inRoster) {
          absNotes.push(p.name + ' (Ngoài TG gác)');
        } else {
          var ab = State.getMemberAbsenceOnDate(state.absences || [], p.id, dateStr);
          if (ab) {
            absNotes.push(p.name + ' (' + (ab.type === 'duty' ? 'Công tác' : 'Phép') + ')');
          }
        }
      }
      row.push(absNotes.join('; '));
      lines.push(csvRow(row));
    }

    lines.push('');
    // Phần 2: Bảng tổng hợp các ca đã gác theo từng khung giờ × từng quân nhân
    lines.push(csvRow(['2. BẢNG TỔNG HỢP CÁC CA ĐÃ GÁC THEO KHUNG GIỜ (SO SÁNH CÔNG BẰNG)']));
    var header2 = ['Quân nhân', 'Nhóm'];
    for (var s2 = 0; s2 < activeSlots.length; s2++) {
      header2.push('Ca ' + activeSlots[s2].id + ' (' + activeSlots[s2].label + ') [Ca / Giờ]');
    }
    header2.push('Tổng ca', 'Định mức ca', 'Tổng giờ', 'Định mức giờ', 'Chênh lệch ca');
    lines.push(csvRow(header2));

    for (var mIdx = 0; mIdx < stats.members.length; mIdx++) {
      var ms = stats.members[mIdx];
      var grp = Constants.GROUPS[ms.group] ? Constants.GROUPS[ms.group].shortLabel : ms.group;
      var row2 = [ms.name, grp];
      for (var s3 = 0; s3 < activeSlots.length; s3++) {
        var slotInfo = ms.bySlot[activeSlots[s3].id];
        row2.push(slotInfo.count + ' ca (' + slotInfo.hours.toFixed(1) + 'h)');
      }
      row2.push(
        ms.actualShifts,
        ms.targetShifts.toFixed(2),
        ms.actualHours.toFixed(1),
        ms.targetHours.toFixed(1),
        (ms.deltaShifts >= 0 ? '+' : '') + ms.deltaShifts.toFixed(2)
      );
      lines.push(csvRow(row2));
    }

    lines.push('');
    // Phần 3: Bảng định mức & trừ phép/công tác
    lines.push(csvRow(['3. BẢNG ĐỊNH MỨC QUY ĐỔI & CÔNG BẰNG (ĐÃ TRỪ PHÉP / CÔNG TÁC / NGOÀI THỜI GIAN GÁC)']));
    lines.push(csvRow([
      'Quân nhân', 'Nhóm', 'Bắt đầu gác', 'Kết thúc gác',
      'Ngày khả dụng', 'Nghỉ phép', 'Công tác', 'Ngoài TG gác',
      'Định mức ca', 'Thực tế ca', 'Chênh lệch', 'Ca Ngày', 'Ca Chiều/Tối', 'Ca Đêm', 'Tổng giờ'
    ]));
    for (var m3 = 0; m3 < stats.members.length; m3++) {
      var st = stats.members[m3];
      var gLabel = Constants.GROUPS[st.group] ? Constants.GROUPS[st.group].label : st.group;
      lines.push(csvRow([
        st.name,
        gLabel,
        st.member.dutyStartDate ? State.formatDateVN(st.member.dutyStartDate) : '-',
        st.member.dutyEndDate ? State.formatDateVN(st.member.dutyEndDate) : '-',
        st.activeDays,
        st.leaveDays,
        st.dutyDays,
        st.inactiveDays,
        st.targetShifts.toFixed(2),
        st.actualShifts,
        (st.deltaShifts >= 0 ? '+' : '') + st.deltaShifts.toFixed(2),
        st.actualDay,
        st.actualEvening,
        st.actualNight,
        st.actualHours.toFixed(1)
      ]));
    }

    return '\uFEFF' + lines.join('\r\n');
  }

  function exportCSV(params) {
    var csv = buildCSVContent(params);
    var fname = 'bao-cao-lich-truc-' + params.year + '-' + State.pad2(params.month) + '.csv';
    return triggerDownload(fname, csv, 'text/csv;charset=utf-8');
  }

  return {
    exportJSON: exportJSON,
    parseAndValidateImportJSON: parseAndValidateImportJSON,
    buildCSVContent: buildCSVContent,
    exportCSV: exportCSV
  };
});
