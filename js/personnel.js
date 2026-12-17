/**
 * personnel.js
 * Module chuyên trách quản lý vòng đời quân nhân (Active / Inactive / Soft-Deleted),
 * cấp Unique ID bất biến không tái sử dụng, phát hiện trùng tên, sắp xếp phân tầng,
 * cập nhật hàng loạt (Batch Edit) và hỗ trợ trường thông tin mở rộng (member.meta).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants.js'), require('./state.js'));
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Personnel = factory(root.GuardApp.Constants, root.GuardApp.State);
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, State) {
  'use strict';

  var STATUS_ORDER = {
    active: 0,
    inactive: 1,
    deleted: 2
  };

  function normalizeRank(raw) {
    var s = String(raw || '').trim().toLowerCase();
    if (!s) return 'soldier';
    if (s === 'officer' || s === 'sq' || s.indexOf('sĩ quan') !== -1 || s.indexOf('si quan') !== -1) {
      return 'officer';
    }
    if (s === 'nco' || s === 'qncn' || s.indexOf('chuyên nghiệp') !== -1 || s.indexOf('chuyen nghiep') !== -1) {
      return 'nco';
    }
    return 'soldier';
  }

  function getMemberRank(member) {
    if (!member) return 'soldier';
    return normalizeRank(member.rank);
  }

  function normalizeStatus(raw) {
    var s = String(raw || '').trim().toLowerCase();
    if (!s || s === 'active' || s.indexOf('đang') !== -1 || s.indexOf('dang') !== -1 || s === 'hoạt động' || s === 'hoat dong') {
      return 'active';
    }
    if (s === 'deleted' || s.indexOf('xóa') !== -1 || s.indexOf('xoa') !== -1 || s === 'removed') {
      return 'deleted';
    }
    if (s === 'inactive' || s.indexOf('ngừng') !== -1 || s.indexOf('ngung') !== -1 || s.indexOf('tạm nghỉ') !== -1 || s.indexOf('tam nghi') !== -1 || s.indexOf('không gác') !== -1 || s === 'off') {
      return 'inactive';
    }
    return 'active';
  }

  function getMemberStatus(member) {
    if (!member) return 'deleted';
    return normalizeStatus(member.status);
  }

  function normalizeNameKey(name) {
    return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function sanitizeMeta(rawMeta) {
    var out = {};
    if (!rawMeta || typeof rawMeta !== 'object') return out;
    var keys = Object.keys(rawMeta);
    for (var i = 0; i < keys.length; i++) {
      var k = String(keys[i] || '').trim();
      if (!k) continue;
      var v = rawMeta[keys[i]];
      if (v === null || v === undefined) continue;
      var str = String(v).trim();
      if (str !== '') {
        out[k] = str;
      }
    }
    return out;
  }

  function extractMaxSeq(personnel, currentSeq) {
    var list = Array.isArray(personnel) ? personnel : [];
    var maxNum = typeof currentSeq === 'number' && currentSeq > 0 ? currentSeq : 0;
    for (var i = 0; i < list.length; i++) {
      var id = String((list[i] && list[i].id) || '').trim();
      var m = /(\d+)$/.exec(id);
      if (m) {
        var n = parseInt(m[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    return maxNum;
  }

  /**
   * Cấp Unique ID nối tiếp (QN001, QN014...) không bao giờ trùng lặp với bất kỳ ID nào
   * đã tồn tại hoặc đã từng cấp (kể cả sau khi Hard Delete nhờ minSeq = state.settings.lastPersonnelSeq).
   */
  function nextPersonnelId(personnel, minSeq) {
    var list = Array.isArray(personnel) ? personnel : [];
    var used = {};
    var maxNum = extractMaxSeq(list, minSeq);
    if (list.length > maxNum) maxNum = list.length;

    for (var i = 0; i < list.length; i++) {
      var id = String((list[i] && list[i].id) || '').trim();
      if (id) used[id.toLowerCase()] = true;
    }

    var candidateNum = maxNum + 1;
    var candidate = '';
    do {
      var padded = candidateNum < 10 ? '00' + candidateNum : (candidateNum < 100 ? '0' + candidateNum : String(candidateNum));
      candidate = 'QN' + padded;
      candidateNum++;
    } while (used[candidate.toLowerCase()]);

    return candidate;
  }

  /**
   * Kiểm tra xem danh sách hiện tại có phải chỉ gồm quân nhân mẫu mặc định (p01..p13) hay không.
   */
  function isDefaultSampleRoster(personnel) {
    var list = Array.isArray(personnel) ? personnel : [];
    if (list.length === 0) return false;
    var sampleById = {};
    var defaults = Constants.DEFAULT_PERSONNEL || [];
    for (var i = 0; i < defaults.length; i++) {
      sampleById[defaults[i].id] = defaults[i].name;
    }
    for (var j = 0; j < list.length; j++) {
      var m = list[j];
      if (!m || !sampleById[m.id] || normalizeNameKey(m.name) !== normalizeNameKey(sampleById[m.id])) {
        return false;
      }
    }
    return true;
  }

  function countMemberShiftHistory(state, memberId) {
    var schedules = (state && state.schedules) || {};
    var months = [];
    var totalShifts = 0;
    var mKeys = Object.keys(schedules);
    for (var i = 0; i < mKeys.length; i++) {
      var entries = (schedules[mKeys[i]] && schedules[mKeys[i]].entries) || {};
      var eKeys = Object.keys(entries);
      var inMonth = 0;
      for (var j = 0; j < eKeys.length; j++) {
        if (entries[eKeys[j]] && entries[eKeys[j]].memberId === memberId) {
          inMonth++;
          totalShifts++;
        }
      }
      if (inMonth > 0) months.push(mKeys[i]);
    }
    return { totalShifts: totalShifts, months: months };
  }

  /**
   * Hard Delete an toàn (chỉ thao tác trên App): xóa hẳn khỏi personnel & absences,
   * đồng thời lưu lại lastPersonnelSeq để không bao giờ tái sử dụng Unique ID cũ.
   */
  function hardDeleteMember(state, memberId) {
    if (!state || !Array.isArray(state.personnel)) {
      return { ok: false, removed: null, clearedShifts: 0 };
    }
    var removed = null;
    for (var i = 0; i < state.personnel.length; i++) {
      if (state.personnel[i].id === memberId) {
        removed = state.personnel[i];
        break;
      }
    }
    if (!removed) return { ok: false, removed: null, clearedShifts: 0 };

    if (!state.settings) state.settings = {};
    state.settings.lastPersonnelSeq = extractMaxSeq(state.personnel, state.settings.lastPersonnelSeq || 0);

    state.personnel = state.personnel.filter(function (p) { return p.id !== memberId; });
    state.absences = (state.absences || []).filter(function (a) { return a.memberId !== memberId; });
    if (Array.isArray(state.taskAssignments)) {
      var nextAssignments = [];
      for (var ta = 0; ta < state.taskAssignments.length; ta++) {
        var assign = state.taskAssignments[ta];
        if (!assign) continue;
        var keptMembers = (assign.memberIds || []).filter(function (mid) { return mid !== memberId; });
        if (keptMembers.length > 0) {
          assign.memberIds = keptMembers;
          nextAssignments.push(assign);
        }
      }
      state.taskAssignments = nextAssignments;
    }

    var clearedShifts = 0;
    var schedules = state.schedules || {};
    var mKeys = Object.keys(schedules);
    for (var s = 0; s < mKeys.length; s++) {
      var entries = (schedules[mKeys[s]] && schedules[mKeys[s]].entries) || {};
      var eKeys = Object.keys(entries);
      for (var ek = 0; ek < eKeys.length; ek++) {
        if (entries[eKeys[ek]] && entries[eKeys[ek]].memberId === memberId) {
          entries[eKeys[ek]].memberId = null;
          clearedShifts++;
        }
      }
    }

    return { ok: true, removed: removed, clearedShifts: clearedShifts };
  }

  function purgeMembersByIds(state, idList) {
    var removedCount = 0;
    var totalClearedShifts = 0;
    var ids = Array.isArray(idList) ? idList : [];
    for (var i = 0; i < ids.length; i++) {
      var res = hardDeleteMember(state, ids[i]);
      if (res.ok) {
        removedCount++;
        totalClearedShifts += res.clearedShifts;
      }
    }
    return { removedCount: removedCount, clearedShifts: totalClearedShifts };
  }

  /**
   * Phân tầng và sắp xếp quân nhân: active -> inactive -> deleted (giữ thứ tự tương đối trong mỗi tầng).
   */
  function sortPersonnelForDisplay(personnel) {
    var list = Array.isArray(personnel) ? personnel : [];
    var active = [];
    var inactive = [];
    var deleted = [];

    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m) continue;
      var st = getMemberStatus(m);
      if (st === 'deleted') deleted.push(m);
      else if (st === 'inactive') inactive.push(m);
      else active.push(m);
    }

    return {
      active: active,
      inactive: inactive,
      deleted: deleted,
      ordered: active.concat(inactive, deleted)
    };
  }

  function findDuplicateNames(personnel, name, excludeId) {
    var targetKey = normalizeNameKey(name);
    if (!targetKey) return [];
    var list = Array.isArray(personnel) ? personnel : [];
    var matches = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m) continue;
      if (excludeId && m.id === excludeId) continue;
      if (normalizeNameKey(m.name) === targetKey) {
        matches.push(m);
      }
    }
    return matches;
  }

  function setMemberStatus(personnel, memberId, nextStatus) {
    var validStatus = normalizeStatus(nextStatus);
    var list = Array.isArray(personnel) ? personnel : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === memberId) {
        list[i].status = validStatus;
        return list[i];
      }
    }
    return null;
  }

  function softDeleteMember(personnel, memberId) {
    return setMemberStatus(personnel, memberId, 'deleted');
  }

  function restoreMember(personnel, memberId, patch) {
    var list = Array.isArray(personnel) ? personnel : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === memberId) {
        var target = list[i];
        target.status = 'active';
        if (patch && typeof patch === 'object') {
          if (patch.name !== undefined && String(patch.name).trim()) {
            target.name = String(patch.name).trim();
          }
          if (patch.group && Constants.GROUPS[patch.group]) {
            target.group = patch.group;
          }
          if (patch.rank !== undefined) {
            target.rank = normalizeRank(patch.rank);
            target.allowedSlotIds = State.sanitizeAllowedSlotIds(
              patch.allowedSlotIds !== undefined ? patch.allowedSlotIds : target.allowedSlotIds,
              target.rank
            );
          } else if (patch.allowedSlotIds !== undefined) {
            target.allowedSlotIds = State.sanitizeAllowedSlotIds(patch.allowedSlotIds, getMemberRank(target));
          }
          if (patch.dutyStartDate !== undefined) {
            target.dutyStartDate = patch.dutyStartDate || '';
          }
          if (patch.dutyEndDate !== undefined) {
            target.dutyEndDate = patch.dutyEndDate || '';
          }
          if (patch.note !== undefined) {
            target.note = String(patch.note || '').trim();
          }
          if (patch.meta && typeof patch.meta === 'object') {
            target.meta = sanitizeMeta(Object.assign({}, target.meta || {}, patch.meta));
          }
        }
        return target;
      }
    }
    return null;
  }

  /**
   * Áp dụng một gói thay đổi từ chế độ Batch Edit (1 thao tác nguyên tử).
   */
  function applyBatchChanges(personnel, changesMap) {
    var nextList = State.cloneDeep(personnel || []);
    var ids = Object.keys(changesMap || {});
    var updatedCount = 0;

    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var patch = changesMap[id];
      if (!patch || typeof patch !== 'object') continue;

      var target = null;
      for (var j = 0; j < nextList.length; j++) {
        if (nextList[j].id === id) {
          target = nextList[j];
          break;
        }
      }
      if (!target) continue;

      var nextName = patch.name !== undefined ? String(patch.name).trim() : target.name;
      if (!nextName) {
        return { ok: false, error: 'Họ và tên của mã ' + id + ' không được để trống.' };
      }

      var nextGroup = patch.group !== undefined ? patch.group : target.group;
      if (!Constants.GROUPS[nextGroup]) nextGroup = target.group;

      var curRank = getMemberRank(target);
      var nextRank = patch.rank !== undefined ? normalizeRank(patch.rank) : curRank;
      var nextAllowed = patch.allowedSlotIds !== undefined
        ? State.sanitizeAllowedSlotIds(patch.allowedSlotIds, nextRank)
        : (nextRank !== curRank ? State.sanitizeAllowedSlotIds(target.allowedSlotIds, nextRank) : (target.allowedSlotIds || null));

      var nextStatus = patch.status !== undefined ? normalizeStatus(patch.status) : getMemberStatus(target);
      var nextStart = patch.dutyStartDate !== undefined ? String(patch.dutyStartDate || '').trim() : (target.dutyStartDate || '');
      var nextEnd = patch.dutyEndDate !== undefined ? String(patch.dutyEndDate || '').trim() : (target.dutyEndDate || '');
      var nextNote = patch.note !== undefined ? String(patch.note || '').trim() : (target.note || '');

      if (nextStart && !State.parseDateISO(nextStart)) {
        return { ok: false, error: 'Ngày bắt đầu gác không hợp lệ cho "' + nextName + '".' };
      }
      if (nextEnd && !State.parseDateISO(nextEnd)) {
        return { ok: false, error: 'Ngày kết thúc gác không hợp lệ cho "' + nextName + '".' };
      }
      if (nextStart && nextEnd && nextStart > nextEnd) {
        return { ok: false, error: 'Ngày kết thúc gác của "' + nextName + '" phải sau hoặc bằng ngày bắt đầu.' };
      }

      var prevAllowedJson = JSON.stringify(target.allowedSlotIds || null);
      var nextAllowedJson = JSON.stringify(nextAllowed || null);

      var changed = (
        target.name !== nextName
        || target.group !== nextGroup
        || curRank !== nextRank
        || prevAllowedJson !== nextAllowedJson
        || getMemberStatus(target) !== nextStatus
        || (target.dutyStartDate || '') !== nextStart
        || (target.dutyEndDate || '') !== nextEnd
        || (target.note || '') !== nextNote
      );

      if (changed) {
        target.name = nextName;
        target.group = nextGroup;
        target.rank = nextRank;
        target.allowedSlotIds = nextAllowed;
        target.status = nextStatus;
        target.dutyStartDate = nextStart;
        target.dutyEndDate = nextEnd;
        target.note = nextNote;
        updatedCount++;
      }
    }

    return {
      ok: true,
      updatedCount: updatedCount,
      personnel: nextList
    };
  }

  return {
    STATUS_ORDER: STATUS_ORDER,
    normalizeRank: normalizeRank,
    getMemberRank: getMemberRank,
    normalizeStatus: normalizeStatus,
    getMemberStatus: getMemberStatus,
    normalizeNameKey: normalizeNameKey,
    sanitizeMeta: sanitizeMeta,
    extractMaxSeq: extractMaxSeq,
    nextPersonnelId: nextPersonnelId,
    isDefaultSampleRoster: isDefaultSampleRoster,
    countMemberShiftHistory: countMemberShiftHistory,
    hardDeleteMember: hardDeleteMember,
    purgeMembersByIds: purgeMembersByIds,
    sortPersonnelForDisplay: sortPersonnelForDisplay,
    findDuplicateNames: findDuplicateNames,
    setMemberStatus: setMemberStatus,
    softDeleteMember: softDeleteMember,
    restoreMember: restoreMember,
    applyBatchChanges: applyBatchChanges
  };
});
