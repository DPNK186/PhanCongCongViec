/**
 * ui.js
 * Kết xuất toàn bộ giao diện động: KPI gọn, Ma trận lịch trực tháng,
 * Bảng tổng hợp các ca theo từng khung giờ × người, Bảng định mức công bằng (kèm Cuối tuần T7/CN),
 * Quản lý quân số mở / phép / chỉnh sửa giờ từng ca (dạng Expandable) và Tab Thông tin & Sao lưu.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./constants.js'),
      require('./icons.js'),
      require('./state.js'),
      require('./personnel.js'),
      require('./scheduler.js'),
      require('./advisory.js'),
      require('./tasks.js')
    );
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.UI = factory(
      root.GuardApp.Constants,
      root.GuardApp.Icons,
      root.GuardApp.State,
      root.GuardApp.Personnel,
      root.GuardApp.Scheduler,
      root.GuardApp.Advisory,
      root.GuardApp.Tasks
    );
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, Icons, State, Personnel, Scheduler, Advisory, Tasks) {
  'use strict';

  var lastFocusedElement = null;
  var dirtyTabs = { schedule: true, fairness: true, tasks: true, personnel: true, about: true };
  var lastRenderedStats = null;

  function iconHtml(name, opts) {
    return Icons && typeof Icons.svg === 'function' ? Icons.svg(name, opts) : '';
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDelta(val, digits) {
    var d = typeof digits === 'number' ? digits : 1;
    var rounded = Number(val.toFixed(d));
    if (Math.abs(rounded) < 0.05) {
      return '<span class="delta-ok">0.0</span>';
    }
    var sign = rounded > 0 ? '+' : '';
    var cls = rounded > 0 ? 'delta-pos' : 'delta-neg';
    return '<span class="' + cls + '">' + sign + rounded.toFixed(d) + '</span>';
  }

  function dismissToast(el) {
    if (!el || !el.parentNode || el.dataset.closing === '1') return;
    el.dataset.closing = '1';
    el.classList.add('is-leaving');
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 150);
  }

  function showToast(message, type) {
    var container = document.getElementById('toast-container');
    if (!container) return;
    var kind = type || 'info';
    var iconName = kind === 'success' ? 'checkCircle' : (kind === 'warn' || kind === 'danger' ? 'alertTriangle' : 'info');

    var el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    el.setAttribute('role', kind === 'danger' ? 'alert' : 'status');
    el.innerHTML = ''
      + '<span class="toast-icon">' + iconHtml(iconName, { size: 16 }) + '</span>'
      + '<span class="toast-msg">' + escapeHtml(message) + '</span>'
      + '<button type="button" class="toast-close" aria-label="Đóng thông báo">'
      + iconHtml('x', { size: 14 })
      + '</button>';

    var closeBtn = el.querySelector('.toast-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        dismissToast(el);
      });
    }

    container.appendChild(el);
    setTimeout(function () {
      dismissToast(el);
    }, 4200);
  }

  function getModalFocusableElements() {
    var dialog = document.getElementById('modal-dialog');
    if (!dialog) return [];
    var nodes = dialog.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])');
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].offsetParent !== null) list.push(nodes[i]);
    }
    return list;
  }

  function handleModalKeydown(e) {
    if (e.key !== 'Tab') return;
    var backdrop = document.getElementById('modal-backdrop');
    if (!backdrop || backdrop.classList.contains('hidden')) return;
    var focusables = getModalFocusableElements();
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !backdrop.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !backdrop.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }

  function closeModal() {
    var backdrop = document.getElementById('modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove('modal-open');
    }
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function' && document.contains(lastFocusedElement)) {
      var target = lastFocusedElement;
      lastFocusedElement = null;
      target.focus();
    } else {
      lastFocusedElement = null;
    }
  }

  function openModal(title, bodyHtml) {
    var backdrop = document.getElementById('modal-backdrop');
    var titleEl = document.getElementById('modal-title');
    var bodyEl = document.getElementById('modal-body');
    if (!backdrop || !titleEl || !bodyEl) return;

    if (backdrop.classList.contains('hidden') && document.activeElement && document.activeElement !== document.body) {
      lastFocusedElement = document.activeElement;
    }

    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    backdrop.classList.remove('hidden');
    if (document.body) document.body.classList.add('modal-open');

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        var firstInput = bodyEl.querySelector('input:not([disabled]):not([type="hidden"]), select:not([disabled])');
        var closeBtn = document.getElementById('btn-close-modal');
        if (firstInput) firstInput.focus();
        else if (closeBtn) closeBtn.focus();
      });
    }
  }

  function setFieldError(inputId, errorElId, message) {
    var input = document.getElementById(inputId);
    var errEl = document.getElementById(errorElId);
    if (input) {
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
    if (errEl) {
      errEl.textContent = message || '';
      errEl.classList.toggle('is-visible', Boolean(message));
    }
  }

  function clearFormErrors(formEl) {
    if (!formEl) return;
    var invalidEls = formEl.querySelectorAll('[aria-invalid="true"]');
    for (var i = 0; i < invalidEls.length; i++) {
      invalidEls[i].removeAttribute('aria-invalid');
    }
    var errEls = formEl.querySelectorAll('.field-error.is-visible');
    for (var j = 0; j < errEls.length; j++) {
      errEls[j].textContent = '';
      errEls[j].classList.remove('is-visible');
    }
  }

  function renderHeaderControls(ctx) {
    var state = ctx.state;
    var monthSel = document.getElementById('select-month');
    var yearSel = document.getElementById('select-year');
    if (monthSel && monthSel.options.length === 0) {
      for (var m = 1; m <= 12; m++) {
        var opt = document.createElement('option');
        opt.value = String(m);
        opt.textContent = 'Tháng ' + m;
        monthSel.appendChild(opt);
      }
    }
    if (monthSel) monthSel.value = String(state.currentMonth);

    if (yearSel && yearSel.options.length === 0) {
      var baseYear = new Date().getFullYear();
      for (var y = baseYear - 3; y <= baseYear + 4; y++) {
        var yOpt = document.createElement('option');
        yOpt.value = String(y);
        yOpt.textContent = 'Năm ' + y;
        yearSel.appendChild(yOpt);
      }
    }
    if (yearSel) yearSel.value = String(state.currentYear);

    var undoBtn = document.getElementById('btn-undo');
    var redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.disabled = !ctx.history.canUndo();
    if (redoBtn) redoBtn.disabled = !ctx.history.canRedo();

    var theme = state.settings && state.settings.theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    var themeBtn = document.getElementById('btn-theme');
    if (themeBtn) {
      themeBtn.innerHTML = iconHtml(theme === 'dark' ? 'sun' : 'moon', { size: 16 });
      var nextLabel = theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối';
      themeBtn.setAttribute('aria-label', nextLabel);
      themeBtn.setAttribute('title', nextLabel);
    }

    var todayBtn = document.getElementById('btn-jump-today');
    if (todayBtn) {
      var now = new Date();
      var isCurrentMonth = now.getFullYear() === state.currentYear && (now.getMonth() + 1) === state.currentMonth;
      todayBtn.classList.toggle('btn-outline', !isCurrentMonth);
      todayBtn.classList.toggle('btn-secondary', isCurrentMonth);
    }
  }

  function collectMonthWarnings(state, stats) {
    var now = new Date();
    var todayISO = State.formatDateISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
    var schedule = State.getMonthSchedule(state, stats.year, stats.month);
    var entries = schedule.entries || {};
    var activeSlots = stats.activeSlots || [];

    var items = [];
    var unassignedCount = 0;
    var absenceCount = 0;
    var slotCount = 0;
    var noteCount = 0;

    for (var day = 1; day <= stats.daysInMonth; day++) {
      for (var si = 0; si < activeSlots.length; si++) {
        var slot = activeSlots[si];
        var key = State.entryKey(day, slot.id);
        var ent = entries[key];
        var holder = ent && ent.memberId ? stats.memberMap[ent.memberId] : null;
        var reasons = [];
        var severity = 'warn';

        if (!holder) {
          unassignedCount++;
          severity = 'danger';
          reasons.push({ shortLabel: 'Chưa phân', label: 'Chưa có người trực', severity: 'danger' });
        } else {
          var audit = Scheduler.auditScheduleCell({
            state: state,
            member: holder.member,
            day: day,
            slot: slot,
            year: stats.year,
            month: stats.month,
            todayISO: todayISO
          });
          if (audit.hasAbsenceConflict) {
            absenceCount++;
            severity = 'danger';
          }
          if (audit.hasSlotConflict) {
            slotCount++;
          }
          for (var c = 0; c < audit.conflicts.length; c++) {
            reasons.push(audit.conflicts[c]);
          }
          if (ent.forced) {
            noteCount++;
            reasons.push({ shortLabel: 'Ghi đè', label: 'Ghi đè quản trị', severity: 'warn' });
          }
          if (ent.relaxedRest) {
            noteCount++;
            reasons.push({ shortLabel: 'Nghỉ ngắn', label: 'Khoảng nghỉ ngắn do thiếu quân số', severity: 'warn' });
          }
        }

        if (reasons.length > 0) {
          items.push({
            day: day,
            slot: slot,
            holder: holder,
            severity: severity,
            reasons: reasons
          });
        }
      }
    }

    return {
      items: items,
      unassignedCount: unassignedCount,
      absenceCount: absenceCount,
      slotCount: slotCount,
      noteCount: noteCount,
      totalCount: items.length
    };
  }

  function renderKpis(ctx, stats) {
    var el = document.getElementById('kpi-strip');
    if (!el) return;

    var tab = ctx.uiState && ctx.uiState.activeTab;
    el.classList.toggle('hidden', tab === 'tasks' || tab === 'personnel' || tab === 'about');

    var fairClass = stats.fairnessIndex >= 90 ? 'kpi-ok' : (stats.fairnessIndex >= 75 ? 'kpi-warn' : 'kpi-danger');
    var covClass = stats.coveragePercent >= 100 ? 'kpi-ok' : (stats.coveragePercent >= 90 ? 'kpi-warn' : 'kpi-danger');
    var warnSummary = collectMonthWarnings(ctx.state, stats);
    var warnTotal = warnSummary.totalCount;
    var warnClass = warnTotal === 0 ? 'kpi-ok' : (warnSummary.absenceCount > 0 || warnSummary.unassignedCount > 0 ? 'kpi-danger' : 'kpi-warn');
    var conflictSub = warnSummary.absenceCount + warnSummary.slotCount;
    var warnSubParts = [];
    if (warnSummary.unassignedCount > 0) warnSubParts.push(warnSummary.unassignedCount + ' trống');
    if (conflictSub > 0) warnSubParts.push(conflictSub + ' xung đột');
    if (warnSummary.noteCount > 0) warnSubParts.push(warnSummary.noteCount + ' lưu ý');
    var warnSubText = warnSubParts.length > 0 ? warnSubParts.join(' · ') : 'Không có cảnh báo';

    el.innerHTML = ''
      + '<div class="kpi-card">'
      + '  <div class="kpi-label">Phủ ca</div>'
      + '  <div class="kpi-value ' + covClass + '">' + stats.assignedCount + '/' + stats.totalScheduledSlots + '</div>'
      + '  <div class="kpi-sub">' + stats.coveragePercent + '% · ' + stats.activeSlots.length + ' ca/ngày</div>'
      + '</div>'
      + '<div class="kpi-card">'
      + '  <div class="kpi-label">Công bằng</div>'
      + '  <div class="kpi-value ' + fairClass + '">' + stats.fairnessIndex + '%</div>'
      + '  <div class="kpi-sub">σ = ' + stats.stdDevShifts.toFixed(2) + ' ca</div>'
      + '</div>'
      + '<div class="kpi-card">'
      + '  <div class="kpi-label">Quân số</div>'
      + '  <div class="kpi-value">' + stats.activeMemberCount + '/' + ctx.state.personnel.length + '</div>'
      + '  <div class="kpi-sub">' + stats.totalActiveDays + ' ngày công</div>'
      + '</div>'
      + '<button type="button" class="kpi-card kpi-card-btn' + (warnTotal > 0 ? ' has-warnings' : '') + '" data-action="open-warnings-modal" title="Bấm để xem danh sách cảnh báo và chọn người thay thế">'
      + '  <div class="kpi-label">Cảnh báo' + (warnTotal > 0 ? '<span class="kpi-action-hint">Xem ›</span>' : '') + '</div>'
      + '  <div class="kpi-value ' + warnClass + '">' + warnTotal + '</div>'
      + '  <div class="kpi-sub">' + escapeHtml(warnSubText) + '</div>'
      + '</button>';
  }

  function renderScheduleMatrix(ctx, stats) {
    var state = ctx.state;
    var uiState = ctx.uiState;
    var container = document.getElementById('schedule-matrix-container');
    if (!container) return;

    var hlSel = document.getElementById('filter-member-highlight');
    if (hlSel) {
      var prevHl = uiState.highlightMemberId || '';
      var hlHtml = '<option value="">-- Không tô sáng --</option>';
      var sortedHl = Personnel ? Personnel.sortPersonnelForDisplay(state.personnel) : { active: state.personnel, inactive: [] };
      var visibleHl = sortedHl.active.concat(sortedHl.inactive);
      for (var i = 0; i < visibleHl.length; i++) {
        var m = visibleHl[i];
        var selAttr = m.id === prevHl ? ' selected' : '';
        var suffix = m.status === 'inactive' ? ' (Inactive)' : '';
        hlHtml += '<option value="' + escapeHtml(m.id) + '"' + selAttr + '>' + escapeHtml(m.name + suffix) + '</option>';
      }
      hlSel.innerHTML = hlHtml;
    }

    var orientationBtn = document.getElementById('btn-toggle-orientation');
    var isTransposed = Boolean(state.settings && state.settings.scheduleOrientation === 'rows_slots');
    if (orientationBtn) {
      orientationBtn.classList.toggle('active', isTransposed);
      orientationBtn.setAttribute('aria-pressed', isTransposed ? 'true' : 'false');
      orientationBtn.innerHTML = iconHtml('rotateTable', { size: 15 }) + '<span>' + (isTransposed ? 'Ngày dọc' : 'Ca dọc') + '</span>';
    }

    var swapBtn = document.getElementById('btn-swap-mode');
    var swapBanner = document.getElementById('swap-banner');
    var swapBannerText = document.getElementById('swap-banner-text');
    if (swapBtn) {
      var swapOn = Boolean(uiState.swapMode);
      swapBtn.classList.toggle('active', swapOn);
      swapBtn.setAttribute('aria-pressed', swapOn ? 'true' : 'false');
      swapBtn.innerHTML = iconHtml('swap', { size: 15 }) + '<span>' + (swapOn ? 'Đang đổi ca (2 click)' : 'Đổi ca (2 click)') + '</span>';
    }
    if (swapBanner && swapBannerText) {
      if (uiState.swapMode) {
        swapBanner.classList.remove('hidden');
        if (uiState.swapSourceCell) {
          var srcSlot = Scheduler.getSlotById(uiState.swapSourceCell.slotId, state);
          var srcEnt = State.getMonthSchedule(state, stats.year, stats.month).entries[
            State.entryKey(uiState.swapSourceCell.day, uiState.swapSourceCell.slotId)
          ];
          var srcName = srcEnt && srcEnt.memberId && stats.memberMap[srcEnt.memberId]
            ? stats.memberMap[srcEnt.memberId].name
            : 'Chưa phân';
          swapBannerText.innerHTML = 'Đã chọn ca 1: <strong>' + escapeHtml(srcName) + '</strong> ('
            + State.pad2(uiState.swapSourceCell.day) + '/' + State.pad2(stats.month) + ' · '
            + escapeHtml(srcSlot ? srcSlot.label : '') + '). Hãy bấm vào ca thứ 2 muốn đổi.';
        } else {
          swapBannerText.textContent = 'Chế độ đổi ca đang bật: Hãy bấm chọn ca thứ nhất trên bảng lịch.';
        }
      } else {
        swapBanner.classList.add('hidden');
      }
    }

    var unlockBtn = document.getElementById('btn-unlock-mode');
    var unlockBanner = document.getElementById('unlock-banner');
    if (unlockBtn) {
      var unlockOn = Boolean(uiState.unlockMode);
      unlockBtn.classList.toggle('active', unlockOn);
      unlockBtn.setAttribute('aria-pressed', unlockOn ? 'true' : 'false');
      unlockBtn.innerHTML = iconHtml('unlock', { size: 15 }) + '<span>' + (unlockOn ? 'Đang mở khóa' : 'Mở khóa') + '</span>';
    }
    if (unlockBanner) {
      unlockBanner.classList.toggle('hidden', !uiState.unlockMode);
    }

    var emptyBanner = document.getElementById('schedule-empty-banner');
    if (emptyBanner) {
      if (stats.assignedCount === 0 && stats.totalScheduledSlots > 0) {
        emptyBanner.className = 'empty-state-card';
        emptyBanner.innerHTML = ''
          + '<div class="empty-state-lead">'
          + '  <div class="empty-state-icon">' + iconHtml('calendar', { size: 20 }) + '</div>'
          + '  <div>'
          + '    <h2 class="empty-state-title">Tháng ' + State.pad2(stats.month) + '/' + stats.year + ' chưa có lịch gác</h2>'
          + '    <p class="empty-state-desc">Bấm tạo lịch tối ưu để phân công đều ' + stats.activeSlots.length + ' ca/ngày cho ' + stats.activeMemberCount + ' quân nhân khả dụng (tự cân bằng T7/CN theo tháng trước nếu đã lưu).</p>'
          + '  </div>'
          + '</div>'
          + '<div class="empty-state-actions">'
          + '  <button type="button" class="btn btn-primary btn-sm" data-action="quick-generate-month">' + iconHtml('sparkles', { size: 15 }) + '<span>Tạo lịch tháng này ngay</span></button>'
          + '</div>';
      } else {
        emptyBanner.className = 'hidden';
        emptyBanner.innerHTML = '';
      }
    }

    var now = new Date();
    var todayISO = State.formatDateISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
    var todayDay = (now.getFullYear() === stats.year && (now.getMonth() + 1) === stats.month) ? now.getDate() : -1;
    var absenceConflictCount = 0;
    var slotConflictCount = 0;

    var catFilter = uiState.categoryFilter || 'all';
    var visibleSlots = stats.activeSlots.filter(function (s) {
      return catFilter === 'all' || s.category === catFilter;
    });

    var schedule = State.getMonthSchedule(state, stats.year, stats.month);
    var entries = schedule.entries || {};
    var memberAv = State.getMonthAvailabilitySummary(state.personnel, state.absences || [], stats.year, stats.month);

    function renderShiftCellHtml(day, slot, extraClasses) {
      var key = State.entryKey(day, slot.id);
      var ent = entries[key];
      var holder = ent && ent.memberId ? stats.memberMap[ent.memberId] : null;
      var grp = holder ? Constants.GROUPS[holder.group] : null;

      var isDraft = Boolean(ent && ent.draft && !ent.locked && holder);

      var classes = ['shift-cell', 'shift-cat-' + slot.category];
      if (extraClasses) classes.push(extraClasses);
      if (!holder) classes.push('is-unassigned');
      if (isDraft) classes.push('is-draft');
      if (uiState.unlockMode && ent && ent.locked && holder) classes.push('is-unlock-target');
      if (ent && (ent.forced || ent.relaxedRest)) classes.push('has-warning');

      var cellAudit = holder
        ? Scheduler.auditScheduleCell({
          state: state,
          member: holder.member,
          day: day,
          slot: slot,
          year: stats.year,
          month: stats.month,
          todayISO: todayISO
        })
        : { hasConflict: false, hasAbsenceConflict: false, hasSlotConflict: false, conflicts: [] };

      if (cellAudit.hasAbsenceConflict) {
        absenceConflictCount++;
        classes.push('has-conflict-absence');
      } else if (cellAudit.hasSlotConflict) {
        slotConflictCount++;
        classes.push('has-conflict-slot');
      }

      if (uiState.highlightMemberId) {
        if (holder && holder.memberId === uiState.highlightMemberId) classes.push('is-highlighted');
        else classes.push('is-dimmed');
      }
      if (uiState.swapSourceCell && uiState.swapSourceCell.day === day && uiState.swapSourceCell.slotId === slot.id) {
        classes.push('is-swap-source');
      }

      var flags = '';
      if (ent && ent.locked) flags += '<span title="Đã khóa tay">' + iconHtml('lock', { size: 12, className: 'ui-icon-sm' }) + '</span>';
      if (cellAudit.hasConflict) {
        var conflictTip = cellAudit.conflicts.map(function (cf) { return cf.label; }).join('; ');
        flags += '<span class="flag-warn" title="' + escapeHtml(conflictTip) + '">' + iconHtml('alertTriangle', { size: 12, className: 'ui-icon-sm' }) + '</span>';
      } else if (ent && ent.forced) {
        flags += '<span class="flag-warn" title="Ghi đè quản trị">' + iconHtml('alertTriangle', { size: 12, className: 'ui-icon-sm' }) + '</span>';
      } else if (ent && ent.relaxedRest) {
        flags += '<span class="flag-warn" title="Khoảng nghỉ ngắn do thiếu quân số">' + iconHtml('clock', { size: 12, className: 'ui-icon-sm' }) + '</span>';
      }

      var conflictTagHtml = '';
      if (cellAudit.hasConflict) {
        var firstCf = cellAudit.conflicts[0];
        conflictTagHtml = '<span class="cell-conflict-tag ' + (firstCf.severity === 'danger' ? 'is-danger' : 'is-warn') + '">' + escapeHtml(firstCf.shortLabel) + '</span>';
      }

      var cellAria = holder
        ? (holder.name + ' ' + grp.shortLabel
          + (cellAudit.hasConflict ? (' ' + cellAudit.conflicts[0].shortLabel) : '')
          + ' — Ngày ' + State.pad2(day) + '/' + State.pad2(stats.month) + ', Ca ' + slot.id + ' (' + slot.label + ')'
          + (cellAudit.hasConflict ? (' — Cảnh báo: ' + cellAudit.conflicts.map(function (cf) { return cf.label; }).join('; ')) : ''))
        : ('Chưa phân Bấm để phân — Ngày ' + State.pad2(day) + '/' + State.pad2(stats.month) + ', Ca ' + slot.id + ' (' + slot.label + ')');
      var cellTitleAttr = cellAudit.hasConflict
        ? (' title="' + escapeHtml(cellAudit.conflicts.map(function (cf) { return cf.label; }).join(' | ')) + '"')
        : '';

      var draftActionsHtml = '';
      if (isDraft && !uiState.swapMode && !uiState.unlockMode) {
        draftActionsHtml = '<span class="cell-draft-actions">'
          + '<button type="button" class="cell-draft-btn is-approve" data-action="draft-approve" data-day="' + day + '" data-slot-id="' + slot.id + '" title="Duyệt và khóa ca này" aria-label="Duyệt và khóa ca">' + iconHtml('check', { size: 12 }) + '</button>'
          + '<button type="button" class="cell-draft-btn is-reject" data-action="draft-reject" data-day="' + day + '" data-slot-id="' + slot.id + '" title="Từ chối và để trống ca này" aria-label="Từ chối và để trống ca">' + iconHtml('x', { size: 12 }) + '</button>'
          + '</span>';
      }

      var td = '<td class="' + classes.join(' ') + '" tabindex="0" role="button" aria-label="' + escapeHtml(cellAria) + '"' + cellTitleAttr + ' data-action="cell-click" data-day="' + day + '" data-slot-id="' + slot.id + '">';
      if (holder) {
        td += '<div class="cell-top">'
          + '<span class="cell-name">' + escapeHtml(holder.name) + '</span>'
          + '<span class="cell-flags" aria-hidden="true">' + flags + '</span>'
          + '</div>'
          + '<div class="cell-sub">'
          + '<span class="cell-sub-left" aria-hidden="true">'
          + '<span class="badge ' + grp.badgeClass + '">' + grp.shortLabel + '</span>'
          + conflictTagHtml
          + '</span>'
          + draftActionsHtml
          + '</div>';
      } else {
        td += '<div class="cell-top">'
          + '<span class="cell-name" style="color:var(--danger)">Chưa phân</span>'
          + '</div>'
          + '<div class="cell-sub"><span class="day-meta" aria-hidden="true">Bấm để phân</span></div>';
      }
      td += '</td>';
      return td;
    }

    function buildAbsenceSummaryHtml(day) {
      var leaveNames = [];
      var dutyNames = [];
      var inactiveNames = [];
      for (var p = 0; p < state.personnel.length; p++) {
        var mem = state.personnel[p];
        var av = memberAv[mem.id];
        if (av.inactiveDates.has(day)) {
          inactiveNames.push(mem.name);
        } else if (av.leaveDates.has(day)) {
          leaveNames.push(mem.name);
        } else if (av.dutyDates.has(day)) {
          dutyNames.push(mem.name);
        }
      }
      var absParts = [];
      if (leaveNames.length) absParts.push('<div><strong>Phép (' + leaveNames.length + '):</strong> ' + escapeHtml(leaveNames.join(', ')) + '</div>');
      if (dutyNames.length) absParts.push('<div><strong>Công tác (' + dutyNames.length + '):</strong> ' + escapeHtml(dutyNames.join(', ')) + '</div>');
      if (inactiveNames.length) absParts.push('<div><strong>Ngoài TG gác (' + inactiveNames.length + '):</strong> ' + escapeHtml(inactiveNames.join(', ')) + '</div>');
      if (absParts.length === 0) absParts.push('<span class="day-meta">Đủ (' + state.personnel.length + ')</span>');
      return absParts.join('');
    }

    var html = '';
    if (isTransposed) {
      html += '<table class="matrix-transposed"><thead><tr>';
      html += '<th scope="col" class="sticky-col">Ca trực / Khung giờ</th>';
      for (var dCol = 1; dCol <= stats.daysInMonth; dCol++) {
        var wCol = State.getWeekdayLabel(stats.year, stats.month, dCol);
        var isWkCol = wCol === 'T7' || wCol === 'CN';
        var isTodayCol = dCol === todayDay;
        var pCol = dCol % 2 === 0 ? 'Chẵn' : 'Lẻ';
        var thCls = 'day-col-header' + (isWkCol ? ' col-weekend' : '') + (isTodayCol ? ' col-today' : '');
        html += '<th scope="col"' + (isTodayCol ? ' id="schedule-col-today"' : '') + ' class="' + thCls + '">'
          + '<span class="slot-head-time">' + State.pad2(dCol) + '/' + State.pad2(stats.month)
          + (isTodayCol ? ' <span class="badge badge-today">Nay</span>' : '') + '</span>'
          + '<span class="slot-head-meta">' + wCol + ' · ' + pCol + '</span>'
          + '</th>';
      }
      html += '</tr></thead><tbody>';

      for (var sr = 0; sr < visibleSlots.length; sr++) {
        var rSlot = visibleSlots[sr];
        var rFamNote = rSlot.isFamilyRestWindow ? ' · Miễn GĐ' : (rSlot.isFamilyNextMorningRest ? ' · Miễn GĐ hôm sau' : '');
        html += '<tr>';
        html += '<td class="sticky-col slot-row-head col-header-' + rSlot.category + '">'
          + '<span class="slot-head-time">Ca ' + rSlot.id + ': ' + escapeHtml(rSlot.shortLabel) + '</span>'
          + '<span class="slot-head-meta">' + rSlot.hours.toFixed(1) + 'h · ' + Constants.CATEGORIES[rSlot.category].shortLabel + rFamNote + '</span>'
          + '</td>';
        for (var dc = 1; dc <= stats.daysInMonth; dc++) {
          html += renderShiftCellHtml(dc, rSlot, dc === todayDay ? 'col-today-cell' : '');
        }
        html += '</tr>';
      }

      html += '<tr><td class="sticky-col"><strong>Vắng mặt / Ngoài lịch</strong></td>';
      for (var da = 1; da <= stats.daysInMonth; da++) {
        var daStr = State.formatDateISO(stats.year, stats.month, da);
        html += '<td class="absence-summary-cell' + (da === todayDay ? ' col-today-cell' : '') + '" data-date="' + daStr + '">' + buildAbsenceSummaryHtml(da) + '</td>';
      }
      html += '</tr></tbody></table>';
    } else {
      html += '<table><thead><tr>';
      html += '<th scope="col" class="sticky-col">Ngày / Thứ</th>';
      for (var s = 0; s < visibleSlots.length; s++) {
        var sl = visibleSlots[s];
        var famNote = sl.isFamilyRestWindow ? ' · Miễn GĐ' : (sl.isFamilyNextMorningRest ? ' · Miễn GĐ hôm sau' : '');
        html += '<th scope="col" class="col-header-' + sl.category + '">'
          + '<span class="slot-head-time">Ca ' + sl.id + ': ' + escapeHtml(sl.label) + '</span>'
          + '<span class="slot-head-meta">' + sl.hours.toFixed(1) + 'h · ' + Constants.CATEGORIES[sl.category].shortLabel + famNote + '</span>'
          + '</th>';
      }
      html += '<th scope="col">Vắng mặt / Ngoài lịch gác</th>';
      html += '</tr></thead><tbody>';

      for (var day = 1; day <= stats.daysInMonth; day++) {
        var wLabel = State.getWeekdayLabel(stats.year, stats.month, day);
        var isWeekend = wLabel === 'T7' || wLabel === 'CN';
        var isToday = day === todayDay;
        var parityLabel = day % 2 === 0 ? 'Chẵn' : 'Lẻ';
        var dateStr = State.formatDateISO(stats.year, stats.month, day);

        var rowClasses = [];
        if (isWeekend) rowClasses.push('row-weekend');
        if (isToday) rowClasses.push('row-today');

        html += '<tr' + (isToday ? ' id="schedule-row-today"' : '') + (rowClasses.length ? ' class="' + rowClasses.join(' ') + '"' : '') + '>';
        html += '<td class="sticky-col day-cell">'
          + '<div class="day-num"><span>' + State.pad2(day) + '/' + State.pad2(stats.month) + '</span>'
          + (isToday ? '<span class="badge badge-today">Hôm nay</span>' : '') + '</div>'
          + '<div class="day-meta">' + wLabel + ' · ' + parityLabel + '</div>'
          + '</td>';

        for (var si = 0; si < visibleSlots.length; si++) {
          html += renderShiftCellHtml(day, visibleSlots[si], '');
        }

        html += '<td class="absence-summary-cell" data-date="' + dateStr + '">' + buildAbsenceSummaryHtml(day) + '</td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
    }

    container.innerHTML = html;

    var conflictBanner = document.getElementById('schedule-conflict-banner');
    if (conflictBanner) {
      var totalCf = absenceConflictCount + slotConflictCount;
      if (totalCf > 0) {
        var cfParts = [];
        if (absenceConflictCount > 0) cfParts.push('<strong>' + absenceConflictCount + ' ca trùng lịch Nghỉ phép/Công tác</strong>');
        if (slotConflictCount > 0) cfParts.push('<strong>' + slotConflictCount + ' ca ngoài ca đảm nhiệm</strong> (từ hôm nay trở đi)');
        conflictBanner.className = 'alert-box ' + (absenceConflictCount > 0 ? 'alert-danger' : 'alert-warn');
        conflictBanner.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">'
          + '<span>' + iconHtml('alertTriangle', { size: 15 }) + ' Phát hiện ' + cfParts.join(' và ') + ' trên lịch tháng ' + State.pad2(stats.month) + '/' + stats.year + '.</span>'
          + '<button type="button" class="btn btn-sm btn-secondary" data-action="open-warnings-modal">Xem danh sách cảnh báo</button>'
          + '</div>';
      } else {
        conflictBanner.className = 'hidden';
        conflictBanner.innerHTML = '';
      }
    }
  }

  function buildSummarySections(rowsData, groupBy, state) {
    var visible = [];
    for (var i = 0; i < rowsData.length; i++) {
      var r = rowsData[i];
      if (r.member && r.member.status === 'deleted' && r.actualShifts === 0) continue;
      visible.push(r);
    }

    if (groupBy === 'none') {
      return [{ key: 'all', title: 'Tất cả quân nhân', rows: visible }];
    }

    if (groupBy === 'group') {
      var gOrder = ['family_even', 'family_odd', 'standard'];
      var gMap = { family_even: [], family_odd: [], standard: [] };
      for (var g = 0; g < visible.length; g++) {
        var gk = Constants.GROUPS[visible[g].group] ? visible[g].group : 'standard';
        gMap[gk].push(visible[g]);
      }
      var gSecs = [];
      for (var gi = 0; gi < gOrder.length; gi++) {
        var k = gOrder[gi];
        if (gMap[k].length > 0) {
          gSecs.push({ key: k, title: Constants.GROUPS[k].label, rows: gMap[k] });
        }
      }
      return gSecs;
    }

    if (groupBy === 'slotProfile') {
      var pMap = {};
      var pKeys = [];
      var allLen = Scheduler.getAllSlots(state).length;
      for (var p = 0; p < visible.length; p++) {
        var row = visible[p];
        var allowed = Array.isArray(row.allowedSlotIds) ? row.allowedSlotIds : Scheduler.getMemberAllowedSlotIds(row.member, state);
        var key = allowed.join(',');
        if (!pMap[key]) {
          var label = '';
          if (allowed.length === allLen) label = 'Đảm nhiệm đủ ' + allLen + ' ca';
          else if (key === '7,8,9,10,11') label = 'Đảm nhiệm Ca 7–Ca 11 (Ban đêm)';
          else label = 'Tùy chỉnh (' + allowed.length + ' ca: Ca ' + allowed.join(', ') + ')';
          pMap[key] = { key: key, title: label, rows: [] };
          pKeys.push(key);
        }
        pMap[key].rows.push(row);
      }
      return pKeys.map(function (pk) { return pMap[pk]; });
    }

    // Mặc định: groupBy === 'rank' (Sĩ quan / QNCN / Chiến sĩ)
    var rOrder = ['officer', 'nco', 'soldier'];
    var rMap = { officer: [], nco: [], soldier: [] };
    for (var ri = 0; ri < visible.length; ri++) {
      var rk = (Constants.RANKS && Constants.RANKS[visible[ri].rank]) ? visible[ri].rank : 'soldier';
      rMap[rk].push(visible[ri]);
    }
    var rSecs = [];
    for (var ro = 0; ro < rOrder.length; ro++) {
      var rKey = rOrder[ro];
      if (rMap[rKey].length > 0) {
        var rMeta = getRankInfo(rKey);
        var rAllowed = Scheduler.getRankAllowedSlotIds ? Scheduler.getRankAllowedSlotIds(rKey, state) : rMeta.defaultSlots;
        var allLenR = Scheduler.getAllSlots(state).length;
        var sub = rAllowed.length === allLenR
          ? (' · Đủ ' + allLenR + ' ca')
          : (' · ' + rAllowed.length + '/' + allLenR + ' ca');
        rSecs.push({ key: rKey, title: rMeta.label + sub, rows: rMap[rKey] });
      }
    }
    return rSecs;
  }

  function formatCompareDelta(diff, unit, digits) {
    var d = typeof digits === 'number' ? digits : 0;
    var sign = diff > 0 ? '+' : '';
    var cls = diff > 0 ? 'delta-pos' : (diff < 0 ? 'delta-neg' : 'delta-zero');
    return '<span class="' + cls + '">' + sign + diff.toFixed(d) + (unit || '') + '</span>';
  }

  function renderMemberSummaryCard(ctx, stats) {
    var state = ctx.state;
    var uiState = ctx.uiState || {};
    var groupSel = document.getElementById('select-summary-group-by');
    var memberSel = document.getElementById('select-summary-member');
    var cardEl = document.getElementById('member-summary-card');

    if (groupSel) {
      groupSel.value = uiState.summaryGroupBy || 'rank';
    }

    if (memberSel) {
      var selectedId = uiState.summaryMemberId || '';
      var opts = '<option value="">Tất cả quân nhân</option>';
      for (var i = 0; i < stats.members.length; i++) {
        var m = stats.members[i];
        if (m.member && m.member.status === 'deleted' && m.actualShifts === 0) continue;
        var rInf = getRankInfo(m.rank);
        opts += '<option value="' + escapeHtml(m.memberId) + '"' + (m.memberId === selectedId ? ' selected' : '') + '>'
          + escapeHtml(m.name) + ' (' + escapeHtml(rInf.shortLabel) + ')</option>';
      }
      memberSel.innerHTML = opts;
    }

    if (!cardEl) return;
    var targetId = uiState.summaryMemberId || '';
    var cur = targetId ? stats.memberMap[targetId] : null;
    if (!cur) {
      cardEl.classList.add('hidden');
      cardEl.innerHTML = '';
      return;
    }

    var prevInfo = Scheduler.getPrevMonth(stats.year, stats.month);
    var prevStats = Scheduler.computeFairnessStats({
      state: state,
      year: prevInfo.year,
      month: prevInfo.month
    });
    var prev = prevStats.memberMap[targetId] || null;
    var prevLabel = 'T' + State.pad2(prevInfo.month) + '/' + prevInfo.year;
    var curLabel = 'T' + State.pad2(stats.month) + '/' + stats.year;
    var hasPrevShifts = prev && prev.actualShifts > 0;

    var rankObj = getRankInfo(cur.rank);
    var grpObj = Constants.GROUPS[cur.group] || Constants.GROUPS.standard;
    var slotSum = formatAllowedSlotsSummary(cur.member, state);
    var curPct = cur.targetShifts > 0 ? Math.round((cur.actualShifts / cur.targetShifts) * 100) : (cur.actualShifts === 0 ? 100 : 0);

    var diffShifts = prev ? (cur.actualShifts - prev.actualShifts) : 0;
    var diffHours = prev ? (cur.actualHours - prev.actualHours) : 0;
    var diffWk = prev ? (cur.actualWeekend - prev.actualWeekend) : 0;
    var diffNight = prev ? (cur.actualNight - prev.actualNight) : 0;

    var html = ''
      + '<div class="card-header">'
      + '  <div>'
      + '    <h2 class="card-title">Tổng hợp cá nhân: ' + escapeHtml(cur.name) + ' '
      + '      <span class="badge ' + rankObj.badgeClass + '">' + escapeHtml(rankObj.label) + '</span> '
      + '      <span class="badge ' + grpObj.badgeClass + '">' + escapeHtml(grpObj.shortLabel) + '</span> '
      + '      <span class="badge badge-std">' + escapeHtml(slotSum.text) + '</span>'
      + '    </h2>'
      + '    <p class="card-desc">Đối chiếu ' + curLabel + ' so với tháng liền trước (' + prevLabel + ')'
      + (!hasPrevShifts ? ' — tháng trước chưa có dữ liệu lịch.' : '.')
      + ' Khả dụng: <strong>' + cur.activeDays + '/' + cur.totalDaysInMonth + ' ngày</strong>'
      + (cur.leaveDays > 0 ? ' · Phép: ' + cur.leaveDays + ' ngày' : '')
      + (cur.dutyDays > 0 ? ' · Công tác: ' + cur.dutyDays + ' ngày' : '')
      + '.</p>'
      + '  </div>'
      + '  <div class="toolbar-right">'
      + '    <button type="button" class="btn btn-sm btn-secondary" data-action="clear-summary-member">Xem tất cả</button>'
      + '  </div>'
      + '</div>';

    html += '<div class="member-summary-kpis">'
      + '<div class="member-summary-kpi">'
      + '  <div class="member-summary-kpi-label">Tổng số ca (' + curLabel + ')</div>'
      + '  <div class="member-summary-kpi-val">' + cur.actualShifts + ' ca <small style="font-weight:600;color:var(--text-muted)">(' + curPct + '% ĐM)</small></div>'
      + '  <div class="member-summary-kpi-sub">ĐM: ' + cur.targetShifts.toFixed(1) + ' · ' + prevLabel + ': ' + (prev ? prev.actualShifts : 0) + ' (' + formatCompareDelta(diffShifts, ' ca', 0) + ')</div>'
      + '</div>'
      + '<div class="member-summary-kpi">'
      + '  <div class="member-summary-kpi-label">Tổng giờ trực</div>'
      + '  <div class="member-summary-kpi-val">' + cur.actualHours.toFixed(1) + 'h</div>'
      + '  <div class="member-summary-kpi-sub">ĐM: ' + cur.targetHours.toFixed(1) + 'h · ' + prevLabel + ': ' + (prev ? prev.actualHours.toFixed(1) : '0.0') + 'h (' + formatCompareDelta(diffHours, 'h', 1) + ')</div>'
      + '</div>'
      + '<div class="member-summary-kpi">'
      + '  <div class="member-summary-kpi-label">Ca cuối tuần (T7 / CN)</div>'
      + '  <div class="member-summary-kpi-val">' + cur.actualWeekend + ' ca</div>'
      + '  <div class="member-summary-kpi-sub">ĐM: ' + cur.targetWeekend.toFixed(1) + ' · ' + prevLabel + ': ' + (prev ? prev.actualWeekend : 0) + ' (' + formatCompareDelta(diffWk, ' ca', 0) + ')</div>'
      + '</div>'
      + '<div class="member-summary-kpi">'
      + '  <div class="member-summary-kpi-label">Ngày / Chiều-Tối / Đêm</div>'
      + '  <div class="member-summary-kpi-val">' + cur.actualDay + ' / ' + cur.actualEvening + ' / ' + cur.actualNight + '</div>'
      + '  <div class="member-summary-kpi-sub">Đêm ' + prevLabel + ': ' + (prev ? prev.actualNight : 0) + ' (' + formatCompareDelta(diffNight, ' ca', 0) + ')</div>'
      + '</div>'
      + '</div>';

    html += '<div class="table-scroll-wrap"><table><thead><tr>'
      + '<th scope="col">Khung giờ</th>'
      + '<th scope="col">' + curLabel + ' (Ca / Giờ)</th>'
      + '<th scope="col">Định mức ' + curLabel + '</th>'
      + '<th scope="col">' + prevLabel + ' (Ca / Giờ)</th>'
      + '<th scope="col">So với ' + prevLabel + '</th>'
      + '<th scope="col">Ngày trực trong ' + curLabel + '</th>'
      + '</tr></thead><tbody>';

    for (var s = 0; s < stats.activeSlots.length; s++) {
      var sl = stats.activeSlots[s];
      var isAllowed = cur.allowedSlotIds.indexOf(sl.id) !== -1;
      var cInfo = cur.bySlot[sl.id];
      var pInfo = prev ? prev.bySlot[sl.id] : { count: 0, hours: 0 };
      var dCnt = cInfo.count - pInfo.count;
      var dDates = cInfo.days.map(function (d) { return State.pad2(d) + '/' + State.pad2(stats.month); }).join(', ');

      html += '<tr>'
        + '<td><strong>Ca ' + sl.id + '</strong> <span class="day-meta">(' + escapeHtml(sl.label) + ')</span></td>'
        + (isAllowed || cInfo.count > 0
          ? '<td class="num-cell"><strong>' + cInfo.count + ' ca</strong> (' + cInfo.hours.toFixed(1) + 'h)</td>'
            + '<td class="num-cell">' + (cur.targetBySlot[sl.id] || 0).toFixed(1) + ' ca</td>'
            + '<td class="num-cell">' + pInfo.count + ' ca (' + pInfo.hours.toFixed(1) + 'h)</td>'
            + '<td class="num-cell">' + formatCompareDelta(dCnt, ' ca', 0) + '</td>'
            + '<td>' + (dDates ? escapeHtml(dDates) : '<span class="day-meta">-</span>') + '</td>'
          : '<td colspan="5" class="slot-not-assigned-rank">Không đảm nhiệm Ca ' + sl.id + '</td>')
        + '</tr>';
    }
    html += '</tbody></table></div>';

    cardEl.classList.remove('hidden');
    cardEl.innerHTML = html;
  }

  function renderSlotComparison(ctx, stats) {
    var state = ctx.state;
    var uiState = ctx.uiState;
    var container = document.getElementById('slot-comparison-container');
    var metaEl = document.getElementById('slot-comparison-meta');
    if (!container) return;

    var scope = uiState.slotScope || 'month';
    var metric = uiState.slotMetric || 'both';

    var scopeBtns = document.querySelectorAll('[data-slot-scope]');
    for (var sb = 0; sb < scopeBtns.length; sb++) {
      var isScopeActive = scopeBtns[sb].getAttribute('data-slot-scope') === scope;
      scopeBtns[sb].classList.toggle('active', isScopeActive);
      scopeBtns[sb].setAttribute('aria-pressed', isScopeActive ? 'true' : 'false');
    }
    var metricBtns = document.querySelectorAll('[data-slot-metric]');
    for (var mb = 0; mb < metricBtns.length; mb++) {
      var isMetricActive = metricBtns[mb].getAttribute('data-slot-metric') === metric;
      metricBtns[mb].classList.toggle('active', isMetricActive);
      metricBtns[mb].setAttribute('aria-pressed', isMetricActive ? 'true' : 'false');
    }

    var untilBtn = document.getElementById('btn-toggle-summary-until-today');
    var isUntilToday = Boolean(state.settings && state.settings.summaryUntilToday);
    var untilISO = stats.untilDateISO || null;
    if (untilBtn) {
      untilBtn.classList.toggle('active', isUntilToday);
      untilBtn.classList.toggle('btn-primary', isUntilToday);
      untilBtn.classList.toggle('btn-outline', !isUntilToday);
      untilBtn.setAttribute('aria-pressed', isUntilToday ? 'true' : 'false');
      untilBtn.innerHTML = iconHtml(isUntilToday ? 'check' : 'clock', { size: 15 })
        + '<span>' + (isUntilToday ? 'Đang lọc: Hết Hôm nay' : 'Đến hết Hôm nay') + '</span>';
    }

    var activeSlots = stats.activeSlots;
    var rowsData;
    var slotStats;
    var isCumulative = scope === 'cumulative';
    var heatmapLegendHtml = '<span class="heatmap-legend" aria-label="Chú giải mức trực">'
      + '<span class="heat-swatch"><i class="heat-0"></i>0 ca</span>'
      + '<span class="heat-swatch"><i class="heat-1"></i>Ít</span>'
      + '<span class="heat-swatch"><i class="heat-2"></i>Cân bằng</span>'
      + '<span class="heat-swatch"><i class="heat-3"></i>Cao</span>'
      + '<span class="heat-swatch"><i class="heat-4"></i>Rất cao</span>'
      + '</span>';

    if (isCumulative) {
      var cum = Scheduler.computeCumulativeSlotSummary(state, null, { untilDateISO: untilISO });
      rowsData = cum.members;
      slotStats = cum.slotStats;
      if (metaEl) {
        var cumNote = untilISO ? (' (đến hết hôm nay ' + State.formatDateVN(untilISO) + ')') : '';
        metaEl.innerHTML = '<span>Đang hiển thị số liệu <strong>tích lũy ' + cum.monthsIncluded.length + ' tháng</strong>' + escapeHtml(cumNote) + ' ('
          + escapeHtml(cum.monthsIncluded.join(', ')) + '). Bấm vào từng ô để xem danh sách ngày đã trực.</span>' + heatmapLegendHtml;
      }
    } else {
      rowsData = stats.members;
      slotStats = stats.slotStats;
      if (metaEl) {
        var effDays = typeof stats.effectiveDays === 'number' ? stats.effectiveDays : stats.daysInMonth;
        var monthNote = untilISO
          ? (' — tính đến hết hôm nay ' + State.formatDateVN(untilISO) + ' (' + effDays + '/' + stats.daysInMonth + ' ngày)')
          : '';
        metaEl.innerHTML = '<span>Đang hiển thị số liệu <strong>Tháng ' + State.pad2(stats.month) + '/' + stats.year
          + '</strong>' + escapeHtml(monthNote) + '. Bấm vào từng ô để xem ngày trực cụ thể trong tháng.</span>' + heatmapLegendHtml;
      }
    }

    var groupBy = uiState.summaryGroupBy || 'rank';
    var sections = buildSummarySections(rowsData, groupBy, state);
    var totalCols = activeSlots.length + 5;

    var html = '<table><thead><tr>';
    html += '<th scope="col" class="sticky-col">Quân nhân</th>';
    html += '<th scope="col">Nhóm</th>';
    for (var s = 0; s < activeSlots.length; s++) {
      var sl = activeSlots[s];
      html += '<th scope="col" class="col-header-' + sl.category + '">'
        + '<span class="slot-head-time">Ca ' + sl.id + '</span>'
        + '<span class="slot-head-meta">' + escapeHtml(sl.shortLabel) + '<br>(' + sl.hours.toFixed(1) + 'h)</span>'
        + '</th>';
    }
    html += '<th scope="col">Tổng ca<br><span class="slot-head-meta">(Thực / ĐM)</span></th>';
    html += '<th scope="col">Tổng giờ<br><span class="slot-head-meta">(Thực / ĐM)</span></th>';
    html += '<th scope="col">Chênh lệch</th>';
    html += '</tr></thead><tbody>';

    for (var secIdx = 0; secIdx < sections.length; secIdx++) {
      var sec = sections[secIdx];
      var secSum = Scheduler.computeGroupFairnessSummary(sec.rows, activeSlots, state, isCumulative);
      if (groupBy !== 'none') {
        html += '<tr class="summary-section-header"><td colspan="' + totalCols + '">'
          + '<div class="summary-section-header-inner">'
          + '<span>' + escapeHtml(sec.title) + ' (' + sec.rows.length + ' người · Tính công bằng: ' + secSum.eligibleMemberCount + ' người khả dụng)</span>'
          + '<span class="badge ' + (secSum.fairnessIndex >= 85 ? 'badge-ok' : 'badge-warn') + '">Công bằng nhóm: ' + secSum.fairnessIndex + '%</span>'
          + '</div></td></tr>';
      }

      for (var i = 0; i < sec.rows.length; i++) {
        var row = sec.rows[i];
        var grp = Constants.GROUPS[row.group] || Constants.GROUPS.standard;
        var rankObj = getRankInfo(row.rank);
        var targetShifts = isCumulative ? row.totalTargetShifts : row.targetShifts;
        var targetHours = isCumulative ? row.totalTargetHours : row.targetHours;
        var activeDays = isCumulative ? row.totalActiveDays : row.activeDays;
        var rowAllowed = Array.isArray(row.allowedSlotIds) ? row.allowedSlotIds : Scheduler.getMemberAllowedSlotIds(row.member, state);

        html += '<tr>';
        html += '<td class="sticky-col"><strong>' + escapeHtml(row.name) + '</strong>'
          + (activeDays === 0 ? ' <span class="badge badge-warn">Nghỉ cả kỳ</span>' : '')
          + '</td>';
        html += '<td style="white-space:nowrap"><span class="badge ' + rankObj.badgeClass + '">' + escapeHtml(rankObj.shortLabel) + '</span> '
          + '<span class="badge ' + grp.badgeClass + '">' + grp.shortLabel + '</span></td>';

        for (var si = 0; si < activeSlots.length; si++) {
          var slotObj = activeSlots[si];
          var cell = row.bySlot[slotObj.id];
          var isSlotAllowed = rowAllowed.indexOf(slotObj.id) !== -1;

          if (!isSlotAllowed && cell.count === 0) {
            html += '<td class="slot-not-assigned-rank" title="' + escapeHtml(row.name) + ' không đảm nhiệm Ca ' + slotObj.id + '">—</td>';
            continue;
          }

          var colStat = (groupBy !== 'none' ? secSum.slotStats[slotObj.id] : slotStats[slotObj.id]) || slotStats[slotObj.id];
          var avgC = colStat ? colStat.avgCount : 0;

          var heat = 'heat-0';
          if (cell.count > 0) {
            var diffRatio = avgC > 0 ? (cell.count - avgC) / Math.max(1, avgC) : 0;
            if (diffRatio <= -0.25) heat = 'heat-1';
            else if (diffRatio <= 0.25) heat = 'heat-2';
            else if (diffRatio <= 0.6) heat = 'heat-3';
            else heat = 'heat-4';
          }

          var dateList = isCumulative
            ? cell.dates
            : cell.days.map(function (d) { return State.pad2(d) + '/' + State.pad2(stats.month); });
          var isoDateList = isCumulative
            ? (cell.isoDates || [])
            : cell.days.map(function (d) { return State.formatDateISO(stats.year, stats.month, d); });
          var titleText = row.name + ' · Ca ' + slotObj.id + ' (' + slotObj.label + '): '
            + cell.count + ' ca / ' + cell.hours.toFixed(1) + 'h'
            + (dateList.length ? ' — Ngày: ' + dateList.join(', ') : '');

          var cellContent = '';
          if (metric === 'count') {
            cellContent = '<span class="slot-cell-main">' + cell.count + '</span>';
          } else if (metric === 'hours') {
            cellContent = '<span class="slot-cell-main">' + cell.hours.toFixed(1) + 'h</span>';
          } else {
            cellContent = '<span class="slot-cell-main">' + cell.count + ' ca</span>'
              + '<span class="slot-cell-sub">' + cell.hours.toFixed(1) + 'h</span>';
          }

          html += '<td class="num-cell slot-detail-cell ' + heat + '" tabindex="0" role="button" '
            + 'data-action="slot-detail" '
            + 'data-member-name="' + escapeHtml(row.name) + '" '
            + 'data-slot-label="' + escapeHtml('Ca ' + slotObj.id + ' (' + slotObj.label + ')') + '" '
            + 'data-count="' + cell.count + '" '
            + 'data-hours="' + cell.hours.toFixed(1) + '" '
            + 'data-dates="' + escapeHtml(dateList.join(', ')) + '" '
            + 'data-iso-dates="' + escapeHtml(isoDateList.join(',')) + '" '
            + 'aria-label="' + escapeHtml(titleText) + '" '
            + 'title="' + escapeHtml(titleText) + '">' + cellContent + '</td>';
        }

        html += '<td class="num-cell"><strong>' + row.actualShifts + '</strong> / ' + targetShifts.toFixed(1) + '</td>';
        html += '<td class="num-cell"><strong>' + row.actualHours.toFixed(1) + 'h</strong> / ' + targetHours.toFixed(1) + 'h</td>';
        html += '<td class="num-cell">' + formatDelta(row.deltaShifts, 1) + ' ca<br><span class="slot-cell-sub">' + formatDelta(row.deltaHours, 1) + 'h</span></td>';
        html += '</tr>';
      }

      if (groupBy !== 'none') {
        html += '<tr class="summary-section-footer"><td class="sticky-col">TB / Min–Max nhóm</td><td>-</td>';
        for (var sf = 0; sf < activeSlots.length; sf++) {
          var sSt = secSum.slotStats[activeSlots[sf].id];
          if (!sSt || sSt.eligibleCount === 0) {
            html += '<td class="num-cell">—</td>';
          } else {
            html += '<td class="num-cell">TB ' + sSt.avgCount.toFixed(1) + '<br><span class="slot-cell-sub">' + sSt.minCount + '–' + sSt.maxCount + ' ca</span></td>';
          }
        }
        html += '<td colspan="3" class="num-cell">Chỉ tính người khả dụng &amp; đảm nhiệm ca</td></tr>';
      }
    }

    html += '</tbody><tfoot>';
    html += '<tr><td class="sticky-col">TB toàn đơn vị (người đảm nhiệm)</td><td>-</td>';
    for (var f1 = 0; f1 < activeSlots.length; f1++) {
      var st1 = slotStats[activeSlots[f1].id];
      html += '<td class="num-cell">' + st1.avgCount.toFixed(1) + ' ca<br><span class="slot-cell-sub">' + st1.avgHours.toFixed(1) + 'h</span></td>';
    }
    html += '<td colspan="3" class="num-cell">Loại trừ người nghỉ trọn kỳ &amp; không đảm nhiệm ca</td></tr>';

    html += '<tr><td class="sticky-col">Min – Max (người đảm nhiệm)</td><td>-</td>';
    for (var f2 = 0; f2 < activeSlots.length; f2++) {
      var st2 = slotStats[activeSlots[f2].id];
      html += '<td class="num-cell">' + st2.minCount + ' – ' + st2.maxCount + '</td>';
    }
    html += '<td colspan="3" class="num-cell">Chênh lệch càng nhỏ càng công bằng</td></tr>';
    html += '</tfoot></table>';

    container.innerHTML = html;
  }

  function renderFairnessTable(ctx, stats) {
    var container = document.getElementById('fairness-table-container');
    if (!container) return;
    var groupBy = (ctx.uiState && ctx.uiState.summaryGroupBy) || 'rank';
    var sections = buildSummarySections(stats.members, groupBy, ctx.state);

    var html = '<table><thead><tr>'
      + '<th scope="col" class="sticky-col">Quân nhân</th>'
      + '<th scope="col">Nhóm</th>'
      + '<th scope="col">Ngày khả dụng</th>'
      + '<th scope="col">Phép / Công tác<br><span class="slot-head-meta">(Miễn phạt)</span></th>'
      + '<th scope="col">Ngoài TG gác</th>'
      + '<th scope="col">Định mức ca</th>'
      + '<th scope="col">Thực tế ca</th>'
      + '<th scope="col">Hoàn thành</th>'
      + '<th scope="col">Chênh lệch</th>'
      + '<th scope="col">Cuối tuần<br><span class="slot-head-meta">(T7 / CN)</span></th>'
      + '<th scope="col">Ngày / Chiều-Tối / Đêm</th>'
      + '<th scope="col">Tổng giờ</th>'
      + '</tr></thead><tbody>';

    for (var secIdx = 0; secIdx < sections.length; secIdx++) {
      var sec = sections[secIdx];
      var secSum = Scheduler.computeGroupFairnessSummary(sec.rows, stats.activeSlots, ctx.state, false);
      if (groupBy !== 'none') {
        html += '<tr class="summary-section-header"><td colspan="12">'
          + '<div class="summary-section-header-inner">'
          + '<span>' + escapeHtml(sec.title) + ' (' + sec.rows.length + ' người · Khả dụng: ' + secSum.eligibleMemberCount + ')</span>'
          + '<span class="badge ' + (secSum.fairnessIndex >= 85 ? 'badge-ok' : 'badge-warn') + '">Công bằng nhóm: ' + secSum.fairnessIndex + '%</span>'
          + '</div></td></tr>';
      }

      for (var i = 0; i < sec.rows.length; i++) {
        var ms = sec.rows[i];
        var grp = Constants.GROUPS[ms.group] || Constants.GROUPS.standard;
        var rankObj = getRankInfo(ms.rank);
        var pct = ms.targetShifts > 0 ? Math.min(100, Math.round((ms.actualShifts / ms.targetShifts) * 100)) : (ms.actualShifts === 0 ? 100 : 0);

        html += '<tr>';
        html += '<td class="sticky-col"><strong>' + escapeHtml(ms.name) + '</strong></td>';
        html += '<td style="white-space:nowrap"><span class="badge ' + rankObj.badgeClass + '">' + escapeHtml(rankObj.shortLabel) + '</span> '
          + '<span class="badge ' + grp.badgeClass + '">' + grp.shortLabel + '</span></td>';
        html += '<td class="num-cell"><strong>' + ms.activeDays + '</strong>/' + ms.totalDaysInMonth + '</td>';
        html += '<td class="num-cell">' + ms.leaveDays + 'P · ' + ms.dutyDays + 'CT</td>';
        html += '<td class="num-cell">' + (ms.inactiveDays > 0 ? ms.inactiveDays + ' ngày' : '-') + '</td>';
        html += '<td class="num-cell">' + ms.targetShifts.toFixed(2) + '</td>';
        html += '<td class="num-cell"><strong>' + ms.actualShifts + '</strong></td>';
        html += '<td class="num-cell">'
          + '<div class="quota-bar-wrap" title="' + pct + '% định mức"><div class="quota-bar-fill" style="width:' + pct + '%"></div></div> '
          + '<span>' + pct + '%</span>'
          + '</td>';
        html += '<td class="num-cell">' + formatDelta(ms.deltaShifts, 2) + '</td>';
        html += '<td class="num-cell"><strong>' + ms.actualWeekend + '</strong>'
          + '<span class="slot-cell-sub">(ĐM: ' + ms.targetWeekend.toFixed(1) + ')</span></td>';
        html += '<td class="num-cell">' + ms.actualDay + ' / ' + ms.actualEvening + ' / <strong>' + ms.actualNight + '</strong>'
          + '<span class="slot-cell-sub">(ĐM đêm: ' + ms.targetNight.toFixed(1) + ')</span></td>';
        html += '<td class="num-cell"><strong>' + ms.actualHours.toFixed(1) + 'h</strong>'
          + '<span class="slot-cell-sub">(ĐM: ' + ms.targetHours.toFixed(1) + 'h)</span></td>';
        html += '</tr>';
      }
    }

    html += '</tbody></table>';
    container.innerHTML = html;
  }

  function getRankInfo(rankKey) {
    var key = (Constants.RANKS && Constants.RANKS[rankKey]) ? rankKey : 'soldier';
    return (Constants.RANKS && Constants.RANKS[key]) || {
      id: 'soldier',
      label: 'Chiến sĩ',
      shortLabel: 'CS',
      defaultSlots: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      restrictedToDefault: false,
      badgeClass: 'badge-rank-soldier'
    };
  }

  function formatAllowedSlotsSummary(member, state) {
    var allSlots = Scheduler.getAllSlots(state);
    var allowed = Scheduler.getMemberAllowedSlotIds(member, state);
    var rankInfo = getRankInfo(member && member.rank);
    var isCustom = Array.isArray(member && member.allowedSlotIds) && member.allowedSlotIds.length > 0;
    var title = 'Ca đảm nhiệm: ' + allowed.map(function (id) { return 'Ca ' + id; }).join(', ');
    var text = '';
    if (rankInfo.id === 'officer' && !isCustom) {
      text = 'Ca 7–11';
    } else if (allowed.length === allSlots.length) {
      text = allSlots.length + '/' + allSlots.length + ' ca';
    } else {
      text = allowed.length + '/' + allSlots.length + ' ca';
    }
    return { text: text, title: title, isCustom: isCustom || rankInfo.id === 'officer' };
  }

  function buildMemberSlotCheckboxesHtml(prefix, rankKey, allowedSlotIds, state, groupKey) {
    var allSlots = Scheduler.getAllSlots(state);
    var rankInfo = getRankInfo(rankKey);
    var capIds = Scheduler.getMemberAllowedSlotIds({ rank: rankInfo.id, group: groupKey || 'standard', allowedSlotIds: null }, state);
    var restricted = capIds.length < allSlots.length;
    var capSet = {};
    for (var c = 0; c < capIds.length; c++) capSet[capIds[c]] = true;

    var effective = Scheduler.getMemberAllowedSlotIds({ rank: rankInfo.id, group: groupKey || 'standard', allowedSlotIds: allowedSlotIds }, state);
    var checkedSet = {};
    for (var e = 0; e < effective.length; e++) checkedSet[effective[e]] = true;

    var html = '<div class="member-slot-presets" data-slot-picker-prefix="' + escapeHtml(prefix) + '">'
      + '<button type="button" class="btn btn-sm btn-secondary" data-action="member-slots-preset" data-prefix="' + escapeHtml(prefix) + '" data-preset="all">' + (restricted ? 'Theo Đối tượng/Nhóm (' + capIds.length + ')' : 'Tất cả 11 ca') + '</button>'
      + (!restricted ? '<button type="button" class="btn btn-sm btn-outline" data-action="member-slots-preset" data-prefix="' + escapeHtml(prefix) + '" data-preset="night_only">Chỉ đêm (Ca 7–11)</button>' : '')
      + (!restricted ? '<button type="button" class="btn btn-sm btn-outline" data-action="member-slots-preset" data-prefix="' + escapeHtml(prefix) + '" data-preset="no_morning">Bỏ sáng (Ca 5–11)</button>' : '')
      + (!restricted ? '<button type="button" class="btn btn-sm btn-outline" data-action="member-slots-preset" data-prefix="' + escapeHtml(prefix) + '" data-preset="no_afternoon">Bỏ chiều (Ca 1–2, 7–11)</button>' : '')
      + '</div>'
      + '<div class="member-slot-grid" data-slot-grid-prefix="' + escapeHtml(prefix) + '">';

    for (var i = 0; i < allSlots.length; i++) {
      var sl = allSlots[i];
      var isAllowedByRank = Boolean(capSet[sl.id]);
      var isChecked = isAllowedByRank && Boolean(checkedSet[sl.id]);
      html += '<label class="member-slot-item' + (isAllowedByRank ? '' : ' is-disabled') + '" title="Ca ' + sl.id + ' (' + escapeHtml(sl.label) + ')">'
        + '<input type="checkbox" name="' + escapeHtml(prefix) + '-slot" value="' + sl.id + '" data-slot-picker="' + escapeHtml(prefix) + '"'
        + (isChecked ? ' checked' : '')
        + (isAllowedByRank ? '' : ' disabled') + '>'
        + '<span><strong>Ca ' + sl.id + '</strong> <small>(' + escapeHtml(sl.shortLabel) + ')</small></span>'
        + '</label>';
    }
    html += '</div>';
    if (restricted) {
      html += '<div class="day-meta" style="margin-top:6px">Các ca bị làm mờ đang tắt trong cấu hình Đối tượng / Nhóm (mục Cấu hình ca trực).</div>';
    }
    return html;
  }

  function renderAddMemberSlotsPicker(ctx) {
    var bodyEl = document.getElementById('new-member-slots-body');
    var countEl = document.getElementById('new-member-slots-count');
    var rankEl = document.getElementById('new-member-rank');
    if (!bodyEl) return;
    var rankVal = rankEl ? rankEl.value : 'soldier';
    var existingCbs = bodyEl.querySelectorAll('input[data-slot-picker="new-member"]');
    var selectedIds = null;
    if (existingCbs.length > 0 && bodyEl.getAttribute('data-rendered-rank') === rankVal) {
      selectedIds = [];
      for (var i = 0; i < existingCbs.length; i++) {
        if (existingCbs[i].checked && !existingCbs[i].disabled) {
          selectedIds.push(parseInt(existingCbs[i].value, 10));
        }
      }
    }
    bodyEl.setAttribute('data-rendered-rank', rankVal);
    bodyEl.innerHTML = buildMemberSlotCheckboxesHtml('new-member', rankVal, selectedIds, ctx.state);
    if (countEl) {
      var allLen = Scheduler.getAllSlots(ctx.state).length;
      var eff = Scheduler.getMemberAllowedSlotIds({ rank: rankVal, allowedSlotIds: selectedIds }, ctx.state);
      countEl.textContent = eff.length + '/' + allLen + ' ca';
    }
  }

  function formatAbsenceRangeText(ab) {
    var hasS = Boolean(ab && ab.startDate);
    var hasE = Boolean(ab && ab.endDate);
    if (hasS && hasE) {
      return State.formatDateVN(ab.startDate) + ' → ' + State.formatDateVN(ab.endDate);
    }
    if (hasS) {
      return 'Từ ' + State.formatDateVN(ab.startDate) + ' → Chưa xác định';
    }
    if (hasE) {
      return 'Đến hết ' + State.formatDateVN(ab.endDate);
    }
    return '-';
  }

  function renderPersonnelPanel(ctx, stats) {
    var state = ctx.state;
    var uiState = ctx.uiState || {};
    var badgesEl = document.getElementById('roster-summary-badges');
    var container = document.getElementById('personnel-table-container');
    var batchBtn = document.getElementById('btn-toggle-batch-edit');
    var batchBar = document.getElementById('batch-edit-bar');
    var showDelBtn = document.getElementById('btn-toggle-show-deleted');
    if (!container) return;

    var sorted = Personnel
      ? Personnel.sortPersonnelForDisplay(state.personnel)
      : { active: state.personnel, inactive: [], deleted: [], ordered: state.personnel };

    var isBatch = Boolean(uiState.batchEditMode);
    var drafts = uiState.batchDrafts || {};
    var dirtyCount = Object.keys(drafts).length;

    if (batchBtn) {
      batchBtn.classList.toggle('active', isBatch);
      batchBtn.setAttribute('aria-pressed', isBatch ? 'true' : 'false');
      batchBtn.textContent = isBatch ? 'Đang sửa nhanh trên bảng' : 'Sửa nhanh trên bảng';
    }

    if (batchBar) {
      if (isBatch) {
        batchBar.classList.remove('hidden');
        batchBar.innerHTML = ''
          + '<div class="batch-edit-info">'
          + iconHtml('edit', { size: 15 })
          + '<span><strong>Chế độ Batch Edit:</strong> Chạm (Tap) vào ô để sửa trực tiếp, vuốt (Swipe) để kéo bảng.</span>'
          + (dirtyCount > 0 ? '<span class="badge badge-today">' + dirtyCount + ' dòng đã sửa</span>' : '')
          + '</div>'
          + '<div class="batch-edit-actions">'
          + '  <button type="button" class="btn btn-sm btn-primary" data-action="batch-save"' + (dirtyCount === 0 ? ' disabled' : '') + '>Lưu thay đổi (' + dirtyCount + ')</button>'
          + '  <button type="button" class="btn btn-sm btn-secondary" data-action="batch-cancel">Hủy</button>'
          + '</div>';
      } else {
        batchBar.classList.add('hidden');
        batchBar.innerHTML = '';
      }
    }

    if (showDelBtn) {
      var delLen = sorted.deleted.length;
      showDelBtn.classList.toggle('hidden', delLen === 0);
      showDelBtn.setAttribute('aria-pressed', uiState.showDeletedPersonnel ? 'true' : 'false');
      showDelBtn.textContent = (uiState.showDeletedPersonnel ? 'Ẩn đã xóa (' : 'Hiện đã xóa (') + delLen + ')';
    }

    var countEven = 0;
    var countOdd = 0;
    var countStd = 0;
    var countOfficer = 0;
    var countNco = 0;
    var countSoldier = 0;
    for (var i = 0; i < sorted.active.length; i++) {
      var g = sorted.active[i].group;
      if (g === 'family_even') countEven++;
      else if (g === 'family_odd') countOdd++;
      else countStd++;

      var r = Personnel && typeof Personnel.getMemberRank === 'function'
        ? Personnel.getMemberRank(sorted.active[i])
        : (sorted.active[i].rank || 'soldier');
      if (r === 'officer') countOfficer++;
      else if (r === 'nco') countNco++;
      else countSoldier++;
    }

    if (badgesEl) {
      badgesEl.innerHTML = ''
        + '<span class="badge badge-ok">Đang gác: ' + sorted.active.length + '</span>'
        + (countOfficer > 0 ? '<span class="badge badge-rank-officer">SQ: ' + countOfficer + '</span>' : '')
        + (countNco > 0 ? '<span class="badge badge-rank-nco">QNCN: ' + countNco + '</span>' : '')
        + (countSoldier > 0 ? '<span class="badge badge-rank-soldier">CS: ' + countSoldier + '</span>' : '')
        + '<span class="badge badge-even">Chẵn: ' + countEven + '</span>'
        + '<span class="badge badge-odd">Lẻ: ' + countOdd + '</span>'
        + '<span class="badge badge-std">TC: ' + countStd + '</span>'
        + (sorted.inactive.length > 0 ? '<span class="badge badge-warn">Inactive: ' + sorted.inactive.length + '</span>' : '');
    }

    var colCount = isBatch ? 10 : 11;
    var html = '<table><thead><tr>'
      + '<th scope="col">STT</th>'
      + '<th scope="col">Mã ID</th>'
      + '<th scope="col" class="sticky-col">Họ và tên</th>'
      + '<th scope="col">Đối tượng</th>'
      + '<th scope="col">Nhóm GĐ</th>'
      + '<th scope="col">Ca đảm nhiệm</th>'
      + '<th scope="col">Trạng thái</th>'
      + '<th scope="col">Bắt đầu gác</th>'
      + '<th scope="col">Kết thúc gác</th>'
      + '<th scope="col">Ghi chú</th>'
      + (isBatch ? '' : '<th scope="col">Thao tác</th>')
      + '</tr></thead><tbody>';

    function renderMemberRow(m, seqNum, tier) {
      var d = drafts[m.id] || {};
      var effName = d.name !== undefined ? d.name : m.name;
      var effRank = d.rank !== undefined ? d.rank : (Personnel && typeof Personnel.getMemberRank === 'function' ? Personnel.getMemberRank(m) : (m.rank || 'soldier'));
      var effGroup = d.group !== undefined ? d.group : m.group;
      var effStatus = d.status !== undefined ? d.status : (Personnel ? Personnel.getMemberStatus(m) : (m.status || 'active'));
      var effStart = d.dutyStartDate !== undefined ? d.dutyStartDate : (m.dutyStartDate || '');
      var effEnd = d.dutyEndDate !== undefined ? d.dutyEndDate : (m.dutyEndDate || '');
      var effNote = d.note !== undefined ? d.note : (m.note || '');

      var ms = stats.memberMap[m.id];
      var grp = Constants.GROUPS[effGroup] || Constants.GROUPS.standard;
      var rankObj = getRankInfo(effRank);
      var slotSummary = formatAllowedSlotsSummary({ rank: effRank, allowedSlotIds: m.allowedSlotIds }, state);
      var stMeta = (Constants.PERSONNEL_STATUSES && Constants.PERSONNEL_STATUSES[effStatus]) || { label: 'Đang gác', badgeClass: 'badge-ok' };

      var statusBadge = '<span class="badge ' + stMeta.badgeClass + '">' + stMeta.label + '</span>';
      if (effStatus === 'active' && ms) {
        if (ms.rosterDays === 0) {
          statusBadge = '<span class="badge badge-danger">Ngoài TG T' + State.pad2(stats.month) + '</span>';
        } else if (ms.inactiveDays > 0) {
          statusBadge = '<span class="badge badge-warn">Gác ' + ms.rosterDays + '/' + ms.totalDaysInMonth + ' ngày</span>';
        } else {
          statusBadge = '<span class="badge badge-ok">Đang gác (' + ms.activeDays + ' ngày)</span>';
        }
      }

      var rowCls = tier === 'inactive' ? 'row-inactive' : (tier === 'deleted' ? 'row-deleted' : '');
      var canBatch = isBatch && tier !== 'deleted';

      function batchAttrs(field) {
        if (!canBatch) return '';
        var dirtyCls = d[field] !== undefined ? ' is-dirty' : '';
        return ' data-batch-cell="1" data-member-id="' + escapeHtml(m.id) + '" data-field="' + field + '" tabindex="0" role="button" title="Chạm (Tap) để sửa nhanh"' + (dirtyCls ? ' data-dirty="1"' : '');
      }

      function batchCellClass(baseCls, field) {
        if (!canBatch) return baseCls;
        return (baseCls ? baseCls + ' ' : '') + 'batch-cell' + (d[field] !== undefined ? ' is-dirty' : '');
      }

      var slotBadgeHtml = tier === 'deleted' || isBatch
        ? '<span class="badge' + (slotSummary.isCustom ? ' badge-slots-custom' : ' badge-std') + '" title="' + escapeHtml(slotSummary.title) + '">' + escapeHtml(slotSummary.text) + '</span>'
        : '<button type="button" class="badge badge-slots-btn' + (slotSummary.isCustom ? ' badge-slots-custom' : '') + '" data-action="edit-member-slots" data-member-id="' + escapeHtml(m.id) + '" title="' + escapeHtml(slotSummary.title) + ' — Bấm để chỉnh ca đảm nhiệm">' + escapeHtml(slotSummary.text) + '</button>';

      var rHtml = '<tr class="' + rowCls + '">';
      rHtml += '<td class="num-cell">' + seqNum + '</td>';
      rHtml += '<td class="num-cell"><span class="member-id-code">' + escapeHtml(m.id) + '</span></td>';
      rHtml += '<td class="' + batchCellClass('sticky-col', 'name') + '"' + batchAttrs('name') + '><strong>' + escapeHtml(effName) + '</strong></td>';
      rHtml += '<td class="' + batchCellClass('', 'rank') + '"' + batchAttrs('rank') + '><span class="badge ' + rankObj.badgeClass + '">' + escapeHtml(rankObj.shortLabel) + '</span></td>';
      rHtml += '<td class="' + batchCellClass('', 'group') + '"' + batchAttrs('group') + '><span class="badge ' + grp.badgeClass + '">' + grp.shortLabel + '</span></td>';
      rHtml += '<td class="num-cell">' + slotBadgeHtml + '</td>';
      rHtml += '<td class="' + batchCellClass('num-cell', 'status') + '"' + batchAttrs('status') + '>' + statusBadge + '</td>';
      rHtml += '<td class="' + batchCellClass('num-cell', 'dutyStartDate') + '"' + batchAttrs('dutyStartDate') + '>' + (effStart ? State.formatDateVN(effStart) : '<span class="day-meta">-</span>') + '</td>';
      rHtml += '<td class="' + batchCellClass('num-cell', 'dutyEndDate') + '"' + batchAttrs('dutyEndDate') + '>' + (effEnd ? State.formatDateVN(effEnd) : '<span class="day-meta">Đang trực</span>') + '</td>';
      rHtml += '<td class="' + batchCellClass('', 'note') + '"' + batchAttrs('note') + '>' + escapeHtml(effNote || '-') + '</td>';

      if (!isBatch) {
        rHtml += '<td class="num-cell" style="white-space:nowrap">';
        if (tier === 'deleted') {
          rHtml += '<button type="button" class="btn btn-sm btn-primary" data-action="restore-member" data-member-id="' + escapeHtml(m.id) + '">' + iconHtml('refresh', { size: 13 }) + '<span>Khôi phục</span></button> '
            + '<button type="button" class="btn btn-sm btn-danger-outline" data-action="hard-delete-member" data-member-id="' + escapeHtml(m.id) + '">' + iconHtml('trash', { size: 13 }) + '<span>Xóa vĩnh viễn</span></button>';
        } else {
          var toggleLabel = tier === 'inactive' ? 'Kích hoạt' : 'Inactive';
          var toggleCls = tier === 'inactive' ? 'btn-accent' : 'btn-outline';
          rHtml += '<button type="button" class="btn btn-sm ' + toggleCls + '" data-action="toggle-member-status" data-member-id="' + escapeHtml(m.id) + '">' + toggleLabel + '</button> ';
          rHtml += '<button type="button" class="btn btn-sm btn-secondary" data-action="edit-member" data-member-id="' + escapeHtml(m.id) + '">' + iconHtml('edit', { size: 13 }) + '<span>Sửa</span></button> ';
          rHtml += '<button type="button" class="btn btn-sm btn-danger-outline" data-action="delete-member" data-member-id="' + escapeHtml(m.id) + '">' + iconHtml('trash', { size: 13 }) + '<span>Xóa</span></button>';
        }
        rHtml += '</td>';
      }

      rHtml += '</tr>';
      return rHtml;
    }

    var seq = 1;
    for (var a = 0; a < sorted.active.length; a++) {
      html += renderMemberRow(sorted.active[a], seq++, 'active');
    }

    if (sorted.inactive.length > 0) {
      html += '<tr class="roster-section-row"><td colspan="' + colCount + '">Nhóm ngừng gác · Inactive (' + sorted.inactive.length + ')</td></tr>';
      for (var inIdx = 0; inIdx < sorted.inactive.length; inIdx++) {
        html += renderMemberRow(sorted.inactive[inIdx], seq++, 'inactive');
      }
    }

    if (uiState.showDeletedPersonnel && sorted.deleted.length > 0) {
      html += '<tr class="roster-section-row"><td colspan="' + colCount + '">'
        + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">'
        + '<span>Đã xóa · Giữ mã ID và lịch sử (' + sorted.deleted.length + ')</span>'
        + (!isBatch ? '<button type="button" class="btn btn-sm btn-danger-outline" data-action="hard-delete-all-deleted">' + iconHtml('trash', { size: 13 }) + '<span>Xóa vĩnh viễn tất cả (' + sorted.deleted.length + ')</span></button>' : '')
        + '</div></td></tr>';
      for (var dIdx = 0; dIdx < sorted.deleted.length; dIdx++) {
        html += renderMemberRow(sorted.deleted[dIdx], seq++, 'deleted');
      }
    }

    if (sorted.active.length === 0 && sorted.inactive.length === 0 && (!uiState.showDeletedPersonnel || sorted.deleted.length === 0)) {
      html += '<tr><td colspan="' + colCount + '">'
        + '<div class="empty-state-card" style="margin:6px 0">'
        + '  <div class="empty-state-lead">'
        + '    <div class="empty-state-icon">' + iconHtml('users', { size: 20 }) + '</div>'
        + '    <div><h2 class="empty-state-title">Chưa có quân nhân trong danh sách</h2><p class="empty-state-desc">Thêm quân nhân mới hoặc khôi phục bộ 13 quân nhân mặc định để bắt đầu xếp lịch.</p></div>'
        + '  </div>'
        + '  <div class="empty-state-actions">'
        + '    <button type="button" class="btn btn-sm btn-primary" data-action="empty-add-member">' + iconHtml('plus', { size: 14 }) + '<span>Thêm quân nhân</span></button>'
        + '    <button type="button" class="btn btn-sm btn-secondary" data-action="empty-reset-roster">' + iconHtml('refresh', { size: 14 }) + '<span>Mặc định 13</span></button>'
        + '  </div>'
        + '</div>'
        + '</td></tr>';
    }

    html += '</tbody></table>';
    container.innerHTML = html;
    renderAddMemberSlotsPicker(ctx);
  }

  function renderAbsencesPanel(ctx) {
    var state = ctx.state;
    var absMemberSel = document.getElementById('abs-member-id');
    var filterSel = document.getElementById('filter-abs-member');
    var listEl = document.getElementById('absence-list-container');
    var badgeEl = document.getElementById('absences-summary-badge');

    if (badgeEl) {
      badgeEl.textContent = (state.absences || []).length + ' đợt';
    }

    var sortedAbs = Personnel ? Personnel.sortPersonnelForDisplay(state.personnel) : { active: state.personnel, inactive: [] };
    var absMembers = sortedAbs.active.concat(sortedAbs.inactive);

    if (absMemberSel) {
      var prevVal = absMemberSel.value;
      var opts = '';
      for (var i = 0; i < absMembers.length; i++) {
        var m = absMembers[i];
        var suf = m.status === 'inactive' ? ' (Inactive)' : '';
        opts += '<option value="' + escapeHtml(m.id) + '"' + (m.id === prevVal ? ' selected' : '') + '>' + escapeHtml(m.name + suf) + '</option>';
      }
      absMemberSel.innerHTML = opts;
    }

    if (filterSel) {
      var prevF = ctx.uiState.absFilterMemberId || '';
      var fOpts = '<option value="">Tất cả quân nhân</option>';
      for (var j = 0; j < absMembers.length; j++) {
        var mem = absMembers[j];
        var fSuf = mem.status === 'inactive' ? ' (Inactive)' : '';
        fOpts += '<option value="' + escapeHtml(mem.id) + '"' + (mem.id === prevF ? ' selected' : '') + '>' + escapeHtml(mem.name + fSuf) + '</option>';
      }
      filterSel.innerHTML = fOpts;
    }

    if (!listEl) return;
    var memberNames = {};
    for (var p = 0; p < state.personnel.length; p++) {
      memberNames[state.personnel[p].id] = state.personnel[p].name;
    }

    var filterId = ctx.uiState.absFilterMemberId || '';
    var filtered = (state.absences || []).filter(function (ab) {
      return !filterId || ab.memberId === filterId;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = ''
        + '<div class="empty-state-card" style="margin:0">'
        + '  <div class="empty-state-lead">'
        + '    <div class="empty-state-icon">' + iconHtml('calendar', { size: 18 }) + '</div>'
        + '    <div><h2 class="empty-state-title">Chưa có lịch Nghỉ phép / Công tác</h2><p class="empty-state-desc">Thêm đợt vắng mặt để hệ thống tự chặn phân ca và miễn trừ định mức.</p></div>'
        + '  </div>'
        + '  <div class="empty-state-actions">'
        + '    <button type="button" class="btn btn-sm btn-primary" data-action="empty-add-absence">' + iconHtml('plus', { size: 14 }) + '<span>Thêm lịch nghỉ</span></button>'
        + '  </div>'
        + '</div>';
      return;
    }

    var html = '';
    for (var k = 0; k < filtered.length; k++) {
      var ab = filtered[k];
      var typeInfo = Constants.ABSENCE_TYPES[ab.type] || Constants.ABSENCE_TYPES.leave;
      var badgeCls = ab.type === 'duty' ? 'badge-even' : 'badge-warn';
      html += '<div class="absence-item">'
        + '<div>'
        + '  <div><strong>' + escapeHtml(memberNames[ab.memberId] || 'Không rõ') + '</strong> '
        + '  <span class="badge ' + badgeCls + '">' + typeInfo.label + '</span>'
        + ((!ab.startDate || !ab.endDate) ? ' <span class="badge badge-std">Mở 1 đầu</span>' : '')
        + '  </div>'
        + '  <div class="day-meta">' + escapeHtml(formatAbsenceRangeText(ab))
        + (ab.note ? ' · ' + escapeHtml(ab.note) : '') + '</div>'
        + '</div>'
        + '<div class="absence-item-actions">'
        + '  <button type="button" class="btn btn-sm btn-secondary" data-action="edit-absence" data-absence-id="' + escapeHtml(ab.id) + '">' + iconHtml('edit', { size: 13 }) + '<span>Sửa</span></button>'
        + '  <button type="button" class="btn btn-sm btn-danger-outline" data-action="delete-absence" data-absence-id="' + escapeHtml(ab.id) + '">Xóa</button>'
        + '</div>'
        + '</div>';
    }
    listEl.innerHTML = html;
  }

  function renderSettingsPanel(ctx) {
    var state = ctx.state;
    var settings = state.settings || Constants.DEFAULT_SETTINGS;
    var allSlots = Scheduler.getAllSlots(state);
    var activeSet = {};
    for (var i = 0; i < settings.activeSlotIds.length; i++) {
      activeSet[settings.activeSlotIds[i]] = true;
    }

    var listEl = document.getElementById('slot-checkboxes-container');
    var totalHours = 0;
    if (listEl) {
      var html = '';
      for (var s = 0; s < allSlots.length; s++) {
        var sl = allSlots[s];
        var checked = Boolean(activeSet[sl.id]);
        if (checked) totalHours += sl.hours;

        html += '<div class="slot-editor-row ' + (checked ? '' : 'is-inactive') + '">'
          + '  <label class="slot-editor-toggle">'
          + '    <input type="checkbox" data-action="toggle-slot" value="' + sl.id + '"' + (checked ? ' checked' : '') + '>'
          + '    <span>Ca ' + sl.id + '</span>'
          + '  </label>'
          + '  <div class="slot-editor-times">'
          + '    <input type="time" class="slot-time-input" data-action="edit-slot-field" data-slot-id="' + sl.id + '" data-field="startTime" value="' + escapeHtml(sl.startTime) + '" aria-label="Giờ bắt đầu Ca ' + sl.id + '">'
          + '    <span>&rarr;</span>'
          + '    <input type="time" class="slot-time-input" data-action="edit-slot-field" data-slot-id="' + sl.id + '" data-field="endTime" value="' + escapeHtml(sl.endTime) + '" aria-label="Giờ kết thúc Ca ' + sl.id + '">'
          + '    <span class="slot-hours-pill">' + sl.hours.toFixed(1) + 'h</span>'
          + '  </div>'
          + '  <div class="slot-editor-meta">'
          + '    <select class="slot-cat-select" data-action="edit-slot-field" data-slot-id="' + sl.id + '" data-field="category" aria-label="Phân loại Ca ' + sl.id + '">'
          + '      <option value="day"' + (sl.category === 'day' ? ' selected' : '') + '>Ngày</option>'
          + '      <option value="evening"' + (sl.category === 'evening' ? ' selected' : '') + '>Chiều/Tối</option>'
          + '      <option value="night"' + (sl.category === 'night' ? ' selected' : '') + '>Đêm</option>'
          + '    </select>'
          + '  </div>'
          + '</div>';
      }
      listEl.innerHTML = html;
    }

    var rgEl = document.getElementById('rank-group-slots-container');
    if (rgEl) {
      var rgHtml = '<table class="rank-group-matrix"><thead><tr><th scope="col" class="sticky-col">Đối tượng / Nhóm</th>';
      for (var cs = 0; cs < allSlots.length; cs++) {
        rgHtml += '<th scope="col" class="col-header-' + allSlots[cs].category + '" title="Ca ' + allSlots[cs].id + ' (' + escapeHtml(allSlots[cs].label) + ')">Ca ' + allSlots[cs].id + '</th>';
      }
      rgHtml += '</tr></thead><tbody>';

      rgHtml += '<tr class="rg-section-row"><td colspan="' + (allSlots.length + 1) + '">Theo Đối tượng</td></tr>';
      var rKeys = ['officer', 'nco', 'soldier'];
      for (var rk = 0; rk < rKeys.length; rk++) {
        var rKey = rKeys[rk];
        var rMeta = getRankInfo(rKey);
        var rAllowed = Scheduler.getRankAllowedSlotIds(rKey, state);
        var rSet = {};
        for (var ra = 0; ra < rAllowed.length; ra++) rSet[rAllowed[ra]] = true;
        rgHtml += '<tr><td class="sticky-col"><span class="badge ' + rMeta.badgeClass + '">' + escapeHtml(rMeta.label) + '</span> <span class="day-meta">(' + rAllowed.length + '/' + allSlots.length + ')</span></td>';
        for (var rs = 0; rs < allSlots.length; rs++) {
          var sidR = allSlots[rs].id;
          rgHtml += '<td><input type="checkbox" data-action="toggle-rank-slot" data-rank-key="' + rKey + '" data-slot-id="' + sidR + '"'
            + (rSet[sidR] ? ' checked' : '') + ' aria-label="' + escapeHtml(rMeta.label + ' Ca ' + sidR) + '"></td>';
        }
        rgHtml += '</tr>';
      }

      rgHtml += '<tr class="rg-section-row"><td colspan="' + (allSlots.length + 1) + '">Theo Nhóm Khu GĐ (Chẵn &harr; Lẻ · tích = được gác, bỏ tích = miễn)</td></tr>';
      var familyRows = [
        {
          field: 'isFamilyRestWindow',
          badgeClass: 'badge-even',
          label: 'GĐ ngày thường',
          title: 'Áp dụng cho GĐ Chẵn vào ngày chẵn (T2–T6) và GĐ Lẻ vào ngày lẻ (T2–T6). Tích = được phép gác, bỏ tích = miễn trực.'
        },
        {
          field: 'isFamilyWeekendRest',
          badgeClass: 'badge-odd',
          label: 'GĐ cuối tuần',
          title: 'Áp dụng cho GĐ Chẵn vào ngày chẵn cuối tuần (T7/CN) và GĐ Lẻ vào ngày lẻ cuối tuần (T7/CN). Tích = được phép gác, bỏ tích = miễn trực.'
        },
        {
          field: 'isFamilyNextMorningRest',
          badgeClass: 'badge-std',
          label: 'GĐ hôm sau',
          title: 'Áp dụng cho ngày ngược chẵn/lẻ hôm sau (GĐ Chẵn ngày lẻ · GĐ Lẻ ngày chẵn). Tích = được phép gác, bỏ tích = miễn trực.'
        }
      ];
      for (var fr = 0; fr < familyRows.length; fr++) {
        var fRow = familyRows[fr];
        var fAllowedCount = 0;
        for (var fc = 0; fc < allSlots.length; fc++) {
          if (!allSlots[fc][fRow.field]) fAllowedCount++;
        }
        rgHtml += '<tr title="' + escapeHtml(fRow.title) + '"><td class="sticky-col"><span class="badge ' + fRow.badgeClass + '">' + escapeHtml(fRow.label) + '</span> <span class="day-meta">(' + fAllowedCount + '/' + allSlots.length + ')</span></td>';
        for (var fs = 0; fs < allSlots.length; fs++) {
          var slF = allSlots[fs];
          var isAllowedF = !slF[fRow.field];
          rgHtml += '<td><input type="checkbox" data-action="toggle-family-slot" data-field="' + fRow.field + '" data-slot-id="' + slF.id + '"'
            + (isAllowedF ? ' checked' : '') + ' aria-label="' + escapeHtml(fRow.label + ' Ca ' + slF.id) + '"></td>';
        }
        rgHtml += '</tr>';
      }

      rgHtml += '</tbody></table>';
      rgEl.innerHTML = rgHtml;
    }

    var activeIdsSorted = (settings.activeSlotIds || []).slice().sort(function (a, b) { return a - b; });
    var isSamePreset = function (presetIds) {
      if (!presetIds || activeIdsSorted.length !== presetIds.length) return false;
      for (var pi = 0; pi < presetIds.length; pi++) {
        if (activeIdsSorted[pi] !== presetIds[pi]) return false;
      }
      return true;
    };
    var currentShiftMode = isSamePreset(Constants.SHIFT_PRESETS.all11)
      ? 'all11'
      : (isSamePreset(Constants.SHIFT_PRESETS.day6)
        ? 'day6'
        : (isSamePreset(Constants.SHIFT_PRESETS.night5) ? 'night5' : 'custom'));

    var sumPresetHours = function (presetIds) {
      var hSum = 0;
      var pSet = {};
      for (var hi = 0; hi < presetIds.length; hi++) pSet[presetIds[hi]] = true;
      for (var hs = 0; hs < allSlots.length; hs++) {
        if (pSet[allSlots[hs].id]) hSum += allSlots[hs].hours;
      }
      return hSum;
    };

    var btnP11 = document.getElementById('btn-preset-11');
    var btnP6 = document.getElementById('btn-preset-day6');
    var btnP5 = document.getElementById('btn-preset-night5');
    if (btnP11) {
      btnP11.classList.toggle('btn-primary', currentShiftMode === 'all11');
      btnP11.classList.toggle('btn-secondary', currentShiftMode !== 'all11');
    }
    if (btnP6) {
      btnP6.classList.toggle('btn-primary', currentShiftMode === 'day6');
      btnP6.classList.toggle('btn-secondary', currentShiftMode !== 'day6');
    }
    if (btnP5) {
      btnP5.classList.toggle('btn-primary', currentShiftMode === 'night5');
      btnP5.classList.toggle('btn-secondary', currentShiftMode !== 'night5');
    }

    var shiftModeSel = document.getElementById('select-shift-mode');
    if (shiftModeSel) {
      var optAll11 = shiftModeSel.querySelector('option[value="all11"]');
      var optDay6 = shiftModeSel.querySelector('option[value="day6"]');
      var optNight5 = shiftModeSel.querySelector('option[value="night5"]');
      var optCustom = shiftModeSel.querySelector('option[value="custom"]');
      if (optAll11) optAll11.textContent = 'Gác cả ngày — 11 ca (' + sumPresetHours(Constants.SHIFT_PRESETS.all11).toFixed(1) + ' giờ)';
      if (optDay6) optDay6.textContent = 'Chỉ gác ngày — 6 ca (Ca 1–6 · ' + sumPresetHours(Constants.SHIFT_PRESETS.day6).toFixed(1) + ' giờ)';
      if (optNight5) optNight5.textContent = 'Chỉ gác đêm — 5 ca (Ca 7–11 · ' + sumPresetHours(Constants.SHIFT_PRESETS.night5).toFixed(1) + ' giờ)';
      if (optCustom) {
        optCustom.textContent = 'Tùy chỉnh — ' + settings.activeSlotIds.length + ' ca (' + totalHours.toFixed(1) + ' giờ)';
        optCustom.hidden = currentShiftMode !== 'custom';
      }
      shiftModeSel.value = currentShiftMode;
    }

    var badgeEl = document.getElementById('settings-summary-badge');
    if (badgeEl) {
      badgeEl.textContent = settings.activeSlotIds.length + ' ca · ' + totalHours.toFixed(1) + 'h · Nghỉ ≥ ' + settings.minRestHours + 'h';
    }

    var restSel = document.getElementById('select-min-rest-hours');
    if (restSel) restSel.value = String(settings.minRestHours);
  }

  function formatDateTimeVN(isoStr) {
    if (!isoStr) return 'Chưa có';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return State.pad2(d.getDate()) + '/' + State.pad2(d.getMonth() + 1) + '/' + d.getFullYear()
      + ' ' + State.pad2(d.getHours()) + ':' + State.pad2(d.getMinutes());
  }

  function renderCloudSyncCard(ctx) {
    var SyncMod = (typeof window !== 'undefined' && window.GuardApp && window.GuardApp.Sync) ? window.GuardApp.Sync : null;
    if (!SyncMod) return '';

    var st = SyncMod.getStatus();
    var savedPass = SyncMod.getSavedPassphrase();
    var showPass = Boolean(ctx.uiState && ctx.uiState.showSyncPassphrase);

    var badgesHtml = '';
    if (!st.supported) {
      badgesHtml += '<span class="badge badge-warn">Không khả dụng</span>';
    } else if (!st.online) {
      badgesHtml += '<span class="badge badge-warn">Ngoại tuyến</span>';
    } else if (st.connected) {
      badgesHtml += '<span class="badge badge-ok">Đã kết nối</span>';
    } else {
      badgesHtml += '<span class="badge badge-std">Chưa kết nối</span>';
    }

    if (st.autoSyncReady) {
      badgesHtml += '<span class="badge badge-even">Auto-Sync 1h</span>';
    }
    if (st.hasConflictPending) {
      badgesHtml += '<span class="badge badge-danger">Có xung đột</span>';
    } else if (st.hasUnsyncedChanges) {
      badgesHtml += '<span class="badge badge-warn">Chưa đồng bộ</span>';
    }

    var bodyHtml = '';
    if (!st.supported) {
      bodyHtml = '<div class="alert-box alert-info">' + escapeHtml(st.unsupportedReason) + '</div>';
    } else {
      var disabledAttr = (st.busy || !st.online) ? ' disabled' : '';
      var syncActionsDisabled = (st.busy || !st.online || !st.connected) ? ' disabled' : '';

      if (st.hasConflictPending) {
        bodyHtml += '<div class="alert-box alert-warn" style="margin-bottom:8px">'
          + 'Cả máy này và Drive đều có thay đổi. Bấm <strong>Đồng bộ ngay</strong> để chọn bản giữ lại.'
          + '</div>';
      }

      bodyHtml += '<p class="sync-meta-line">'
        + '<strong>Đồng bộ gần nhất:</strong> ' + escapeHtml(formatDateTimeVN(st.lastSyncedAt))
        + '</p>';

      bodyHtml += '<div class="sync-pass-box">'
        + '  <label for="sync-passphrase-input" style="display:block;font-size:12.5px;font-weight:600;margin-bottom:6px">'
        + Icons.svg('key', { size: 14 }) + ' Mật khẩu mã hóa (≥ 6 ký tự)</label>'
        + '  <div class="sync-pass-row">'
        + '    <div class="sync-pass-wrap">'
        + '      <input type="' + (showPass ? 'text' : 'password') + '" id="sync-passphrase-input" '
        + '        autocomplete="off" placeholder="Nhập mật khẩu đồng bộ..." '
        + '        value="' + escapeHtml(savedPass) + '">'
        + '      <button type="button" class="sync-pass-toggle" data-action="sync-toggle-pass" '
        + '        title="' + (showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu') + '" '
        + '        aria-label="' + (showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu') + '">'
        + Icons.svg(showPass ? 'eyeOff' : 'eye', { size: 16 })
        + '      </button>'
        + '    </div>'
        + '  </div>'
        + '  <label class="sync-remember-label">'
        + '    <input type="checkbox" id="sync-remember-pass"' + (st.rememberPassphrase ? ' checked' : '') + '>'
        + '    <span>Ghi nhớ mật khẩu trên máy này</span>'
        + '  </label>'
        + '  <p class="sync-note">Mã hóa AES-256 trước khi tải lên Drive. Quên mật khẩu sẽ không giải mã được bản cũ.</p>'
        + '</div>';

      bodyHtml += '<div class="about-actions-grid">';
      if (!st.connected) {
        bodyHtml += '<button type="button" class="btn btn-primary" data-action="sync-login"' + disabledAttr + '>'
          + Icons.svg('cloud', { size: 15 }) + ' <span>Kết nối Google Drive</span></button>';
      } else {
        bodyHtml += '<button type="button" class="btn btn-primary" data-action="sync-smart"' + syncActionsDisabled + '>'
          + Icons.svg('refresh', { size: 15 }) + ' <span>' + (st.busy ? 'Đang đồng bộ...' : 'Đồng bộ ngay') + '</span></button>';
        bodyHtml += '<button type="button" class="btn btn-secondary" data-action="sync-push"' + syncActionsDisabled + '>'
          + Icons.svg('upload', { size: 15 }) + ' <span>Đẩy lên Drive</span></button>';
        bodyHtml += '<button type="button" class="btn btn-outline" data-action="sync-pull"' + syncActionsDisabled + '>'
          + Icons.svg('download', { size: 15 }) + ' <span>Tải từ Drive</span></button>';
        bodyHtml += '<button type="button" class="btn btn-danger-outline" data-action="sync-logout"' + (st.busy ? ' disabled' : '') + '>'
          + Icons.svg('logOut', { size: 15 }) + ' <span>Ngắt kết nối</span></button>';
      }
      bodyHtml += '</div>';
    }

    return ''
      + '<div class="card sync-card">'
      + '  <div class="card-header" style="margin-bottom:8px">'
      + '    <h2 class="card-title">' + Icons.svg('cloud', { size: 18 }) + ' Đồng bộ Google Drive</h2>'
      + '    <div class="sync-status-row" style="margin:0">' + badgesHtml + '</div>'
      + '  </div>'
      + bodyHtml
      + '</div>';
  }

  function renderAboutPanel(ctx, stats) {
    var container = document.getElementById('about-panel-content');
    if (!container) return;

    var state = ctx.state;
    var savedMonths = Object.keys(state.schedules || {}).sort();
    var pwaStatus = (typeof window !== 'undefined' && window.GuardApp && window.GuardApp.PWA)
      ? window.GuardApp.PWA.getStatus()
      : { standalone: false, swSupported: false, swRegistered: false, platform: 'Web' };

    var modeLabel = pwaStatus.standalone
      ? 'Đang chạy ở chế độ Ứng dụng độc lập (PWA Standalone)'
      : 'Đang mở trên trình duyệt (' + pwaStatus.platform + ')';
    var swLabel = pwaStatus.swRegistered
      ? 'Đã bật Service Worker (dùng ngoại tuyến và tự tải lại sau 3 giây khi có bản mới)'
      : (pwaStatus.swSupported ? 'Đang khởi tạo Service Worker...' : 'Chạy từ file cục bộ (file://) bằng LocalStorage và IndexedDB');

    container.innerHTML = ''
      + renderCloudSyncCard(ctx)
      + '<div class="card">'
      + '  <div class="card-header">'
      + '    <div>'
      + '      <h2 class="card-title">Sao lưu, xuất báo cáo và in ấn</h2>'
      + '      <p class="card-desc">Xuất dữ liệu tháng T' + State.pad2(stats.month) + '/' + stats.year + ' ra Excel/CSV, sao lưu JSON sang máy khác hoặc in bảng lịch.</p>'
      + '    </div>'
      + '  </div>'
      + '  <div class="about-actions-grid">'
      + '    <button type="button" class="btn btn-primary" data-action="about-export-csv">Xuất CSV Tổng hợp</button>'
      + '    <button type="button" class="btn btn-secondary" data-action="about-export-json">Sao lưu JSON</button>'
      + '    <button type="button" class="btn btn-outline" data-action="about-import-json">Nhập dữ liệu JSON</button>'
      + '    <button type="button" class="btn btn-secondary" data-action="about-print">In lịch trực</button>'
      + '  </div>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="about-hero">'
      + '    <img src="./assets/icon.svg" alt="Lịch Gác ĐPNE03" width="68" height="68" loading="lazy" decoding="async" class="about-logo">'
      + '    <div>'
      + '      <h2 class="card-title">' + escapeHtml(Constants.APP_NAME) + '</h2>'
      + '      <p class="card-desc">Ứng dụng cắt gác và điều phối ca trực cho đơn vị, chạy ngoại tuyến trực tiếp trên trình duyệt.</p>'
      + '      <div class="about-badges">'
      + '        <span class="badge badge-ok">Tác giả: ' + escapeHtml(Constants.APP_AUTHOR) + '</span>'
      + '        <span class="badge badge-even">Phiên bản: v' + escapeHtml(Constants.APP_VERSION) + '</span>'
      + '        <span class="badge badge-std">Cập nhật: ' + State.formatDateVN(Constants.APP_RELEASE_DATE) + '</span>'
      + '      </div>'
      + '    </div>'
      + '  </div>'
      + '  <div class="about-grid">'
      + '    <div class="about-stat-box">'
      + '      <h3>Trạng thái ứng dụng và PWA</h3>'
      + '      <p><strong>Chế độ:</strong> ' + escapeHtml(modeLabel) + '</p>'
      + '      <p><strong>Bộ đệm Offline:</strong> ' + escapeHtml(swLabel) + '</p>'
      + '      <div class="toolbar-left" style="margin-top:10px">'
      + '        <button type="button" class="btn btn-sm btn-primary" id="btn-pwa-check-update">Kiểm tra cập nhật</button>'
      + '        <button type="button" class="btn btn-sm btn-outline" id="btn-pwa-install-help">Lưu ứng dụng / MH chính</button>'
      + '      </div>'
      + '    </div>'
      + '    <div class="about-stat-box">'
      + '      <h3>Dữ liệu cục bộ trên máy</h3>'
      + '      <p><strong>Quân số hiện tại:</strong> ' + state.personnel.length + ' người (' + stats.activeMemberCount + ' người hoạt động T' + State.pad2(stats.month) + ')</p>'
      + '      <p><strong>Lịch nghỉ phép / công tác:</strong> ' + (state.absences || []).length + ' đợt</p>'
      + '      <p><strong>Công việc đã lưu:</strong> ' + (state.taskCatalog || []).length + ' đầu mục · ' + (state.taskAssignments || []).length + ' lượt giao</p>'
      + '      <p><strong>Số tháng đã lưu lịch:</strong> ' + savedMonths.length + (savedMonths.length ? ' (' + escapeHtml(savedMonths.join(', ')) + ')' : '') + '</p>'
      + '      <p><strong>Cấu hình ca:</strong> ' + stats.activeSlots.length + ' ca/ngày · ' + stats.totalScheduledHours.toFixed(1) + ' giờ</p>'
      + '    </div>'
      + '    <div class="about-stat-box">'
      + '      <h3>Thông tin và mã nguồn</h3>'
      + '      <p><strong>Đơn vị / Tác giả:</strong> ' + escapeHtml(Constants.APP_AUTHOR) + '</p>'
      + '      <p><strong>Lưu trữ an toàn:</strong> Đồng bộ kép <code>LocalStorage</code> + <code>IndexedDB</code>.</p>'
      + '      <p><strong>Kho lưu trữ:</strong> <a href="' + escapeHtml(Constants.APP_REPO_URL) + '" target="_blank" rel="noopener noreferrer">Mã nguồn Lịch Gác trên GitHub (DPNK186/PhanCongCongViec)</a></p>'
      + '    </div>'
      + '  </div>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="card-header" style="margin-bottom:10px">'
      + '    <div>'
      + '      <h2 class="card-title">Ứng dụng khác cùng tác giả (' + escapeHtml(Constants.APP_AUTHOR) + ')</h2>'
      + '      <p class="card-desc">Các web app tiện ích khác do ' + escapeHtml(Constants.APP_AUTHOR) + ' phát triển.</p>'
      + '    </div>'
      + '  </div>'
      + '  <div class="about-grid">'
      + '    <div class="about-stat-box related-app-box">'
      + '      <div class="related-app-head">'
      + '        <img src="./assets/app-fuel-tracker.png" alt="Fuel Tracker ĐPNE03" width="44" height="44" loading="lazy" decoding="async" class="related-app-icon">'
      + '        <div>'
      + '          <h3 style="margin:0">Fuel Tracker ĐPNE03</h3>'
      + '          <p style="margin:3px 0 0">Theo dõi chi phí, quãng đường và mức tiêu thụ nhiên liệu phương tiện cá nhân.</p>'
      + '        </div>'
      + '      </div>'
      + '      <div class="toolbar-left" style="margin-top:10px">'
      + '        <a class="btn btn-sm btn-outline" href="https://dpnk186.github.io/fuel-tracker-DPNE03/" target="_blank" rel="noopener noreferrer">Mở ứng dụng &rarr;</a>'
      + '      </div>'
      + '    </div>'
      + '    <div class="about-stat-box related-app-box">'
      + '      <div class="related-app-head">'
      + '        <img src="./assets/app-kqht-e103.png" alt="KQHT E103" width="44" height="44" loading="lazy" decoding="async" class="related-app-icon">'
      + '        <div>'
      + '          <h3 style="margin:0">KQHT E103</h3>'
      + '          <p style="margin:3px 0 0">Tra cứu và tổng hợp kết quả học tập, huấn luyện đơn vị E103.</p>'
      + '        </div>'
      + '      </div>'
      + '      <div class="toolbar-left" style="margin-top:10px">'
      + '        <a class="btn btn-sm btn-outline" href="https://kqht-e103.web.app/" target="_blank" rel="noopener noreferrer">Mở ứng dụng &rarr;</a>'
      + '      </div>'
      + '    </div>'
      + '  </div>'
      + '</div>';
  }

  function renderTab(tabId, ctx, stats) {
    if (tabId === 'schedule') {
      renderScheduleMatrix(ctx, stats);
    } else if (tabId === 'fairness') {
      var summaryStats = stats;
      if (ctx.state && ctx.state.settings && ctx.state.settings.summaryUntilToday) {
        var nowSum = new Date();
        var todayIsoSum = State.formatDateISO(nowSum.getFullYear(), nowSum.getMonth() + 1, nowSum.getDate());
        summaryStats = Scheduler.computeFairnessStats({
          state: ctx.state,
          year: ctx.state.currentYear,
          month: ctx.state.currentMonth,
          untilDateISO: todayIsoSum
        });
      }
      renderMemberSummaryCard(ctx, summaryStats);
      renderSlotComparison(ctx, summaryStats);
      renderFairnessTable(ctx, summaryStats);
    } else if (tabId === 'tasks') {
      renderTasksPanel(ctx);
    } else if (tabId === 'personnel') {
      renderPersonnelPanel(ctx, stats);
      renderAbsencesPanel(ctx);
      renderSettingsPanel(ctx);
    } else if (tabId === 'about') {
      renderAboutPanel(ctx, stats);
    }
    dirtyTabs[tabId] = false;
  }

  function renderAll(ctx) {
    dirtyTabs.schedule = true;
    dirtyTabs.fairness = true;
    dirtyTabs.tasks = true;
    dirtyTabs.personnel = true;
    dirtyTabs.about = true;

    var stats = Scheduler.computeFairnessStats({
      state: ctx.state,
      year: ctx.state.currentYear,
      month: ctx.state.currentMonth
    });
    lastRenderedStats = stats;

    renderHeaderControls(ctx);
    var activeTab = (ctx.uiState && ctx.uiState.activeTab) || 'schedule';
    if (activeTab === 'schedule' || activeTab === 'fairness') {
      renderKpis(ctx, stats);
    } else {
      var kpiEl = document.getElementById('kpi-strip');
      if (kpiEl) kpiEl.classList.add('hidden');
    }
    renderTab(activeTab, ctx, stats);
    return stats;
  }

  function renderTabIfDirty(ctx, tabId) {
    var targetTab = tabId || ((ctx.uiState && ctx.uiState.activeTab) || 'schedule');
    if (!dirtyTabs[targetTab]) {
      return lastRenderedStats;
    }
    var stats = lastRenderedStats || Scheduler.computeFairnessStats({
      state: ctx.state,
      year: ctx.state.currentYear,
      month: ctx.state.currentMonth
    });
    lastRenderedStats = stats;
    if (targetTab === 'schedule' || targetTab === 'fairness') {
      renderKpis(ctx, stats);
    }
    renderTab(targetTab, ctx, stats);
    return stats;
  }

  /* ===================== MODALS ===================== */

  function openCellModal(ctx, day, slotId, markUrgent) {
    var state = ctx.state;
    var year = state.currentYear;
    var month = state.currentMonth;
    var schedule = State.getMonthSchedule(state, year, month);
    var entries = schedule.entries || {};
    var key = State.entryKey(day, slotId);
    var ent = entries[key] || { day: day, slotId: slotId, memberId: null, locked: false, forced: false };
    var slot = Scheduler.getSlotById(slotId, state);
    if (!slot) return;

    var holder = null;
    for (var p = 0; p < state.personnel.length; p++) {
      if (state.personnel[p].id === ent.memberId) {
        holder = state.personnel[p];
        break;
      }
    }

    var rec = Advisory.getCandidateRecommendations({
      state: state,
      year: year,
      month: month,
      entries: entries,
      day: day,
      slotId: slotId,
      excludeMemberId: holder ? holder.id : null
    });

    var dayParityLabel = day % 2 === 0 ? 'Ngày chẵn' : 'Ngày lẻ';
    var isWkModal = Scheduler.isWeekendDay(year, month, day);
    var title = 'Ca ' + slot.id + ' (' + slot.label + ') · ' + State.pad2(day) + '/' + State.pad2(month) + '/' + year + ' (' + dayParityLabel + (isWkModal ? ' · Cuối tuần' : '') + ')';
    var html = '';

    var sameDayGroupLabel = day % 2 === 0 ? 'Khu GĐ ngày chẵn' : 'Khu GĐ ngày lẻ';
    var nextDayGroupLabel = day % 2 === 0 ? 'Khu GĐ ngày lẻ' : 'Khu GĐ ngày chẵn';
    var ruleParts = [];
    if (isWkModal ? slot.isFamilyWeekendRest : slot.isFamilyRestWindow) {
      ruleParts.push('Miễn trực ' + (isWkModal ? 'cuối tuần ' : '') + 'cho <strong>' + sameDayGroupLabel + '</strong>');
    }
    if (slot.isFamilyNextMorningRest) {
      ruleParts.push('miễn sáng hôm sau cho <strong>' + nextDayGroupLabel + '</strong>');
    }
    var ruleText = ruleParts.length > 0
      ? (ruleParts.join(' và ') + '.')
      : 'Ca ban ngày — áp dụng theo cấu hình Đối tượng & Nhóm.';

    html += '<div class="modal-section">';
    html += '<div class="meta-note" style="margin-bottom:8px">'
      + '<span><strong>Quy tắc ca này:</strong> ' + ruleText + '</span></div>';
    var nowModal = new Date();
    var modalTodayISO = State.formatDateISO(nowModal.getFullYear(), nowModal.getMonth() + 1, nowModal.getDate());
    var holderAudit = holder
      ? Scheduler.auditScheduleCell({
        state: state,
        member: holder,
        day: day,
        slot: slot,
        year: year,
        month: month,
        todayISO: modalTodayISO
      })
      : { hasConflict: false, conflicts: [] };

    if (holder) {
      var grp = Constants.GROUPS[holder.group] || Constants.GROUPS.standard;
      var hRank = getRankInfo(holder.rank);
      html += '<div class="alert-box ' + (holderAudit.hasConflict ? 'alert-danger' : (markUrgent ? 'alert-warn' : 'alert-info')) + '">'
        + '<div><strong>Người đang phân công:</strong> ' + escapeHtml(holder.name)
        + ' <span class="badge ' + hRank.badgeClass + '">' + escapeHtml(hRank.shortLabel) + '</span>'
        + ' <span class="badge ' + grp.badgeClass + '">' + grp.shortLabel + '</span>'
        + (ent.locked ? ' <span class="badge badge-ok">Đã khóa tay</span>' : '')
        + (ent.forced ? ' <span class="badge badge-danger">Ghi đè quản trị</span>' : '')
        + '</div>'
        + (holderAudit.hasConflict
          ? '<div style="margin-top:4px"><strong>Cảnh báo xung đột:</strong> ' + escapeHtml(holderAudit.conflicts.map(function (cf) { return cf.label; }).join('; ')) + '.</div>'
          : '')
        + (markUrgent ? '<div style="margin-top:4px">Đang chọn chế độ <strong>Báo bận đột xuất</strong>. Chọn ứng viên bên dưới để thay thế ngay hoặc bấm cân đối các ca sau.</div>' : '')
        + '</div>';
    } else {
      html += '<div class="alert-box alert-danger">Ô ca trực này <strong>chưa có người trực</strong>. Hãy chọn ứng viên hợp lệ bên dưới.</div>';
    }

    html += '<div class="toolbar-left" style="margin-top:8px">';
    if (holder) {
      html += '<button type="button" class="btn btn-sm btn-secondary" data-action="modal-toggle-lock" data-day="' + day + '" data-slot-id="' + slotId + '">'
        + (ent.locked ? 'Mở khóa ô này' : 'Khóa cố định ô này') + '</button>';
      html += '<button type="button" class="btn btn-sm btn-outline" data-action="modal-start-swap" data-day="' + day + '" data-slot-id="' + slotId + '">Đổi ca với ô khác</button>';
      html += '<button type="button" class="btn btn-sm btn-danger-outline" data-action="modal-clear-cell" data-day="' + day + '" data-slot-id="' + slotId + '">Rút khỏi ca (Việc đột xuất)</button>';
    }
    html += '<button type="button" class="btn btn-sm btn-accent" data-action="modal-rebalance-after" data-from-day="' + (day + 1) + '">Cân đối từ ngày ' + (day + 1) + '</button>';
    html += '</div></div>';

    // SECTION 1: GỢI Ý ỨNG VIÊN ĐỦ ĐIỀU KIỆN
    html += '<div class="modal-section">';
    html += '<h3>1. Gợi ý đủ điều kiện (' + rec.eligible.length + ' người)</h3>';
    if (rec.eligible.length === 0) {
      html += '<div class="alert-box alert-danger">Không có quân nhân nào đáp ứng toàn bộ ràng buộc cứng cho ca này. Bạn có thể chọn ở danh sách bên dưới nếu thật sự cần thiết.</div>';
    } else {
      var eligRankCounts = { officer: 0, nco: 0, soldier: 0 };
      for (var rc = 0; rc < rec.eligible.length; rc++) {
        var rKeyElig = getRankInfo(rec.eligible[rc].member.rank).id;
        eligRankCounts[rKeyElig] = (eligRankCounts[rKeyElig] || 0) + 1;
      }
      var distinctRanks = (eligRankCounts.officer > 0 ? 1 : 0) + (eligRankCounts.nco > 0 ? 1 : 0) + (eligRankCounts.soldier > 0 ? 1 : 0);
      if (distinctRanks >= 2) {
        html += '<div class="modal-rank-filter" role="group" aria-label="Lọc nhanh theo đối tượng">'
          + '<button type="button" class="btn btn-sm btn-primary" data-action="modal-filter-rank" data-rank="all">Tất cả (' + rec.eligible.length + ')</button>'
          + (eligRankCounts.officer > 0 ? '<button type="button" class="btn btn-sm btn-outline" data-action="modal-filter-rank" data-rank="officer">SQ (' + eligRankCounts.officer + ')</button>' : '')
          + (eligRankCounts.nco > 0 ? '<button type="button" class="btn btn-sm btn-outline" data-action="modal-filter-rank" data-rank="nco">QNCN (' + eligRankCounts.nco + ')</button>' : '')
          + (eligRankCounts.soldier > 0 ? '<button type="button" class="btn btn-sm btn-outline" data-action="modal-filter-rank" data-rank="soldier">CS (' + eligRankCounts.soldier + ')</button>' : '')
          + '</div>';
      }

      html += '<div class="candidate-table-wrap"><table class="candidate-table"><thead><tr>'
        + '<th>Tên</th>'
        + '<th>Nhóm</th>'
        + '<th style="text-align:right">Điểm ưu tiên</th>'
        + '<th>Lý do</th>'
        + '<th style="text-align:right">Phân công</th>'
        + '</tr></thead><tbody>';
      for (var i = 0; i < rec.eligible.length; i++) {
        var c = rec.eligible[i];
        var cGrp = Constants.GROUPS[c.member.group] || Constants.GROUPS.standard;
        var cRank = getRankInfo(c.member.rank);
        var reasonId = 'cand-reason-elig-' + i;
        html += '<tr class="candidate-row' + (i === 0 ? ' top-pick' : '') + '" data-candidate-rank="' + escapeHtml(cRank.id) + '" data-detail-id="' + reasonId + '">'
          + '<td class="candidate-name-cell"><span class="candidate-rank-num">#' + (i + 1) + '</span>'
          + '<button type="button" class="btn-candidate-name" data-action="modal-assign-member" data-day="' + day + '" data-slot-id="' + slotId + '" data-member-id="' + escapeHtml(c.member.id) + '" data-forced="0" title="Bấm vào tên để phân công ngay">'
          + escapeHtml(c.member.name) + '</button>'
          + (i === 0 ? ' <span class="badge badge-ok">Top 1</span>' : '') + '</td>'
          + '<td class="candidate-group-cell"><span class="badge ' + cRank.badgeClass + '">' + escapeHtml(cRank.shortLabel) + '</span>'
          + '<span class="badge ' + cGrp.badgeClass + '">' + cGrp.shortLabel + '</span></td>'
          + '<td class="candidate-score-cell"><span class="score-pill">' + c.score.toFixed(1) + '</span></td>'
          + '<td class="candidate-reason-cell">'
          + '  <button type="button" class="btn-reason-toggle" data-action="toggle-candidate-reason" data-target-id="' + reasonId + '" aria-expanded="false" aria-controls="' + reasonId + '">'
          + '    <span>' + escapeHtml(c.shortReason || 'Xem lý do') + '</span><span class="reason-chevron" aria-hidden="true">▾</span>'
          + '  </button>'
          + '</td>'
          + '<td class="candidate-action-cell">'
          + '  <button type="button" class="btn btn-sm btn-primary" data-action="modal-assign-member" data-day="' + day + '" data-slot-id="' + slotId + '" data-member-id="' + escapeHtml(c.member.id) + '" data-forced="0">Phân công</button>'
          + '</td>'
          + '</tr>'
          + '<tr id="' + reasonId + '" class="candidate-detail-row hidden" data-detail-for-rank="' + escapeHtml(cRank.id) + '"><td colspan="5">' + escapeHtml(c.rationale) + '</td></tr>';
      }
      html += '</tbody></table></div>';
    }
    html += '</div>';

    function renderDetailItemsHtml(itemObj) {
      if (Array.isArray(itemObj.detailItems) && itemObj.detailItems.length > 0) {
        var out = '<ul class="candidate-detail-list">';
        for (var dIdx = 0; dIdx < itemObj.detailItems.length; dIdx++) {
          var dl = itemObj.detailItems[dIdx];
          var liCls = dl.kind === 'hard' ? 'detail-hard' : (dl.kind === 'soft' ? 'detail-soft' : 'detail-info');
          var prefix = dl.kind === 'hard' ? 'Vi phạm: ' : (dl.kind === 'soft' ? 'Lưu ý: ' : '');
          out += '<li class="' + liCls + '">' + escapeHtml(prefix + dl.text) + '</li>';
        }
        out += '</ul>';
        return out;
      }
      return escapeHtml(itemObj.rationale || '');
    }

    // SECTION 2: KHÔNG ĐỦ ĐIỀU KIỆN (CÓ ĐẢM NHIỆM CA NÀY NHƯNG ĐANG VƯỚNG ĐIỀU KIỆN)
    if (rec.ineligible.length > 0) {
      html += '<div class="modal-section">'
        + '<h3>2. Không đủ điều kiện (' + rec.ineligible.length + ' người)</h3>'
        + '<div class="candidate-table-wrap"><table class="candidate-table"><thead><tr>'
        + '<th>Tên</th>'
        + '<th>Nhóm</th>'
        + '<th>Lý do</th>'
        + '<th style="text-align:right">Thao tác</th>'
        + '</tr></thead><tbody>';
      for (var k = 0; k < rec.ineligible.length; k++) {
        var inel = rec.ineligible[k];
        var inelGrp = Constants.GROUPS[inel.member.group] || Constants.GROUPS.standard;
        var inelRank = getRankInfo(inel.member.rank);
        var canForce = !(holder && inel.member.id === holder.id);
        var isSoftDemoted = Boolean(inel.isSoftDemoted);
        var inelReasonId = 'cand-reason-inel-' + k;
        var toggleCls = isSoftDemoted ? ' is-warn' : ' is-danger';
        html += '<tr class="candidate-row candidate-row-ineligible' + (isSoftDemoted ? ' is-soft-demoted' : '') + '">'
          + '<td class="candidate-name-cell"><strong>' + escapeHtml(inel.member.name) + '</strong></td>'
          + '<td class="candidate-group-cell"><span class="badge ' + inelRank.badgeClass + '">' + escapeHtml(inelRank.shortLabel) + '</span>'
          + '<span class="badge ' + inelGrp.badgeClass + '">' + inelGrp.shortLabel + '</span></td>'
          + '<td class="candidate-reason-cell">'
          + '  <button type="button" class="btn-reason-toggle' + toggleCls + '" data-action="toggle-candidate-reason" data-target-id="' + inelReasonId + '" aria-expanded="false" aria-controls="' + inelReasonId + '">'
          + '    <span>' + escapeHtml(inel.shortReason || 'Chi tiết') + '</span><span class="reason-chevron" aria-hidden="true">▾</span>'
          + '  </button>'
          + '</td>'
          + '<td class="candidate-action-cell">'
          + (canForce
            ? (isSoftDemoted
              ? '<button type="button" class="btn btn-sm btn-secondary" data-action="modal-assign-member" data-day="' + day + '" data-slot-id="' + slotId + '" data-member-id="' + escapeHtml(inel.member.id) + '" data-forced="0" data-soft-warn="' + escapeHtml(inel.shortReason || '') + '">Vẫn chọn</button>'
              : '<button type="button" class="btn btn-sm btn-danger-outline" data-action="modal-assign-member" data-day="' + day + '" data-slot-id="' + slotId + '" data-member-id="' + escapeHtml(inel.member.id) + '" data-forced="1">Ghi đè</button>')
            : '<span class="badge badge-std">Đang giữ ca</span>')
          + '</td>'
          + '</tr>'
          + '<tr id="' + inelReasonId + '" class="candidate-detail-row ' + (isSoftDemoted ? 'is-soft-warn' : 'is-ineligible') + ' hidden"><td colspan="4">' + renderDetailItemsHtml(inel) + '</td></tr>';
      }
      html += '</tbody></table></div></div>';
    }

    // SECTION 3: KHÔNG ĐẢM NHIỆM (MÀU XÁM DƯỚI CÙNG — VẪN CHO GHI ĐÈ KHI BẤT KHẢ KHÁNG)
    var notAssignedList = rec.notAssigned || [];
    if (notAssignedList.length > 0) {
      html += '<div class="modal-section">'
        + '<h3 style="color:var(--text-muted)">3. Không đảm nhiệm (' + notAssignedList.length + ' người)</h3>'
        + '<div class="candidate-table-wrap"><table class="candidate-table"><thead><tr>'
        + '<th>Tên</th>'
        + '<th>Nhóm</th>'
        + '<th>Lý do</th>'
        + '<th style="text-align:right">Thao tác</th>'
        + '</tr></thead><tbody>';
      for (var na = 0; na < notAssignedList.length; na++) {
        var naItem = notAssignedList[na];
        var naGrp = Constants.GROUPS[naItem.member.group] || Constants.GROUPS.standard;
        var naRank = getRankInfo(naItem.member.rank);
        var naCanForce = !(holder && naItem.member.id === holder.id);
        var naReasonId = 'cand-reason-na-' + na;
        html += '<tr class="candidate-row candidate-row-not-assigned">'
          + '<td class="candidate-name-cell"><strong>' + escapeHtml(naItem.member.name) + '</strong></td>'
          + '<td class="candidate-group-cell"><span class="badge ' + naRank.badgeClass + '">' + escapeHtml(naRank.shortLabel) + '</span>'
          + '<span class="badge ' + naGrp.badgeClass + '">' + naGrp.shortLabel + '</span></td>'
          + '<td class="candidate-reason-cell">'
          + '  <button type="button" class="btn-reason-toggle" data-action="toggle-candidate-reason" data-target-id="' + naReasonId + '" aria-expanded="false" aria-controls="' + naReasonId + '">'
          + '    <span>' + escapeHtml(naItem.shortReason || 'Không đảm nhiệm') + '</span><span class="reason-chevron" aria-hidden="true">▾</span>'
          + '  </button>'
          + '</td>'
          + '<td class="candidate-action-cell">'
          + (naCanForce
            ? '<button type="button" class="btn btn-sm btn-outline" data-action="modal-assign-member" data-day="' + day + '" data-slot-id="' + slotId + '" data-member-id="' + escapeHtml(naItem.member.id) + '" data-forced="1">Ghi đè</button>'
            : '<span class="badge badge-std">Đang giữ ca</span>')
          + '</td>'
          + '</tr>'
          + '<tr id="' + naReasonId + '" class="candidate-detail-row hidden"><td colspan="4">' + renderDetailItemsHtml(naItem) + '</td></tr>';
      }
      html += '</tbody></table></div></div>';
    }

    openModal(title, html);
  }

  function openSwapModal(ctx, cellA, cellB) {
    var state = ctx.state;
    var year = state.currentYear;
    var month = state.currentMonth;
    var entries = State.getMonthSchedule(state, year, month).entries || {};
    var check = Advisory.validateSwap({
      state: state,
      year: year,
      month: month,
      entries: entries,
      cellA: cellA,
      cellB: cellB
    });

    if (!check.memberA || !check.memberB) {
      showToast(check.summaryText, 'warn');
      return;
    }

    var title = 'Xác nhận đổi ca';
    var html = '';
    html += '<div class="alert-box ' + (check.valid ? 'alert-success' : 'alert-danger') + '">'
      + '<strong>' + escapeHtml(check.summaryText) + '</strong>'
      + '</div>';

    html += '<div class="grid-two-col" style="margin-bottom:12px">'
      + '<div class="card" style="margin:0">'
      + '  <div class="kpi-label">Ca 1 (' + State.pad2(cellA.day) + '/' + State.pad2(month) + ' · ' + escapeHtml(check.slotA.label) + ')</div>'
      + '  <div style="margin-top:6px"><strong>' + escapeHtml(check.memberA.name) + '</strong> &rarr; chuyển sang <strong>' + escapeHtml(check.memberB.name) + '</strong></div>'
      + '  <div class="day-meta">Thay đổi giờ của ' + escapeHtml(check.memberA.name) + ': ' + (check.hoursDeltaA >= 0 ? '+' : '') + check.hoursDeltaA.toFixed(1) + 'h</div>'
      + '</div>'
      + '<div class="card" style="margin:0">'
      + '  <div class="kpi-label">Ca 2 (' + State.pad2(cellB.day) + '/' + State.pad2(month) + ' · ' + escapeHtml(check.slotB.label) + ')</div>'
      + '  <div style="margin-top:6px"><strong>' + escapeHtml(check.memberB.name) + '</strong> &rarr; chuyển sang <strong>' + escapeHtml(check.memberA.name) + '</strong></div>'
      + '  <div class="day-meta">Thay đổi giờ của ' + escapeHtml(check.memberB.name) + ': ' + (check.hoursDeltaB >= 0 ? '+' : '') + check.hoursDeltaB.toFixed(1) + 'h</div>'
      + '</div>'
      + '</div>';

    if (check.allHardViolations.length > 0) {
      html += '<div class="alert-box alert-danger"><strong>Vi phạm quy định bắt buộc:</strong><ul>';
      for (var i = 0; i < check.allHardViolations.length; i++) {
        html += '<li>' + escapeHtml(check.allHardViolations[i].label) + '</li>';
      }
      html += '</ul></div>';
    }
    if (check.allSoftWarnings.length > 0) {
      html += '<div class="alert-box alert-warn"><strong>Lưu ý mệt mỏi:</strong><ul>';
      for (var j = 0; j < check.allSoftWarnings.length; j++) {
        html += '<li>' + escapeHtml(check.allSoftWarnings[j].label) + '</li>';
      }
      html += '</ul></div>';
    }

    html += '<div class="meta-note">Chỉ số công bằng toàn đơn vị: <strong>' + check.fairnessBefore + '%</strong> &rarr; <strong>' + check.fairnessAfter + '%</strong></div>';

    html += '<div class="toolbar-right" style="margin-top:12px">'
      + '<button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>';
    if (check.valid) {
      html += '<button type="button" class="btn btn-primary" data-action="modal-confirm-swap" '
        + 'data-day-a="' + cellA.day + '" data-slot-a="' + cellA.slotId + '" '
        + 'data-day-b="' + cellB.day + '" data-slot-b="' + cellB.slotId + '" data-forced="0">Xác nhận đổi ca</button>';
    } else {
      html += '<button type="button" class="btn btn-danger" data-action="modal-confirm-swap" '
        + 'data-day-a="' + cellA.day + '" data-slot-a="' + cellA.slotId + '" '
        + 'data-day-b="' + cellB.day + '" data-slot-b="' + cellB.slotId + '" data-forced="1">Ghi đè quản trị &amp; Đổi ca</button>';
    }
    html += '</div>';

    openModal(title, html);
  }

  function openRebalanceModal(ctx, suggestedFromDay) {
    var state = ctx.state;
    var daysInMonth = State.getDaysInMonth(state.currentYear, state.currentMonth);
    var defDay = suggestedFromDay || Math.min(daysInMonth, 2);
    if (defDay < 1) defDay = 1;
    if (defDay > daysInMonth) defDay = daysInMonth;

    var opts = '';
    for (var d = 1; d <= daysInMonth; d++) {
      opts += '<option value="' + d + '"' + (d === defDay ? ' selected' : '') + '>Từ ngày ' + State.pad2(d) + '/' + State.pad2(state.currentMonth) + '</option>';
    }

    var html = '<div class="alert-box alert-info">'
      + 'Giữ nguyên lịch trực các ngày trước mốc đã chọn. Hệ thống xếp lại các ngày còn lại đến cuối tháng để cân bằng số ca và giờ trực.'
      + '</div>'
      + '<div class="stack-form">'
      + '  <div class="form-field">'
      + '    <label for="rebalance-from-day">Bắt đầu cân đối từ ngày</label>'
      + '    <select id="rebalance-from-day">' + opts + '</select>'
      + '  </div>'
      + '  <label class="inline-field">'
      + '    <input type="checkbox" id="rebalance-keep-locked" checked>'
      + '    <span>Giữ nguyên các ô đã khóa tay (' + iconHtml('lock', { size: 13 }) + ') từ ngày này trở đi</span>'
      + '  </label>'
      + '</div>'
      + '<div class="toolbar-right">'
      + '  <button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>'
      + '  <button type="button" class="btn btn-accent" data-action="modal-run-rebalance">Chạy cân đối các ca sau</button>'
      + '</div>';

    openModal('Cân đối các ca sau', html);
  }

  function openEditMemberModal(ctx, memberId, opts) {
    var options = opts || {};
    var member = null;
    for (var i = 0; i < ctx.state.personnel.length; i++) {
      if (ctx.state.personnel[i].id === memberId) {
        member = ctx.state.personnel[i];
        break;
      }
    }
    if (!member) return;

    var curRank = Personnel && typeof Personnel.getMemberRank === 'function' ? Personnel.getMemberRank(member) : (member.rank || 'soldier');
    var allSlotsLen = Scheduler.getAllSlots(ctx.state).length;
    var curAllowed = Scheduler.getMemberAllowedSlotIds(member, ctx.state);

    var extraFields = Constants.PERSONNEL_EXTRA_FIELDS || [];
    var memberMeta = (member.meta && typeof member.meta === 'object') ? member.meta : {};
    var extraHtml = '';
    if (extraFields.length > 0) {
      extraHtml += '<details class="formula-box" style="margin-top:4px"><summary>Thông tin bổ sung (Đơn vị, Năm sinh, Chức vụ...)</summary><div class="form-row-2" style="margin-top:10px">';
      for (var ef = 0; ef < extraFields.length; ef++) {
        var fDef = extraFields[ef];
        extraHtml += '<div class="form-field">'
          + '<label for="edit-member-meta-' + escapeHtml(fDef.key) + '">' + escapeHtml(fDef.label) + '</label>'
          + '<input type="text" id="edit-member-meta-' + escapeHtml(fDef.key) + '" data-meta-key="' + escapeHtml(fDef.key) + '" placeholder="' + escapeHtml(fDef.placeholder || '') + '" value="' + escapeHtml(memberMeta[fDef.key] || '') + '">'
          + '</div>';
      }
      extraHtml += '</div></details>';
    }

    var curStatus = Personnel ? Personnel.getMemberStatus(member) : (member.status || 'active');
    var html = '<form id="form-edit-member" class="stack-form" data-member-id="' + escapeHtml(member.id) + '">'
      + '  <div class="meta-note" style="margin-bottom:0">Mã định danh duy nhất: <strong>' + escapeHtml(member.id) + '</strong></div>'
      + '  <div class="form-field">'
      + '    <label for="edit-member-name">Họ và tên *</label>'
      + '    <input type="text" id="edit-member-name" value="' + escapeHtml(member.name) + '" required aria-describedby="err-edit-member-name">'
      + '    <span id="err-edit-member-name" class="field-error" role="alert"></span>'
      + '  </div>'
      + '  <div class="form-row-2">'
      + '    <div class="form-field">'
      + '      <label for="edit-member-rank">Đối tượng</label>'
      + '      <select id="edit-member-rank">'
      + '        <option value="soldier"' + (curRank === 'soldier' ? ' selected' : '') + '>Chiến sĩ (đủ 11 ca)</option>'
      + '        <option value="nco"' + (curRank === 'nco' ? ' selected' : '') + '>QNCN (đủ 11 ca)</option>'
      + '        <option value="officer"' + (curRank === 'officer' ? ' selected' : '') + '>Sĩ quan (chỉ Ca 7–11)</option>'
      + '      </select>'
      + '    </div>'
      + '    <div class="form-field">'
      + '      <label for="edit-member-group">Nhóm khu gia đình</label>'
      + '      <select id="edit-member-group">'
      + '        <option value="family_even"' + (member.group === 'family_even' ? ' selected' : '') + '>Khu GĐ ngày chẵn</option>'
      + '        <option value="family_odd"' + (member.group === 'family_odd' ? ' selected' : '') + '>Khu GĐ ngày lẻ</option>'
      + '        <option value="standard"' + (member.group === 'standard' ? ' selected' : '') + '>Tiêu chuẩn</option>'
      + '      </select>'
      + '    </div>'
      + '  </div>'
      + '  <div class="form-row-2">'
      + '    <div class="form-field">'
      + '      <label for="edit-member-status">Trạng thái</label>'
      + '      <select id="edit-member-status">'
      + '        <option value="active"' + (curStatus === 'active' ? ' selected' : '') + '>Đang gác (Active)</option>'
      + '        <option value="inactive"' + (curStatus === 'inactive' ? ' selected' : '') + '>Ngừng gác (Inactive)</option>'
      + '      </select>'
      + '    </div>'
      + '    <div class="form-field">'
      + '      <label for="edit-member-note">Ghi chú</label>'
      + '      <input type="text" id="edit-member-note" value="' + escapeHtml(member.note || '') + '">'
      + '    </div>'
      + '  </div>'
      + '  <div class="form-row-2">'
      + '    <div class="form-field">'
      + '      <label for="edit-member-start">Ngày bắt đầu gác (tùy chọn)</label>'
      + '      <input type="date" id="edit-member-start" value="' + escapeHtml(member.dutyStartDate || '') + '">'
      + '    </div>'
      + '    <div class="form-field">'
      + '      <label for="edit-member-end">Ngày kết thúc gác (tùy chọn)</label>'
      + '      <input type="date" id="edit-member-end" value="' + escapeHtml(member.dutyEndDate || '') + '" aria-describedby="err-edit-member-end">'
      + '      <span id="err-edit-member-end" class="field-error" role="alert"></span>'
      + '    </div>'
      + '  </div>'
      + '  <details id="edit-member-slots-details" class="formula-box" style="margin-top:4px"' + (options.openSlots ? ' open' : '') + '>'
      + '    <summary>Mở rộng: Ca đảm nhiệm (<span id="edit-member-slots-count">' + curAllowed.length + '/' + allSlotsLen + ' ca</span>)</summary>'
      + '    <div id="edit-member-slots-body" style="margin-top:10px">'
      + buildMemberSlotCheckboxesHtml('edit-member', curRank, member.allowedSlotIds, ctx.state, member.group)
      + '    </div>'
      + '  </details>'
      + extraHtml
      + '  <div class="toolbar-right">'
      + '    <button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>'
      + '    <button type="submit" class="btn btn-primary">Lưu thay đổi</button>'
      + '  </div>'
      + '</form>';

    openModal('Cập nhật thông tin quân nhân', html);
  }

  function openEditAbsenceModal(ctx, absenceId) {
    var absences = (ctx.state && ctx.state.absences) || [];
    var ab = null;
    for (var i = 0; i < absences.length; i++) {
      if (absences[i].id === absenceId) {
        ab = absences[i];
        break;
      }
    }
    if (!ab) return;

    var sortedAbs = Personnel ? Personnel.sortPersonnelForDisplay(ctx.state.personnel) : { active: ctx.state.personnel, inactive: [], deleted: [] };
    var absMembers = sortedAbs.active.concat(sortedAbs.inactive);
    var hasCurrentInList = absMembers.some(function (m) { return m.id === ab.memberId; });
    if (!hasCurrentInList) {
      for (var d = 0; d < sortedAbs.deleted.length; d++) {
        if (sortedAbs.deleted[d].id === ab.memberId) {
          absMembers.push(sortedAbs.deleted[d]);
          break;
        }
      }
    }

    var opts = '';
    for (var mIdx = 0; mIdx < absMembers.length; mIdx++) {
      var mem = absMembers[mIdx];
      var suf = mem.status === 'inactive' ? ' (Inactive)' : (mem.status === 'deleted' ? ' (Đã xóa)' : '');
      opts += '<option value="' + escapeHtml(mem.id) + '"' + (mem.id === ab.memberId ? ' selected' : '') + '>' + escapeHtml(mem.name + suf) + '</option>';
    }

    var html = '<form id="form-edit-absence" class="stack-form" data-absence-id="' + escapeHtml(ab.id) + '">'
      + '  <div class="form-row-2">'
      + '    <div class="form-field">'
      + '      <label for="edit-abs-member-id">Quân nhân</label>'
      + '      <select id="edit-abs-member-id" required>' + opts + '</select>'
      + '    </div>'
      + '    <div class="form-field">'
      + '      <label for="edit-abs-type">Loại vắng mặt</label>'
      + '      <select id="edit-abs-type">'
      + '        <option value="leave"' + (ab.type !== 'duty' ? ' selected' : '') + '>Nghỉ phép</option>'
      + '        <option value="duty"' + (ab.type === 'duty' ? ' selected' : '') + '>Công tác</option>'
      + '      </select>'
      + '    </div>'
      + '  </div>'
      + '  <div class="form-row-2">'
      + '    <div class="form-field">'
      + '      <label for="edit-abs-start-date">Từ ngày (tùy chọn)</label>'
      + '      <input type="date" id="edit-abs-start-date" value="' + escapeHtml(ab.startDate || '') + '">'
      + '    </div>'
      + '    <div class="form-field">'
      + '      <label for="edit-abs-end-date">Đến ngày (để trống nếu chưa rõ)</label>'
      + '      <input type="date" id="edit-abs-end-date" value="' + escapeHtml(ab.endDate || '') + '" aria-describedby="err-edit-abs-end-date">'
      + '      <span id="err-edit-abs-end-date" class="field-error" role="alert"></span>'
      + '    </div>'
      + '  </div>'
      + '  <div class="form-field">'
      + '    <label for="edit-abs-note">Lý do / Ghi chú</label>'
      + '    <input type="text" id="edit-abs-note" value="' + escapeHtml(ab.note || '') + '">'
      + '  </div>'
      + '  <div class="toolbar-right">'
      + '    <button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>'
      + '    <button type="submit" class="btn btn-primary">Lưu thay đổi</button>'
      + '  </div>'
      + '</form>';

    openModal('Sửa lịch Nghỉ phép / Công tác', html);
  }

  function openDuplicateNameModal(incoming, matches) {
    var html = '<div class="alert-box alert-warn">'
      + '<strong>Phát hiện trùng tên:</strong> Đã có <strong>' + matches.length + '</strong> hồ sơ mang tên <strong>"' + escapeHtml(incoming.name) + '"</strong> trong hệ thống (kể cả ngừng gác hoặc đã xóa). Chọn khôi phục người cũ để giữ nguyên lịch sử hoặc xác nhận thêm người mới.'
      + '</div>'
      + '<div class="dup-match-list">';

    for (var i = 0; i < matches.length; i++) {
      var m = matches[i];
      var grp = Constants.GROUPS[m.group] || Constants.GROUPS.standard;
      var stKey = Personnel ? Personnel.getMemberStatus(m) : (m.status || 'active');
      var stObj = (Constants.PERSONNEL_STATUSES && Constants.PERSONNEL_STATUSES[stKey]) || { label: 'Đang gác', badgeClass: 'badge-ok' };
      var actionText = stKey === 'active' ? 'Cập nhật hồ sơ cũ' : 'Khôi phục người cũ';

      html += '<div class="dup-match-card">'
        + '<div>'
        + '  <div><span class="member-id-code">' + escapeHtml(m.id) + '</span> <strong>' + escapeHtml(m.name) + '</strong> '
        + '  <span class="badge ' + grp.badgeClass + '">' + grp.shortLabel + '</span> '
        + '  <span class="badge ' + stObj.badgeClass + '">' + stObj.label + '</span></div>'
        + (m.note ? '<div class="day-meta">Ghi chú: ' + escapeHtml(m.note) + '</div>' : '')
        + '</div>'
        + '<button type="button" class="btn btn-sm btn-primary" data-action="modal-dup-reuse-member" data-member-id="' + escapeHtml(m.id) + '">' + actionText + '</button>'
        + '</div>';
    }

    html += '</div>'
      + '<div class="toolbar-right" style="margin-top:14px">'
      + '  <button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>'
      + '  <button type="button" class="btn btn-outline" data-action="modal-dup-create-new">Vẫn thêm người mới (tạo ID mới)</button>'
      + '</div>';

    openModal('Xác nhận trùng tên quân nhân', html);
  }

  function openPersonnelImportPreviewModal(parsed, opts) {
    var options = opts || {};
    var autoPurgeSample = Boolean(options.isSampleRoster);
    var sampleCount = options.sampleCount || 0;
    var dups = autoPurgeSample ? [] : (parsed.duplicateWarnings || []);

    var html = '<div class="import-summary-grid">'
      + '<div class="import-summary-box"><strong>' + (autoPurgeSample ? 0 : parsed.updatedCount) + '</strong><span>Cập nhật theo ID</span></div>'
      + '<div class="import-summary-box"><strong>' + (autoPurgeSample ? parsed.parsedRows.length : parsed.addedCount) + '</strong><span>Thêm mới</span></div>'
      + '<div class="import-summary-box"><strong>' + (parsed.inactiveCount || 0) + '</strong><span>Ngừng gác</span></div>'
      + '<div class="import-summary-box"><strong>' + (parsed.deletedCount || 0) + '</strong><span>Đã xóa</span></div>'
      + '</div>';

    if (autoPurgeSample) {
      html += '<div class="alert-box alert-info">'
        + '<label class="inline-field" style="color:var(--text);cursor:pointer">'
        + '  <input type="checkbox" id="import-purge-samples" checked>'
        + '  <span><strong>Import lần đầu:</strong> Tự động xóa vĩnh viễn ' + sampleCount + ' quân nhân mẫu mặc định (p01–p13) và cấp mã mới sạch từ <code>QN001</code>.</span>'
        + '</label>'
        + '</div>';
    }

    if (dups.length > 0) {
      html += '<div class="alert-box alert-warn">'
        + 'Có <strong>' + dups.length + '</strong> dòng thêm mới bị trùng tên với hồ sơ đã tồn tại. Chọn hướng xử lý cho từng dòng bên dưới:'
        + '</div>'
        + '<div class="import-dup-list">';
      for (var i = 0; i < dups.length; i++) {
        var d = dups[i];
        html += '<div class="dup-match-card">'
          + '<div><strong>' + escapeHtml(d.incoming.name) + '</strong><div class="day-meta">Dòng CSV #' + (d.rowIndex + 1) + ' (chưa có mã ID khớp)</div></div>'
          + '<select class="control-select" data-dup-row-index="' + d.rowIndex + '" aria-label="Xử lý trùng tên cho ' + escapeHtml(d.incoming.name) + '">'
          + '<option value="create_new">Tạo người mới (cấp ID mới)</option>';
        for (var j = 0; j < d.matches.length; j++) {
          var mt = d.matches[j];
          var stKey = Personnel ? Personnel.getMemberStatus(mt) : (mt.status || 'active');
          var stObj = (Constants.PERSONNEL_STATUSES && Constants.PERSONNEL_STATUSES[stKey]) || { label: 'Đang gác' };
          html += '<option value="merge:' + escapeHtml(mt.id) + '" selected>Dùng / khôi phục ' + escapeHtml(mt.id) + ' (' + escapeHtml(stObj.label) + ')</option>';
        }
        html += '</select></div>';
      }
      html += '</div>';
    } else if (!autoPurgeSample) {
      html += '<div class="alert-box alert-info">Không phát hiện trùng tên. File CSV chỉ cập nhật/thêm mới và không tự xóa vĩnh viễn dữ liệu cũ (hỗ trợ Hoàn tác bằng Ctrl+Z).</div>';
    }

    html += '<div class="toolbar-right" style="margin-top:14px">'
      + '  <button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>'
      + '  <button type="button" class="btn btn-primary" data-action="modal-confirm-csv-import">Xác nhận nhập CSV</button>'
      + '</div>';

    openModal('Xem trước nhập CSV quân nhân', html);
  }

  function openSlotDetailModal(info) {
    var dates = info.dates ? info.dates.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];
    var isoDates = info.isoDates ? info.isoDates.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];
    var now = new Date();
    var todayISO = State.formatDateISO(now.getFullYear(), now.getMonth() + 1, now.getDate());

    var pastDates = [];
    var futureDates = [];
    for (var idx = 0; idx < dates.length; idx++) {
      var iso = isoDates[idx] || '';
      if (iso && iso > todayISO) {
        futureDates.push(dates[idx]);
      } else {
        pastDates.push(dates[idx]);
      }
    }

    var splitSummary = dates.length > 0
      ? (' · Đã trực: <strong>' + pastDates.length + '</strong> · Sẽ trực (dự kiến): <strong>' + futureDates.length + '</strong>')
      : '';

    var html = '<div class="alert-box alert-info">'
      + '<div><strong>' + escapeHtml(info.memberName) + '</strong> · ' + escapeHtml(info.slotLabel) + '</div>'
      + '<div class="day-meta" style="margin-top:4px">Tổng cộng: <strong>' + escapeHtml(info.count) + ' ca</strong> (' + escapeHtml(info.hours) + ' giờ)' + splitSummary + '</div>'
      + '</div>';
    if (dates.length === 0) {
      html += '<p class="card-desc">Chưa trực khung giờ này trong kỳ đang xem.</p>';
    } else {
      if (pastDates.length > 0) {
        html += '<div class="modal-section"><h3>Ngày đã trực (' + pastDates.length + ')</h3>'
          + '<div class="badge-row">';
        for (var i = 0; i < pastDates.length; i++) {
          html += '<span class="badge badge-ok">' + escapeHtml(pastDates[i]) + '</span>';
        }
        html += '</div></div>';
      }
      if (futureDates.length > 0) {
        html += '<div class="modal-section"><h3>Ngày sẽ trực · Dự kiến (' + futureDates.length + ')</h3>'
          + '<div class="badge-row">';
        for (var j = 0; j < futureDates.length; j++) {
          html += '<span class="badge badge-even">' + escapeHtml(futureDates[j]) + '</span>';
        }
        html += '</div></div>';
      }
    }
    html += '<div class="toolbar-right"><button type="button" class="btn btn-secondary" data-action="modal-close">Đóng</button></div>';
    openModal('Chi tiết trực theo khung giờ', html);
  }

  function openSyncConflictModal(conflictInfo) {
    var local = (conflictInfo && conflictInfo.local) || {};
    var cloud = (conflictInfo && conflictInfo.cloud) || {};
    var localMeta = local.meta || {};
    var cloudMeta = cloud.meta || {};

    var reasonText = conflictInfo && conflictInfo.reason === 'first_sync_both_have_data'
      ? 'Thiết bị này và Google Drive đều đang có dữ liệu. Hãy chọn bản bạn muốn giữ làm bản chính.'
      : 'Cả máy này và bản trên Google Drive đều có thay đổi kể từ lần đồng bộ gần nhất. Hãy chọn bản muốn giữ lại.';

    var html = '<div class="alert-box alert-warn">' + escapeHtml(reasonText) + '</div>'
      + '<div class="sync-conflict-grid">'
      + '  <div class="sync-conflict-box">'
      + '    <h3>Bản trên máy này</h3>'
      + '    <p><strong>Cập nhật:</strong> ' + escapeHtml(formatDateTimeVN(local.updatedAt)) + '</p>'
      + '    <p><strong>Số tháng có lịch:</strong> ' + escapeHtml(localMeta.monthsCount !== undefined ? localMeta.monthsCount : '-') + '</p>'
      + '    <p><strong>Quân số:</strong> ' + escapeHtml(localMeta.personnelCount !== undefined ? localMeta.personnelCount : '-') + ' người</p>'
      + '  </div>'
      + '  <div class="sync-conflict-box">'
      + '    <h3>Bản mã hóa trên Drive</h3>'
      + '    <p><strong>Cập nhật:</strong> ' + escapeHtml(formatDateTimeVN(cloud.updatedAt)) + '</p>'
      + '    <p><strong>Số tháng có lịch:</strong> ' + escapeHtml(cloudMeta.monthsCount !== undefined ? cloudMeta.monthsCount : '-') + '</p>'
      + '    <p><strong>Quân số:</strong> ' + escapeHtml(cloudMeta.personnelCount !== undefined ? cloudMeta.personnelCount : '-') + ' người</p>'
      + '  </div>'
      + '</div>'
      + '<p class="sync-note">Mẹo: Nếu bạn chọn tải bản Drive về máy, phiên bản hiện tại vẫn được lưu vào ngăn xếp <strong>Hoàn tác (Ctrl+Z)</strong> trong phiên này.</p>'
      + '<div class="toolbar-right" style="margin-top:14px">'
      + '  <button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>'
      + '  <button type="button" class="btn btn-outline" data-action="modal-sync-use-cloud">Tải bản Drive về máy</button>'
      + '  <button type="button" class="btn btn-primary" data-action="modal-sync-use-local">Đẩy bản máy này lên Drive</button>'
      + '</div>';

    openModal('Phát hiện xung đột đồng bộ', html);
  }

  function openWarningsModal(ctx, stats) {
    var state = ctx.state;
    var computed = stats || Scheduler.computeFairnessStats({
      state: state,
      year: state.currentYear,
      month: state.currentMonth
    });
    var warnData = collectMonthWarnings(state, computed);
    var title = 'Danh sách cảnh báo T' + State.pad2(computed.month) + '/' + computed.year + ' (' + warnData.totalCount + ')';

    var html = '';
    if (warnData.totalCount === 0) {
      html += '<div class="alert-box alert-success">Không có cảnh báo, xung đột hay ô trống nào trong tháng này.</div>';
    } else {
      html += '<p class="card-desc" style="margin:0 0 10px">Bấm vào từng mục bên dưới để mở ngay hộp thoại chọn người thay thế cho ca đó.</p>';
      html += '<div class="warning-list">';
      for (var i = 0; i < warnData.items.length; i++) {
        var item = warnData.items[i];
        var wLabel = State.getWeekdayLabel(computed.year, computed.month, item.day);
        var badges = '';
        var detailTexts = [];
        for (var r = 0; r < item.reasons.length; r++) {
          var rs = item.reasons[r];
          var bCls = rs.severity === 'danger' ? 'badge-danger' : 'badge-warn';
          badges += '<span class="badge ' + bCls + '">' + escapeHtml(rs.shortLabel) + '</span> ';
          detailTexts.push(rs.label);
        }
        html += '<button type="button" class="warning-item-btn' + (item.severity === 'danger' ? ' is-danger' : '') + '" '
          + 'data-action="warning-open-cell" data-day="' + item.day + '" data-slot-id="' + item.slot.id + '">'
          + '  <div class="warning-item-main">'
          + '    <div class="warning-item-top">'
          + '      <span>' + State.pad2(item.day) + '/' + State.pad2(computed.month) + ' (' + wLabel + ') · Ca ' + item.slot.id + '</span>'
          + '      ' + badges
          + '    </div>'
          + '    <div class="warning-item-sub">'
          + '      <strong>' + escapeHtml(item.holder ? item.holder.name : 'Chưa phân công') + '</strong> · '
          + escapeHtml(item.slot.shortLabel) + ' — ' + escapeHtml(detailTexts.join('; '))
          + '    </div>'
          + '  </div>'
          + '  <span class="warning-item-cta">Thay thế ›</span>'
          + '</button>';
      }
      html += '</div>';
    }

    html += '<div class="toolbar-right" style="margin-top:12px"><button type="button" class="btn btn-secondary" data-action="modal-close">Đóng</button></div>';
    openModal(title, html);
  }

  function openDailyScheduleModal(ctx, isoDateStr, slideDir) {
    var state = ctx.state;
    var now = new Date();
    var todayISO = State.formatDateISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
    var targetISO = State.parseDateISO(isoDateStr) ? isoDateStr : todayISO;
    var parsed = State.parseDateISO(targetISO);
    if (!parsed) return;

    var year = parsed.year;
    var month = parsed.month;
    var day = parsed.day;
    var wLabel = State.getWeekdayLabel(year, month, day);
    var parityLabel = day % 2 === 0 ? 'Ngày chẵn' : 'Ngày lẻ';
    var isToday = targetISO === todayISO;

    var schedule = State.getMonthSchedule(state, year, month);
    var entries = schedule.entries || {};
    var settings = state.settings || Constants.DEFAULT_SETTINGS;
    var allSlots = Scheduler.getAllSlots(state);
    var activeSlots = Scheduler.getActiveSlots(settings.activeSlotIds, allSlots);
    var memberById = {};
    for (var m = 0; m < state.personnel.length; m++) {
      memberById[state.personnel[m].id] = state.personnel[m];
    }

    var html = '<div class="daily-nav-bar">'
      + '  <button type="button" class="btn btn-sm btn-secondary daily-nav-btn" data-action="daily-shift-day" data-date="' + escapeHtml(targetISO) + '" data-delta="-1" aria-label="Ngày trước" title="Ngày trước">' + iconHtml('chevronLeft', { size: 16 }) + '</button>'
      + '  <div class="daily-date-trigger" title="Bấm để chọn ngày khác">'
      + '    <span class="daily-date-display"><strong>' + wLabel + ', ' + State.formatDateVN(targetISO) + '</strong></span>'
      + '    <span class="daily-date-icon">' + iconHtml('calendar', { size: 14 }) + '</span>'
      + '    <input type="date" id="daily-view-date-input" class="daily-date-native" value="' + escapeHtml(targetISO) + '" aria-label="Chọn ngày xem lịch">'
      + '  </div>'
      + '  <button type="button" class="btn btn-sm btn-secondary daily-nav-btn" data-action="daily-shift-day" data-date="' + escapeHtml(targetISO) + '" data-delta="1" aria-label="Ngày sau" title="Ngày sau">' + iconHtml('chevronRight', { size: 16 }) + '</button>'
      + '</div>';

    html += '<div class="daily-meta-strip">'
      + '  <span>' + parityLabel + ' · ' + activeSlots.length + ' ca' + (isToday ? ' <span class="badge badge-today">Hôm nay</span>' : '') + '</span>'
      + (!isToday
        ? '<button type="button" class="btn btn-xs btn-outline" data-action="daily-jump-today">Về hôm nay</button>'
        : '<span class="daily-swipe-hint">Vuốt ngang đổi ngày</span>')
      + '</div>';

    var stageCls = 'daily-swipe-stage'
      + (slideDir === 'right' ? ' slide-from-right' : (slideDir === 'left' ? ' slide-from-left' : ''));
    html += '<div class="' + stageCls + '" data-daily-date="' + escapeHtml(targetISO) + '">';
    html += '<div class="daily-list">';
    html += '<div class="daily-grid-head" role="row">'
      + '<span>Ca trực</span>'
      + '<span>Quân nhân</span>'
      + '<span class="daily-col-center">ĐT</span>'
      + '<span class="daily-col-center">Nhóm</span>'
      + '</div>';

    for (var i = 0; i < activeSlots.length; i++) {
      var sl = activeSlots[i];
      var ent = entries[State.entryKey(day, sl.id)];
      var holder = ent && ent.memberId ? memberById[ent.memberId] : null;
      var grp = holder ? (Constants.GROUPS[holder.group] || Constants.GROUPS.standard) : null;
      var rankInfo = holder ? getRankInfo(holder.rank) : null;
      var audit = holder
        ? Scheduler.auditScheduleCell({
          state: state,
          member: holder,
          day: day,
          slot: sl,
          year: year,
          month: month,
          todayISO: todayISO
        })
        : { hasConflict: false, conflicts: [] };

      var rowCls = 'daily-row cat-' + sl.category
        + (!holder ? ' is-unassigned' : '')
        + (audit.hasConflict ? ' has-conflict' : '');

      var flags = '';
      if (ent && ent.locked) flags += '<span class="daily-flag-lock" title="Đã khóa">' + iconHtml('lock', { size: 11, className: 'ui-icon-sm' }) + '</span>';
      if (audit.hasConflict) {
        flags += '<span class="badge daily-badge-compact ' + (audit.conflicts[0].severity === 'danger' ? 'badge-danger' : 'badge-warn') + '">' + escapeHtml(audit.conflicts[0].shortLabel) + '</span>';
      }

      html += '<button type="button" class="' + rowCls + '" data-action="daily-open-cell" data-year="' + year + '" data-month="' + month + '" data-day="' + day + '" data-slot-id="' + sl.id + '">'
        + '  <span class="daily-row-slot">'
        + '    <span class="daily-slot-num">Ca ' + sl.id + '</span>'
        + '    <span class="daily-slot-time">' + escapeHtml(sl.shortLabel) + '</span>'
        + '  </span>'
        + '  <span class="daily-row-name">'
        + (holder
          ? ('<span class="daily-person-name">' + escapeHtml(holder.name) + '</span>' + flags)
          : '<span class="daily-person-name" style="color:var(--danger)">Chưa phân công</span>')
        + '  </span>'
        + '  <span class="daily-row-rank">'
        + (rankInfo ? '<span class="badge daily-badge-compact ' + rankInfo.badgeClass + '">' + escapeHtml(rankInfo.shortLabel) + '</span>' : '<span class="day-meta">&mdash;</span>')
        + '  </span>'
        + '  <span class="daily-row-group">'
        + (grp ? '<span class="badge daily-badge-compact ' + grp.badgeClass + '">' + escapeHtml(grp.shortLabel) + '</span>' : '<span class="day-meta">&mdash;</span>')
        + '  </span>'
        + '</button>';
    }
    html += '</div>';

    var leaveNames = [];
    var dutyNames = [];
    for (var p = 0; p < state.personnel.length; p++) {
      var mem = state.personnel[p];
      var ab = State.getMemberAbsenceOnDate(state.absences || [], mem.id, targetISO);
      if (ab) {
        if (ab.type === 'duty') dutyNames.push(mem.name);
        else leaveNames.push(mem.name);
      }
    }
    if (leaveNames.length > 0 || dutyNames.length > 0) {
      var footParts = [];
      if (leaveNames.length) footParts.push('<strong>Phép:</strong> ' + escapeHtml(leaveNames.join(', ')));
      if (dutyNames.length) footParts.push('<strong>Công tác:</strong> ' + escapeHtml(dutyNames.join(', ')));
      html += '<div class="daily-absence-foot">' + footParts.join(' · ') + '</div>';
    }
    html += '</div>';

    openModal('Lịch gác theo ngày', html);
  }

  /* ===================== TAB 3: TASKS PANEL & MODALS ===================== */

  function renderTasksPanel(ctx) {
    var container = document.getElementById('tasks-panel-content');
    if (!container || !Tasks) return;

    var state = ctx.state;
    var uiState = ctx.uiState || {};
    var todayISO = Tasks.getTodayISO();
    var targetDate = uiState.tasksDate || todayISO;
    if (!State.parseDateISO(targetDate)) targetDate = todayISO;

    var parsedDate = State.parseDateISO(targetDate);
    var wLabel = parsedDate ? State.getWeekdayLabel(parsedDate.year, parsedDate.month, parsedDate.day) : '';
    var isToday = targetDate === todayISO;

    var activeCatalogCount = (state.taskCatalog || []).filter(function (t) { return t && !t.archived; }).length;
    var dailyItems = Tasks.getAssignmentsForDate(state, targetDate);

    var scope = uiState.tasksScope === 'month' ? 'month' : 'week';
    var taskFilterKey = uiState.tasksFilterTaskKey || '';
    var rankFilter = uiState.tasksFilterRank || 'all';

    var summary = Tasks.computeTaskSummary({
      state: state,
      scope: scope,
      anchorDateStr: targetDate,
      year: state.currentYear,
      month: state.currentMonth,
      taskFilterKey: taskFilterKey,
      rankFilter: rankFilter
    });

    var html = '';
    html += '<div class="panel-toolbar tasks-toolbar">'
      + '  <div class="toolbar-left">'
      + '    <button type="button" class="btn btn-primary btn-xs" data-action="tasks-open-assign">' + iconHtml('plus', { size: 14 }) + ' <span>Giao việc</span></button>'
      + '    <button type="button" class="btn btn-secondary btn-xs" data-action="tasks-open-catalog">' + iconHtml('list', { size: 14 }) + ' <span>Đầu mục (' + activeCatalogCount + ')</span></button>'
      + '  </div>'
      + '  <div class="toolbar-right">'
      + '    <button type="button" class="btn btn-xs btn-secondary" data-action="tasks-export-csv">' + iconHtml('download', { size: 14 }) + ' <span>Xuất CSV<span class="btn-text-desktop"> công việc</span></span></button>'
      + '  </div>'
      + '</div>';

    // Card 1: Công việc theo ngày
    html += '<div class="card">'
      + '  <div class="card-header">'
      + '    <div>'
      + '      <h2 class="card-title">Công việc đã giao theo ngày</h2>'
      + '      <p class="card-desc">Lưu vết phân công từng ngày để đối chiếu và cắt việc công bằng.</p>'
      + '    </div>'
      + '    <div class="tasks-date-nav">'
      + '      <button type="button" class="btn btn-icon btn-xs" data-action="tasks-shift-day" data-delta="-1" aria-label="Ngày trước" title="Ngày trước">' + iconHtml('chevronLeft', { size: 15 }) + '</button>'
      + '      <div class="tasks-date-trigger" title="Bấm để chọn ngày khác">'
      + '        <span>' + escapeHtml(wLabel + ', ' + State.formatDateVN(targetDate)) + '</span>'
      + '        ' + iconHtml('calendar', { size: 14 })
      + '        <input type="date" id="tasks-date-picker" class="tasks-date-native" value="' + escapeHtml(targetDate) + '" aria-label="Chọn ngày xem công việc">'
      + '      </div>'
      + '      <button type="button" class="btn btn-icon btn-xs" data-action="tasks-shift-day" data-delta="1" aria-label="Ngày sau" title="Ngày sau">' + iconHtml('chevronRight', { size: 15 }) + '</button>'
      + (!isToday
        ? '<button type="button" class="btn btn-xs btn-outline" data-action="tasks-jump-today">Hôm nay</button>'
        : '<span class="badge badge-today">Hôm nay</span>')
      + '    </div>'
      + '  </div>';

    if (dailyItems.length === 0) {
      html += '<div class="task-empty-box">'
        + '  <div>Chưa có công việc nào được giao trong ngày <strong>' + escapeHtml(State.formatDateVN(targetDate)) + '</strong>.</div>'
        + '  <div style="margin-top:8px"><button type="button" class="btn btn-xs btn-primary" data-action="tasks-open-assign">+ Giao việc ngày này</button></div>'
        + '</div>';
    } else {
      html += '<div class="task-log-list">';
      for (var d = 0; d < dailyItems.length; d++) {
        var entry = dailyItems[d];
        var asg = entry.assignment;
        var memberBadges = entry.members.map(function (mem) {
          var rk = getRankInfo(mem.rank);
          return '<span class="badge ' + rk.badgeClass + '">' + escapeHtml(rk.shortLabel + ' · ' + mem.name) + '</span>';
        }).join('');
        html += '<div class="task-log-item">'
          + '  <div class="task-log-main">'
          + '    <div class="task-log-title-row">'
          + '      <span class="task-log-title">' + escapeHtml(asg.taskName) + '</span>'
          + '      <span class="badge badge-std">' + escapeHtml(entry.scopeInfo.shortLabel) + '</span>'
          + '    </div>'
          + (asg.note ? '<div class="task-log-note">' + escapeHtml(asg.note) + '</div>' : '')
          + '    <div class="task-member-chips">' + (memberBadges || '<span class="day-meta">Chưa có quân nhân</span>') + '</div>'
          + '  </div>'
          + '  <div class="task-log-actions">'
          + '    <button type="button" class="btn btn-xs btn-secondary" data-action="tasks-edit-assignment" data-id="' + escapeHtml(asg.id) + '">Sửa</button>'
          + '    <button type="button" class="btn btn-xs btn-danger-outline" data-action="tasks-delete-assignment" data-id="' + escapeHtml(asg.id) + '">Xóa</button>'
          + '  </div>'
          + '</div>';
      }
      html += '</div>';
    }
    html += '</div>';

    // Card 2: Tổng hợp theo Tuần / Tháng
    html += '<div class="card">'
      + '  <div class="card-header">'
      + '    <div>'
      + '      <h2 class="card-title">Tổng hợp công việc &amp; Mức độ công bằng</h2>'
      + '      <p class="card-desc">' + escapeHtml(scope === 'week' ? ('Tuần (T2–CN): ' + summary.period.label) : summary.period.label)
      + ' · Đã giao <strong>' + summary.assignments.length + '</strong> lượt việc.</p>'
      + '    </div>'
      + '    <div class="task-summary-controls">'
      + '      <div class="segmented" role="group" aria-label="Phạm vi tổng hợp công việc">'
      + '        <button type="button" class="seg-btn' + (scope === 'week' ? ' active' : '') + '" data-action="tasks-scope" data-scope="week" aria-pressed="' + (scope === 'week' ? 'true' : 'false') + '">Theo Tuần</button>'
      + '        <button type="button" class="seg-btn' + (scope === 'month' ? ' active' : '') + '" data-action="tasks-scope" data-scope="month" aria-pressed="' + (scope === 'month' ? 'true' : 'false') + '">Theo Tháng</button>'
      + '      </div>'
      + (scope === 'week'
        ? ('<div class="task-period-nav">'
          + '<button type="button" class="btn btn-icon btn-xs" data-action="tasks-shift-day" data-delta="-7" title="Tuần trước" aria-label="Tuần trước">' + iconHtml('chevronLeft', { size: 15 }) + '</button>'
          + '<button type="button" class="btn btn-icon btn-xs" data-action="tasks-shift-day" data-delta="7" title="Tuần sau" aria-label="Tuần sau">' + iconHtml('chevronRight', { size: 15 }) + '</button>'
          + '</div>')
        : '')
      + '      <select id="tasks-filter-task" class="control-select" aria-label="Lọc theo đầu mục công việc">'
      + '        <option value="">Tất cả công việc</option>';

    for (var to = 0; to < summary.taskOptions.length; to++) {
      var opt = summary.taskOptions[to];
      html += '<option value="' + escapeHtml(opt.key) + '"' + (taskFilterKey === opt.key ? ' selected' : '') + '>' + escapeHtml(opt.name) + '</option>';
    }

    html += '      </select>'
      + '      <select id="tasks-filter-rank" class="control-select" aria-label="Lọc theo đối tượng">'
      + '        <option value="all"' + (rankFilter === 'all' ? ' selected' : '') + '>Tất cả đối tượng</option>'
      + '        <option value="soldier"' + (rankFilter === 'soldier' ? ' selected' : '') + '>Chỉ Chiến sĩ</option>'
      + '        <option value="nco"' + (rankFilter === 'nco' ? ' selected' : '') + '>Chỉ QNCN</option>'
      + '        <option value="officer"' + (rankFilter === 'officer' ? ' selected' : '') + '>Chỉ Sĩ quan</option>'
      + '      </select>'
      + '    </div>'
      + '  </div>';

    var soldierRows = summary.rows.filter(function (r) { return r.rank === 'soldier'; });
    var ncoRows = summary.rows.filter(function (r) { return r.rank === 'nco'; });
    var officerRows = summary.rows.filter(function (r) { return r.rank === 'officer'; });

    var sections = [];
    if (soldierRows.length > 0) {
      sections.push({
        key: 'soldier',
        title: 'Chiến sĩ (' + soldierRows.length + ' người · TB: ' + summary.groupStats.soldier.avg + ' lượt)',
        rows: soldierRows
      });
    }
    if (ncoRows.length > 0) {
      sections.push({
        key: 'nco',
        title: 'QNCN (' + ncoRows.length + ' người · TB: ' + summary.groupStats.nco.avg + ' lượt)',
        rows: ncoRows
      });
    }
    if (officerRows.length > 0) {
      sections.push({
        key: 'officer',
        title: 'Danh mục riêng: Sĩ quan (' + officerRows.length + ' người · Không gợi ý tự động)',
        rows: officerRows
      });
    }

    if (sections.length === 0) {
      html += '<div class="task-empty-box">Không có quân nhân phù hợp bộ lọc hiện tại.</div>';
    } else {
      html += '<div class="table-scroll-wrap"><table>'
        + '<thead><tr>'
        + '<th scope="col" class="sticky-col">Quân nhân</th>'
        + '<th scope="col">ĐT</th>'
        + '<th scope="col">Tổng lượt</th>'
        + '<th scope="col">Chi tiết công việc</th>'
        + '<th scope="col">Gần nhất</th>'
        + '<th scope="col">Trạng thái</th>'
        + '</tr></thead><tbody>';

      for (var s = 0; s < sections.length; s++) {
        var sec = sections[s];
        html += '<tr class="summary-section-header"><td colspan="6">' + escapeHtml(sec.title) + '</td></tr>';
        for (var r = 0; r < sec.rows.length; r++) {
          var row = sec.rows[r];
          var rk = getRankInfo(row.rank);
          var detailStr = Object.keys(row.byTask).map(function (tName) {
            return tName + ' (' + row.byTask[tName] + ')';
          }).join(', ');

          var statusHtml = '';
          if (row.balanceStatus === 'officer_separate') {
            statusHtml = '<span class="badge badge-rank-officer">Danh mục SQ</span>';
          } else if (row.balanceStatus === 'inactive') {
            statusHtml = '<span class="badge badge-warn">Ngừng gác</span>';
          } else if (row.balanceStatus === 'priority') {
            statusHtml = '<span class="badge badge-ok">Ưu tiên cắt</span>';
          } else if (row.balanceStatus === 'high') {
            statusHtml = '<span class="badge badge-warn">Nhiều hơn TB</span>';
          } else {
            statusHtml = '<span class="badge badge-std">Cân bằng</span>';
          }

          html += '<tr>'
            + '<td class="sticky-col"><button type="button" class="task-member-link" data-action="tasks-member-detail" data-member-id="' + escapeHtml(row.id) + '">' + escapeHtml(row.name) + '</button></td>'
            + '<td><span class="badge ' + rk.badgeClass + '">' + escapeHtml(rk.shortLabel) + '</span></td>'
            + '<td><strong>' + row.totalCount + '</strong></td>'
            + '<td class="task-detail-cell">' + (detailStr ? escapeHtml(detailStr) : '<span class="day-meta">Chưa có</span>') + '</td>'
            + '<td>' + (row.lastDate ? escapeHtml(State.formatDateVN(row.lastDate)) : '<span class="day-meta">&mdash;</span>') + '</td>'
            + '<td>' + statusHtml + '</td>'
            + '</tr>';
        }
      }
      html += '</tbody></table></div>';
    }

    html += '</div>';
    container.innerHTML = html;
  }

  function renderTaskSimilarBoxHtml(catalog, inputText, excludeTaskId) {
    if (!Tasks) return '';
    var text = String(inputText || '').trim();
    if (!text) return '';
    var res = Tasks.findSimilarTasks(catalog, text, excludeTaskId || null);
    if (res.exact) {
      var archivedNote = res.exact.archived ? ' (đang ẩn — sẽ tự động khôi phục)' : '';
      return '<div class="task-similar-alert">'
        + '<div><strong>Đã có đầu mục trùng:</strong> "' + escapeHtml(res.exact.name) + '"' + escapeHtml(archivedNote) + '. Khi lưu sẽ gộp vào đầu mục này.</div>'
        + '</div>';
    }
    if (res.similar && res.similar.length > 0) {
      var btns = res.similar.map(function (item) {
        return '<button type="button" class="btn btn-xs btn-secondary" data-action="assign-use-similar" data-task-name="' + escapeHtml(item.task.name) + '">'
          + 'Chọn "' + escapeHtml(item.task.name) + '"'
          + '</button>';
      }).join('');
      return '<div class="task-similar-alert">'
        + '<div><strong>Có đầu mục tương tự:</strong> Bấm chọn nếu cùng công việc, hoặc tiếp tục lưu để tạo đầu mục mới.</div>'
        + '<div class="task-similar-actions">' + btns + '</div>'
        + '</div>';
    }
    return '';
  }

  function renderTaskCandidatesHtml(state, params) {
    if (!Tasks) return '';
    var dateStr = params.dateStr || Tasks.getTodayISO();
    var timeSlotScope = params.timeSlotScope || 'all_day';
    var taskName = params.taskName || '';
    var taskId = params.taskId || '';
    var excludeAssignmentId = params.excludeAssignmentId || '';
    var selectedIds = Array.isArray(params.selectedMemberIds) ? params.selectedMemberIds : [];
    var selectedMap = {};
    for (var s = 0; s < selectedIds.length; s++) selectedMap[selectedIds[s]] = true;

    var rec = Tasks.suggestTaskAssignees({
      state: state,
      dateStr: dateStr,
      taskId: taskId,
      taskName: taskName,
      timeSlotScope: timeSlotScope,
      excludeAssignmentId: excludeAssignmentId
    });

    function buildRow(cand, isBusy, extraBadgeHtml) {
      var rk = getRankInfo(cand.rank);
      var checkedAttr = selectedMap[cand.id] ? ' checked' : '';
      var rowCls = 'task-candidate-row' + (isBusy ? ' is-busy' : '');
      var rightContent = extraBadgeHtml || ('<span class="task-candidate-reason">' + escapeHtml(cand.reasonText) + '</span>');

      return '<label class="' + rowCls + '">'
        + '  <span class="task-candidate-left">'
        + '    <input type="checkbox" name="assign-member-ids" value="' + escapeHtml(cand.id) + '"' + checkedAttr + '>'
        + '    <span class="task-candidate-name">' + escapeHtml(cand.name) + '</span>'
        + '    <span class="badge ' + rk.badgeClass + '">' + escapeHtml(rk.shortLabel) + '</span>'
        + '  </span>'
        + rightContent
        + '</label>';
    }

    var html = '<div class="task-tier-list">';

    // 1. Recommended (Soldiers -> NCOs)
    html += '<div class="task-tier-box tier-recommended">'
      + '  <div class="task-tier-header">'
      + '    <span style="color:var(--success)">1. Đề xuất ưu tiên (CS &rarr; QNCN)</span>'
      + '    <span class="badge badge-ok">' + rec.recommended.length + ' sẵn sàng</span>'
      + '  </div>';
    if (rec.recommended.length === 0) {
      html += '<div class="day-meta">Hiện không có Chiến sĩ / QNCN nào rảnh hoàn toàn trong khung giờ này.</div>';
    } else {
      html += '<div class="task-candidate-items">';
      for (var i = 0; i < rec.recommended.length; i++) {
        var rCand = rec.recommended[i];
        var topBadge = i === 0 ? '<span class="badge badge-ok" style="margin-right:4px">Ưu tiên #1</span>' : '';
        var reasonHtml = '<span class="task-candidate-reason">' + topBadge + escapeHtml(rCand.reasonText) + '</span>';
        html += buildRow(rCand, false, reasonHtml);
      }
      html += '</div>';
    }
    html += '</div>';

    // 2. Busy (Guard conflict / Leave / Duty / Inactive)
    var busyHasSelected = rec.busy.some(function (c) { return selectedMap[c.id]; });
    html += '<details class="task-tier-box"' + (busyHasSelected ? ' open' : '') + '>'
      + '  <summary class="task-tier-summary">'
      + '    <span class="task-tier-title-wrap"><span class="task-tier-title" style="color:var(--danger)">2. Đang bận — Gác / Phép / Công tác (' + rec.busy.length + ')</span></span>'
      + '    <span class="task-tier-chevron" aria-hidden="true">' + iconHtml('chevronDown', { size: 15 }) + '</span>'
      + '  </summary>';
    if (rec.busy.length === 0) {
      html += '<div class="day-meta" style="margin-top:6px">Không có Chiến sĩ / QNCN nào đang bận.</div>';
    } else {
      html += '<div class="task-candidate-items">';
      for (var b = 0; b < rec.busy.length; b++) {
        var bCand = rec.busy[b];
        var bBadge = '<span class="badge badge-danger">' + escapeHtml(bCand.availability.label) + '</span>';
        html += buildRow(bCand, true, bBadge);
      }
      html += '</div>';
    }
    html += '</details>';

    // 3. Officers (Separate section at bottom, never recommended)
    var officerHasSelected = rec.officers.some(function (c) { return selectedMap[c.id]; });
    html += '<details class="task-tier-box tier-officers"' + (officerHasSelected ? ' open' : '') + '>'
      + '  <summary class="task-tier-summary">'
      + '    <span class="task-tier-title-wrap"><span class="task-tier-title">3. Sĩ quan — Danh mục riêng (' + rec.officers.length + ')</span><span class="task-tier-sub">Không gợi ý tự động · vẫn cho phép giao việc</span></span>'
      + '    <span class="task-tier-chevron" aria-hidden="true">' + iconHtml('chevronDown', { size: 15 }) + '</span>'
      + '  </summary>';
    if (rec.officers.length === 0) {
      html += '<div class="day-meta" style="margin-top:6px">Không có Sĩ quan trong danh sách.</div>';
    } else {
      html += '<div class="task-candidate-items">';
      for (var o = 0; o < rec.officers.length; o++) {
        var oCand = rec.officers[o];
        var oBadge = oCand.availability.available
          ? '<span class="task-candidate-reason">' + escapeHtml(oCand.reasonText) + '</span>'
          : '<span class="badge badge-warn">' + escapeHtml(oCand.availability.label) + '</span>';
        html += buildRow(oCand, !oCand.availability.available, oBadge);
      }
      html += '</div>';
    }
    html += '</details>';

    html += '</div>';
    return html;
  }

  function openAssignTaskModal(ctx, opts) {
    if (!Tasks) return;
    var state = ctx.state;
    var options = opts || {};
    var editItem = null;
    if (options.assignmentId) {
      var list = state.taskAssignments || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === options.assignmentId) {
          editItem = list[i];
          break;
        }
      }
    }

    var todayISO = Tasks.getTodayISO();
    var dateStr = editItem ? editItem.date : (options.dateStr || todayISO);
    var scopeId = editItem ? editItem.timeSlotScope : (options.timeSlotScope || 'all_day');
    var taskName = editItem ? editItem.taskName : (options.taskName || '');
    var taskId = editItem ? editItem.taskId : '';
    var selectedMemberIds = editItem ? (editItem.memberIds || []) : [];
    var note = editItem ? (editItem.note || '') : '';

    var activeCatalog = (state.taskCatalog || []).filter(function (t) { return t && !t.archived; });
    var scopeOptsHtml = '';
    for (var sc = 0; sc < Tasks.TASK_TIME_SCOPE_ORDER.length; sc++) {
      var sid = Tasks.TASK_TIME_SCOPE_ORDER[sc];
      var sObj = Tasks.TASK_TIME_SCOPES[sid];
      if (sid === 'now' && dateStr !== todayISO) continue;
      scopeOptsHtml += '<option value="' + escapeHtml(sid) + '"' + (scopeId === sid ? ' selected' : '') + '>' + escapeHtml(sObj.label) + '</option>';
    }

    var chipsHtml = '';
    if (activeCatalog.length > 0) {
      chipsHtml = '<div id="assign-task-catalog-chips" class="task-catalog-chips">';
      for (var c = 0; c < activeCatalog.length; c++) {
        var cat = activeCatalog[c];
        var isMatch = Tasks.normalizeVietnameseText(cat.name) === Tasks.normalizeVietnameseText(taskName);
        chipsHtml += '<button type="button" class="task-chip-btn' + (isMatch ? ' is-active' : '') + '" data-action="assign-pick-task" data-task-name="' + escapeHtml(cat.name) + '">' + escapeHtml(cat.name) + '</button>';
      }
      chipsHtml += '</div>';
    } else {
      chipsHtml = '<div class="day-meta" style="margin-top:4px">Chưa có đầu mục sẵn — nhập tên công việc bên trên (VD: Tưới cây, Quét dọn...) để tự động lưu vào danh mục.</div>';
    }

    var html = '<form id="form-assign-task" class="stack-form" data-edit-id="' + escapeHtml(editItem ? editItem.id : '') + '">'
      + '  <div class="form-row-2">'
      + '    <div class="form-field">'
      + '      <label for="assign-task-date">Ngày thực hiện *</label>'
      + '      <input type="date" id="assign-task-date" value="' + escapeHtml(dateStr) + '" required>'
      + '    </div>'
      + '    <div class="form-field">'
      + '      <label for="assign-task-time-scope">Đối chiếu lịch gác</label>'
      + '      <select id="assign-task-time-scope">' + scopeOptsHtml + '</select>'
      + '    </div>'
      + '  </div>'
      + '  <div class="form-field">'
      + '    <label for="assign-task-name">Công việc (chọn có sẵn hoặc nhập mới) *</label>'
      + '    <input type="text" id="assign-task-name" value="' + escapeHtml(taskName) + '" placeholder="VD: Tưới cây, Quét dọn sân đơn vị..." required aria-describedby="err-assign-task-name">'
      + '    <span id="err-assign-task-name" class="field-error" role="alert"></span>'
      + '    <div id="assign-task-similar-box">' + renderTaskSimilarBoxHtml(state.taskCatalog, taskName, null) + '</div>'
      + chipsHtml
      + '  </div>'
      + '  <div class="form-field">'
      + '    <label>Chọn quân nhân đảm nhiệm *</label>'
      + '    <span id="err-assign-members" class="field-error" role="alert"></span>'
      + '    <div id="assign-task-candidates">'
      + renderTaskCandidatesHtml(state, {
        dateStr: dateStr,
        taskId: taskId,
        taskName: taskName,
        timeSlotScope: scopeId,
        excludeAssignmentId: editItem ? editItem.id : '',
        selectedMemberIds: selectedMemberIds
      })
      + '    </div>'
      + '  </div>'
      + '  <div class="form-field">'
      + '    <label for="assign-task-note">Ghi chú (tùy chọn)</label>'
      + '    <input type="text" id="assign-task-note" value="' + escapeHtml(note) + '" placeholder="VD: Khu vực vườn rau, trước 17h...">'
      + '  </div>'
      + '  <div class="toolbar-right" style="margin-top:4px">'
      + '    <button type="button" class="btn btn-secondary" data-action="modal-close">Hủy</button>'
      + '    <button type="submit" class="btn btn-primary">' + (editItem ? 'Cập nhật giao việc' : 'Lưu giao việc') + '</button>'
      + '  </div>'
      + '</form>';

    openModal(editItem ? 'Cập nhật phân công công việc' : 'Giao công việc mới', html);
  }

  function openTaskCatalogModal(ctx) {
    var state = ctx.state;
    var catalog = Array.isArray(state.taskCatalog) ? state.taskCatalog : [];
    var assignments = Array.isArray(state.taskAssignments) ? state.taskAssignments : [];

    var countByTaskId = {};
    for (var i = 0; i < assignments.length; i++) {
      var tid = assignments[i].taskId;
      if (tid) countByTaskId[tid] = (countByTaskId[tid] || 0) + 1;
    }

    var listHtml = '';
    if (catalog.length === 0) {
      listHtml = '<div class="task-empty-box" style="margin-top:10px">Chưa có đầu mục nào. Hãy thêm đầu mục đầu tiên ở biểu mẫu trên.</div>';
    } else {
      listHtml = '<div class="task-catalog-manage-list">';
      for (var j = 0; j < catalog.length; j++) {
        var t = catalog[j];
        var usedCount = countByTaskId[t.id] || 0;
        listHtml += '<div class="task-catalog-manage-row">'
          + '  <div style="min-width:0;flex:1">'
          + '    <div><strong>' + escapeHtml(t.name) + '</strong>'
          + (t.archived ? ' <span class="badge badge-warn">Đã ẩn</span>' : '')
          + ' <span class="badge badge-std">' + usedCount + ' lượt</span></div>'
          + (t.note ? '<div class="day-meta">' + escapeHtml(t.note) + '</div>' : '')
          + '  </div>'
          + '  <div class="task-log-actions">'
          + '    <button type="button" class="btn btn-xs btn-secondary" data-action="catalog-rename-task" data-id="' + escapeHtml(t.id) + '">Đổi tên</button>'
          + '    <button type="button" class="btn btn-xs btn-outline" data-action="catalog-toggle-archive" data-id="' + escapeHtml(t.id) + '">' + (t.archived ? 'Khôi phục' : 'Ẩn') + '</button>'
          + '    <button type="button" class="btn btn-xs btn-danger-outline" data-action="catalog-delete-task" data-id="' + escapeHtml(t.id) + '">Xóa</button>'
          + '  </div>'
          + '</div>';
      }
      listHtml += '</div>';
    }

    var html = '<form id="form-add-catalog-task" class="stack-form">'
      + '  <div class="form-row-2">'
      + '    <div class="form-field">'
      + '      <label for="catalog-new-name">Tên đầu mục công việc *</label>'
      + '      <input type="text" id="catalog-new-name" placeholder="VD: Tưới cây, Quét dọn..." required aria-describedby="err-catalog-new-name">'
      + '      <span id="err-catalog-new-name" class="field-error" role="alert"></span>'
      + '    </div>'
      + '    <div class="form-field">'
      + '      <label for="catalog-new-note">Ghi chú mặc định</label>'
      + '      <input type="text" id="catalog-new-note" placeholder="VD: Sáng & chiều">'
      + '    </div>'
      + '  </div>'
      + '  <div id="catalog-similar-box"></div>'
      + '  <div class="toolbar-right">'
      + '    <button type="submit" class="btn btn-primary btn-sm">+ Thêm đầu mục</button>'
      + '  </div>'
      + '</form>'
      + listHtml;

    openModal('Quản lý đầu mục công việc', html);
  }

  function openMemberTasksModal(ctx, memberId) {
    if (!Tasks) return;
    var state = ctx.state;
    var uiState = ctx.uiState || {};
    var member = null;
    for (var i = 0; i < state.personnel.length; i++) {
      if (state.personnel[i].id === memberId) {
        member = state.personnel[i];
        break;
      }
    }
    if (!member) return;

    var scope = uiState.tasksScope === 'month' ? 'month' : 'week';
    var anchorDateStr = uiState.tasksDate || Tasks.getTodayISO();
    var summary = Tasks.computeTaskSummary({
      state: state,
      scope: scope,
      anchorDateStr: anchorDateStr,
      year: state.currentYear,
      month: state.currentMonth,
      taskFilterKey: uiState.tasksFilterTaskKey || '',
      rankFilter: 'all'
    });

    var row = null;
    for (var r = 0; r < summary.rows.length; r++) {
      if (summary.rows[r].id === memberId) {
        row = summary.rows[r];
        break;
      }
    }
    var assignments = row ? row.assignments : [];
    var rk = getRankInfo(member.rank);

    var html = '<div class="modal-summary-head">'
      + '  <div class="modal-person-title">'
      + '    <strong>' + escapeHtml(member.name) + '</strong>'
      + '    <span class="badge ' + rk.badgeClass + '">' + escapeHtml(rk.shortLabel) + '</span>'
      + '  </div>'
      + '  <p class="day-meta" style="margin:4px 0 0">Kỳ thống kê: <strong>' + escapeHtml(summary.period.label) + '</strong> · Tổng: <strong>' + assignments.length + ' lượt</strong></p>'
      + '</div>';

    if (assignments.length === 0) {
      html += '<div class="task-empty-box" style="margin-top:10px">Chưa có công việc nào trong kỳ này.</div>';
    } else {
      html += '<div class="task-log-list" style="margin-top:10px">';
      for (var j = 0; j < assignments.length; j++) {
        var asg = assignments[j];
        var parsed = State.parseDateISO(asg.date);
        var wl = parsed ? State.getWeekdayLabel(parsed.year, parsed.month, parsed.day) : '';
        var scInfo = Tasks.getScopeInfo(asg.timeSlotScope, state);
        html += '<div class="task-log-item">'
          + '  <div class="task-log-main">'
          + '    <div class="task-log-title-row">'
          + '      <span class="task-log-title">' + escapeHtml(asg.taskName) + '</span>'
          + '      <span class="badge badge-std">' + escapeHtml(wl + ', ' + State.formatDateVN(asg.date)) + '</span>'
          + '      <span class="badge badge-even">' + escapeHtml(scInfo.shortLabel) + '</span>'
          + '    </div>'
          + (asg.note ? '<div class="task-log-note">' + escapeHtml(asg.note) + '</div>' : '')
          + '  </div>'
          + '</div>';
      }
      html += '</div>';
    }

    openModal('Chi tiết công việc cá nhân', html);
  }

  return {
    escapeHtml: escapeHtml,
    showToast: showToast,
    openModal: openModal,
    closeModal: closeModal,
    handleModalKeydown: handleModalKeydown,
    setFieldError: setFieldError,
    clearFormErrors: clearFormErrors,
    collectMonthWarnings: collectMonthWarnings,
    renderAll: renderAll,
    renderTabIfDirty: renderTabIfDirty,
    openCellModal: openCellModal,
    openWarningsModal: openWarningsModal,
    openDailyScheduleModal: openDailyScheduleModal,
    openSwapModal: openSwapModal,
    openRebalanceModal: openRebalanceModal,
    openEditMemberModal: openEditMemberModal,
    openEditAbsenceModal: openEditAbsenceModal,
    buildMemberSlotCheckboxesHtml: buildMemberSlotCheckboxesHtml,
    openSlotDetailModal: openSlotDetailModal,
    openDuplicateNameModal: openDuplicateNameModal,
    openPersonnelImportPreviewModal: openPersonnelImportPreviewModal,
    openSyncConflictModal: openSyncConflictModal,
    renderTasksPanel: renderTasksPanel,
    renderTaskSimilarBoxHtml: renderTaskSimilarBoxHtml,
    renderTaskCandidatesHtml: renderTaskCandidatesHtml,
    openAssignTaskModal: openAssignTaskModal,
    openTaskCatalogModal: openTaskCatalogModal,
    openMemberTasksModal: openMemberTasksModal
  };
});
