/**
 * app.js
 * Điểm khởi chạy ứng dụng, gắn sự kiện và điều phối trạng thái giữa State, Scheduler, Advisory, Export, PWA và UI.
 */
(function (root) {
  'use strict';

  var GuardApp = root.GuardApp;
  var Constants = GuardApp.Constants;
  var State = GuardApp.State;
  var Scheduler = GuardApp.Scheduler;
  var Advisory = GuardApp.Advisory;
  var Export = GuardApp.Export;
  var UI = GuardApp.UI;
  var PWA = GuardApp.PWA;

  var appState = State.loadState();
  var history = new State.HistoryManager(50);
  var uiState = {
    activeTab: 'schedule',
    highlightMemberId: '',
    categoryFilter: 'all',
    swapMode: false,
    swapSourceCell: null,
    slotScope: 'month',
    slotMetric: 'both',
    absFilterMemberId: ''
  };
  var currentStats = null;

  function getCtx() {
    return {
      state: appState,
      history: history,
      uiState: uiState
    };
  }

  function refreshUI() {
    currentStats = UI.renderAll(getCtx());
  }

  function commitMutation(mutatorFn, toastMessage, toastType) {
    history.push(appState);
    mutatorFn(appState);
    State.saveState(appState);
    refreshUI();
    if (toastMessage) {
      UI.showToast(toastMessage, toastType || 'success');
    }
  }

  function switchTab(tabId) {
    uiState.activeTab = tabId;
    var btns = document.querySelectorAll('#tab-buttons .tab-btn');
    for (var i = 0; i < btns.length; i++) {
      var isMatch = btns[i].getAttribute('data-tab') === tabId;
      btns[i].classList.toggle('active', isMatch);
      btns[i].setAttribute('aria-selected', isMatch ? 'true' : 'false');
    }
    var panels = document.querySelectorAll('.tab-panel');
    for (var j = 0; j < panels.length; j++) {
      panels[j].classList.toggle('active', panels[j].id === 'panel-' + tabId);
    }

    var kpiEl = document.getElementById('kpi-strip');
    if (kpiEl) {
      kpiEl.classList.toggle('hidden', tabId === 'personnel' || tabId === 'about');
    }
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  function runGenerate(fromDay, keepLocked) {
    var year = appState.currentYear;
    var month = appState.currentMonth;
    var result = Scheduler.generateSchedule({
      state: appState,
      year: year,
      month: month,
      fromDay: fromDay || 1,
      keepLocked: keepLocked !== false
    });

    commitMutation(function (st) {
      State.setMonthSchedule(st, year, month, {
        entries: result.entries,
        generatedAt: new Date().toISOString(),
        warnings: result.warnings
      });
    });

    var msg = (fromDay && fromDay > 1)
      ? 'Đã cân đối từ ngày ' + fromDay + ' (Công bằng: ' + result.stats.fairnessIndex + '%).'
      : 'Đã tạo lịch T' + State.pad2(month) + '/' + year + ' (Công bằng: ' + result.stats.fairnessIndex + '%).';
    if (result.usedPrevMonth && result.prevMonthKey) {
      msg += ' Đã cân bằng T7/CN theo ' + result.prevMonthKey + '.';
    }
    UI.showToast(msg, result.warnings.length > 0 ? 'warn' : 'success');
  }

  function changeMonth(delta) {
    var m = appState.currentMonth + delta;
    var y = appState.currentYear;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    appState.currentYear = y;
    appState.currentMonth = m;
    uiState.swapSourceCell = null;
    State.saveState(appState);
    refreshUI();
  }

  function handleUndo() {
    var prev = history.undo(appState);
    if (!prev) return;
    appState = prev;
    uiState.swapSourceCell = null;
    State.saveState(appState);
    refreshUI();
    UI.showToast('Đã hoàn tác thao tác gần nhất.', 'info');
  }

  function handleRedo() {
    var next = history.redo(appState);
    if (!next) return;
    appState = next;
    uiState.swapSourceCell = null;
    State.saveState(appState);
    refreshUI();
    UI.showToast('Đã làm lại thao tác.', 'info');
  }

  function handleCellClick(day, slotId) {
    if (!uiState.swapMode) {
      UI.openCellModal(getCtx(), day, slotId, false);
      return;
    }

    if (!uiState.swapSourceCell) {
      var entries = State.getMonthSchedule(appState, appState.currentYear, appState.currentMonth).entries || {};
      var ent = entries[State.entryKey(day, slotId)];
      if (!ent || !ent.memberId) {
        UI.showToast('Ca này chưa có người trực, không thể chọn làm ca nguồn để đổi.', 'warn');
        return;
      }
      uiState.swapSourceCell = { day: day, slotId: slotId };
      refreshUI();
      return;
    }

    if (uiState.swapSourceCell.day === day && uiState.swapSourceCell.slotId === slotId) {
      uiState.swapSourceCell = null;
      refreshUI();
      return;
    }

    var cellA = uiState.swapSourceCell;
    var cellB = { day: day, slotId: slotId };
    UI.openSwapModal(getCtx(), cellA, cellB);
  }

  function setToggleButtonState(btn, form, openLabel, closeLabel) {
    if (!btn || !form) return;
    var isHidden = form.classList.contains('hidden');
    btn.textContent = isHidden ? openLabel : closeLabel;
    btn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  }

  function jumpToToday() {
    var now = new Date();
    var targetYear = now.getFullYear();
    var targetMonth = now.getMonth() + 1;
    if (appState.currentYear !== targetYear || appState.currentMonth !== targetMonth) {
      appState.currentYear = targetYear;
      appState.currentMonth = targetMonth;
      uiState.swapSourceCell = null;
      State.saveState(appState);
      refreshUI();
    }
    switchTab('schedule');
    var row = document.getElementById('schedule-row-today');
    if (row && typeof row.scrollIntoView === 'function') {
      var reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      row.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    }
  }

  function bindEvents() {
    document.getElementById('btn-prev-month').addEventListener('click', function () { changeMonth(-1); });
    document.getElementById('btn-next-month').addEventListener('click', function () { changeMonth(1); });
    var jumpTodayBtn = document.getElementById('btn-jump-today');
    if (jumpTodayBtn) jumpTodayBtn.addEventListener('click', jumpToToday);
    document.getElementById('select-month').addEventListener('change', function (e) {
      appState.currentMonth = parseInt(e.target.value, 10);
      uiState.swapSourceCell = null;
      State.saveState(appState);
      refreshUI();
    });
    document.getElementById('select-year').addEventListener('change', function (e) {
      appState.currentYear = parseInt(e.target.value, 10);
      uiState.swapSourceCell = null;
      State.saveState(appState);
      refreshUI();
    });

    document.getElementById('btn-generate').addEventListener('click', function () {
      runGenerate(1, true);
    });
    document.getElementById('btn-rebalance').addEventListener('click', function () {
      var now = new Date();
      var suggested = (now.getFullYear() === appState.currentYear && (now.getMonth() + 1) === appState.currentMonth)
        ? Math.min(State.getDaysInMonth(appState.currentYear, appState.currentMonth), now.getDate() + 1)
        : 2;
      UI.openRebalanceModal(getCtx(), suggested);
    });

    document.getElementById('btn-undo').addEventListener('click', handleUndo);
    document.getElementById('btn-redo').addEventListener('click', handleRedo);
    document.getElementById('btn-theme').addEventListener('click', function () {
      appState.settings.theme = appState.settings.theme === 'dark' ? 'light' : 'dark';
      State.saveState(appState);
      refreshUI();
    });

    // Per-menu CSV & Mass-edit Import
    document.getElementById('btn-export-schedule-csv').addEventListener('click', function () {
      Export.exportScheduleCSV({
        state: appState,
        year: appState.currentYear,
        month: appState.currentMonth,
        stats: currentStats
      });
      UI.showToast('Đã xuất CSV Ma trận lịch gác.', 'success');
    });

    document.getElementById('btn-export-slots-csv').addEventListener('click', function () {
      Export.exportSlotComparisonCSV({
        state: appState,
        year: appState.currentYear,
        month: appState.currentMonth,
        stats: currentStats,
        scope: uiState.slotScope
      });
      UI.showToast('Đã xuất CSV Bảng tổng hợp theo khung giờ.', 'success');
    });

    document.getElementById('btn-export-fairness-csv').addEventListener('click', function () {
      Export.exportFairnessCSV({
        state: appState,
        year: appState.currentYear,
        month: appState.currentMonth,
        stats: currentStats
      });
      UI.showToast('Đã xuất CSV Bảng định mức công bằng.', 'success');
    });

    document.getElementById('btn-export-personnel-csv').addEventListener('click', function () {
      Export.exportPersonnelCSV(appState);
      UI.showToast('Đã xuất CSV danh sách quân nhân (có thể sửa trên Excel và nhập lại).', 'success');
    });

    document.getElementById('btn-import-personnel-csv').addEventListener('click', function () {
      document.getElementById('input-import-personnel-csv').click();
    });

    document.getElementById('input-import-personnel-csv').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (evt) {
        var parsed = Export.parsePersonnelCSV(evt.target.result, appState.personnel);
        if (!parsed.ok) {
          UI.showToast(parsed.error, 'danger');
          return;
        }
        commitMutation(function (st) {
          st.personnel = parsed.personnel;
        }, 'Đã nhập CSV quân nhân: cập nhật ' + parsed.updatedCount + ', thêm mới ' + parsed.addedCount + ' người.');
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    document.getElementById('btn-export-absences-csv').addEventListener('click', function () {
      Export.exportAbsencesCSV(appState);
      UI.showToast('Đã xuất CSV danh sách Nghỉ phép & Công tác.', 'success');
    });

    // Global JSON Import file input (kept outside dynamic container in Tab 4)
    document.getElementById('input-import-file').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (evt) {
        var parsed = Export.parseAndValidateImportJSON(evt.target.result);
        if (!parsed.ok) {
          UI.showToast(parsed.error, 'danger');
          return;
        }
        commitMutation(function () {
          appState = parsed.state;
        }, 'Đã khôi phục dữ liệu từ file JSON thành công.');
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Tabs
    document.getElementById('tab-buttons').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tab]');
      if (!btn) return;
      switchTab(btn.getAttribute('data-tab'));
    });

    // Tab 1 toolbar
    document.getElementById('filter-member-highlight').addEventListener('change', function (e) {
      uiState.highlightMemberId = e.target.value;
      refreshUI();
    });
    document.getElementById('filter-category').addEventListener('change', function (e) {
      uiState.categoryFilter = e.target.value;
      refreshUI();
    });
    document.getElementById('btn-swap-mode').addEventListener('click', function () {
      uiState.swapMode = !uiState.swapMode;
      uiState.swapSourceCell = null;
      refreshUI();
    });
    document.getElementById('btn-cancel-swap').addEventListener('click', function () {
      uiState.swapMode = false;
      uiState.swapSourceCell = null;
      refreshUI();
    });
    document.getElementById('btn-clear-schedule').addEventListener('click', function () {
      var year = appState.currentYear;
      var month = appState.currentMonth;
      commitMutation(function (st) {
        var cur = State.getMonthSchedule(st, year, month);
        var nextEntries = {};
        var keys = Object.keys(cur.entries || {});
        for (var i = 0; i < keys.length; i++) {
          var ent = cur.entries[keys[i]];
          if (ent && ent.locked) {
            nextEntries[keys[i]] = ent;
          }
        }
        State.setMonthSchedule(st, year, month, {
          entries: nextEntries,
          generatedAt: null,
          warnings: []
        });
      }, 'Đã xóa các ca chưa khóa trong tháng đang xem.', 'info');
    });

    // Schedule cell click & keyboard activation
    var scheduleMatrixEl = document.getElementById('schedule-matrix-container');
    scheduleMatrixEl.addEventListener('click', function (e) {
      var cell = e.target.closest('[data-action="cell-click"]');
      if (!cell) return;
      var day = parseInt(cell.getAttribute('data-day'), 10);
      var slotId = parseInt(cell.getAttribute('data-slot-id'), 10);
      handleCellClick(day, slotId);
    });
    scheduleMatrixEl.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var cell = e.target.closest('[data-action="cell-click"]');
      if (!cell) return;
      e.preventDefault();
      var day = parseInt(cell.getAttribute('data-day'), 10);
      var slotId = parseInt(cell.getAttribute('data-slot-id'), 10);
      handleCellClick(day, slotId);
    });

    var emptyBannerEl = document.getElementById('schedule-empty-banner');
    if (emptyBannerEl) {
      emptyBannerEl.addEventListener('click', function (e) {
        if (e.target.closest('[data-action="quick-generate-month"]')) {
          runGenerate(1, true);
        }
      });
    }

    // Tab 2 Scope & Metric toggles + per-slot cell detail modal
    var fairnessPanelEl = document.getElementById('panel-fairness');
    fairnessPanelEl.addEventListener('click', function (e) {
      var scopeBtn = e.target.closest('[data-slot-scope]');
      if (scopeBtn) {
        uiState.slotScope = scopeBtn.getAttribute('data-slot-scope');
        refreshUI();
        return;
      }
      var metricBtn = e.target.closest('[data-slot-metric]');
      if (metricBtn) {
        uiState.slotMetric = metricBtn.getAttribute('data-slot-metric');
        refreshUI();
        return;
      }
      var detailCell = e.target.closest('[data-action="slot-detail"]');
      if (detailCell) {
        UI.openSlotDetailModal({
          memberName: detailCell.getAttribute('data-member-name'),
          slotLabel: detailCell.getAttribute('data-slot-label'),
          count: detailCell.getAttribute('data-count'),
          hours: detailCell.getAttribute('data-hours'),
          dates: detailCell.getAttribute('data-dates')
        });
      }
    });
    fairnessPanelEl.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var detailCell = e.target.closest('[data-action="slot-detail"]');
      if (!detailCell) return;
      e.preventDefault();
      UI.openSlotDetailModal({
        memberName: detailCell.getAttribute('data-member-name'),
        slotLabel: detailCell.getAttribute('data-slot-label'),
        count: detailCell.getAttribute('data-count'),
        hours: detailCell.getAttribute('data-hours'),
        dates: detailCell.getAttribute('data-dates')
      });
    });

    // Tab 3 Expandable form toggles
    var btnToggleMember = document.getElementById('btn-toggle-add-member');
    var formAddMember = document.getElementById('form-add-member');
    if (btnToggleMember && formAddMember) {
      btnToggleMember.addEventListener('click', function () {
        formAddMember.classList.toggle('hidden');
        setToggleButtonState(btnToggleMember, formAddMember, '+ Thêm quân nhân', 'Đóng form thêm');
      });
    }

    var btnToggleAbsence = document.getElementById('btn-toggle-add-absence');
    var formAddAbsence = document.getElementById('form-add-absence');
    if (btnToggleAbsence && formAddAbsence) {
      btnToggleAbsence.addEventListener('click', function () {
        formAddAbsence.classList.toggle('hidden');
        setToggleButtonState(btnToggleAbsence, formAddAbsence, '+ Thêm lịch nghỉ', 'Đóng form thêm');
      });
    }

    // Tab 3 Add member (with inline validation)
    if (formAddMember) {
      formAddMember.noValidate = true;
      formAddMember.addEventListener('input', function () { UI.clearFormErrors(formAddMember); });
      formAddMember.addEventListener('submit', function (e) {
        e.preventDefault();
        UI.clearFormErrors(formAddMember);
        var nameInput = document.getElementById('new-member-name');
        var endInput = document.getElementById('new-member-end');
        var name = nameInput.value.trim();
        var group = document.getElementById('new-member-group').value;
        var start = document.getElementById('new-member-start').value;
        var end = endInput.value;
        var note = document.getElementById('new-member-note').value.trim();

        if (!name) {
          UI.setFieldError('new-member-name', 'err-new-member-name', 'Vui lòng nhập họ và tên quân nhân.');
          nameInput.focus();
          return;
        }
        if (start && end && start > end) {
          UI.setFieldError('new-member-end', 'err-new-member-end', 'Ngày kết thúc gác phải sau hoặc bằng ngày bắt đầu.');
          endInput.focus();
          return;
        }

        commitMutation(function (st) {
          st.personnel.push({
            id: State.generateId('p'),
            name: name,
            group: group,
            dutyStartDate: start,
            dutyEndDate: end,
            note: note
          });
        }, 'Đã thêm quân nhân "' + name + '" vào danh sách.');

        e.target.reset();
        e.target.classList.add('hidden');
        setToggleButtonState(btnToggleMember, formAddMember, '+ Thêm quân nhân', 'Đóng form thêm');
      });
    }

    function resetToDefaultRoster() {
      if (!confirm('Khôi phục danh sách mặc định 13 quân nhân? (Các ca đã xếp cho mã quân nhân khác sẽ bị trống).')) {
        return;
      }
      commitMutation(function (st) {
        st.personnel = State.cloneDeep(Constants.DEFAULT_PERSONNEL);
        st = State.sanitizeState(st);
        appState = st;
      }, 'Đã khôi phục danh sách 13 quân nhân mặc định.', 'info');
    }

    document.getElementById('btn-reset-default-roster').addEventListener('click', resetToDefaultRoster);

    document.getElementById('personnel-table-container').addEventListener('click', function (e) {
      if (e.target.closest('[data-action="empty-add-member"]')) {
        if (formAddMember && formAddMember.classList.contains('hidden')) {
          formAddMember.classList.remove('hidden');
          setToggleButtonState(btnToggleMember, formAddMember, '+ Thêm quân nhân', 'Đóng form thêm');
        }
        var nameEl = document.getElementById('new-member-name');
        if (nameEl) nameEl.focus();
        return;
      }
      if (e.target.closest('[data-action="empty-reset-roster"]')) {
        resetToDefaultRoster();
        return;
      }
      var editBtn = e.target.closest('[data-action="edit-member"]');
      if (editBtn) {
        UI.openEditMemberModal(getCtx(), editBtn.getAttribute('data-member-id'));
        return;
      }
      var delBtn = e.target.closest('[data-action="delete-member"]');
      if (delBtn) {
        var id = delBtn.getAttribute('data-member-id');
        var member = null;
        for (var i = 0; i < appState.personnel.length; i++) {
          if (appState.personnel[i].id === id) { member = appState.personnel[i]; break; }
        }
        if (!member) return;
        if (!confirm('Xóa "' + member.name + '" khỏi danh sách?\nMẹo: Nếu muốn giữ lịch sử các tháng trước, hãy bấm "Sửa" và đặt "Ngày kết thúc gác" thay vì xóa hẳn.')) {
          return;
        }
        commitMutation(function (st) {
          st.personnel = st.personnel.filter(function (p) { return p.id !== id; });
          st.absences = st.absences.filter(function (a) { return a.memberId !== id; });
          var schKeys = Object.keys(st.schedules || {});
          for (var s = 0; s < schKeys.length; s++) {
            var entries = st.schedules[schKeys[s]].entries || {};
            var eKeys = Object.keys(entries);
            for (var ek = 0; ek < eKeys.length; ek++) {
              if (entries[eKeys[ek]].memberId === id) {
                entries[eKeys[ek]].memberId = null;
              }
            }
          }
        }, 'Đã xóa "' + member.name + '" khỏi danh sách.', 'info');
      }
    });

    // Add absence (with inline validation)
    if (formAddAbsence) {
      formAddAbsence.noValidate = true;
      formAddAbsence.addEventListener('input', function () { UI.clearFormErrors(formAddAbsence); });
      formAddAbsence.addEventListener('submit', function (e) {
        e.preventDefault();
        UI.clearFormErrors(formAddAbsence);
        var memberId = document.getElementById('abs-member-id').value;
        var type = document.getElementById('abs-type').value;
        var startDate = document.getElementById('abs-start-date').value;
        var endDateEl = document.getElementById('abs-end-date');
        var endDate = endDateEl.value;
        var note = document.getElementById('abs-note').value.trim();

        if (!memberId || !startDate || !endDate) {
          UI.setFieldError('abs-end-date', 'err-abs-end-date', 'Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.');
          endDateEl.focus();
          return;
        }
        if (startDate > endDate) {
          UI.setFieldError('abs-end-date', 'err-abs-end-date', 'Ngày kết thúc nghỉ phải sau hoặc bằng ngày bắt đầu.');
          endDateEl.focus();
          return;
        }

        var curEntries = State.getMonthSchedule(appState, appState.currentYear, appState.currentMonth).entries || {};
        var conflicts = 0;
        var eKeys = Object.keys(curEntries);
        for (var i = 0; i < eKeys.length; i++) {
          var ent = curEntries[eKeys[i]];
          if (ent && ent.memberId === memberId) {
            var ds = State.formatDateISO(appState.currentYear, appState.currentMonth, ent.day);
            if (startDate <= ds && ds <= endDate) conflicts++;
          }
        }

        commitMutation(function (st) {
          st.absences.push({
            id: State.generateId('ab'),
            memberId: memberId,
            type: type === 'duty' ? 'duty' : 'leave',
            startDate: startDate,
            endDate: endDate,
            note: note
          });
          st.absences.sort(function (a, b) {
            return a.startDate < b.startDate ? -1 : (a.startDate > b.startDate ? 1 : 0);
          });
        });

        if (conflicts > 0) {
          UI.showToast('Đã lưu lịch nghỉ. Lưu ý: có ' + conflicts + ' ca đã phân trong tháng bị trùng — hãy tạo lại hoặc cân đối lại lịch.', 'warn');
        } else {
          UI.showToast('Đã thêm lịch Nghỉ phép / Công tác.', 'success');
        }
        document.getElementById('abs-note').value = '';
        e.target.classList.add('hidden');
        setToggleButtonState(btnToggleAbsence, formAddAbsence, '+ Thêm lịch nghỉ', 'Đóng form thêm');
      });
    }

    document.getElementById('filter-abs-member').addEventListener('change', function (e) {
      uiState.absFilterMemberId = e.target.value;
      refreshUI();
    });

    document.getElementById('absence-list-container').addEventListener('click', function (e) {
      if (e.target.closest('[data-action="empty-add-absence"]')) {
        if (formAddAbsence && formAddAbsence.classList.contains('hidden')) {
          formAddAbsence.classList.remove('hidden');
          setToggleButtonState(btnToggleAbsence, formAddAbsence, '+ Thêm lịch nghỉ', 'Đóng form thêm');
        }
        var startEl = document.getElementById('abs-start-date');
        if (startEl) startEl.focus();
        return;
      }
      var delBtn = e.target.closest('[data-action="delete-absence"]');
      if (!delBtn) return;
      var id = delBtn.getAttribute('data-absence-id');
      commitMutation(function (st) {
        st.absences = st.absences.filter(function (a) { return a.id !== id; });
      }, 'Đã xóa bản ghi nghỉ phép / công tác.', 'info');
    });

    // Shift settings & editable slot times
    document.getElementById('btn-preset-11').addEventListener('click', function () {
      commitMutation(function (st) {
        st.settings.activeSlotIds = Constants.SHIFT_PRESETS.all11.slice();
      }, 'Đã chuyển sang cấu hình 11 ca/ngày (24/24).');
    });
    document.getElementById('btn-preset-6').addEventListener('click', function () {
      commitMutation(function (st) {
        st.settings.activeSlotIds = Constants.SHIFT_PRESETS.sixShifts.slice();
      }, 'Đã chuyển sang chế độ 6 ca/ngày.');
    });
    document.getElementById('btn-reset-default-slots').addEventListener('click', function () {
      commitMutation(function (st) {
        st.settings.customSlots = State.normalizeCustomSlots(Constants.TIME_SLOTS);
      }, 'Đã khôi phục khung giờ mặc định cho 11 ca.', 'info');
    });

    document.getElementById('slot-checkboxes-container').addEventListener('change', function (e) {
      var cb = e.target.closest('[data-action="toggle-slot"]');
      if (cb) {
        var slotId = parseInt(cb.value, 10);
        var current = appState.settings.activeSlotIds.slice();
        if (cb.checked) {
          if (current.indexOf(slotId) === -1) current.push(slotId);
        } else {
          if (current.length <= 1) {
            cb.checked = true;
            UI.showToast('Phải có ít nhất 1 ca hoạt động trong ngày.', 'warn');
            return;
          }
          current = current.filter(function (id) { return id !== slotId; });
        }
        current.sort(function (a, b) { return a - b; });
        commitMutation(function (st) {
          st.settings.activeSlotIds = current;
        });
        return;
      }

      var editor = e.target.closest('[data-action="edit-slot-field"]');
      if (editor) {
        var editSlotId = parseInt(editor.getAttribute('data-slot-id'), 10);
        var field = editor.getAttribute('data-field');
        var patch = {};
        patch[field] = editor.type === 'checkbox' ? editor.checked : editor.value;

        var res = State.updateCustomSlot(appState.settings, editSlotId, patch);
        if (!res.ok) {
          UI.showToast(res.error, 'danger');
          refreshUI();
          return;
        }
        commitMutation(function (st) {
          st.settings.customSlots = res.customSlots;
        }, 'Đã cập nhật cấu hình Ca ' + editSlotId + '.');
      }
    });

    document.getElementById('select-min-rest-hours').addEventListener('change', function (e) {
      var val = parseInt(e.target.value, 10);
      commitMutation(function (st) {
        st.settings.minRestHours = isNaN(val) ? 4 : val;
      }, 'Đã cập nhật thời gian nghỉ tối thiểu: ' + val + ' giờ.');
    });

    // Tab 4 Backup, Print & PWA Actions (delegated so re-renders preserve listeners)
    document.getElementById('panel-about').addEventListener('click', function (e) {
      var actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        var act = actionBtn.getAttribute('data-action');
        if (act === 'about-export-csv') {
          Export.exportCSV({
            state: appState,
            year: appState.currentYear,
            month: appState.currentMonth,
            stats: currentStats
          });
          UI.showToast('Đã xuất báo cáo CSV tổng hợp (UTF-8 chuẩn Excel).', 'success');
          return;
        }
        if (act === 'about-export-json') {
          Export.exportJSON(appState);
          UI.showToast('Đã xuất file sao lưu JSON.', 'success');
          return;
        }
        if (act === 'about-import-json') {
          document.getElementById('input-import-file').click();
          return;
        }
        if (act === 'about-print') {
          window.print();
          return;
        }
      }

      if (e.target.id === 'btn-pwa-check-update' && PWA) {
        PWA.checkForUpdates(function (info) {
          if (!info.supported) {
            UI.showToast('Service Worker chỉ hoạt động khi chạy qua HTTPS hoặc GitHub Pages.', 'info');
          } else if (info.hasUpdate) {
            UI.showToast('Đang chuẩn bị bản cập nhật mới...', 'success');
          } else {
            UI.showToast('Bạn đang dùng phiên bản mới nhất (v' + Constants.APP_VERSION + ').', 'success');
          }
        });
      } else if (e.target.id === 'btn-pwa-install-help' && PWA) {
        var mode = PWA.triggerInstallOrGuide();
        if (mode === 'standalone') {
          UI.showToast('Ứng dụng đã được cài đặt và đang chạy ở chế độ độc lập.', 'success');
        } else {
          UI.showToast('Đã hiển thị hướng dẫn / hộp thoại lưu ứng dụng ở đầu trang.', 'info');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    });

    // Modal interactions
    document.getElementById('btn-close-modal').addEventListener('click', UI.closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', function (e) {
      if (e.target.id === 'modal-backdrop') UI.closeModal();
    });

    document.getElementById('modal-body').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-action');

      if (action === 'modal-close') {
        UI.closeModal();
        return;
      }

      if (action === 'modal-toggle-lock') {
        var d1 = parseInt(btn.getAttribute('data-day'), 10);
        var s1 = parseInt(btn.getAttribute('data-slot-id'), 10);
        commitMutation(function (st) {
          var sch = State.getMonthSchedule(st, st.currentYear, st.currentMonth);
          var key = State.entryKey(d1, s1);
          if (sch.entries[key]) {
            sch.entries[key].locked = !sch.entries[key].locked;
            State.setMonthSchedule(st, st.currentYear, st.currentMonth, sch);
          }
        });
        UI.openCellModal(getCtx(), d1, s1, false);
        return;
      }

      if (action === 'modal-clear-cell') {
        var d2 = parseInt(btn.getAttribute('data-day'), 10);
        var s2 = parseInt(btn.getAttribute('data-slot-id'), 10);
        commitMutation(function (st) {
          var sch = State.getMonthSchedule(st, st.currentYear, st.currentMonth);
          var key = State.entryKey(d2, s2);
          sch.entries[key] = {
            day: d2,
            slotId: s2,
            memberId: null,
            locked: false,
            forced: false,
            relaxedRest: false,
            note: 'Rút ca đột xuất'
          };
          State.setMonthSchedule(st, st.currentYear, st.currentMonth, sch);
        }, 'Đã rút quân nhân khỏi ca. Hãy chọn ứng viên thay thế từ bảng gợi ý.', 'warn');
        UI.openCellModal(getCtx(), d2, s2, true);
        return;
      }

      if (action === 'modal-assign-member') {
        var d3 = parseInt(btn.getAttribute('data-day'), 10);
        var s3 = parseInt(btn.getAttribute('data-slot-id'), 10);
        var mId = btn.getAttribute('data-member-id');
        var forced = btn.getAttribute('data-forced') === '1';

        if (!forced) {
          var chk = Advisory.validateManualAssignment({
            state: appState,
            year: appState.currentYear,
            month: appState.currentMonth,
            day: d3,
            slotId: s3,
            memberId: mId
          });
          if (!chk.valid) {
            UI.showToast('Không thể phân công: ' + chk.hardViolations.map(function (v) { return v.label; }).join(', '), 'danger');
            return;
          }
        }

        commitMutation(function (st) {
          var sch = State.getMonthSchedule(st, st.currentYear, st.currentMonth);
          var key = State.entryKey(d3, s3);
          sch.entries[key] = {
            day: d3,
            slotId: s3,
            memberId: mId,
            locked: true,
            forced: forced,
            relaxedRest: false,
            note: forced ? 'Ghi đè quản trị' : ''
          };
          State.setMonthSchedule(st, st.currentYear, st.currentMonth, sch);
        }, forced ? 'Đã phân công theo chế độ Ghi đè quản trị.' : 'Đã phân công ứng viên và khóa ca trực.', forced ? 'warn' : 'success');
        UI.closeModal();
        return;
      }

      if (action === 'modal-start-swap') {
        var d4 = parseInt(btn.getAttribute('data-day'), 10);
        var s4 = parseInt(btn.getAttribute('data-slot-id'), 10);
        uiState.swapMode = true;
        uiState.swapSourceCell = { day: d4, slotId: s4 };
        UI.closeModal();
        refreshUI();
        UI.showToast('Hãy bấm chọn ca thứ hai trên bảng lịch để đổi.', 'info');
        return;
      }

      if (action === 'modal-confirm-swap') {
        var dayA = parseInt(btn.getAttribute('data-day-a'), 10);
        var slotA = parseInt(btn.getAttribute('data-slot-a'), 10);
        var dayB = parseInt(btn.getAttribute('data-day-b'), 10);
        var slotB = parseInt(btn.getAttribute('data-slot-b'), 10);
        var isForcedSwap = btn.getAttribute('data-forced') === '1';

        commitMutation(function (st) {
          var sch = State.getMonthSchedule(st, st.currentYear, st.currentMonth);
          var kA = State.entryKey(dayA, slotA);
          var kB = State.entryKey(dayB, slotB);
          var eA = sch.entries[kA];
          var eB = sch.entries[kB];
          if (eA && eB) {
            var tmpId = eA.memberId;
            eA.memberId = eB.memberId;
            eB.memberId = tmpId;
            eA.locked = true;
            eB.locked = true;
            eA.forced = isForcedSwap || eA.forced;
            eB.forced = isForcedSwap || eB.forced;
            State.setMonthSchedule(st, st.currentYear, st.currentMonth, sch);
          }
        }, isForcedSwap ? 'Đã đổi ca (có ghi đè quản trị).' : 'Đã đổi ca thành công!', isForcedSwap ? 'warn' : 'success');

        uiState.swapMode = false;
        uiState.swapSourceCell = null;
        UI.closeModal();
        refreshUI();
        return;
      }

      if (action === 'modal-rebalance-after') {
        var sug = parseInt(btn.getAttribute('data-from-day'), 10);
        UI.openRebalanceModal(getCtx(), sug);
        return;
      }

      if (action === 'modal-run-rebalance') {
        var fromDay = parseInt(document.getElementById('rebalance-from-day').value, 10);
        var keepLocked = document.getElementById('rebalance-keep-locked').checked;
        UI.closeModal();
        runGenerate(fromDay, keepLocked);
      }
    });

    document.getElementById('modal-body').addEventListener('input', function (e) {
      var form = e.target.closest('#form-edit-member');
      if (form) UI.clearFormErrors(form);
    });

    document.getElementById('modal-body').addEventListener('submit', function (e) {
      if (e.target.id !== 'form-edit-member') return;
      e.preventDefault();
      UI.clearFormErrors(e.target);
      var memberId = e.target.getAttribute('data-member-id');
      var nameInput = document.getElementById('edit-member-name');
      var endInput = document.getElementById('edit-member-end');
      var name = nameInput.value.trim();
      var group = document.getElementById('edit-member-group').value;
      var start = document.getElementById('edit-member-start').value;
      var end = endInput.value;
      var note = document.getElementById('edit-member-note').value.trim();

      if (!name) {
        UI.setFieldError('edit-member-name', 'err-edit-member-name', 'Vui lòng nhập họ và tên quân nhân.');
        nameInput.focus();
        return;
      }
      if (start && end && start > end) {
        UI.setFieldError('edit-member-end', 'err-edit-member-end', 'Ngày kết thúc gác phải sau hoặc bằng ngày bắt đầu.');
        endInput.focus();
        return;
      }

      commitMutation(function (st) {
        for (var i = 0; i < st.personnel.length; i++) {
          if (st.personnel[i].id === memberId) {
            st.personnel[i].name = name;
            st.personnel[i].group = group;
            st.personnel[i].dutyStartDate = start;
            st.personnel[i].dutyEndDate = end;
            st.personnel[i].note = note;
            break;
          }
        }
      }, 'Đã cập nhật thông tin cho "' + name + '".');
      UI.closeModal();
    });

    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      var inInput = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Tab') {
        UI.handleModalKeydown(e);
        return;
      }

      if (e.key === 'Escape') {
        var backdrop = document.getElementById('modal-backdrop');
        if (backdrop && !backdrop.classList.contains('hidden')) {
          UI.closeModal();
        } else if (uiState.swapMode) {
          uiState.swapMode = false;
          uiState.swapSourceCell = null;
          refreshUI();
        }
        return;
      }

      if (inInput) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    });
  }

  function init() {
    var hasLocal = false;
    try {
      hasLocal = Boolean(localStorage.getItem(Constants.STORAGE_KEY));
    } catch (e) {
      hasLocal = false;
    }

    bindEvents();
    refreshUI();

    if (PWA) {
      PWA.init();
    }

    if (!hasLocal) {
      State.loadStateFromIDB(function (idbState) {
        if (idbState) {
          appState = idbState;
          State.saveState(appState);
          refreshUI();
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof self !== 'undefined' ? self : this);
