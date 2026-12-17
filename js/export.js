/**
 * export.js
 * Xuất/Nhập sao lưu JSON, xuất báo cáo CSV tổng hợp & xuất/nhập CSV độc lập theo từng menu
 * (Lịch gác, Tổng hợp theo khung giờ, Định mức công bằng, Quân nhân mass-edit, Nghỉ phép/Công tác).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./constants.js'),
      require('./state.js'),
      require('./personnel.js'),
      require('./scheduler.js'),
      require('./tasks.js')
    );
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Export = factory(
      root.GuardApp.Constants,
      root.GuardApp.State,
      root.GuardApp.Personnel,
      root.GuardApp.Scheduler,
      root.GuardApp.Tasks
    );
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, State, Personnel, Scheduler, Tasks) {
  'use strict';

  var DEFAULT_CSV_DELIMITER = ';';

  function csvEscape(val) {
    var s = val === null || val === undefined ? '' : String(val);
    if (/[";,\r\n\t]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function csvRow(arr, delimiter) {
    var sep = delimiter || DEFAULT_CSV_DELIMITER;
    return arr.map(csvEscape).join(sep);
  }

  function detectCSVDelimiter(cleanText) {
    var firstLine = '';
    var inQ = false;
    for (var i = 0; i < cleanText.length; i++) {
      var c = cleanText[i];
      if (c === '"') inQ = !inQ;
      else if ((c === '\r' || c === '\n') && !inQ) break;
      firstLine += c;
    }
    var countSemi = 0;
    var countComma = 0;
    var countTab = 0;
    inQ = false;
    for (var j = 0; j < firstLine.length; j++) {
      var ch = firstLine[j];
      if (ch === '"') inQ = !inQ;
      else if (!inQ) {
        if (ch === ';') countSemi++;
        else if (ch === ',') countComma++;
        else if (ch === '\t') countTab++;
      }
    }
    if (countSemi >= countComma && countSemi > 0 && countSemi >= countTab) return ';';
    if (countTab > countComma && countTab > countSemi) return '\t';
    return ',';
  }

  /**
   * Bộ đọc CSV chuẩn RFC-4180: hỗ trợ UTF-8 BOM, tự nhận diện dấu phân cách (';', ',', Tab),
   * bỏ qua dòng chỉ thị 'sep=...' nếu có, xử lý dấu ngoặc kép và CRLF/LF.
   */
  function parseCSV(text) {
    if (!text || typeof text !== 'string') return [];
    var clean = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    clean = clean.replace(/^sep=[,;\t]\r?\n/i, '');
    var delim = detectCSVDelimiter(clean);
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;

    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delim) {
          row.push(field);
          field = '';
        } else if (ch === '\r') {
          if (clean[i + 1] === '\n') i++;
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter(function (r) {
      return r.some(function (cell) { return String(cell).trim() !== ''; });
    });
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

  /* ===================== CÁC HÀM BUILD CSV ĐỘC LẬP ===================== */

  function appendScheduleLines(lines, state, year, month, stats) {
    var schedule = State.getMonthSchedule(state, year, month);
    var entries = schedule.entries || {};
    var activeSlots = stats.activeSlots;

    var header = ['Ngày', 'Thứ', 'Chẵn/Lẻ'];
    for (var s = 0; s < activeSlots.length; s++) {
      header.push('Ca ' + activeSlots[s].id + ' (' + activeSlots[s].label + ')');
    }
    header.push('Nghỉ phép / Công tác / Ngoài lịch gác');
    lines.push(csvRow(header));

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
  }

  function appendSlotSummaryLines(lines, state, stats, scope) {
    var isCum = scope === 'cumulative';
    var activeSlots = stats.activeSlots;
    var rowsData = stats.members;
    var slotStats = stats.slotStats;

    if (isCum) {
      var cum = Scheduler.computeCumulativeSlotSummary(state, null, { untilDateISO: stats && stats.untilDateISO ? stats.untilDateISO : null });
      rowsData = cum.members;
      slotStats = cum.slotStats;
      var cumSuffix = (stats && stats.untilDateISO) ? (' — đến hết ' + State.formatDateVN(stats.untilDateISO)) : '';
      lines.push(csvRow(['PHẠM VI', 'Tích lũy ' + cum.monthsIncluded.length + ' tháng (' + cum.monthsIncluded.join(', ') + ')' + cumSuffix]));
    } else {
      var mSuffix = (stats && stats.untilDateISO) ? (' — đến hết ' + State.formatDateVN(stats.untilDateISO) + ' (' + stats.effectiveDays + '/' + stats.daysInMonth + ' ngày)') : '';
      lines.push(csvRow(['PHẠM VI', 'Tháng ' + State.pad2(stats.month) + '/' + stats.year + mSuffix]));
    }

    var header = ['Quân nhân', 'Nhóm'];
    for (var s = 0; s < activeSlots.length; s++) {
      header.push('Ca ' + activeSlots[s].id + ' (' + activeSlots[s].label + ') [Ca / Giờ]');
    }
    header.push('Tổng ca', 'Định mức ca', 'Tổng giờ', 'Định mức giờ', 'Chênh lệch ca');
    lines.push(csvRow(header));

    for (var i = 0; i < rowsData.length; i++) {
      var row = rowsData[i];
      var grp = Constants.GROUPS[row.group] ? Constants.GROUPS[row.group].shortLabel : row.group;
      var tShifts = isCum ? row.totalTargetShifts : row.targetShifts;
      var tHours = isCum ? row.totalTargetHours : row.targetHours;
      var out = [row.name, grp];
      for (var si = 0; si < activeSlots.length; si++) {
        var info = row.bySlot[activeSlots[si].id];
        out.push(info.count + ' ca (' + info.hours.toFixed(1) + 'h)');
      }
      out.push(
        row.actualShifts,
        tShifts.toFixed(2),
        row.actualHours.toFixed(1),
        tHours.toFixed(1),
        (row.deltaShifts >= 0 ? '+' : '') + row.deltaShifts.toFixed(2)
      );
      lines.push(csvRow(out));
    }

    var avgRow = ['TB / quân nhân', '-'];
    var minMaxRow = ['Min - Max', '-'];
    for (var fi = 0; fi < activeSlots.length; fi++) {
      var st = slotStats[activeSlots[fi].id];
      avgRow.push(st.avgCount.toFixed(1) + ' ca (' + st.avgHours.toFixed(1) + 'h)');
      minMaxRow.push(st.minCount + ' - ' + st.maxCount + ' ca');
    }
    lines.push(csvRow(avgRow));
    lines.push(csvRow(minMaxRow));
  }

  function appendFairnessLines(lines, stats) {
    lines.push(csvRow([
      'Quân nhân', 'Nhóm', 'Bắt đầu gác', 'Kết thúc gác',
      'Ngày khả dụng', 'Nghỉ phép', 'Công tác', 'Ngoài TG gác',
      'Định mức ca', 'Thực tế ca', 'Chênh lệch', 'Ca Ngày', 'Ca Chiều/Tối', 'Ca Đêm', 'Tổng giờ'
    ]));
    for (var i = 0; i < stats.members.length; i++) {
      var st = stats.members[i];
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
  }

  /**
   * 1. CSV Tổng hợp đầy đủ (nút Sao lưu/Báo cáo chung trên Topbar)
   */
  function buildCSVContent(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var stats = params.stats || Scheduler.computeFairnessStats({ state: state, year: year, month: month });
    var lines = [];

    lines.push(csvRow(['BÁO CÁO LỊCH TRỰC & PHÂN TÍCH CÔNG BẰNG THÁNG ' + State.pad2(month) + '/' + year]));
    lines.push(csvRow(['Quân số đơn vị', state.personnel.length, 'Quân số hoạt động tháng', stats.activeMemberCount, 'Chỉ số công bằng (%)', stats.fairnessIndex]));
    lines.push('');

    lines.push(csvRow(['1. MA TRẬN LỊCH TRỰC THÁNG ' + State.pad2(month) + '/' + year]));
    appendScheduleLines(lines, state, year, month, stats);
    lines.push('');

    lines.push(csvRow(['2. BẢNG TỔNG HỢP CÁC CA ĐÃ GÁC THEO KHUNG GIỜ (SO SÁNH CÔNG BẰNG)']));
    appendSlotSummaryLines(lines, state, stats, 'month');
    lines.push('');

    lines.push(csvRow(['3. BẢNG ĐỊNH MỨC QUY ĐỔI & CÔNG BẰNG (ĐÃ TRỪ PHÉP / CÔNG TÁC / NGOÀI THỜI GIAN GÁC)']));
    appendFairnessLines(lines, stats);

    return '\uFEFF' + lines.join('\r\n');
  }

  /**
   * 2. CSV độc lập Menu 1: Chỉ Ma trận Lịch gác tháng
   */
  function buildScheduleCSV(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var stats = params.stats || Scheduler.computeFairnessStats({ state: state, year: year, month: month });
    var lines = [];
    lines.push(csvRow(['LỊCH GÁC THÁNG ' + State.pad2(month) + '/' + year]));
    appendScheduleLines(lines, state, year, month, stats);
    return '\uFEFF' + lines.join('\r\n');
  }

  /**
   * 3. CSV độc lập Menu 2A: Bảng Tổng hợp theo từng khung giờ (Tháng hoặc Tích lũy)
   */
  function buildSlotComparisonCSV(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var scope = params.scope === 'cumulative' ? 'cumulative' : 'month';
    var stats = params.stats || Scheduler.computeFairnessStats({ state: state, year: year, month: month });
    var lines = [];
    lines.push(csvRow(['BẢNG TỔNG HỢP CÁC CA ĐÃ GÁC THEO KHUNG GIỜ × QUÂN NHÂN']));
    appendSlotSummaryLines(lines, state, stats, scope);
    return '\uFEFF' + lines.join('\r\n');
  }

  /**
   * 4. CSV độc lập Menu 2B: Bảng Định mức quy đổi & Chênh lệch
   */
  function buildFairnessCSV(params) {
    var state = params.state;
    var year = params.year;
    var month = params.month;
    var stats = params.stats || Scheduler.computeFairnessStats({ state: state, year: year, month: month });
    var lines = [];
    lines.push(csvRow(['BẢNG ĐỊNH MỨC QUY ĐỔI & CÔNG BẰNG THÁNG ' + State.pad2(month) + '/' + year]));
    lines.push(csvRow(['Chỉ số công bằng (%)', stats.fairnessIndex, 'Độ lệch chuẩn (ca)', stats.stdDevShifts.toFixed(2)]));
    appendFairnessLines(lines, stats);
    return '\uFEFF' + lines.join('\r\n');
  }

  /**
   * 5. CSV độc lập Menu 3A: Danh sách Quân nhân (Tiếng Việt dễ đọc, phân tách rõ Active / Inactive / Đã xóa,
   * giữ nguyên Unique ID kể cả người đã xóa và bảo toàn các cột thông tin mở rộng meta).
   */
  function collectExtraMetaColumns(list) {
    var cols = [];
    var seen = {};
    var reg = Constants.PERSONNEL_EXTRA_FIELDS || [];
    for (var i = 0; i < reg.length; i++) {
      cols.push({ key: reg[i].key, label: reg[i].label });
      seen[reg[i].key] = true;
    }
    for (var j = 0; j < list.length; j++) {
      var meta = list[j] && list[j].meta;
      if (!meta || typeof meta !== 'object') continue;
      var mKeys = Object.keys(meta);
      for (var k = 0; k < mKeys.length; k++) {
        if (!seen[mKeys[k]]) {
          seen[mKeys[k]] = true;
          cols.push({ key: mKeys[k], label: mKeys[k] });
        }
      }
    }
    return cols;
  }

  function formatMemberCSVRow(m, extraCols) {
    var grpObj = Constants.GROUPS[m.group] || Constants.GROUPS.standard;
    var rankKey = Personnel && typeof Personnel.getMemberRank === 'function' ? Personnel.getMemberRank(m) : (m.rank || 'soldier');
    var rankObj = (Constants.RANKS && Constants.RANKS[rankKey]) || { label: 'Chiến sĩ' };
    var allowedStr = Array.isArray(m.allowedSlotIds) && m.allowedSlotIds.length > 0
      ? m.allowedSlotIds.join(',')
      : '';
    var stKey = Personnel ? Personnel.getMemberStatus(m) : (m.status || 'active');
    var stObj = (Constants.PERSONNEL_STATUSES && Constants.PERSONNEL_STATUSES[stKey]) || { label: 'Đang gác' };
    var row = [
      m.id,
      m.name,
      rankObj.label,
      grpObj.shortLabel,
      allowedStr,
      stObj.label,
      m.dutyStartDate || '',
      m.dutyEndDate || '',
      m.note || ''
    ];
    var meta = (m && m.meta && typeof m.meta === 'object') ? m.meta : {};
    for (var i = 0; i < extraCols.length; i++) {
      row.push(meta[extraCols[i].key] || '');
    }
    return csvRow(row);
  }

  function buildPersonnelCSV(state) {
    var list = (state && state.personnel) || [];
    var extraCols = collectExtraMetaColumns(list);
    var header = ['id', 'Họ và tên', 'Đối tượng', 'Nhóm', 'Ca đảm nhiệm', 'Trạng thái', 'Bắt đầu gác', 'Kết thúc gác', 'Ghi chú'];
    for (var c = 0; c < extraCols.length; c++) {
      header.push(extraCols[c].label);
    }

    var sorted = Personnel
      ? Personnel.sortPersonnelForDisplay(list)
      : { active: list, inactive: [], deleted: [] };

    var lines = [];
    lines.push(csvRow(header));

    for (var i = 0; i < sorted.active.length; i++) {
      lines.push(formatMemberCSVRow(sorted.active[i], extraCols));
    }

    if (sorted.inactive.length > 0) {
      lines.push('');
      lines.push(csvRow(['# --- NHÓM NGỪNG GÁC (INACTIVE) ---']));
      for (var j = 0; j < sorted.inactive.length; j++) {
        lines.push(formatMemberCSVRow(sorted.inactive[j], extraCols));
      }
    }

    if (sorted.deleted.length > 0) {
      lines.push('');
      lines.push(csvRow(['# --- ĐÃ XÓA (GIỮ MÃ ID VÀ LỊCH SỬ) ---']));
      for (var k = 0; k < sorted.deleted.length; k++) {
        lines.push(formatMemberCSVRow(sorted.deleted[k], extraCols));
      }
    }

    return '\uFEFF' + lines.join('\r\n');
  }

  function normalizeImportedGroup(rawGroup) {
    var s = String(rawGroup || '').trim().toLowerCase();
    if (!s) return 'standard';
    if (s === 'family_even' || s.indexOf('chẵn') !== -1 || s.indexOf('chan') !== -1 || s === 'even') {
      return 'family_even';
    }
    if (s === 'family_odd' || s.indexOf('lẻ') !== -1 || s.indexOf('le') !== -1 || s === 'odd') {
      return 'family_odd';
    }
    return 'standard';
  }

  function normalizeImportedRank(rawRank) {
    if (Personnel && typeof Personnel.normalizeRank === 'function') {
      return Personnel.normalizeRank(rawRank);
    }
    var s = String(rawRank || '').trim().toLowerCase();
    if (s === 'officer' || s === 'sq' || s.indexOf('sĩ quan') !== -1 || s.indexOf('si quan') !== -1) return 'officer';
    if (s === 'nco' || s === 'qncn' || s.indexOf('chuyên nghiệp') !== -1) return 'nco';
    return 'soldier';
  }

  function parseImportedAllowedSlots(rawSlots, rank) {
    var s = String(rawSlots || '').trim();
    if (!s || s === '-' || s.toLowerCase() === 'mặc định' || s.toLowerCase() === 'all') return null;
    var parts = s.split(/[,\s;]+/);
    var ids = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].replace(/^ca\s*/i, '').trim();
      if (!p) continue;
      var rangeMatch = /^(\d+)\s*[-–]\s*(\d+)$/.exec(p);
      if (rangeMatch) {
        var a = parseInt(rangeMatch[1], 10);
        var b = parseInt(rangeMatch[2], 10);
        if (!isNaN(a) && !isNaN(b) && a <= b) {
          for (var n = a; n <= b; n++) ids.push(n);
        }
      } else {
        var num = parseInt(p, 10);
        if (!isNaN(num)) ids.push(num);
      }
    }
    return State.sanitizeAllowedSlotIds(ids, rank);
  }

  function normalizeImportedStatus(rawStatus) {
    if (Personnel && typeof Personnel.normalizeStatus === 'function') {
      return Personnel.normalizeStatus(rawStatus);
    }
    var s = String(rawStatus || '').trim().toLowerCase();
    if (s === 'deleted' || s.indexOf('xóa') !== -1 || s.indexOf('xoa') !== -1) return 'deleted';
    if (s === 'inactive' || s.indexOf('ngừng') !== -1 || s.indexOf('ngung') !== -1) return 'inactive';
    return 'active';
  }

  function normalizeImportedDate(rawDate) {
    var s = String(rawDate || '').trim();
    if (!s || s === '-') return '';
    if (State.parseDateISO(s)) return s;
    var dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
    if (dmy) {
      var iso = dmy[3] + '-' + State.pad2(parseInt(dmy[2], 10)) + '-' + State.pad2(parseInt(dmy[1], 10));
      if (State.parseDateISO(iso)) return iso;
    }
    return '';
  }

  function matchExtraFieldKey(rawHeader) {
    var norm = String(rawHeader || '').trim().toLowerCase();
    var reg = Constants.PERSONNEL_EXTRA_FIELDS || [];
    for (var i = 0; i < reg.length; i++) {
      var aliases = reg[i].aliases || [];
      if (norm === reg[i].key.toLowerCase() || norm === reg[i].label.toLowerCase() || aliases.indexOf(norm) !== -1) {
        return reg[i].key;
      }
    }
    return String(rawHeader || '').trim();
  }

  function applyPersonnelImportPlan(existingPersonnel, parsedRows, duplicateResolutions, options) {
    var opts = options || {};
    var replaceSamples = Boolean(opts.replaceSampleRoster);
    var minSeq = typeof opts.minSeq === 'number' ? opts.minSeq : 0;

    var nextList = replaceSamples ? [] : State.cloneDeep(existingPersonnel || []);
    if (replaceSamples) {
      minSeq = 0;
    }

    var idxById = {};
    for (var i = 0; i < nextList.length; i++) {
      idxById[nextList[i].id] = i;
    }

    var resolutions = duplicateResolutions || {};
    var updatedCount = 0;
    var addedCount = 0;
    var mergedCount = 0;
    var inactiveCount = 0;
    var deletedCount = 0;
    var purgedSampleCount = replaceSamples ? (existingPersonnel || []).length : 0;

    for (var r = 0; r < parsedRows.length; r++) {
      var item = parsedRows[r];
      var res = resolutions[item.rowIndex];
      var target = null;

      if (item.rawId && idxById[item.rawId] !== undefined) {
        target = nextList[idxById[item.rawId]];
        updatedCount++;
      } else if (!replaceSamples && res && res.mode === 'merge' && res.targetId && idxById[res.targetId] !== undefined) {
        target = nextList[idxById[res.targetId]];
        mergedCount++;
      }

      if (target) {
        target.name = item.name;
        target.group = item.group;
        if (item.hasRankCol) {
          target.rank = item.rank;
        }
        var effRank = target.rank || 'soldier';
        if (item.hasAllowedSlotsCol) {
          target.allowedSlotIds = State.sanitizeAllowedSlotIds(item.allowedSlotIds, effRank);
        } else if (item.hasRankCol) {
          target.allowedSlotIds = State.sanitizeAllowedSlotIds(target.allowedSlotIds, effRank);
        }
        target.status = item.hasStatusCol ? item.status : (target.status || 'active');
        if (res && res.mode === 'merge' && !item.hasStatusCol && target.status !== 'active') {
          target.status = 'active';
        }
        target.dutyStartDate = item.dutyStartDate;
        target.dutyEndDate = item.dutyEndDate;
        target.note = item.note;
        if (item.meta && Object.keys(item.meta).length > 0) {
          target.meta = Personnel
            ? Personnel.sanitizeMeta(Object.assign({}, target.meta || {}, item.meta))
            : Object.assign({}, target.meta || {}, item.meta);
        }
        if (target.status === 'inactive') inactiveCount++;
        else if (target.status === 'deleted') deletedCount++;
      } else {
        var newId = (item.rawId && idxById[item.rawId] === undefined)
          ? item.rawId
          : (Personnel ? Personnel.nextPersonnelId(nextList, minSeq) : State.generateId('p'));
        idxById[newId] = nextList.length;
        var finalStatus = item.hasStatusCol ? item.status : 'active';
        var finalRank = item.hasRankCol ? item.rank : 'soldier';
        var finalAllowed = item.hasAllowedSlotsCol
          ? State.sanitizeAllowedSlotIds(item.allowedSlotIds, finalRank)
          : null;
        nextList.push({
          id: newId,
          name: item.name,
          group: item.group,
          rank: finalRank,
          allowedSlotIds: finalAllowed,
          status: finalStatus,
          dutyStartDate: item.dutyStartDate,
          dutyEndDate: item.dutyEndDate,
          note: item.note,
          meta: Personnel ? Personnel.sanitizeMeta(item.meta || {}) : (item.meta || {})
        });
        addedCount++;
        if (finalStatus === 'inactive') inactiveCount++;
        else if (finalStatus === 'deleted') deletedCount++;
      }
    }

    return {
      ok: true,
      personnel: nextList,
      updatedCount: updatedCount,
      addedCount: addedCount,
      mergedCount: mergedCount,
      inactiveCount: inactiveCount,
      deletedCount: deletedCount,
      purgedSampleCount: purgedSampleCount
    };
  }

  /**
   * Nhập CSV quân nhân: bỏ qua dòng trống & dòng phân cách '# --- ... ---',
   * nhận diện tiếng Việt/tiếng Anh cho nhóm & trạng thái, bảo toàn cột mở rộng vào member.meta,
   * phát hiện trùng tên để hộp thoại xác nhận hỏi người dùng.
   */
  function parsePersonnelCSV(csvText, existingPersonnel) {
    var allRows = parseCSV(csvText);
    var rows = allRows.filter(function (r) {
      var first = String(r[0] || '').trim();
      return first !== '' ? first.charAt(0) !== '#' : r.some(function (cell) {
        var t = String(cell || '').trim();
        return t !== '' && t.charAt(0) !== '#';
      });
    });

    if (rows.length === 0) {
      return { ok: false, error: 'Tệp CSV trống hoặc không có dữ liệu hợp lệ.' };
    }

    var rawHeader = rows[0].map(function (h) { return String(h || '').trim(); });
    var header = rawHeader.map(function (h) { return h.toLowerCase(); });
    var colIdx = { id: -1, name: -1, rank: -1, group: -1, allowedSlots: -1, status: -1, start: -1, end: -1, note: -1 };
    var extraColMap = [];

    for (var c = 0; c < header.length; c++) {
      var h = header[c];
      if (h === 'id' || h === 'mã' || h === 'ma' || h === 'mã quân nhân') colIdx.id = c;
      else if (h === 'name' || h === 'họ và tên' || h === 'họ tên' || h === 'tên') colIdx.name = c;
      else if (h === 'rank' || h === 'đối tượng' || h === 'doi tuong' || h === 'cấp bậc' || h === 'cap bac' || h === 'nhóm đối tượng') colIdx.rank = c;
      else if (h === 'group' || h === 'nhóm' || h === 'nhóm khu gia đình') colIdx.group = c;
      else if (h === 'allowedslotids' || h === 'ca đảm nhiệm' || h === 'ca dam nhiem' || h === 'ca trực' || h === 'ca truc') colIdx.allowedSlots = c;
      else if (h === 'status' || h === 'trạng thái' || h === 'trang thai') colIdx.status = c;
      else if (h === 'dutystartdate' || h === 'bắt đầu gác' || h === 'ngày bắt đầu gác') colIdx.start = c;
      else if (h === 'dutyenddate' || h === 'kết thúc gác' || h === 'ngày kết thúc gác') colIdx.end = c;
      else if (h === 'note' || h === 'ghi chú') colIdx.note = c;
      else if (rawHeader[c]) {
        extraColMap.push({ index: c, key: matchExtraFieldKey(rawHeader[c]), label: rawHeader[c] });
      }
    }

    var startRow = 1;
    if (colIdx.name === -1) {
      extraColMap = [];
      if (rows[0].length >= 2) {
        colIdx = { id: 0, name: 1, rank: -1, group: 2, allowedSlots: -1, status: -1, start: 3, end: 4, note: 5 };
        startRow = 0;
      } else {
        return { ok: false, error: 'Không tìm thấy cột "name" (hoặc "Họ và tên") trong tệp CSV.' };
      }
    }

    var existingList = existingPersonnel || [];
    var existingById = {};
    for (var ei = 0; ei < existingList.length; ei++) {
      existingById[existingList[ei].id] = existingList[ei];
    }

    var parsedRows = [];
    var duplicateWarnings = [];
    var skippedCount = 0;

    for (var r = startRow; r < rows.length; r++) {
      var cells = rows[r];
      var rawId = colIdx.id >= 0 ? String(cells[colIdx.id] || '').trim() : '';
      var rawName = colIdx.name >= 0 ? String(cells[colIdx.name] || '').trim() : '';
      if (!rawName) {
        skippedCount++;
        continue;
      }
      var group = normalizeImportedGroup(colIdx.group >= 0 ? cells[colIdx.group] : '');
      var hasRankCol = colIdx.rank >= 0 && String(cells[colIdx.rank] || '').trim() !== '';
      var rank = hasRankCol ? normalizeImportedRank(cells[colIdx.rank]) : 'soldier';
      var hasAllowedSlotsCol = colIdx.allowedSlots >= 0;
      var allowedSlotIds = hasAllowedSlotsCol ? parseImportedAllowedSlots(cells[colIdx.allowedSlots], rank) : null;
      var hasStatusCol = colIdx.status >= 0 && String(cells[colIdx.status] || '').trim() !== '';
      var status = hasStatusCol ? normalizeImportedStatus(cells[colIdx.status]) : 'active';
      var start = normalizeImportedDate(colIdx.start >= 0 ? cells[colIdx.start] : '');
      var end = normalizeImportedDate(colIdx.end >= 0 ? cells[colIdx.end] : '');
      if (start && end && start > end) {
        var tmp = start;
        start = end;
        end = tmp;
      }
      var note = colIdx.note >= 0 ? String(cells[colIdx.note] || '').trim() : '';

      var meta = {};
      for (var ec = 0; ec < extraColMap.length; ec++) {
        var val = String(cells[extraColMap[ec].index] || '').trim();
        if (val !== '') {
          meta[extraColMap[ec].key] = val;
        }
      }

      var rowObj = {
        rowIndex: r,
        rawId: rawId,
        name: rawName,
        group: group,
        rank: rank,
        hasRankCol: hasRankCol,
        allowedSlotIds: allowedSlotIds,
        hasAllowedSlotsCol: hasAllowedSlotsCol,
        status: status,
        hasStatusCol: hasStatusCol,
        dutyStartDate: start,
        dutyEndDate: end,
        note: note,
        meta: meta
      };
      parsedRows.push(rowObj);

      if ((!rawId || !existingById[rawId]) && Personnel) {
        var dups = Personnel.findDuplicateNames(existingList, rawName);
        if (dups.length > 0) {
          duplicateWarnings.push({
            rowIndex: r,
            incoming: rowObj,
            matches: dups
          });
        }
      }
    }

    if (parsedRows.length === 0) {
      return { ok: false, error: 'Không có dòng quân nhân hợp lệ nào được nhập.' };
    }

    var applied = applyPersonnelImportPlan(existingList, parsedRows, {});
    return {
      ok: true,
      personnel: applied.personnel,
      parsedRows: parsedRows,
      duplicateWarnings: duplicateWarnings,
      updatedCount: applied.updatedCount,
      addedCount: applied.addedCount,
      inactiveCount: applied.inactiveCount,
      deletedCount: applied.deletedCount,
      skippedCount: skippedCount
    };
  }

  /**
   * 6. CSV độc lập Menu 3B: Danh sách Nghỉ phép & Công tác
   */
  function buildAbsencesCSV(state) {
    var nameMap = {};
    var personnel = (state && state.personnel) || [];
    for (var i = 0; i < personnel.length; i++) {
      nameMap[personnel[i].id] = personnel[i].name;
    }
    var lines = [];
    lines.push(csvRow(['memberId', 'Quân nhân', 'Loại', 'Từ ngày', 'Đến ngày', 'Ghi chú']));
    var absences = (state && state.absences) || [];
    for (var j = 0; j < absences.length; j++) {
      var ab = absences[j];
      lines.push(csvRow([
        ab.memberId,
        nameMap[ab.memberId] || '',
        ab.type === 'duty' ? 'Công tác' : 'Nghỉ phép',
        ab.startDate ? State.formatDateVN(ab.startDate) : 'Không giới hạn',
        ab.endDate ? State.formatDateVN(ab.endDate) : 'Chưa xác định',
        ab.note || ''
      ]));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  function exportCSV(params) {
    var csv = buildCSVContent(params);
    var fname = 'bao-cao-lich-truc-' + params.year + '-' + State.pad2(params.month) + '.csv';
    return triggerDownload(fname, csv, 'text/csv;charset=utf-8');
  }

  function exportScheduleCSV(params) {
    var csv = buildScheduleCSV(params);
    var fname = 'lich-gac-' + params.year + '-' + State.pad2(params.month) + '.csv';
    return triggerDownload(fname, csv, 'text/csv;charset=utf-8');
  }

  function exportSlotComparisonCSV(params) {
    var csv = buildSlotComparisonCSV(params);
    var fname = params.scope === 'cumulative'
      ? 'tong-hop-gio-tich-luy.csv'
      : ('tong-hop-gio-' + params.year + '-' + State.pad2(params.month) + '.csv');
    return triggerDownload(fname, csv, 'text/csv;charset=utf-8');
  }

  function exportFairnessCSV(params) {
    var csv = buildFairnessCSV(params);
    var fname = 'dinh-muc-cong-bang-' + params.year + '-' + State.pad2(params.month) + '.csv';
    return triggerDownload(fname, csv, 'text/csv;charset=utf-8');
  }

  function exportPersonnelCSV(state) {
    var csv = buildPersonnelCSV(state);
    return triggerDownload('quan-nhan.csv', csv, 'text/csv;charset=utf-8');
  }

  function exportAbsencesCSV(state) {
    var csv = buildAbsencesCSV(state);
    return triggerDownload('nghi-phep-cong-tac.csv', csv, 'text/csv;charset=utf-8');
  }

  /**
   * 7. CSV độc lập Menu 3: Tổng hợp & Nhật ký phân công công việc
   */
  function buildTasksCSV(params) {
    var opts = params || {};
    var state = opts.state || {};
    var scope = opts.scope === 'month' ? 'month' : 'week';
    var anchorDateStr = opts.anchorDateStr || (Tasks ? Tasks.getTodayISO() : '');
    var summary = Tasks ? Tasks.computeTaskSummary({
      state: state,
      scope: scope,
      anchorDateStr: anchorDateStr,
      year: opts.year,
      month: opts.month,
      taskFilterKey: opts.taskFilterKey || '',
      rankFilter: opts.rankFilter || 'all'
    }) : { period: { label: '', startISO: '', endISO: '' }, rows: [], assignments: [] };

    var nameMap = {};
    var personnel = state.personnel || [];
    for (var i = 0; i < personnel.length; i++) {
      nameMap[personnel[i].id] = personnel[i].name;
    }

    var rankLabelMap = { soldier: 'Chiến sĩ', nco: 'QNCN', officer: 'Sĩ quan' };
    var lines = [];

    lines.push(csvRow(['# TỔNG HỢP CÔNG VIỆC (' + summary.period.label + ')']));
    lines.push(csvRow(['Mã QN', 'Họ và tên', 'Đối tượng', 'Tổng lượt', 'Chi tiết công việc', 'Lần gần nhất']));
    for (var r = 0; r < summary.rows.length; r++) {
      var row = summary.rows[r];
      var detailParts = Object.keys(row.byTask).map(function (tName) {
        return tName + ' (' + row.byTask[tName] + ')';
      });
      lines.push(csvRow([
        row.id,
        row.name,
        rankLabelMap[row.rank] || row.rank,
        row.totalCount,
        detailParts.join(', '),
        row.lastDate ? State.formatDateVN(row.lastDate) : ''
      ]));
    }

    lines.push('');
    lines.push(csvRow(['# NHẬT KÝ GIAO VIỆC THEO NGÀY (' + summary.period.label + ')']));
    lines.push(csvRow(['Ngày', 'Thứ', 'Công việc', 'Khung giờ', 'Quân nhân đảm nhiệm', 'Ghi chú']));
    for (var a = 0; a < summary.assignments.length; a++) {
      var asg = summary.assignments[a];
      var parsed = State.parseDateISO(asg.date);
      var wLabel = parsed ? State.getWeekdayLabel(parsed.year, parsed.month, parsed.day) : '';
      var scopeInfo = Tasks ? Tasks.getScopeInfo(asg.timeSlotScope, state) : { shortLabel: asg.timeSlotScope || '' };
      var mNames = (asg.memberIds || []).map(function (mid) { return nameMap[mid] || mid; }).join(', ');
      lines.push(csvRow([
        State.formatDateVN(asg.date),
        wLabel,
        asg.taskName,
        scopeInfo.shortLabel || scopeInfo.label || '',
        mNames,
        asg.note || ''
      ]));
    }

    return '\uFEFF' + lines.join('\r\n');
  }

  function exportTasksCSV(params) {
    var opts = params || {};
    var csv = buildTasksCSV(opts);
    var fname = opts.scope === 'month'
      ? ('cong-viec-thang-' + opts.year + '-' + State.pad2(opts.month) + '.csv')
      : ('cong-viec-tuan-' + (opts.anchorDateStr || 'hien-tai') + '.csv');
    return triggerDownload(fname, csv, 'text/csv;charset=utf-8');
  }

  return {
    parseCSV: parseCSV,
    exportJSON: exportJSON,
    parseAndValidateImportJSON: parseAndValidateImportJSON,
    buildCSVContent: buildCSVContent,
    buildScheduleCSV: buildScheduleCSV,
    buildSlotComparisonCSV: buildSlotComparisonCSV,
    buildFairnessCSV: buildFairnessCSV,
    buildPersonnelCSV: buildPersonnelCSV,
    parsePersonnelCSV: parsePersonnelCSV,
    applyPersonnelImportPlan: applyPersonnelImportPlan,
    buildAbsencesCSV: buildAbsencesCSV,
    buildTasksCSV: buildTasksCSV,
    exportCSV: exportCSV,
    exportScheduleCSV: exportScheduleCSV,
    exportSlotComparisonCSV: exportSlotComparisonCSV,
    exportFairnessCSV: exportFairnessCSV,
    exportPersonnelCSV: exportPersonnelCSV,
    exportAbsencesCSV: exportAbsencesCSV,
    exportTasksCSV: exportTasksCSV
  };
});
