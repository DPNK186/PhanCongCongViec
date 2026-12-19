/**
 * app.js
 * Điểm khởi chạy ứng dụng, gắn sự kiện và điều phối trạng thái giữa State, Scheduler, Advisory, Export, PWA và UI.
 */
(function (root) {
  'use strict';

  var GuardApp = root.GuardApp;
  var Constants = GuardApp.Constants;
  var State = GuardApp.State;
  var Personnel = GuardApp.Personnel;
  var Scheduler = GuardApp.Scheduler;
  var Advisory = GuardApp.Advisory;
  var Tasks = GuardApp.Tasks;
  var Export = GuardApp.Export;
  var Sync = GuardApp.Sync;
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
    unlockMode: false,
    slotScope: 'month',
    slotMetric: 'both',
    summaryGroupBy: 'rank',
    summaryMemberId: '',
    tasksDate: Tasks ? Tasks.getTodayISO() : '',
    tasksScope: 'week',
    tasksFilterTaskKey: '',
    tasksFilterRank: 'all',
    absFilterMemberId: '',
    batchEditMode: false,
    batchDrafts: {},
    showDeletedPersonnel: false,
    pendingAddMember: null,
    pendingCsvImport: null,
    showSyncPassphrase: false,
    pendingSyncConflict: null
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
    if (Sync) Sync.markLocalChanged();
    refreshUI();
    if (toastMessage) {
      UI.showToast(toastMessage, toastType || 'success');
    }
  }

  function getSyncPassphraseFromUI() {
    var input = document.getElementById('sync-passphrase-input');
    var rememberEl = document.getElementById('sync-remember-pass');
    var pass = input ? input.value : (Sync ? Sync.getSavedPassphrase() : '');
    var remember = rememberEl ? Boolean(rememberEl.checked) : (Sync ? Sync.isRememberPassphrase() : false);
    if (Sync) {
      Sync.setPassphrase(pass, remember);
    }
    return pass;
  }

  function applyPulledState(cleanState) {
    history.push(appState);
    appState = cleanState;
    State.saveState(appState);
    refreshUI();
    if (uiState.activeTab === 'schedule') {
      scheduleScrollToToday(false);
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

    var isScheduleTab = tabId === 'schedule';
    var genBtn = document.getElementById('btn-generate');
    var rebBtn = document.getElementById('btn-rebalance');
    if (genBtn) genBtn.classList.toggle('hidden', !isScheduleTab);
    if (rebBtn) rebBtn.classList.toggle('hidden', !isScheduleTab);
    var topControls = document.querySelector('.topbar-controls');
    if (topControls) topControls.classList.toggle('compact-topbar-controls', !isScheduleTab);

    var kpiEl = document.getElementById('kpi-strip');
    if (kpiEl) {
      kpiEl.classList.toggle('hidden', tabId === 'tasks' || tabId === 'personnel' || tabId === 'about');
    }
    if (UI && typeof UI.renderTabIfDirty === 'function') {
      var updatedStats = UI.renderTabIfDirty(getCtx(), tabId);
      if (updatedStats) currentStats = updatedStats;
    }
    if (tabId === 'about' && Sync && Sync.isEnvironmentSupported() && navigator.onLine) {
      var host = typeof location !== 'undefined' ? location.hostname : '';
      if (host !== 'localhost' && host !== '127.0.0.1') {
        Sync.warmupWorker(false);
      }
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
    uiState.unlockMode = false;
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
    if (uiState.unlockMode) {
      var unlockYear = appState.currentYear;
      var unlockMonth = appState.currentMonth;
      var curEntries = State.getMonthSchedule(appState, unlockYear, unlockMonth).entries || {};
      var curEnt = curEntries[State.entryKey(day, slotId)];
      if (curEnt && curEnt.locked) {
        commitMutation(function (st) {
          var sch = State.getMonthSchedule(st, unlockYear, unlockMonth);
          var key = State.entryKey(day, slotId);
          if (sch.entries[key]) {
            sch.entries[key].locked = false;
            sch.entries[key].draft = false;
            State.setMonthSchedule(st, unlockYear, unlockMonth, sch);
          }
        }, 'Đã mở khóa Ca ' + slotId + ' ngày ' + State.pad2(day) + '/' + State.pad2(unlockMonth) + '.', 'info');
      } else {
        UI.showToast('Ca này hiện chưa bị khóa.', 'info');
      }
      return;
    }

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

  function scrollScheduleToToday(smooth) {
    var container = document.getElementById('schedule-matrix-container');
    if (!container || container.offsetParent === null) return;
    var reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var useSmooth = Boolean(smooth && !reduce);
    var isTransposed = appState.settings && appState.settings.scheduleOrientation === 'rows_slots';
    var cRect = container.getBoundingClientRect();

    if (isTransposed) {
      var colEl = document.getElementById('schedule-col-today');
      if (!colEl) return;
      var stickyHead = container.querySelector('thead th.sticky-col');
      var stickyRight = stickyHead ? stickyHead.getBoundingClientRect().right : cRect.left;
      var colRect = colEl.getBoundingClientRect();
      var targetLeft = Math.max(0, Math.round(container.scrollLeft + (colRect.left - stickyRight) - 2));
      if (useSmooth && typeof container.scrollTo === 'function') {
        container.scrollTo({ left: targetLeft, behavior: 'smooth' });
      } else {
        container.scrollLeft = targetLeft;
      }
    } else {
      var rowEl = document.getElementById('schedule-row-today');
      if (!rowEl) return;
      var theadEl = container.querySelector('thead');
      var headBottom = theadEl ? theadEl.getBoundingClientRect().bottom : cRect.top;
      var rowRect = rowEl.getBoundingClientRect();
      var targetTop = Math.max(0, Math.round(container.scrollTop + (rowRect.top - headBottom) - 2));
      if (useSmooth && typeof container.scrollTo === 'function') {
        container.scrollTo({ top: targetTop, behavior: 'smooth' });
      } else {
        container.scrollTop = targetTop;
      }
    }
  }

  function scheduleScrollToToday(smooth) {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        scrollScheduleToToday(smooth);
      });
    } else {
      scrollScheduleToToday(smooth);
    }
  }

  function jumpToToday() {
    var now = new Date();
    var targetYear = now.getFullYear();
    var targetMonth = now.getMonth() + 1;
    if (appState.currentYear !== targetYear || appState.currentMonth !== targetMonth) {
      appState.currentYear = targetYear;
      appState.currentMonth = targetMonth;
      uiState.swapSourceCell = null;
      uiState.unlockMode = false;
      State.saveState(appState);
      refreshUI();
    }
    switchTab('schedule');
    scheduleScrollToToday(true);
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
    var exportSchedBtn = document.getElementById('btn-export-schedule-csv');
    if (exportSchedBtn) {
      exportSchedBtn.addEventListener('click', function () {
        Export.exportScheduleCSV({
          state: appState,
          year: appState.currentYear,
          month: appState.currentMonth,
          stats: currentStats
        });
        UI.showToast('Đã xuất CSV Ma trận lịch gác.', 'success');
      });
    }

    function getSummaryStatsForExport() {
      if (appState.settings && appState.settings.summaryUntilToday) {
        var nowExp = new Date();
        var todayExpISO = State.formatDateISO(nowExp.getFullYear(), nowExp.getMonth() + 1, nowExp.getDate());
        return Scheduler.computeFairnessStats({
          state: appState,
          year: appState.currentYear,
          month: appState.currentMonth,
          untilDateISO: todayExpISO
        });
      }
      return currentStats;
    }

    document.getElementById('btn-export-slots-csv').addEventListener('click', function () {
      Export.exportSlotComparisonCSV({
        state: appState,
        year: appState.currentYear,
        month: appState.currentMonth,
        stats: getSummaryStatsForExport(),
        scope: uiState.slotScope
      });
      UI.showToast('Đã xuất CSV Bảng tổng hợp theo khung giờ.', 'success');
    });

    document.getElementById('btn-export-fairness-csv').addEventListener('click', function () {
      Export.exportFairnessCSV({
        state: appState,
        year: appState.currentYear,
        month: appState.currentMonth,
        stats: getSummaryStatsForExport()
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
        var onlySamples = Boolean(Personnel && Personnel.isDefaultSampleRoster(appState.personnel));
        var touchesSampleIds = parsed.parsedRows.some(function (r) {
          return r.rawId && /^p(0[1-9]|1[0-3])$/i.test(r.rawId);
        });
        var shouldAutoPurge = onlySamples && !touchesSampleIds;
        uiState.pendingCsvImport = {
          parsed: parsed,
          autoPurgeDefault: shouldAutoPurge
        };
        UI.openPersonnelImportPreviewModal(parsed, {
          isSampleRoster: shouldAutoPurge,
          sampleCount: appState.personnel.length
        });
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    document.getElementById('btn-export-absences-csv').addEventListener('click', function () {
      Export.exportAbsencesCSV(appState);
      UI.showToast('Đã xuất CSV danh sách Nghỉ phép & Công tác.', 'success');
    });

    // Tab 3: Công việc (Tasks) Panel Events
    var tasksPanelEl = document.getElementById('tasks-panel-content');
    if (tasksPanelEl) {
      tasksPanelEl.addEventListener('click', function (e) {
        var trigger = e.target.closest('.tasks-date-trigger');
        if (trigger && e.target.id !== 'tasks-date-picker') {
          var picker = document.getElementById('tasks-date-picker');
          if (picker && typeof picker.showPicker === 'function') {
            try { picker.showPicker(); } catch (err) { /* ignore */ }
          }
        }
        var btn = e.target.closest('[data-action]');
        if (!btn) return;
        var action = btn.getAttribute('data-action');

        if (action === 'tasks-open-assign') {
          UI.openAssignTaskModal(getCtx(), { dateStr: uiState.tasksDate });
          return;
        }
        if (action === 'tasks-open-catalog') {
          UI.openTaskCatalogModal(getCtx());
          return;
        }
        if (action === 'tasks-export-csv') {
          Export.exportTasksCSV({
            state: appState,
            scope: uiState.tasksScope,
            anchorDateStr: uiState.tasksDate,
            year: appState.currentYear,
            month: appState.currentMonth,
            taskFilterKey: uiState.tasksFilterTaskKey,
            rankFilter: uiState.tasksFilterRank
          });
          UI.showToast('Đã xuất CSV tổng hợp công việc.', 'success');
          return;
        }
        if (action === 'tasks-shift-day') {
          var delta = parseInt(btn.getAttribute('data-delta'), 10) || 0;
          var nextDate = State.shiftDateISO(uiState.tasksDate || (Tasks ? Tasks.getTodayISO() : ''), delta);
          if (nextDate) {
            uiState.tasksDate = nextDate;
            UI.renderTasksPanel(getCtx());
          }
          return;
        }
        if (action === 'tasks-jump-today') {
          uiState.tasksDate = Tasks ? Tasks.getTodayISO() : '';
          UI.renderTasksPanel(getCtx());
          return;
        }
        if (action === 'tasks-scope') {
          var sc = btn.getAttribute('data-scope');
          uiState.tasksScope = sc === 'month' ? 'month' : 'week';
          UI.renderTasksPanel(getCtx());
          return;
        }
        if (action === 'tasks-edit-assignment') {
          var editId = btn.getAttribute('data-id');
          if (editId) UI.openAssignTaskModal(getCtx(), { assignmentId: editId });
          return;
        }
        if (action === 'tasks-delete-assignment') {
          var delId = btn.getAttribute('data-id');
          if (!delId) return;
          commitMutation(function (st) {
            st.taskAssignments = (st.taskAssignments || []).filter(function (a) { return a.id !== delId; });
          }, 'Đã xóa lượt giao việc.');
          return;
        }
        if (action === 'tasks-member-detail') {
          var memId = btn.getAttribute('data-member-id');
          if (memId) UI.openMemberTasksModal(getCtx(), memId);
          return;
        }
      });

      tasksPanelEl.addEventListener('change', function (e) {
        if (!e.target) return;
        if (e.target.id === 'tasks-date-picker') {
          if (e.target.value && State.parseDateISO(e.target.value)) {
            uiState.tasksDate = e.target.value;
            UI.renderTasksPanel(getCtx());
          }
          return;
        }
        if (e.target.id === 'tasks-filter-task') {
          uiState.tasksFilterTaskKey = e.target.value || '';
          UI.renderTasksPanel(getCtx());
          return;
        }
        if (e.target.id === 'tasks-filter-rank') {
          uiState.tasksFilterRank = e.target.value || 'all';
          UI.renderTasksPanel(getCtx());
        }
      });
    }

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
    var dailyViewBtn = document.getElementById('btn-daily-view');
    if (dailyViewBtn) {
      dailyViewBtn.addEventListener('click', function () {
        UI.openDailyScheduleModal(getCtx());
      });
    }
    var orientationBtn = document.getElementById('btn-toggle-orientation');
    if (orientationBtn) {
      orientationBtn.addEventListener('click', function () {
        var nextOri = (appState.settings && appState.settings.scheduleOrientation === 'rows_slots')
          ? 'rows_days'
          : 'rows_slots';
        appState.settings.scheduleOrientation = nextOri;
        State.saveState(appState);
        if (Sync) Sync.markLocalChanged();
        refreshUI();
        scheduleScrollToToday(false);
        UI.showToast(nextOri === 'rows_slots'
          ? 'Đã chuyển sang bảng Ca dọc · Ngày ngang (đã lưu giao diện).'
          : 'Đã chuyển sang bảng Ngày dọc · Ca ngang (đã lưu giao diện).', 'info');
      });
    }
    var kpiStripEl = document.getElementById('kpi-strip');
    if (kpiStripEl) {
      kpiStripEl.addEventListener('click', function (e) {
        if (e.target.closest('[data-action="open-warnings-modal"]')) {
          UI.openWarningsModal(getCtx(), currentStats);
        }
      });
    }
    var conflictBannerEl = document.getElementById('schedule-conflict-banner');
    if (conflictBannerEl) {
      conflictBannerEl.addEventListener('click', function (e) {
        if (e.target.closest('[data-action="open-warnings-modal"]')) {
          UI.openWarningsModal(getCtx(), currentStats);
        }
      });
    }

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
      if (uiState.swapMode) uiState.unlockMode = false;
      refreshUI();
    });
    document.getElementById('btn-cancel-swap').addEventListener('click', function () {
      uiState.swapMode = false;
      uiState.swapSourceCell = null;
      refreshUI();
    });
    var unlockModeBtn = document.getElementById('btn-unlock-mode');
    if (unlockModeBtn) {
      unlockModeBtn.addEventListener('click', function () {
        uiState.unlockMode = !uiState.unlockMode;
        if (uiState.unlockMode) {
          uiState.swapMode = false;
          uiState.swapSourceCell = null;
        }
        refreshUI();
      });
    }
    var cancelUnlockBtn = document.getElementById('btn-cancel-unlock');
    if (cancelUnlockBtn) {
      cancelUnlockBtn.addEventListener('click', function () {
        uiState.unlockMode = false;
        refreshUI();
      });
    }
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
      var approveBtn = e.target.closest('[data-action="draft-approve"]');
      if (approveBtn) {
        e.stopPropagation();
        var aDay = parseInt(approveBtn.getAttribute('data-day'), 10);
        var aSlotId = parseInt(approveBtn.getAttribute('data-slot-id'), 10);
        if (aDay && aSlotId) {
          var aYear = appState.currentYear;
          var aMonth = appState.currentMonth;
          commitMutation(function (st) {
            var sch = State.getMonthSchedule(st, aYear, aMonth);
            var key = State.entryKey(aDay, aSlotId);
            if (sch.entries[key] && sch.entries[key].memberId) {
              sch.entries[key].locked = true;
              sch.entries[key].draft = false;
              State.setMonthSchedule(st, aYear, aMonth, sch);
            }
          }, 'Đã duyệt và khóa ca trực.', 'success');
        }
        return;
      }

      var rejectBtn = e.target.closest('[data-action="draft-reject"]');
      if (rejectBtn) {
        e.stopPropagation();
        var rDay = parseInt(rejectBtn.getAttribute('data-day'), 10);
        var rSlotId = parseInt(rejectBtn.getAttribute('data-slot-id'), 10);
        if (rDay && rSlotId) {
          var rYear = appState.currentYear;
          var rMonth = appState.currentMonth;
          commitMutation(function (st) {
            var sch = State.getMonthSchedule(st, rYear, rMonth);
            var key = State.entryKey(rDay, rSlotId);
            if (sch.entries[key]) {
              sch.entries[key].memberId = null;
              sch.entries[key].locked = false;
              sch.entries[key].draft = false;
              sch.entries[key].forced = false;
              sch.entries[key].relaxedRest = false;
              State.setMonthSchedule(st, rYear, rMonth, sch);
            }
          }, 'Đã từ chối bản nháp và để trống ca.', 'info');
        }
        return;
      }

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

    // Tab 2 Scope, Metric, GroupBy & Individual Member Summary
    var summaryGroupByEl = document.getElementById('select-summary-group-by');
    if (summaryGroupByEl) {
      summaryGroupByEl.addEventListener('change', function (e) {
        uiState.summaryGroupBy = e.target.value || 'rank';
        refreshUI();
      });
    }
    var summaryMemberEl = document.getElementById('select-summary-member');
    if (summaryMemberEl) {
      summaryMemberEl.addEventListener('change', function (e) {
        uiState.summaryMemberId = e.target.value || '';
        refreshUI();
      });
    }
    var fairnessPanelEl = document.getElementById('panel-fairness');
    fairnessPanelEl.addEventListener('click', function (e) {
      if (e.target.closest('#btn-toggle-summary-until-today')) {
        appState.settings = appState.settings || State.cloneDeep(Constants.DEFAULT_SETTINGS);
        var nextVal = !Boolean(appState.settings.summaryUntilToday);
        appState.settings.summaryUntilToday = nextVal;
        State.saveState(appState);
        if (Sync) Sync.markLocalChanged();
        refreshUI();
        UI.showToast(nextVal
          ? 'Đang tổng hợp đến hết ngày Hôm nay (đã lưu cấu hình).'
          : 'Đang tổng hợp đầy đủ cả tháng (đã lưu cấu hình).', 'info');
        return;
      }
      if (e.target.closest('[data-action="clear-summary-member"]')) {
        uiState.summaryMemberId = '';
        refreshUI();
        return;
      }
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
          dates: detailCell.getAttribute('data-dates'),
          isoDates: detailCell.getAttribute('data-iso-dates')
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
        dates: detailCell.getAttribute('data-dates'),
        isoDates: detailCell.getAttribute('data-iso-dates')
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

    // Slot picker helpers shared between Add Member form & Edit Member modal
    function getSlotPickerCheckedIds(container, prefix) {
      if (!container) return [];
      var cbs = container.querySelectorAll('input[data-slot-picker="' + prefix + '"]');
      var ids = [];
      for (var i = 0; i < cbs.length; i++) {
        if (cbs[i].checked && !cbs[i].disabled) {
          ids.push(parseInt(cbs[i].value, 10));
        }
      }
      return ids;
    }

    function updateSlotPickerCountLabel(container, prefix, countElId) {
      var countEl = document.getElementById(countElId);
      if (!countEl || !container) return;
      var allLen = Scheduler.getAllSlots(appState).length;
      var ids = getSlotPickerCheckedIds(container, prefix);
      countEl.textContent = ids.length + '/' + allLen + ' ca';
    }

    function applySlotPickerPreset(container, prefix, preset, rankVal, countElId) {
      if (!container) return;
      var targetIds = null;
      if (rankVal === 'officer') {
        targetIds = Constants.OFFICER_SLOT_IDS ? Constants.OFFICER_SLOT_IDS.slice() : [7, 8, 9, 10, 11];
      } else if (preset === 'night_only') {
        targetIds = [7, 8, 9, 10, 11];
      } else if (preset === 'no_morning') {
        targetIds = [5, 6, 7, 8, 9, 10, 11];
      } else if (preset === 'no_afternoon') {
        targetIds = [1, 2, 7, 8, 9, 10, 11];
      } else {
        targetIds = Constants.SHIFT_PRESETS.all11.slice();
      }
      var set = {};
      for (var i = 0; i < targetIds.length; i++) set[targetIds[i]] = true;
      var cbs = container.querySelectorAll('input[data-slot-picker="' + prefix + '"]');
      for (var j = 0; j < cbs.length; j++) {
        if (!cbs[j].disabled) {
          cbs[j].checked = Boolean(set[parseInt(cbs[j].value, 10)]);
        }
      }
      updateSlotPickerCountLabel(container, prefix, countElId);
    }

    // Tab 3 Add member (with inline validation + duplicate name confirmation)
    function finalizeAddNewMember(payload) {
      commitMutation(function (st) {
        var minSeq = (st.settings && st.settings.lastPersonnelSeq) || 0;
        var newId = Personnel ? Personnel.nextPersonnelId(st.personnel, minSeq) : State.generateId('p');
        var rank = payload.rank || 'soldier';
        st.personnel.push({
          id: newId,
          name: payload.name,
          group: payload.group,
          rank: rank,
          allowedSlotIds: State.sanitizeAllowedSlotIds(payload.allowedSlotIds, rank),
          status: 'active',
          dutyStartDate: payload.dutyStartDate,
          dutyEndDate: payload.dutyEndDate,
          note: payload.note,
          meta: {}
        });
        if (Personnel && st.settings) {
          st.settings.lastPersonnelSeq = Personnel.extractMaxSeq(st.personnel, minSeq);
        }
      }, 'Đã thêm quân nhân "' + payload.name + '" vào danh sách.');

      if (formAddMember) {
        formAddMember.reset();
        var bodyEl = document.getElementById('new-member-slots-body');
        if (bodyEl) {
          bodyEl.setAttribute('data-rendered-rank', 'soldier');
          bodyEl.innerHTML = UI.buildMemberSlotCheckboxesHtml('new-member', 'soldier', null, appState);
          updateSlotPickerCountLabel(bodyEl, 'new-member', 'new-member-slots-count');
        }
        formAddMember.classList.add('hidden');
        setToggleButtonState(btnToggleMember, formAddMember, '+ Thêm quân nhân', 'Đóng form thêm');
      }
    }

    if (formAddMember) {
      formAddMember.noValidate = true;
      formAddMember.addEventListener('input', function () { UI.clearFormErrors(formAddMember); });
      formAddMember.addEventListener('change', function (e) {
        if (e.target && e.target.id === 'new-member-rank') {
          var bodyEl = document.getElementById('new-member-slots-body');
          if (bodyEl) {
            var nextRank = e.target.value;
            bodyEl.setAttribute('data-rendered-rank', nextRank);
            bodyEl.innerHTML = UI.buildMemberSlotCheckboxesHtml('new-member', nextRank, null, appState);
            updateSlotPickerCountLabel(bodyEl, 'new-member', 'new-member-slots-count');
          }
          return;
        }
        if (e.target && e.target.getAttribute('data-slot-picker') === 'new-member') {
          updateSlotPickerCountLabel(document.getElementById('new-member-slots-body'), 'new-member', 'new-member-slots-count');
        }
      });
      formAddMember.addEventListener('click', function (e) {
        var presetBtn = e.target.closest('[data-action="member-slots-preset"][data-prefix="new-member"]');
        if (presetBtn) {
          var rankEl = document.getElementById('new-member-rank');
          applySlotPickerPreset(
            document.getElementById('new-member-slots-body'),
            'new-member',
            presetBtn.getAttribute('data-preset'),
            rankEl ? rankEl.value : 'soldier',
            'new-member-slots-count'
          );
        }
      });
      formAddMember.addEventListener('submit', function (e) {
        e.preventDefault();
        UI.clearFormErrors(formAddMember);
        var nameInput = document.getElementById('new-member-name');
        var endInput = document.getElementById('new-member-end');
        var rankEl = document.getElementById('new-member-rank');
        var name = nameInput.value.trim();
        var rank = rankEl ? rankEl.value : 'soldier';
        var group = document.getElementById('new-member-group').value;
        var start = document.getElementById('new-member-start').value;
        var end = endInput.value;
        var note = document.getElementById('new-member-note').value.trim();

        var checkedSlots = getSlotPickerCheckedIds(document.getElementById('new-member-slots-body'), 'new-member');
        if (checkedSlots.length === 0) {
          UI.showToast('Vui lòng chọn ít nhất 1 ca đảm nhiệm cho quân nhân.', 'warn');
          return;
        }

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

        var payload = {
          name: name,
          rank: rank,
          group: group,
          allowedSlotIds: State.sanitizeAllowedSlotIds(checkedSlots, rank),
          dutyStartDate: start,
          dutyEndDate: end,
          note: note
        };

        var duplicates = Personnel ? Personnel.findDuplicateNames(appState.personnel, name) : [];
        if (duplicates.length > 0) {
          uiState.pendingAddMember = payload;
          UI.openDuplicateNameModal(payload, duplicates);
          return;
        }

        finalizeAddNewMember(payload);
      });
    }

    // Batch Edit toggle & bar actions
    var btnToggleBatch = document.getElementById('btn-toggle-batch-edit');
    if (btnToggleBatch) {
      btnToggleBatch.addEventListener('click', function () {
        if (uiState.batchEditMode) {
          if (Object.keys(uiState.batchDrafts).length > 0 && !confirm('Thoát chế độ sửa nhanh và hủy các thay đổi chưa lưu?')) {
            return;
          }
          uiState.batchEditMode = false;
          uiState.batchDrafts = {};
        } else {
          uiState.batchEditMode = true;
          uiState.batchDrafts = {};
        }
        refreshUI();
      });
    }

    var btnToggleShowDeleted = document.getElementById('btn-toggle-show-deleted');
    if (btnToggleShowDeleted) {
      btnToggleShowDeleted.addEventListener('click', function () {
        uiState.showDeletedPersonnel = !uiState.showDeletedPersonnel;
        refreshUI();
      });
    }

    var batchBarEl = document.getElementById('batch-edit-bar');
    if (batchBarEl) {
      batchBarEl.addEventListener('click', function (e) {
        if (e.target.closest('[data-action="batch-cancel"]')) {
          uiState.batchEditMode = false;
          uiState.batchDrafts = {};
          refreshUI();
          return;
        }
        if (e.target.closest('[data-action="batch-save"]')) {
          if (!Personnel) return;
          var res = Personnel.applyBatchChanges(appState.personnel, uiState.batchDrafts);
          if (!res.ok) {
            UI.showToast(res.error, 'danger');
            return;
          }
          if (res.updatedCount === 0) {
            uiState.batchEditMode = false;
            uiState.batchDrafts = {};
            refreshUI();
            return;
          }
          commitMutation(function (st) {
            st.personnel = res.personnel;
          }, 'Đã lưu cập nhật hàng loạt cho ' + res.updatedCount + ' quân nhân.');
          uiState.batchEditMode = false;
          uiState.batchDrafts = {};
          refreshUI();
        }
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

    var personnelContainerEl = document.getElementById('personnel-table-container');

    function getMemberById(id) {
      for (var i = 0; i < appState.personnel.length; i++) {
        if (appState.personnel[i].id === id) return appState.personnel[i];
      }
      return null;
    }

    function recordBatchDraft(memberId, field, value) {
      var member = getMemberById(memberId);
      if (!member) return;
      var origVal = field === 'status'
        ? (Personnel ? Personnel.getMemberStatus(member) : (member.status || 'active'))
        : (field === 'rank'
          ? (Personnel && typeof Personnel.getMemberRank === 'function' ? Personnel.getMemberRank(member) : (member.rank || 'soldier'))
          : (member[field] || ''));
      if (!uiState.batchDrafts[memberId]) uiState.batchDrafts[memberId] = {};
      if (String(value) === String(origVal)) {
        delete uiState.batchDrafts[memberId][field];
        if (Object.keys(uiState.batchDrafts[memberId]).length === 0) {
          delete uiState.batchDrafts[memberId];
        }
      } else {
        uiState.batchDrafts[memberId][field] = value;
      }
    }

    function activateBatchCellEditor(cell) {
      if (!cell || cell.classList.contains('is-editing')) return;
      var memberId = cell.getAttribute('data-member-id');
      var field = cell.getAttribute('data-field');
      var member = getMemberById(memberId);
      if (!member) return;

      var draft = uiState.batchDrafts[memberId] || {};
      var currentVal = draft[field] !== undefined
        ? draft[field]
        : (field === 'status'
          ? (Personnel ? Personnel.getMemberStatus(member) : (member.status || 'active'))
          : (field === 'rank'
            ? (Personnel && typeof Personnel.getMemberRank === 'function' ? Personnel.getMemberRank(member) : (member.rank || 'soldier'))
            : (member[field] || '')));

      cell.classList.add('is-editing');
      var editor = null;

      if (field === 'rank') {
        editor = document.createElement('select');
        editor.className = 'control-select batch-inline-select';
        editor.innerHTML = ''
          + '<option value="soldier">Chiến sĩ (CS)</option>'
          + '<option value="nco">QNCN</option>'
          + '<option value="officer">Sĩ quan (SQ)</option>';
        editor.value = currentVal;
      } else if (field === 'group') {
        editor = document.createElement('select');
        editor.className = 'control-select batch-inline-select';
        editor.innerHTML = ''
          + '<option value="family_even">GĐ Chẵn</option>'
          + '<option value="family_odd">GĐ Lẻ</option>'
          + '<option value="standard">Tiêu chuẩn</option>';
        editor.value = currentVal;
      } else if (field === 'status') {
        editor = document.createElement('select');
        editor.className = 'control-select batch-inline-select';
        editor.innerHTML = ''
          + '<option value="active">Đang gác</option>'
          + '<option value="inactive">Ngừng gác (Inactive)</option>';
        editor.value = currentVal;
      } else {
        editor = document.createElement('input');
        editor.type = (field === 'dutyStartDate' || field === 'dutyEndDate') ? 'date' : 'text';
        editor.className = 'batch-inline-input';
        editor.value = currentVal;
      }

      cell.innerHTML = '';
      cell.appendChild(editor);
      editor.focus();
      if (editor.select) editor.select();

      var finished = false;
      function commitCell(saveVal) {
        if (finished) return;
        finished = true;
        if (saveVal) {
          recordBatchDraft(memberId, field, editor.value);
        }
        var prevScrollLeft = personnelContainerEl.scrollLeft;
        var prevScrollTop = personnelContainerEl.scrollTop;
        refreshUI();
        personnelContainerEl.scrollLeft = prevScrollLeft;
        personnelContainerEl.scrollTop = prevScrollTop;
      }

      editor.addEventListener('blur', function () { commitCell(true); });
      if (editor.tagName === 'SELECT') {
        editor.addEventListener('change', function () { commitCell(true); });
      }
      editor.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commitCell(true);
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          commitCell(false);
        }
      });
    }

    // Mobile-safe Tap vs Swipe detection via Pointer Events
    var batchPointer = null;
    var TAP_SLOP_PX = 8;

    personnelContainerEl.addEventListener('pointerdown', function (e) {
      if (!uiState.batchEditMode) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target.closest('input, select, button')) return;
      var cell = e.target.closest('[data-batch-cell="1"]');
      if (!cell || cell.classList.contains('is-editing')) return;
      batchPointer = {
        pointerId: e.pointerId,
        cell: cell,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: personnelContainerEl.scrollLeft,
        scrollTop: personnelContainerEl.scrollTop,
        swiped: false
      };
    });

    personnelContainerEl.addEventListener('pointermove', function (e) {
      if (!batchPointer || e.pointerId !== batchPointer.pointerId) return;
      var dx = e.clientX - batchPointer.startX;
      var dy = e.clientY - batchPointer.startY;
      var dScrollX = Math.abs(personnelContainerEl.scrollLeft - batchPointer.scrollLeft);
      var dScrollY = Math.abs(personnelContainerEl.scrollTop - batchPointer.scrollTop);
      if (Math.hypot(dx, dy) > TAP_SLOP_PX || dScrollX > 2 || dScrollY > 2) {
        batchPointer.swiped = true;
      }
    });

    personnelContainerEl.addEventListener('pointercancel', function () {
      batchPointer = null;
    });

    personnelContainerEl.addEventListener('pointerup', function (e) {
      if (!batchPointer || e.pointerId !== batchPointer.pointerId) return;
      var info = batchPointer;
      batchPointer = null;
      var dx = e.clientX - info.startX;
      var dy = e.clientY - info.startY;
      var dScrollX = Math.abs(personnelContainerEl.scrollLeft - info.scrollLeft);
      var dScrollY = Math.abs(personnelContainerEl.scrollTop - info.scrollTop);
      if (!info.swiped && Math.hypot(dx, dy) <= TAP_SLOP_PX && dScrollX <= 2 && dScrollY <= 2) {
        activateBatchCellEditor(info.cell);
      }
    });

    personnelContainerEl.addEventListener('keydown', function (e) {
      if (!uiState.batchEditMode) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('input, select, button')) return;
      var cell = e.target.closest('[data-batch-cell="1"]');
      if (!cell) return;
      e.preventDefault();
      activateBatchCellEditor(cell);
    });

    personnelContainerEl.addEventListener('click', function (e) {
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
      var toggleStatusBtn = e.target.closest('[data-action="toggle-member-status"]');
      if (toggleStatusBtn && Personnel) {
        var stId = toggleStatusBtn.getAttribute('data-member-id');
        var stMem = getMemberById(stId);
        if (!stMem) return;
        var nextSt = Personnel.getMemberStatus(stMem) === 'inactive' ? 'active' : 'inactive';
        commitMutation(function (st) {
          Personnel.setMemberStatus(st.personnel, stId, nextSt);
        }, nextSt === 'inactive'
          ? 'Đã chuyển "' + stMem.name + '" sang nhóm Ngừng gác (Inactive).'
          : 'Đã kích hoạt lại "' + stMem.name + '" vào danh sách đang gác.', 'info');
        return;
      }
      var restoreBtn = e.target.closest('[data-action="restore-member"]');
      if (restoreBtn && Personnel) {
        var rId = restoreBtn.getAttribute('data-member-id');
        var rMem = getMemberById(rId);
        if (!rMem) return;
        commitMutation(function (st) {
          Personnel.restoreMember(st.personnel, rId);
        }, 'Đã khôi phục "' + rMem.name + '" (' + rId + ') vào danh sách đang gác.');
        return;
      }
      var hardDelBtn = e.target.closest('[data-action="hard-delete-member"]');
      if (hardDelBtn && Personnel) {
        var hdId = hardDelBtn.getAttribute('data-member-id');
        var hdMem = getMemberById(hdId);
        if (!hdMem) return;
        var hist = Personnel.countMemberShiftHistory(appState, hdId);
        var confirmMsg = hist.totalShifts > 0
          ? 'CẢNH BÁO: "' + hdMem.name + '" (' + hdId + ') đang có ' + hist.totalShifts + ' ca trực trong lịch sử (' + hist.months.join(', ') + ').\nXóa vĩnh viễn sẽ để trống tên ở các ca cũ này (mã ID vẫn được giữ không cấp trùng). Tiếp tục xóa vĩnh viễn?'
          : 'Xóa vĩnh viễn "' + hdMem.name + '" (' + hdId + ') khỏi máy? (Chưa có lịch sử ca gác nào).';
        if (!confirm(confirmMsg)) return;
        commitMutation(function (st) {
          Personnel.hardDeleteMember(st, hdId);
        }, 'Đã xóa vĩnh viễn "' + hdMem.name + '" (' + hdId + ').', 'warn');
        return;
      }
      var hardDelAllBtn = e.target.closest('[data-action="hard-delete-all-deleted"]');
      if (hardDelAllBtn && Personnel) {
        var deletedIds = [];
        var totalHistShifts = 0;
        for (var di = 0; di < appState.personnel.length; di++) {
          var dm = appState.personnel[di];
          if (Personnel.getMemberStatus(dm) === 'deleted') {
            deletedIds.push(dm.id);
            totalHistShifts += Personnel.countMemberShiftHistory(appState, dm.id).totalShifts;
          }
        }
        if (deletedIds.length === 0) return;
        var allMsg = totalHistShifts > 0
          ? 'CẢNH BÁO: Có ' + deletedIds.length + ' hồ sơ trong mục Đã xóa (gồm ' + totalHistShifts + ' ca lịch sử).\nXóa vĩnh viễn tất cả sẽ để trống tên ở các ca cũ. Bạn có chắc muốn tiếp tục?'
          : 'Xóa vĩnh viễn toàn bộ ' + deletedIds.length + ' hồ sơ trong mục Đã xóa?';
        if (!confirm(allMsg)) return;
        commitMutation(function (st) {
          Personnel.purgeMembersByIds(st, deletedIds);
        }, 'Đã xóa vĩnh viễn ' + deletedIds.length + ' hồ sơ khỏi mục Đã xóa.', 'warn');
        return;
      }
      var editSlotsBtn = e.target.closest('[data-action="edit-member-slots"]');
      if (editSlotsBtn) {
        UI.openEditMemberModal(getCtx(), editSlotsBtn.getAttribute('data-member-id'), { openSlots: true });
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
        var member = getMemberById(id);
        if (!member) return;
        if (!confirm('Chuyển "' + member.name + '" (' + member.id + ') vào mục Đã xóa?\nLịch sử các tháng đã gác và mã ID vẫn được giữ nguyên để có thể khôi phục hoặc đối chiếu trong CSV.')) {
          return;
        }
        commitMutation(function (st) {
          if (Personnel) {
            Personnel.softDeleteMember(st.personnel, id);
          } else {
            st.personnel = st.personnel.filter(function (p) { return p.id !== id; });
          }
        }, 'Đã chuyển "' + member.name + '" vào mục Đã xóa (giữ nguyên ID và lịch sử).', 'info');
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

        if (!memberId) {
          UI.setFieldError('abs-end-date', 'err-abs-end-date', 'Vui lòng chọn quân nhân.');
          return;
        }
        if (!startDate && !endDate) {
          UI.setFieldError('abs-end-date', 'err-abs-end-date', 'Vui lòng nhập ít nhất Từ ngày hoặc Đến ngày.');
          document.getElementById('abs-start-date').focus();
          return;
        }
        if (startDate && endDate && startDate > endDate) {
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
            if ((!startDate || startDate <= ds) && (!endDate || ds <= endDate)) conflicts++;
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
            var ka = a.startDate || a.endDate || '';
            var kb = b.startDate || b.endDate || '';
            return ka < kb ? -1 : (ka > kb ? 1 : 0);
          });
        });

        if (conflicts > 0) {
          UI.showToast('Đã lưu lịch nghỉ. Có ' + conflicts + ' ca đã phân trong tháng bị trùng. Hãy tạo lại hoặc cân đối lịch.', 'warn');
        } else {
          UI.showToast('Đã thêm lịch Nghỉ phép / Công tác.', 'success');
        }
        document.getElementById('abs-start-date').value = '';
        document.getElementById('abs-end-date').value = '';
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
      var editAbsBtn = e.target.closest('[data-action="edit-absence"]');
      if (editAbsBtn) {
        UI.openEditAbsenceModal(getCtx(), editAbsBtn.getAttribute('data-absence-id'));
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
    var applyShiftPreset = function (mode) {
      if (mode === 'all11') {
        commitMutation(function (st) {
          st.settings.activeSlotIds = Constants.SHIFT_PRESETS.all11.slice();
        }, 'Đã chuyển sang chế độ gác cả ngày (11 ca · 24/24).');
      } else if (mode === 'day6') {
        commitMutation(function (st) {
          st.settings.activeSlotIds = Constants.SHIFT_PRESETS.day6.slice();
        }, 'Đã chuyển sang chế độ chỉ gác ngày (6 ca: Ca 1–Ca 6).');
      } else if (mode === 'night5') {
        commitMutation(function (st) {
          st.settings.activeSlotIds = Constants.SHIFT_PRESETS.night5.slice();
        }, 'Đã chuyển sang chế độ chỉ gác đêm (5 ca: Ca 7–Ca 11).');
      }
    };

    var btnPreset11 = document.getElementById('btn-preset-11');
    if (btnPreset11) {
      btnPreset11.addEventListener('click', function () { applyShiftPreset('all11'); });
    }
    var btnPresetDay6 = document.getElementById('btn-preset-day6');
    if (btnPresetDay6) {
      btnPresetDay6.addEventListener('click', function () { applyShiftPreset('day6'); });
    }
    var btnPresetNight5 = document.getElementById('btn-preset-night5');
    if (btnPresetNight5) {
      btnPresetNight5.addEventListener('click', function () { applyShiftPreset('night5'); });
    }
    var selShiftMode = document.getElementById('select-shift-mode');
    if (selShiftMode) {
      selShiftMode.addEventListener('change', function (e) {
        applyShiftPreset(e.target.value);
      });
    }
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

    var rgContainer = document.getElementById('rank-group-slots-container');
    if (rgContainer) {
      rgContainer.addEventListener('change', function (e) {
        var cb = e.target;
        if (!cb || cb.type !== 'checkbox') return;
        var act = cb.getAttribute('data-action');
        var slotId = parseInt(cb.getAttribute('data-slot-id'), 10);
        if (!slotId) return;

        if (act === 'toggle-rank-slot') {
          var rankKey = cb.getAttribute('data-rank-key');
          var curList = Scheduler.getRankAllowedSlotIds(rankKey, appState);
          var nextList = cb.checked
            ? (curList.indexOf(slotId) === -1 ? curList.concat([slotId]) : curList)
            : curList.filter(function (id) { return id !== slotId; });
          if (nextList.length === 0) {
            UI.showToast('Mỗi đối tượng phải đảm nhiệm ít nhất 1 ca trực.', 'warn');
            refreshUI();
            return;
          }
          nextList.sort(function (a, b) { return a - b; });
          commitMutation(function (st) {
            st.settings.rankAllowedSlots = st.settings.rankAllowedSlots || State.cloneDeep(Constants.DEFAULT_RANK_ALLOWED_SLOTS);
            st.settings.rankAllowedSlots[rankKey] = nextList;
          }, 'Đã cập nhật ca đảm nhiệm cho đối tượng.');
        } else if (act === 'toggle-family-slot') {
          var famField = cb.getAttribute('data-field');
          if (famField !== 'isFamilyRestWindow' && famField !== 'isFamilyWeekendRest' && famField !== 'isFamilyNextMorningRest') return;
          var famPatch = {};
          famPatch[famField] = !cb.checked;
          var famRes = State.updateCustomSlot(appState.settings, slotId, famPatch);
          if (!famRes.ok) {
            UI.showToast(famRes.error, 'danger');
            refreshUI();
            return;
          }
          commitMutation(function (st) {
            st.settings.customSlots = famRes.customSlots;
          }, 'Đã cập nhật quy tắc Khu GĐ cho Ca ' + slotId + '.');
        } else if (act === 'toggle-group-slot') {
          var groupKey = cb.getAttribute('data-group-key');
          var curG = Scheduler.getGroupAllowedSlotIds(groupKey, appState);
          var nextG = cb.checked
            ? (curG.indexOf(slotId) === -1 ? curG.concat([slotId]) : curG)
            : curG.filter(function (id) { return id !== slotId; });
          if (nextG.length === 0) {
            UI.showToast('Mỗi nhóm phải đảm nhiệm ít nhất 1 ca trực.', 'warn');
            refreshUI();
            return;
          }
          nextG.sort(function (a, b) { return a - b; });
          commitMutation(function (st) {
            st.settings.groupAllowedSlots = st.settings.groupAllowedSlots || State.cloneDeep(Constants.DEFAULT_GROUP_ALLOWED_SLOTS);
            st.settings.groupAllowedSlots[groupKey] = nextG;
          }, 'Đã cập nhật ca đảm nhiệm cho nhóm.');
        }
      });
    }

    var btnResetRG = document.getElementById('btn-reset-rank-group-slots');
    if (btnResetRG) {
      btnResetRG.addEventListener('click', function () {
        commitMutation(function (st) {
          st.settings.rankAllowedSlots = State.cloneDeep(Constants.DEFAULT_RANK_ALLOWED_SLOTS);
          st.settings.groupAllowedSlots = State.cloneDeep(Constants.DEFAULT_GROUP_ALLOWED_SLOTS);
          var curSlots = State.normalizeCustomSlots(st.settings.customSlots);
          for (var ri = 0; ri < curSlots.length; ri++) {
            var defSl = Constants.TIME_SLOTS[ri];
            if (defSl) {
              curSlots[ri].isFamilyRestWindow = defSl.isFamilyRestWindow;
              curSlots[ri].isFamilyWeekendRest = defSl.isFamilyWeekendRest;
              curSlots[ri].isFamilyNextMorningRest = defSl.isFamilyNextMorningRest;
            }
          }
          st.settings.customSlots = curSlots;
        }, 'Đã khôi phục mặc định ca đảm nhiệm theo Đối tượng & Nhóm Khu GĐ.', 'info');
      });
    }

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
          if (UI && typeof UI.renderTabIfDirty === 'function') {
            UI.renderTabIfDirty(getCtx(), 'schedule');
          }
          window.print();
          return;
        }
        if (act === 'sync-toggle-pass') {
          getSyncPassphraseFromUI();
          uiState.showSyncPassphrase = !uiState.showSyncPassphrase;
          refreshUI();
          var passEl = document.getElementById('sync-passphrase-input');
          if (passEl) passEl.focus();
          return;
        }
        if (act === 'sync-login' && Sync) {
          getSyncPassphraseFromUI();
          Sync.login().then(function (res) {
            if (res && res.ok) {
              UI.showToast('Đã kết nối Google Drive thành công.', 'success');
              Sync.warmupWorker(true);
            } else {
              UI.showToast((res && res.error) || 'Không thể kết nối Google Drive.', 'error');
            }
            refreshUI();
          });
          return;
        }
        if (act === 'sync-logout' && Sync) {
          if (!window.confirm('Ngắt kết nối tài khoản Google Drive khỏi thiết bị này? (Dữ liệu trên máy và trên Drive vẫn được giữ nguyên).')) {
            return;
          }
          Sync.logout();
          UI.showToast('Đã ngắt kết nối Google Drive.', 'info');
          refreshUI();
          return;
        }
        if (act === 'sync-smart' && Sync) {
          var passSmart = getSyncPassphraseFromUI();
          Sync.smartSync(appState, passSmart).then(function (res) {
            if (res.action === 'pushed') {
              UI.showToast('Đã mã hóa và đẩy bản sao lưu mới nhất lên Google Drive.', 'success');
            } else if (res.action === 'pulled') {
              applyPulledState(res.state);
              UI.showToast('Đã tải và giải mã dữ liệu mới nhất từ Google Drive.', 'success');
            } else if (res.action === 'up_to_date') {
              UI.showToast('Dữ liệu trên máy và Google Drive đã đồng bộ.', 'info');
            } else if (res.action === 'conflict') {
              uiState.pendingSyncConflict = res;
              UI.openSyncConflictModal(res);
            }
            refreshUI();
          }).catch(function (err) {
            UI.showToast(err && err.message ? err.message : 'Đồng bộ Google Drive thất bại.', 'error');
            refreshUI();
          });
          return;
        }
        if (act === 'sync-push' && Sync) {
          var passPush = getSyncPassphraseFromUI();
          Sync.pushEncryptedState(appState, passPush).then(function () {
            UI.showToast('Đã mã hóa (AES-256-GCM) và đẩy dữ liệu lên Google Drive.', 'success');
            refreshUI();
          }).catch(function (err) {
            UI.showToast(err && err.message ? err.message : 'Đẩy dữ liệu lên Drive thất bại.', 'error');
            refreshUI();
          });
          return;
        }
        if (act === 'sync-pull' && Sync) {
          var passPull = getSyncPassphraseFromUI();
          if (!window.confirm('Tải bản mã hóa từ Google Drive về máy này? (Bản hiện tại vẫn có thể hoàn tác bằng Ctrl+Z trong phiên này).')) {
            return;
          }
          Sync.pullEncryptedState(passPull).then(function (res) {
            applyPulledState(res.state);
            UI.showToast('Đã giải mã và khôi phục dữ liệu từ Google Drive.', 'success');
          }).catch(function (err) {
            UI.showToast(err && err.message ? err.message : 'Tải dữ liệu từ Drive thất bại.', 'error');
            refreshUI();
          });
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

    // Sync passphrase input & remember toggle (delegated inside panel-about)
    document.getElementById('panel-about').addEventListener('input', function (e) {
      if (e.target && e.target.id === 'sync-passphrase-input' && Sync) {
        var rememberEl = document.getElementById('sync-remember-pass');
        Sync.setPassphrase(e.target.value, rememberEl ? Boolean(rememberEl.checked) : Sync.isRememberPassphrase());
      }
    });

    document.getElementById('panel-about').addEventListener('change', function (e) {
      if (e.target && e.target.id === 'sync-remember-pass' && Sync) {
        var passEl = document.getElementById('sync-passphrase-input');
        Sync.setPassphrase(passEl ? passEl.value : Sync.getSavedPassphrase(), Boolean(e.target.checked));
        UI.showToast(e.target.checked
          ? 'Đã bật ghi nhớ mật khẩu mã hóa trên thiết bị này.'
          : 'Đã tắt ghi nhớ mật khẩu (chỉ giữ tạm trong phiên mở tab).', 'info');
      }
    });

    // Modal interactions
    document.getElementById('btn-close-modal').addEventListener('click', UI.closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', function (e) {
      if (e.target.id === 'modal-backdrop') UI.closeModal();
    });

    var modalBodyEl = document.getElementById('modal-body');
    var suppressNextDailyClick = false;

    function shiftDailyModalDate(baseIso, deltaDays) {
      var pDate = State.parseDateISO(baseIso);
      if (!pDate || !deltaDays) return;
      var shifted = new Date(pDate.year, pDate.month - 1, pDate.day + deltaDays);
      var nextIso = State.formatDateISO(shifted.getFullYear(), shifted.getMonth() + 1, shifted.getDate());
      UI.openDailyScheduleModal(getCtx(), nextIso, deltaDays > 0 ? 'right' : 'left');
    }

    var swipeState = {
      active: false,
      lockedHorizontal: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      pointerId: null
    };

    function resetSwipeStageVisual(stageEl, animate) {
      if (!stageEl) return;
      stageEl.style.transition = animate ? 'transform 180ms ease, opacity 180ms ease' : '';
      stageEl.style.transform = '';
      stageEl.style.opacity = '';
    }

    function beginDailySwipe(clientX, clientY, pointerId) {
      var stage = modalBodyEl.querySelector('.daily-swipe-stage');
      if (!stage) return;
      swipeState.active = true;
      swipeState.lockedHorizontal = false;
      swipeState.startX = clientX;
      swipeState.startY = clientY;
      swipeState.lastX = clientX;
      swipeState.pointerId = pointerId;
    }

    function moveDailySwipe(clientX, clientY, eventObj) {
      if (!swipeState.active) return;
      var stage = modalBodyEl.querySelector('.daily-swipe-stage');
      if (!stage) {
        swipeState.active = false;
        return;
      }
      var dx = clientX - swipeState.startX;
      var dy = clientY - swipeState.startY;
      swipeState.lastX = clientX;

      if (!swipeState.lockedHorizontal) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          swipeState.lockedHorizontal = true;
        } else if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
          swipeState.active = false;
          resetSwipeStageVisual(stage, false);
          return;
        }
      }

      if (swipeState.lockedHorizontal) {
        if (eventObj && eventObj.cancelable) eventObj.preventDefault();
        stage.style.transition = 'none';
        stage.style.transform = 'translateX(' + (dx * 0.35) + 'px)';
        stage.style.opacity = String(Math.max(0.55, 1 - Math.abs(dx) / 260));
      }
    }

    function endDailySwipe() {
      if (!swipeState.active) return;
      var stage = modalBodyEl.querySelector('.daily-swipe-stage');
      var dx = swipeState.lastX - swipeState.startX;
      var wasLocked = swipeState.lockedHorizontal;
      swipeState.active = false;
      swipeState.lockedHorizontal = false;
      swipeState.pointerId = null;

      if (wasLocked && stage && Math.abs(dx) >= 48) {
        suppressNextDailyClick = true;
        setTimeout(function () { suppressNextDailyClick = false; }, 120);
        var curDateIso = stage.getAttribute('data-daily-date');
        shiftDailyModalDate(curDateIso, dx < 0 ? 1 : -1);
        return;
      }
      if (wasLocked) {
        suppressNextDailyClick = true;
        setTimeout(function () { suppressNextDailyClick = false; }, 60);
      }
      resetSwipeStageVisual(stage, true);
    }

    modalBodyEl.addEventListener('touchstart', function (e) {
      if (!e.touches || e.touches.length !== 1) return;
      if (e.target && e.target.closest('.daily-nav-bar')) return;
      var t = e.touches[0];
      beginDailySwipe(t.clientX, t.clientY, null);
    }, { passive: true });

    modalBodyEl.addEventListener('touchmove', function (e) {
      if (!swipeState.active || !e.touches || e.touches.length !== 1) return;
      var t = e.touches[0];
      moveDailySwipe(t.clientX, t.clientY, e);
    }, { passive: false });

    modalBodyEl.addEventListener('touchend', function () {
      endDailySwipe();
    }, { passive: true });

    modalBodyEl.addEventListener('touchcancel', function () {
      if (!swipeState.active) return;
      swipeState.active = false;
      swipeState.lockedHorizontal = false;
      resetSwipeStageVisual(modalBodyEl.querySelector('.daily-swipe-stage'), true);
    }, { passive: true });

    if (typeof window !== 'undefined' && 'PointerEvent' in window) {
      modalBodyEl.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (e.target && e.target.closest('.daily-nav-bar')) return;
        beginDailySwipe(e.clientX, e.clientY, e.pointerId);
      });
      modalBodyEl.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse' || !swipeState.active || swipeState.pointerId !== e.pointerId) return;
        moveDailySwipe(e.clientX, e.clientY, e);
      });
      modalBodyEl.addEventListener('pointerup', function (e) {
        if (e.pointerType !== 'mouse' || !swipeState.active || swipeState.pointerId !== e.pointerId) return;
        endDailySwipe();
      });
      modalBodyEl.addEventListener('pointercancel', function (e) {
        if (e.pointerType !== 'mouse' || !swipeState.active || swipeState.pointerId !== e.pointerId) return;
        swipeState.active = false;
        swipeState.lockedHorizontal = false;
        swipeState.pointerId = null;
        resetSwipeStageVisual(modalBodyEl.querySelector('.daily-swipe-stage'), true);
      });
    }

    modalBodyEl.addEventListener('click', function (e) {
      var dateTrigger = e.target.closest('.daily-date-trigger');
      if (dateTrigger) {
        var nativeDate = document.getElementById('daily-view-date-input');
        if (nativeDate && typeof nativeDate.showPicker === 'function') {
          try { nativeDate.showPicker(); } catch (err) { /* ignore if browser blocks programmatic picker */ }
        }
        return;
      }

      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-action');

      if (action === 'modal-close') {
        UI.closeModal();
        return;
      }

      if (action === 'assign-pick-task' || action === 'assign-use-similar') {
        var pickedName = btn.getAttribute('data-task-name') || '';
        var taskNameInput = document.getElementById('assign-task-name');
        if (taskNameInput) {
          taskNameInput.value = pickedName;
          refreshAssignTaskModalDynamic();
          taskNameInput.focus();
        } else {
          var catNameInput = document.getElementById('catalog-new-name');
          if (catNameInput) {
            catNameInput.value = pickedName;
            var catSim = document.getElementById('catalog-similar-box');
            if (catSim) catSim.innerHTML = UI.renderTaskSimilarBoxHtml(appState.taskCatalog, pickedName, null);
            catNameInput.focus();
          }
        }
        return;
      }

      if (action === 'catalog-rename-task') {
        var renId = btn.getAttribute('data-id');
        var curTask = (appState.taskCatalog || []).filter(function (t) { return t.id === renId; })[0];
        if (!curTask || !Tasks) return;
        var nextTitle = typeof window !== 'undefined' && typeof window.prompt === 'function'
          ? window.prompt('Nhập tên mới cho đầu mục "' + curTask.name + '":', curTask.name)
          : '';
        if (nextTitle === null) return;
        var cleanNext = String(nextTitle || '').trim();
        if (!cleanNext) {
          UI.showToast('Tên đầu mục không được để trống.', 'warn');
          return;
        }
        var renRes = null;
        var dupCheck = Tasks.findSimilarTasks(appState.taskCatalog, cleanNext, renId);
        if (dupCheck.exact) {
          UI.showToast('Đã tồn tại đầu mục "' + dupCheck.exact.name + '".', 'warn');
          return;
        }
        commitMutation(function (st) {
          renRes = Tasks.renameTask(st, renId, cleanNext, curTask.note);
        }, renRes && renRes.ok === false ? renRes.error : 'Đã đổi tên đầu mục công việc.');
        UI.openTaskCatalogModal(getCtx());
        return;
      }

      if (action === 'catalog-toggle-archive') {
        var arcId = btn.getAttribute('data-id');
        var targetArc = (appState.taskCatalog || []).filter(function (t) { return t.id === arcId; })[0];
        if (!targetArc || !Tasks) return;
        var nextArchived = !targetArc.archived;
        commitMutation(function (st) {
          Tasks.toggleArchiveTask(st, arcId, nextArchived);
        }, nextArchived ? 'Đã ẩn đầu mục khỏi danh sách chọn nhanh.' : 'Đã khôi phục đầu mục.', 'info');
        UI.openTaskCatalogModal(getCtx());
        return;
      }

      if (action === 'catalog-delete-task') {
        var delTaskId = btn.getAttribute('data-id');
        if (!delTaskId || !Tasks) return;
        commitMutation(function (st) {
          Tasks.deleteTaskFromCatalog(st, delTaskId);
        }, 'Đã xóa đầu mục (lịch sử giao việc cũ vẫn được giữ nguyên).', 'info');
        UI.openTaskCatalogModal(getCtx());
        return;
      }

      if (action === 'warning-open-cell') {
        var wDay = parseInt(btn.getAttribute('data-day'), 10);
        var wSlot = parseInt(btn.getAttribute('data-slot-id'), 10);
        if (wDay && wSlot) {
          UI.openCellModal(getCtx(), wDay, wSlot, true);
        }
        return;
      }

      if (action === 'daily-shift-day') {
        var baseIso = btn.getAttribute('data-date');
        var deltaDays = parseInt(btn.getAttribute('data-delta'), 10) || 0;
        shiftDailyModalDate(baseIso, deltaDays);
        return;
      }

      if (action === 'daily-jump-today') {
        var stageNow = document.querySelector('#modal-body .daily-swipe-stage');
        var curDailyIso = stageNow ? stageNow.getAttribute('data-daily-date') : '';
        var nowJ = new Date();
        var todayIsoJ = State.formatDateISO(nowJ.getFullYear(), nowJ.getMonth() + 1, nowJ.getDate());
        var jumpDir = curDailyIso && curDailyIso !== todayIsoJ
          ? (curDailyIso > todayIsoJ ? 'left' : 'right')
          : null;
        UI.openDailyScheduleModal(getCtx(), undefined, jumpDir);
        return;
      }

      if (action === 'daily-open-cell') {
        if (suppressNextDailyClick) {
          suppressNextDailyClick = false;
          return;
        }
        var dYear = parseInt(btn.getAttribute('data-year'), 10);
        var dMonth = parseInt(btn.getAttribute('data-month'), 10);
        var dDay = parseInt(btn.getAttribute('data-day'), 10);
        var dSlot = parseInt(btn.getAttribute('data-slot-id'), 10);
        if (dYear && dMonth && (appState.currentYear !== dYear || appState.currentMonth !== dMonth)) {
          appState.currentYear = dYear;
          appState.currentMonth = dMonth;
          State.saveState(appState);
          refreshUI();
        }
        if (dDay && dSlot) {
          UI.openCellModal(getCtx(), dDay, dSlot, false);
        }
        return;
      }

      if (action === 'modal-filter-rank') {
        var targetRank = btn.getAttribute('data-rank') || 'all';
        var filterGroup = btn.closest('.modal-rank-filter');
        if (filterGroup) {
          var filterBtns = filterGroup.querySelectorAll('[data-action="modal-filter-rank"]');
          for (var fb = 0; fb < filterBtns.length; fb++) {
            var isAct = filterBtns[fb].getAttribute('data-rank') === targetRank;
            filterBtns[fb].classList.toggle('btn-primary', isAct);
            filterBtns[fb].classList.toggle('btn-outline', !isAct);
          }
        }
        var modalBodyEl = document.getElementById('modal-body');
        if (modalBodyEl) {
          var rows = modalBodyEl.querySelectorAll('tr[data-candidate-rank]');
          for (var rr = 0; rr < rows.length; rr++) {
            var rRank = rows[rr].getAttribute('data-candidate-rank');
            var show = targetRank === 'all' || rRank === targetRank;
            rows[rr].classList.toggle('hidden', !show);
            var detId = rows[rr].getAttribute('data-detail-id');
            if (!show && detId) {
              var detEl = document.getElementById(detId);
              if (detEl) detEl.classList.add('hidden');
            }
          }
        }
        return;
      }

      if (action === 'toggle-candidate-reason') {
        var targetId = btn.getAttribute('data-target-id');
        var detailRow = targetId ? document.getElementById(targetId) : null;
        if (detailRow) {
          var isHidden = detailRow.classList.toggle('hidden');
          btn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
        }
        return;
      }

      if (action === 'member-slots-preset' && btn.getAttribute('data-prefix') === 'edit-member') {
        var editRankEl = document.getElementById('edit-member-rank');
        applySlotPickerPreset(
          document.getElementById('edit-member-slots-body'),
          'edit-member',
          btn.getAttribute('data-preset'),
          editRankEl ? editRankEl.value : 'soldier',
          'edit-member-slots-count'
        );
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
            if (sch.entries[key].locked) sch.entries[key].draft = false;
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
            draft: false,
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
        var softWarn = btn.getAttribute('data-soft-warn') || '';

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
            draft: false,
            forced: forced,
            relaxedRest: false,
            note: forced ? 'Ghi đè quản trị' : ''
          };
          State.setMonthSchedule(st, st.currentYear, st.currentMonth, sch);
        }, forced
          ? 'Đã phân công theo chế độ Ghi đè quản trị.'
          : (softWarn ? ('Đã phân công (Lưu ý: ' + softWarn + ').') : 'Đã phân công ứng viên và khóa ca trực.'),
        (forced || softWarn) ? 'warn' : 'success');
        UI.closeModal();
        return;
      }

      if (action === 'modal-start-swap') {
        var d4 = parseInt(btn.getAttribute('data-day'), 10);
        var s4 = parseInt(btn.getAttribute('data-slot-id'), 10);
        uiState.swapMode = true;
        uiState.unlockMode = false;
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
            eA.draft = false;
            eB.draft = false;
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
        return;
      }

      if (action === 'modal-dup-create-new') {
        var pendingNew = uiState.pendingAddMember;
        uiState.pendingAddMember = null;
        UI.closeModal();
        if (pendingNew) finalizeAddNewMember(pendingNew);
        return;
      }

      if (action === 'modal-dup-reuse-member') {
        var targetId = btn.getAttribute('data-member-id');
        var pendingReuse = uiState.pendingAddMember;
        uiState.pendingAddMember = null;
        UI.closeModal();
        if (targetId && Personnel) {
          commitMutation(function (st) {
            Personnel.restoreMember(st.personnel, targetId, pendingReuse || {});
          }, 'Đã khôi phục / cập nhật hồ sơ cũ (' + targetId + ') vào danh sách đang gác.');
          if (formAddMember) {
            formAddMember.reset();
            formAddMember.classList.add('hidden');
            setToggleButtonState(btnToggleMember, formAddMember, '+ Thêm quân nhân', 'Đóng form thêm');
          }
        }
        return;
      }

      if (action === 'modal-confirm-csv-import') {
        var pendingWrap = uiState.pendingCsvImport;
        uiState.pendingCsvImport = null;
        if (!pendingWrap || !pendingWrap.parsed) {
          UI.closeModal();
          return;
        }
        var parsedObj = pendingWrap.parsed;
        var purgeCheckbox = document.getElementById('import-purge-samples');
        var shouldPurgeSamples = purgeCheckbox ? Boolean(purgeCheckbox.checked) : false;

        var resolutions = {};
        var selects = document.querySelectorAll('#modal-body [data-dup-row-index]');
        for (var si = 0; si < selects.length; si++) {
          var rowIdx = selects[si].getAttribute('data-dup-row-index');
          var val = selects[si].value || 'create_new';
          if (val.indexOf('merge:') === 0) {
            resolutions[rowIdx] = { mode: 'merge', targetId: val.slice(6) };
          } else {
            resolutions[rowIdx] = { mode: 'create_new' };
          }
        }
        var minSeq = (appState.settings && appState.settings.lastPersonnelSeq) || 0;
        var applied = Export.applyPersonnelImportPlan(appState.personnel, parsedObj.parsedRows, resolutions, {
          replaceSampleRoster: shouldPurgeSamples,
          minSeq: minSeq
        });
        UI.closeModal();
        commitMutation(function (st) {
          if (shouldPurgeSamples && Personnel) {
            var oldSampleIds = st.personnel.map(function (p) { return p.id; });
            Personnel.purgeMembersByIds(st, oldSampleIds);
            if (st.settings) st.settings.lastPersonnelSeq = 0;
          }
          st.personnel = applied.personnel;
          if (Personnel && st.settings) {
            st.settings.lastPersonnelSeq = Personnel.extractMaxSeq(st.personnel, st.settings.lastPersonnelSeq || 0);
          }
        }, shouldPurgeSamples
          ? 'Đã xóa vĩnh viễn ' + applied.purgedSampleCount + ' quân nhân mẫu và nhập ' + applied.addedCount + ' quân nhân mới.'
          : 'Đã nhập CSV: cập nhật ' + applied.updatedCount
            + ', gộp trùng tên ' + applied.mergedCount
            + ', thêm mới ' + applied.addedCount + ' người.');
      } else if (action === 'modal-sync-use-local' && Sync) {
        var conflictLocal = uiState.pendingSyncConflict;
        uiState.pendingSyncConflict = null;
        UI.closeModal();
        var passL = getSyncPassphraseFromUI();
        var knownId = conflictLocal && conflictLocal.cloud ? conflictLocal.cloud.fileId : null;
        Sync.pushEncryptedState(appState, passL, knownId).then(function () {
          UI.showToast('Đã mã hóa và đẩy bản trên máy này lên Google Drive.', 'success');
          refreshUI();
        }).catch(function (err) {
          UI.showToast(err && err.message ? err.message : 'Đẩy dữ liệu lên Drive thất bại.', 'error');
          refreshUI();
        });
      } else if (action === 'modal-sync-use-cloud' && Sync) {
        var conflictCloud = uiState.pendingSyncConflict;
        uiState.pendingSyncConflict = null;
        UI.closeModal();
        var passC = getSyncPassphraseFromUI();
        var preloaded = conflictCloud && conflictCloud.cloud ? conflictCloud.cloud.raw : null;
        Sync.pullEncryptedState(passC, preloaded).then(function (res) {
          applyPulledState(res.state);
          UI.showToast('Đã giải mã và tải bản từ Google Drive về máy này.', 'success');
        }).catch(function (err) {
          UI.showToast(err && err.message ? err.message : 'Tải dữ liệu từ Drive thất bại.', 'error');
          refreshUI();
        });
      }
    });

    function getAssignModalSelectedIds() {
      var boxes = modalBodyEl.querySelectorAll('input[name="assign-member-ids"]:checked');
      var ids = [];
      for (var i = 0; i < boxes.length; i++) {
        ids.push(boxes[i].value);
      }
      return ids;
    }

    function refreshAssignTaskModalDynamic() {
      var assignForm = document.getElementById('form-assign-task');
      if (!assignForm || !Tasks) return;
      var dateEl = document.getElementById('assign-task-date');
      var scopeEl = document.getElementById('assign-task-time-scope');
      var nameEl = document.getElementById('assign-task-name');
      var simBox = document.getElementById('assign-task-similar-box');
      var candBox = document.getElementById('assign-task-candidates');
      var chipsWrap = document.getElementById('assign-task-catalog-chips');

      var dateStr = dateEl && State.parseDateISO(dateEl.value) ? dateEl.value : Tasks.getTodayISO();
      var todayISO = Tasks.getTodayISO();
      if (scopeEl) {
        var nowOpt = scopeEl.querySelector('option[value="now"]');
        if (dateStr === todayISO && !nowOpt) {
          var opt = document.createElement('option');
          opt.value = 'now';
          opt.textContent = Tasks.TASK_TIME_SCOPES.now.label;
          scopeEl.appendChild(opt);
        } else if (dateStr !== todayISO && nowOpt) {
          if (scopeEl.value === 'now') scopeEl.value = 'all_day';
          nowOpt.parentNode.removeChild(nowOpt);
        }
      }

      var taskName = nameEl ? nameEl.value : '';
      var scopeVal = scopeEl ? scopeEl.value : 'all_day';
      var editId = assignForm.getAttribute('data-edit-id') || '';

      if (simBox) {
        simBox.innerHTML = UI.renderTaskSimilarBoxHtml(appState.taskCatalog, taskName, null);
      }
      if (chipsWrap) {
        var normInput = Tasks.normalizeVietnameseText(taskName);
        var chipBtns = chipsWrap.querySelectorAll('.task-chip-btn');
        for (var cb = 0; cb < chipBtns.length; cb++) {
          var isAct = Tasks.normalizeVietnameseText(chipBtns[cb].getAttribute('data-task-name')) === normInput && normInput !== '';
          chipBtns[cb].classList.toggle('is-active', isAct);
        }
      }
      if (candBox) {
        var selectedIds = getAssignModalSelectedIds();
        var simMatch = Tasks.findSimilarTasks(appState.taskCatalog, taskName, null);
        var resolvedTaskId = simMatch.exact ? simMatch.exact.id : '';
        candBox.innerHTML = UI.renderTaskCandidatesHtml(appState, {
          dateStr: dateStr,
          taskId: resolvedTaskId,
          taskName: taskName,
          timeSlotScope: scopeVal,
          excludeAssignmentId: editId,
          selectedMemberIds: selectedIds
        });
      }
    }

    modalBodyEl.addEventListener('change', function (e) {
      if (e.target && (e.target.id === 'assign-task-date' || e.target.id === 'assign-task-time-scope')) {
        refreshAssignTaskModalDynamic();
        return;
      }
      if (e.target && e.target.id === 'daily-view-date-input') {
        if (e.target.value && State.parseDateISO(e.target.value)) {
          var prevStage = modalBodyEl.querySelector('.daily-swipe-stage');
          var prevIso = prevStage ? prevStage.getAttribute('data-daily-date') : '';
          var dir = prevIso && prevIso !== e.target.value ? (e.target.value > prevIso ? 'right' : 'left') : null;
          UI.openDailyScheduleModal(getCtx(), e.target.value, dir);
        }
        return;
      }
      if (e.target && (e.target.id === 'edit-member-rank' || e.target.id === 'edit-member-group')) {
        var editSlotsBody = document.getElementById('edit-member-slots-body');
        var editRankEl = document.getElementById('edit-member-rank');
        var editGroupEl = document.getElementById('edit-member-group');
        if (editSlotsBody) {
          var nextR = editRankEl ? editRankEl.value : 'soldier';
          var nextG = editGroupEl ? editGroupEl.value : 'standard';
          editSlotsBody.innerHTML = UI.buildMemberSlotCheckboxesHtml('edit-member', nextR, null, appState, nextG);
          updateSlotPickerCountLabel(editSlotsBody, 'edit-member', 'edit-member-slots-count');
        }
        return;
      }
      if (e.target && e.target.getAttribute('data-slot-picker') === 'edit-member') {
        updateSlotPickerCountLabel(document.getElementById('edit-member-slots-body'), 'edit-member', 'edit-member-slots-count');
      }
    });

    document.getElementById('modal-body').addEventListener('input', function (e) {
      var form = e.target.closest('#form-edit-member, #form-edit-absence, #form-assign-task, #form-add-catalog-task');
      if (form) UI.clearFormErrors(form);
      if (e.target && e.target.id === 'assign-task-name') {
        refreshAssignTaskModalDynamic();
        return;
      }
      if (e.target && e.target.id === 'catalog-new-name') {
        var catSimBox = document.getElementById('catalog-similar-box');
        if (catSimBox) {
          catSimBox.innerHTML = UI.renderTaskSimilarBoxHtml(appState.taskCatalog, e.target.value, null);
        }
      }
    });

    document.getElementById('modal-body').addEventListener('submit', function (e) {
      if (e.target.id === 'form-assign-task' && Tasks) {
        e.preventDefault();
        UI.clearFormErrors(e.target);
        var editAssignId = e.target.getAttribute('data-edit-id') || '';
        var dateEl = document.getElementById('assign-task-date');
        var scopeEl = document.getElementById('assign-task-time-scope');
        var nameEl = document.getElementById('assign-task-name');
        var noteEl = document.getElementById('assign-task-note');

        var dateVal = dateEl ? dateEl.value : '';
        var scopeVal = scopeEl ? scopeEl.value : 'all_day';
        var rawTaskName = nameEl ? nameEl.value.trim() : '';
        var noteVal = noteEl ? noteEl.value.trim() : '';

        if (!State.parseDateISO(dateVal)) {
          UI.showToast('Ngày thực hiện không hợp lệ.', 'warn');
          return;
        }
        if (!rawTaskName) {
          UI.setFieldError('assign-task-name', 'err-assign-task-name', 'Vui lòng chọn hoặc nhập tên công việc.');
          if (nameEl) nameEl.focus();
          return;
        }

        var selectedIds = getAssignModalSelectedIds();
        if (selectedIds.length === 0) {
          UI.setFieldError('', 'err-assign-members', 'Vui lòng chọn ít nhất 1 quân nhân đảm nhiệm.');
          UI.showToast('Vui lòng chọn ít nhất 1 quân nhân đảm nhiệm.', 'warn');
          return;
        }

        var createdNewTask = false;
        commitMutation(function (st) {
          var ensured = Tasks.ensureOrCreateTask(st, rawTaskName, '');
          var taskObj = ensured.task;
          createdNewTask = Boolean(ensured.created);
          if (!Array.isArray(st.taskAssignments)) st.taskAssignments = [];

          if (editAssignId) {
            for (var i = 0; i < st.taskAssignments.length; i++) {
              if (st.taskAssignments[i].id === editAssignId) {
                st.taskAssignments[i].date = dateVal;
                st.taskAssignments[i].taskId = taskObj.id;
                st.taskAssignments[i].taskName = taskObj.name;
                st.taskAssignments[i].memberIds = selectedIds.slice();
                st.taskAssignments[i].timeSlotScope = scopeVal;
                st.taskAssignments[i].note = noteVal;
                break;
              }
            }
          } else {
            st.taskAssignments.push({
              id: State.generateId('ta'),
              date: dateVal,
              taskId: taskObj.id,
              taskName: taskObj.name,
              memberIds: selectedIds.slice(),
              timeSlotScope: scopeVal,
              note: noteVal,
              createdAt: new Date().toISOString()
            });
          }

          st.taskAssignments = State.sanitizeTaskAssignments(st.taskAssignments, st.personnel, st.taskCatalog);
          uiState.tasksDate = dateVal;
        }, editAssignId
          ? 'Đã cập nhật phân công công việc.'
          : ('Đã giao việc "' + rawTaskName + '"' + (createdNewTask ? ' và lưu vào danh mục.' : '.')));
        UI.closeModal();
        return;
      }

      if (e.target.id === 'form-add-catalog-task' && Tasks) {
        e.preventDefault();
        UI.clearFormErrors(e.target);
        var catNameEl = document.getElementById('catalog-new-name');
        var catNoteEl = document.getElementById('catalog-new-note');
        var catName = catNameEl ? catNameEl.value.trim() : '';
        var catNote = catNoteEl ? catNoteEl.value.trim() : '';
        if (!catName) {
          UI.setFieldError('catalog-new-name', 'err-catalog-new-name', 'Vui lòng nhập tên đầu mục công việc.');
          if (catNameEl) catNameEl.focus();
          return;
        }
        var ensureRes = null;
        commitMutation(function (st) {
          ensureRes = Tasks.ensureOrCreateTask(st, catName, catNote);
        });
        if (ensureRes && !ensureRes.created) {
          UI.showToast('Đã có đầu mục "' + ensureRes.task.name + '".', 'info');
        } else {
          UI.showToast('Đã thêm đầu mục "' + catName + '".', 'success');
        }
        UI.openTaskCatalogModal(getCtx());
        return;
      }

      if (e.target.id === 'form-edit-absence') {
        e.preventDefault();
        UI.clearFormErrors(e.target);
        var absId = e.target.getAttribute('data-absence-id');
        var absMemberId = document.getElementById('edit-abs-member-id').value;
        var absType = document.getElementById('edit-abs-type').value;
        var absStart = document.getElementById('edit-abs-start-date').value;
        var absEndEl = document.getElementById('edit-abs-end-date');
        var absEnd = absEndEl.value;
        var absNote = document.getElementById('edit-abs-note').value.trim();

        if (!absStart && !absEnd) {
          UI.setFieldError('edit-abs-end-date', 'err-edit-abs-end-date', 'Vui lòng nhập ít nhất Từ ngày hoặc Đến ngày.');
          document.getElementById('edit-abs-start-date').focus();
          return;
        }
        if (absStart && absEnd && absStart > absEnd) {
          UI.setFieldError('edit-abs-end-date', 'err-edit-abs-end-date', 'Ngày kết thúc nghỉ phải sau hoặc bằng ngày bắt đầu.');
          absEndEl.focus();
          return;
        }

        var curEntriesAbs = State.getMonthSchedule(appState, appState.currentYear, appState.currentMonth).entries || {};
        var absConflicts = 0;
        var absEKeys = Object.keys(curEntriesAbs);
        for (var ak = 0; ak < absEKeys.length; ak++) {
          var aEnt = curEntriesAbs[absEKeys[ak]];
          if (aEnt && aEnt.memberId === absMemberId) {
            var aDs = State.formatDateISO(appState.currentYear, appState.currentMonth, aEnt.day);
            if ((!absStart || absStart <= aDs) && (!absEnd || aDs <= absEnd)) absConflicts++;
          }
        }

        commitMutation(function (st) {
          for (var ai = 0; ai < st.absences.length; ai++) {
            if (st.absences[ai].id === absId) {
              st.absences[ai].memberId = absMemberId;
              st.absences[ai].type = absType === 'duty' ? 'duty' : 'leave';
              st.absences[ai].startDate = absStart;
              st.absences[ai].endDate = absEnd;
              st.absences[ai].note = absNote;
              break;
            }
          }
          st.absences.sort(function (a, b) {
            var ka = a.startDate || a.endDate || '';
            var kb = b.startDate || b.endDate || '';
            return ka < kb ? -1 : (ka > kb ? 1 : 0);
          });
        });
        UI.closeModal();
        if (absConflicts > 0) {
          UI.showToast('Đã cập nhật lịch nghỉ. Có ' + absConflicts + ' ca đã phân trong tháng bị trùng. Hãy cân đối lại lịch.', 'warn');
        } else {
          UI.showToast('Đã cập nhật lịch Nghỉ phép / Công tác.', 'success');
        }
        return;
      }

      if (e.target.id !== 'form-edit-member') return;
      e.preventDefault();
      UI.clearFormErrors(e.target);
      var memberId = e.target.getAttribute('data-member-id');
      var nameInput = document.getElementById('edit-member-name');
      var endInput = document.getElementById('edit-member-end');
      var rankEl = document.getElementById('edit-member-rank');
      var name = nameInput.value.trim();
      var rank = rankEl ? rankEl.value : 'soldier';
      var group = document.getElementById('edit-member-group').value;
      var statusEl = document.getElementById('edit-member-status');
      var status = statusEl ? statusEl.value : 'active';
      var start = document.getElementById('edit-member-start').value;
      var end = endInput.value;
      var note = document.getElementById('edit-member-note').value.trim();

      var checkedSlots = getSlotPickerCheckedIds(document.getElementById('edit-member-slots-body'), 'edit-member');
      if (checkedSlots.length === 0) {
        UI.showToast('Vui lòng chọn ít nhất 1 ca đảm nhiệm cho quân nhân.', 'warn');
        return;
      }

      var metaPatch = {};
      var metaInputs = e.target.querySelectorAll('[data-meta-key]');
      for (var mi = 0; mi < metaInputs.length; mi++) {
        var mk = metaInputs[mi].getAttribute('data-meta-key');
        metaPatch[mk] = metaInputs[mi].value.trim();
      }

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

      var cleanAllowed = State.sanitizeAllowedSlotIds(checkedSlots, rank);

      commitMutation(function (st) {
        for (var i = 0; i < st.personnel.length; i++) {
          if (st.personnel[i].id === memberId) {
            st.personnel[i].name = name;
            st.personnel[i].rank = rank;
            st.personnel[i].group = group;
            st.personnel[i].allowedSlotIds = cleanAllowed;
            st.personnel[i].status = status;
            st.personnel[i].dutyStartDate = start;
            st.personnel[i].dutyEndDate = end;
            st.personnel[i].note = note;
            var mergedMeta = Object.assign({}, st.personnel[i].meta || {}, metaPatch);
            st.personnel[i].meta = Personnel ? Personnel.sanitizeMeta(mergedMeta) : mergedMeta;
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
        } else if (uiState.swapMode || uiState.unlockMode) {
          uiState.swapMode = false;
          uiState.swapSourceCell = null;
          uiState.unlockMode = false;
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

    window.addEventListener('beforeprint', function () {
      if (UI && typeof UI.renderTabIfDirty === 'function') {
        UI.renderTabIfDirty(getCtx(), 'schedule');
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
    switchTab(uiState.activeTab);
    refreshUI();
    scheduleScrollToToday(false);

    if (PWA) {
      PWA.init();
    }

    if (Sync && Sync.isEnvironmentSupported()) {
      var runAutoSyncTick = function () {
        if (!navigator.onLine || !Sync.isConnected()) return Promise.resolve();
        return Sync.runBackgroundAutoSync(
          function () { return appState; },
          function (pulledState) {
            applyPulledState(pulledState);
            UI.showToast('Auto-Sync: Đã tự động tải bản dữ liệu mới nhất từ Google Drive.', 'info');
          }
        ).then(function (res) {
          if (res && res.synced && res.action === 'pushed') {
            UI.showToast('Auto-Sync: Đã tự động sao lưu mã hóa lên Google Drive.', 'info');
          }
        });
      };

      var bootstrapOnlineServices = function (forceWarmup) {
        if (!navigator.onLine || !Sync.isConnected()) return;
        Sync.warmupWorker(Boolean(forceWarmup)).then(function () {
          return runAutoSyncTick();
        });
      };

      // Chỉ chạy warmup & auto-sync nền sau khi trang tải xong + người dùng đã kết nối Google Drive
      var scheduleStartupSync = function () {
        if (!Sync.isConnected()) return;
        var run = function () {
          bootstrapOnlineServices(false);
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(run, { timeout: 2500 });
        } else {
          setTimeout(run, 1500);
        }
      };
      if (document.readyState === 'complete') {
        scheduleStartupSync();
      } else {
        window.addEventListener('load', scheduleStartupSync, { once: true });
      }

      // Khi có mạng trở lại
      window.addEventListener('online', function () {
        if (Sync.isConnected()) {
          bootstrapOnlineServices(true);
        }
        if (uiState.activeTab === 'about') refreshUI();
      });

      window.addEventListener('offline', function () {
        if (uiState.activeTab === 'about') refreshUI();
      });

      // Khi người dùng quay lại tab / mở lại PWA
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && Sync.isConnected()) {
          bootstrapOnlineServices(false);
        }
      });

      // Kiểm tra định kỳ mỗi 15 phút nếu mở app liên tục (chỉ sync thực tế khi đã đủ >= 1 giờ)
      setInterval(function () {
        if (document.visibilityState === 'visible' && navigator.onLine && Sync.isConnected()) {
          runAutoSyncTick();
        }
      }, 15 * 60 * 1000);

      window.addEventListener('lich-gac-sync-updated', function () {
        var activeEl = document.activeElement;
        if (uiState.activeTab === 'about' && (!activeEl || activeEl.id !== 'sync-passphrase-input')) {
          refreshUI();
        }
      });
    }

    if (!hasLocal) {
      State.loadStateFromIDB(function (idbState) {
        if (idbState) {
          appState = idbState;
          State.saveState(appState);
          refreshUI();
          scheduleScrollToToday(false);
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
