/**
 * sync.js
 * Đồng bộ dữ liệu Lịch Gác qua Google Drive (appDataFolder) với mã hóa đầu-cuối (Web Crypto)
 * và gia hạn token vĩnh viễn qua Cloudflare Worker (tái sử dụng hạ tầng ĐPNE03).
 *
 * Quy tắc tách biệt an toàn trên cùng domain GitHub Pages (https://dpnk186.github.io):
 * - Toàn bộ khóa LocalStorage/SessionStorage sử dụng prefix riêng "lich_gac_gd_"
 * - Tên tệp trên Google Drive appDataFolder riêng biệt: "lich_gac_backup_enc.json"
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./constants.js'),
      require('./state.js'),
      require('./crypto.js'),
      require('./tokenStore.js')
    );
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Sync = factory(
      root.GuardApp.Constants,
      root.GuardApp.State,
      root.GuardApp.Crypto,
      root.GuardApp.TokenStore
    );
  }
})(typeof self !== 'undefined' ? self : this, function (Constants, State, Crypto, TokenStore) {
  'use strict';

  // Di trú an toàn token cũ từ localStorage sang bộ nhớ RAM + WebCrypto Vault (IETF Patterns C & D)
  if (typeof window !== 'undefined' && TokenStore && typeof TokenStore.migrateLegacyTokens === 'function') {
    TokenStore.migrateLegacyTokens().catch(function () {});
  }

  var CFG = Constants.SYNC_CONFIG || {
    googleClientId: '',
    oauthWorkerUrl: '',
    scopes: 'https://www.googleapis.com/auth/drive.appdata',
    backupFileName: 'lich_gac_backup_enc.json',
    storagePrefix: 'lich_gac_gd_',
    minPassphraseLength: 6
  };

  var PREFIX = CFG.storagePrefix || 'lich_gac_gd_';
  var WORKER_URL = String(CFG.oauthWorkerUrl || '').trim().replace(/\/+$/, '');
  var WORKER_WARMUP_TTL_MS = 5 * 60 * 1000;
  var AUTO_SYNC_INTERVAL_MS = 60 * 60 * 1000; // Tối thiểu 1 giờ giữa các lần auto-sync nền

  var KEYS = {
    hasRefreshVault: PREFIX + 'has_refresh_vault',
    loggedIn: PREFIX + 'logged_in',
    lastSynced: PREFIX + 'last_synced',
    lastAutoSync: PREFIX + 'last_auto_sync',
    lastCloudUpdatedAt: PREFIX + 'last_cloud_updated_at',
    localUpdatedAt: PREFIX + 'local_updated_at',
    unsynced: PREFIX + 'unsynced',
    conflictPending: PREFIX + 'conflict_pending',
    rememberPass: PREFIX + 'remember_pass',
    passphrase: PREFIX + 'passphrase'
  };

  var runtime = {
    tokenClient: null,
    codeClient: null,
    pendingTokenResolvers: [],
    pendingLoginResolvers: [],
    proactiveRefreshTimer: null,
    workerWarmupPromise: null,
    lastWorkerWarmupAt: 0,
    workerHealth: { ok: false, configured: false },
    gisScriptPromise: null,
    memoryPassphrase: '',
    busy: false,
    autoSyncPromise: null,
    abortAutoSyncRequested: false,
    manualSyncInProgress: false
  };

  /* ===================== STORAGE HELPERS ===================== */

  function lsGet(key) {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function lsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, String(val));
      }
    } catch (e) {
      // Bỏ qua nếu trình duyệt chặn storage
    }
  }

  function lsRemove(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (e) {
      // Bỏ qua
    }
  }

  function ssGet(key) {
    try {
      return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function ssSet(key, val) {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(key, String(val));
      }
    } catch (e) {
      // Bỏ qua
    }
  }

  function ssRemove(key) {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(key);
      }
    } catch (e) {
      // Bỏ qua
    }
  }

  function emitSyncEvent(detail) {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('lich-gac-sync-updated', { detail: detail || {} }));
    }
  }

  /* ===================== ENVIRONMENT & STATUS ===================== */

  function isFileProtocol() {
    return typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
  }

  function isOnline() {
    if (typeof navigator === 'undefined') return true;
    return navigator.onLine !== false;
  }

  function isEnvironmentSupported() {
    if (typeof window === 'undefined') return false;
    if (isFileProtocol()) return false;
    if (!Crypto || !Crypto.isSupported()) return false;
    return Boolean(CFG.googleClientId);
  }

  function getEnvironmentReason() {
    if (isFileProtocol()) {
      return 'Đang mở trực tiếp bằng file:// — Google OAuth không hỗ trợ giao thức này. Hãy mở qua GitHub Pages (HTTPS) hoặc localhost để đồng bộ.';
    }
    if (!Crypto || !Crypto.isSupported()) {
      return 'Trình duyệt không hỗ trợ Web Crypto API trên kết nối hiện tại (yêu cầu HTTPS hoặc localhost).';
    }
    if (!CFG.googleClientId) {
      return 'Chưa cấu hình Google Client ID.';
    }
    return '';
  }

  function isWorkerAuthEnabled() {
    return Boolean(WORKER_URL);
  }

  function isConnected() {
    return lsGet(KEYS.loggedIn) === 'true';
  }

  function hasRefreshToken() {
    return Boolean(TokenStore && TokenStore.hasRefreshTokenSync());
  }

  function getAccessToken() {
    return TokenStore ? TokenStore.getAccessToken() : null;
  }

  function isRememberPassphrase() {
    return lsGet(KEYS.rememberPass) === 'true';
  }

  function getSavedPassphrase() {
    if (runtime.memoryPassphrase) return runtime.memoryPassphrase;
    var inSession = ssGet(KEYS.passphrase);
    if (inSession) {
      runtime.memoryPassphrase = inSession;
      return inSession;
    }
    if (isRememberPassphrase()) {
      var inLocal = lsGet(KEYS.passphrase);
      if (inLocal) {
        runtime.memoryPassphrase = inLocal;
        return inLocal;
      }
    }
    return '';
  }

  function setPassphrase(passphrase, remember) {
    var clean = String(passphrase || '');
    runtime.memoryPassphrase = clean;
    if (clean) {
      ssSet(KEYS.passphrase, clean);
    } else {
      ssRemove(KEYS.passphrase);
    }
    if (typeof remember === 'boolean') {
      lsSet(KEYS.rememberPass, remember ? 'true' : 'false');
    }
    if (isRememberPassphrase() && clean) {
      lsSet(KEYS.passphrase, clean);
    } else {
      lsRemove(KEYS.passphrase);
    }
  }

  function clearSavedPassphrase() {
    runtime.memoryPassphrase = '';
    ssRemove(KEYS.passphrase);
    lsRemove(KEYS.passphrase);
    lsRemove(KEYS.rememberPass);
  }

  function markLocalChanged(isoTimestamp) {
    lsSet(KEYS.localUpdatedAt, isoTimestamp || new Date().toISOString());
    lsSet(KEYS.unsynced, 'true');
  }

  function getStatus() {
    var pass = getSavedPassphrase();
    var minLen = CFG.minPassphraseLength || 6;
    return {
      supported: isEnvironmentSupported(),
      unsupportedReason: getEnvironmentReason(),
      online: isOnline(),
      connected: isConnected(),
      workerEnabled: isWorkerAuthEnabled(),
      workerHealth: runtime.workerHealth,
      hasRefreshToken: hasRefreshToken(),
      hasPassphrase: Boolean(pass && pass.length >= minLen),
      rememberPassphrase: isRememberPassphrase(),
      lastSyncedAt: lsGet(KEYS.lastSynced) || null,
      lastAutoSyncAt: lsGet(KEYS.lastAutoSync) || null,
      lastCloudUpdatedAt: lsGet(KEYS.lastCloudUpdatedAt) || null,
      localUpdatedAt: lsGet(KEYS.localUpdatedAt) || null,
      hasUnsyncedChanges: lsGet(KEYS.unsynced) === 'true',
      hasConflictPending: lsGet(KEYS.conflictPending) === 'true',
      autoSyncRunning: Boolean(runtime.autoSyncPromise),
      autoSyncReady: Boolean(isEnvironmentSupported() && isConnected() && pass && pass.length >= minLen),
      busy: runtime.busy,
      backupFileName: CFG.backupFileName
    };
  }

  /* ===================== AUTO-SYNC THROTTLE & PREEMPTION ===================== */

  function isAutoSyncDue(params) {
    var p = params || {};
    var nowMs = typeof p.nowMs === 'number' ? p.nowMs : Date.now();
    var intervalMs = typeof p.intervalMs === 'number' ? p.intervalMs : AUTO_SYNC_INTERVAL_MS;
    var lastAutoMs = parseInt(p.lastAutoSyncMs || '0', 10);
    var lastSyncedMs = toMs(p.lastSyncedIso);
    var latestMs = Math.max(
      isFinite(lastAutoMs) ? lastAutoMs : 0,
      isFinite(lastSyncedMs) ? lastSyncedMs : 0
    );
    if (latestMs > 0 && (nowMs - latestMs) < intervalMs) {
      return false;
    }
    return true;
  }

  function shouldRunBackgroundAutoSync() {
    if (!isEnvironmentSupported() || !isOnline()) return false;
    if (!isConnected()) return false;
    if (runtime.manualSyncInProgress || runtime.autoSyncPromise || runtime.busy) return false;

    var pass = getSavedPassphrase();
    var minLen = CFG.minPassphraseLength || 6;
    if (!pass || pass.length < minLen) return false;

    return isAutoSyncDue({
      nowMs: Date.now(),
      lastAutoSyncMs: lsGet(KEYS.lastAutoSync),
      lastSyncedIso: lsGet(KEYS.lastSynced),
      intervalMs: AUTO_SYNC_INTERVAL_MS
    });
  }

  function beginManualSync() {
    runtime.manualSyncInProgress = true;
    runtime.abortAutoSyncRequested = true;
    if (!runtime.autoSyncPromise) {
      return Promise.resolve();
    }
    return Promise.race([
      runtime.autoSyncPromise.catch(function () { return null; }),
      new Promise(function (resolve) { setTimeout(resolve, 8000); })
    ]);
  }

  function endManualSync() {
    runtime.manualSyncInProgress = false;
    runtime.abortAutoSyncRequested = false;
  }

  /* ===================== PURE CONFLICT CLASSIFIER (TESTABLE) ===================== */

  function toMs(iso) {
    if (!iso) return 0;
    var t = Date.parse(iso);
    return isFinite(t) ? t : 0;
  }

  /**
   * Quyết định hành động đồng bộ an toàn giữa máy hiện tại và bản mã hóa trên Google Drive.
   * @param {Object} params
   * @returns {{ action: 'push'|'pull'|'up_to_date'|'conflict', reason: string }}
   */
  function classifySyncAction(params) {
    var p = params || {};
    var hasCloud = Boolean(p.hasCloud);
    var cloudMs = toMs(p.cloudUpdatedAt);
    var lastCloudMs = toMs(p.lastCloudUpdatedAt);
    var hasUnsynced = Boolean(p.hasUnsyncedLocal);
    var isLocalUntouched = Boolean(p.isLocalUntouched);

    if (!hasCloud) {
      return { action: 'push', reason: 'no_cloud_backup' };
    }

    var cloudChangedSinceLastSync = !lastCloudMs || (cloudMs > 0 && cloudMs !== lastCloudMs);

    if (!lastCloudMs) {
      // Thiết bị này chưa từng đồng bộ với Drive trước đây
      if (isLocalUntouched && !hasUnsynced) {
        return { action: 'pull', reason: 'fresh_device_pull_cloud' };
      }
      return { action: 'conflict', reason: 'first_sync_both_have_data' };
    }

    if (cloudChangedSinceLastSync && hasUnsynced) {
      return { action: 'conflict', reason: 'both_sides_modified' };
    }

    if (cloudChangedSinceLastSync && !hasUnsynced) {
      return { action: 'pull', reason: 'cloud_newer' };
    }

    if (!cloudChangedSinceLastSync && hasUnsynced) {
      return { action: 'push', reason: 'local_newer' };
    }

    return { action: 'up_to_date', reason: 'already_in_sync' };
  }

  /* ===================== GIS LAZY LOADER & WORKER AUTH ===================== */

  function loadGoogleGisScript() {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return Promise.resolve(false);
    }
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve(true);
    }
    if (!isEnvironmentSupported() || !isOnline()) {
      return Promise.resolve(false);
    }
    if (runtime.gisScriptPromise) {
      return runtime.gisScriptPromise;
    }

    runtime.gisScriptPromise = new Promise(function (resolve) {
      var settled = false;
      var scriptEl = document.querySelector('script[src*="accounts.google.com/gsi/client"]') || document.querySelector('script[data-gis-sdk="true"]');
      var timer = null;

      function cleanup() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (scriptEl) {
          scriptEl.removeEventListener('load', onLoad);
          scriptEl.removeEventListener('error', onError);
        }
      }

      function finish(ok) {
        if (settled) return;
        settled = true;
        cleanup();
        if (!ok) {
          runtime.gisScriptPromise = null;
        }
        resolve(Boolean(ok));
      }

      function onLoad() {
        finish(Boolean(window.google && window.google.accounts && window.google.accounts.oauth2));
      }

      function onError() {
        finish(false);
      }

      timer = setTimeout(function () {
        finish(Boolean(window.google && window.google.accounts && window.google.accounts.oauth2));
      }, 7000);

      if (!scriptEl) {
        scriptEl = document.createElement('script');
        scriptEl.src = 'https://accounts.google.com/gsi/client';
        scriptEl.async = true;
        scriptEl.defer = true;
        scriptEl.setAttribute('data-gis-sdk', 'true');
        scriptEl.addEventListener('load', onLoad, { once: true });
        scriptEl.addEventListener('error', onError, { once: true });
        document.head.appendChild(scriptEl);
      } else {
        scriptEl.addEventListener('load', onLoad, { once: true });
        scriptEl.addEventListener('error', onError, { once: true });
        if (window.google && window.google.accounts && window.google.accounts.oauth2) {
          finish(true);
        }
      }
    });

    return runtime.gisScriptPromise;
  }

  function scheduleProactiveRefresh(expiresInSeconds) {
    if (runtime.proactiveRefreshTimer) {
      clearTimeout(runtime.proactiveRefreshTimer);
      runtime.proactiveRefreshTimer = null;
    }
    var delayMs = Math.max(30000, ((expiresInSeconds || 3600) - 900) * 1000);
    runtime.proactiveRefreshTimer = setTimeout(function () {
      if (isConnected() && isOnline()) {
        refreshTokenSilently();
      }
    }, delayMs);
  }

  function saveTokenSession(accessToken, expiresIn, refreshToken) {
    var ttl = parseInt(expiresIn, 10) || 3600;
    if (TokenStore) {
      TokenStore.setAccessToken(accessToken, ttl);
    }
    lsSet(KEYS.loggedIn, 'true');
    scheduleProactiveRefresh(ttl);
    var persistPromise = (refreshToken && TokenStore)
      ? TokenStore.saveRefreshToken(refreshToken)
      : Promise.resolve(false);
    return persistPromise.then(function () {
      emitSyncEvent({ type: 'session-updated' });
    });
  }

  function warmupWorker(force) {
    if (!WORKER_URL || !isEnvironmentSupported() || !isOnline()) {
      return Promise.resolve(runtime.workerHealth);
    }
    var host = typeof location !== 'undefined' ? location.hostname : '';
    if (!force && (host === 'localhost' || host === '127.0.0.1')) {
      return Promise.resolve(runtime.workerHealth);
    }
    var now = Date.now();
    if (!force && runtime.workerHealth.ok && (now - runtime.lastWorkerWarmupAt) < WORKER_WARMUP_TTL_MS) {
      return Promise.resolve(runtime.workerHealth);
    }
    if (runtime.workerWarmupPromise) {
      return runtime.workerWarmupPromise;
    }

    function pingOnce(timeoutMs) {
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;
      return fetch(WORKER_URL + '/health', {
        method: 'GET',
        cache: 'no-store',
        signal: controller ? controller.signal : undefined
      }).then(function (res) {
        if (!res.ok) return null;
        return res.json();
      }).catch(function () {
        return null;
      }).finally(function () {
        if (timer) clearTimeout(timer);
      });
    }

    runtime.workerWarmupPromise = pingOnce(6000).then(function (data) {
      if (!data && isOnline()) {
        return pingOnce(8000);
      }
      return data;
    }).then(function (data) {
      if (data && data.ok) {
        runtime.workerHealth = {
          ok: true,
          configured: Boolean(data.configured)
        };
        runtime.lastWorkerWarmupAt = Date.now();
        emitSyncEvent({ type: 'worker-ready', workerHealth: runtime.workerHealth });

        if (isConnected() && !getAccessToken() && hasRefreshToken()) {
          return refreshTokenViaWorker().then(function () {
            return runtime.workerHealth;
          });
        }
      }
      return runtime.workerHealth;
    }).finally(function () {
      runtime.workerWarmupPromise = null;
    });

    return runtime.workerWarmupPromise;
  }

  function refreshTokenViaWorker() {
    if (!WORKER_URL || !isOnline() || !TokenStore) return Promise.resolve(false);

    return TokenStore.getRefreshToken().then(function (refreshToken) {
      if (!refreshToken) return false;
      return fetch(WORKER_URL + '/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || !data.access_token) {
            if (data.code === 'invalid_grant') {
              TokenStore.clearAccessToken();
              return TokenStore.clearRefreshToken().then(function () {
                emitSyncEvent({ type: 'session-expired' });
                return false;
              });
            }
            return false;
          }
          return saveTokenSession(data.access_token, data.expires_in).then(function () {
            return true;
          });
        });
      });
    }).catch(function () {
      return false;
    });
  }

  function formatGisPopupError(err) {
    var errType = err && err.type ? String(err.type) : '';
    if (errType === 'popup_failed_to_open') {
      return 'Trình duyệt đã chặn cửa sổ đăng nhập Google. Vui lòng cho phép popup rồi thử lại.';
    }
    if (errType === 'popup_closed') {
      return 'Bạn đã đóng cửa sổ đăng nhập Google.';
    }
    return (err && (err.message || errType)) || 'Đăng nhập Google không thành công.';
  }

  function initTokenClient() {
    if (runtime.tokenClient) return runtime.tokenClient;
    if (!(typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.oauth2)) {
      return null;
    }

    function settleTokenAttempt(ok, errorMessage) {
      var tokenResolvers = runtime.pendingTokenResolvers.slice();
      runtime.pendingTokenResolvers = [];
      for (var i = 0; i < tokenResolvers.length; i++) {
        tokenResolvers[i](ok);
      }
      var loginResolvers = runtime.pendingLoginResolvers.slice();
      runtime.pendingLoginResolvers = [];
      for (var j = 0; j < loginResolvers.length; j++) {
        loginResolvers[j](ok ? { ok: true } : { ok: false, error: errorMessage || 'Đăng nhập bị hủy.' });
      }
    }

    runtime.tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: CFG.googleClientId,
      scope: CFG.scopes,
      callback: function (tokenResponse) {
        var ok = Boolean(tokenResponse && !tokenResponse.error && tokenResponse.access_token);
        if (ok) {
          saveTokenSession(tokenResponse.access_token, tokenResponse.expires_in).then(function () {
            settleTokenAttempt(true);
          });
          return;
        }
        settleTokenAttempt(false, (tokenResponse && tokenResponse.error) || 'Đăng nhập bị hủy.');
      },
      error_callback: function (err) {
        settleTokenAttempt(false, formatGisPopupError(err));
      }
    });
    return runtime.tokenClient;
  }

  function initCodeClient() {
    if (runtime.codeClient) return runtime.codeClient;
    if (!(typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.oauth2) || !WORKER_URL) {
      return null;
    }

    function settleCodeAttempt(result) {
      var resolvers = runtime.pendingLoginResolvers.slice();
      runtime.pendingLoginResolvers = [];
      for (var i = 0; i < resolvers.length; i++) {
        resolvers[i](result);
      }
    }

    runtime.codeClient = window.google.accounts.oauth2.initCodeClient({
      client_id: CFG.googleClientId,
      scope: CFG.scopes,
      ux_mode: 'popup',
      access_type: 'offline',
      prompt: 'consent',
      callback: function (codeResponse) {
        if (!codeResponse || codeResponse.error || !codeResponse.code) {
          settleCodeAttempt({ ok: false, error: (codeResponse && codeResponse.error) || 'Người dùng đã đóng cửa sổ đăng nhập Google.' });
          return;
        }

        fetch(WORKER_URL + '/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: codeResponse.code,
            redirect_uri: 'postmessage'
          })
        }).then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok || !data.access_token) {
              throw new Error(data.error || 'Không thể đổi mã xác thực từ Cloudflare Worker.');
            }
            return saveTokenSession(data.access_token, data.expires_in, data.refresh_token).then(function () {
              settleCodeAttempt({ ok: true, hasRefreshToken: Boolean(data.refresh_token) });
            });
          });
        }).catch(function (err) {
          settleCodeAttempt({ ok: false, error: err && err.message ? err.message : 'Lỗi kết nối Cloudflare Worker.' });
        });
      },
      error_callback: function (err) {
        settleCodeAttempt({ ok: false, error: formatGisPopupError(err) });
      }
    });
    return runtime.codeClient;
  }

  function login() {
    if (!isEnvironmentSupported()) {
      return Promise.resolve({ ok: false, error: getEnvironmentReason() });
    }
    if (!isOnline()) {
      return Promise.resolve({ ok: false, error: 'Đang ngoại tuyến. Vui lòng kết nối mạng để đăng nhập Google.' });
    }

    return loadGoogleGisScript().then(function (ready) {
      if (!ready) {
        return { ok: false, error: 'Không tải được thư viện đăng nhập Google (GIS). Kiểm tra mạng hoặc trình chặn quảng cáo.' };
      }

      return new Promise(function (resolve) {
        runtime.pendingLoginResolvers.push(resolve);
        if (isWorkerAuthEnabled()) {
          var codeClient = initCodeClient();
          if (codeClient) {
            codeClient.requestCode();
            return;
          }
        }
        var tokenClient = initTokenClient();
        if (tokenClient) {
          tokenClient.requestAccessToken({ prompt: '' });
          return;
        }
        runtime.pendingLoginResolvers.pop();
        resolve({ ok: false, error: 'Không khởi tạo được bộ xác thực Google.' });
      });
    });
  }

  function refreshTokenSilently() {
    if (!isOnline()) return Promise.resolve(false);

    var workerTry = (isWorkerAuthEnabled() && hasRefreshToken())
      ? refreshTokenViaWorker()
      : Promise.resolve(false);

    return workerTry.then(function (ok) {
      if (ok) return true;
      return loadGoogleGisScript().then(function (ready) {
        if (!ready) return false;
        var client = initTokenClient();
        if (!client) return false;
        return new Promise(function (resolve) {
          var settled = false;
          var timer = setTimeout(function () {
            if (!settled) {
              settled = true;
              runtime.pendingTokenResolvers = runtime.pendingTokenResolvers.filter(function (fn) { return fn !== done; });
              resolve(false);
            }
          }, 4000);
          function done(res) {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(Boolean(res));
            }
          }
          runtime.pendingTokenResolvers.push(done);
          client.requestAccessToken({ prompt: 'none' });
        });
      });
    });
  }

  function ensureValidToken() {
    var existing = getAccessToken();
    if (existing) return Promise.resolve(existing);
    if (!isConnected()) return Promise.resolve(null);
    return refreshTokenSilently().then(function (ok) {
      return ok ? getAccessToken() : null;
    });
  }

  function logout() {
    if (runtime.proactiveRefreshTimer) {
      clearTimeout(runtime.proactiveRefreshTimer);
      runtime.proactiveRefreshTimer = null;
    }

    var currentToken = TokenStore ? TokenStore.getAccessToken() : null;
    if (currentToken && typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.oauth2 && typeof window.google.accounts.oauth2.revoke === 'function') {
      try {
        window.google.accounts.oauth2.revoke(currentToken, function () {});
      } catch (e) {
        // Bỏ qua lỗi revoke khi offline
      }
    }
    if (typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.id && typeof window.google.accounts.id.disableAutoSelect === 'function') {
      try {
        window.google.accounts.id.disableAutoSelect();
      } catch (e) {
        // Bỏ qua
      }
    }

    if (TokenStore) {
      TokenStore.clearAccessToken();
      TokenStore.clearRefreshToken().catch(function () {});
    }

    lsRemove(KEYS.loggedIn);
    lsRemove(KEYS.lastSynced);
    lsRemove(KEYS.lastAutoSync);
    lsRemove(KEYS.lastCloudUpdatedAt);
    lsRemove(KEYS.conflictPending);
    emitSyncEvent({ type: 'logout' });
  }

  /* ===================== GOOGLE DRIVE APPDATA API ===================== */

  function parseDriveError(response) {
    return response.text().then(function (raw) {
      try {
        var data = JSON.parse(raw);
        return (data && data.error && data.error.message) || response.statusText || 'Lỗi Google Drive API';
      } catch (e) {
        return raw || response.statusText || 'Lỗi Google Drive API';
      }
    }).catch(function () {
      return response.statusText || 'Lỗi Google Drive API';
    });
  }

  function findBackupFile(token) {
    var query = "name='" + CFG.backupFileName + "' and 'appDataFolder' in parents and trashed=false";
    var url = 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(query)
      + '&spaces=appDataFolder&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc';
    return fetch(url, {
      headers: { Authorization: 'Bearer ' + token }
    }).then(function (res) {
      if (!res.ok) {
        return parseDriveError(res).then(function (msg) {
          throw new Error('Không thể tìm bản sao lưu trên Drive: ' + msg);
        });
      }
      return res.json();
    }).then(function (data) {
      return (data && Array.isArray(data.files) && data.files.length > 0) ? data.files[0] : null;
    });
  }

  function downloadEnvelope(token) {
    return findBackupFile(token).then(function (fileInfo) {
      if (!fileInfo) return null;
      var url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileInfo.id) + '?alt=media';
      return fetch(url, {
        headers: { Authorization: 'Bearer ' + token }
      }).then(function (res) {
        if (!res.ok) {
          return parseDriveError(res).then(function (msg) {
            throw new Error('Không thể tải bản sao lưu từ Drive: ' + msg);
          });
        }
        return res.json();
      }).then(function (envelope) {
        return {
          fileId: fileInfo.id,
          modifiedTime: fileInfo.modifiedTime || (envelope && envelope.updatedAt) || null,
          size: fileInfo.size || null,
          envelope: envelope
        };
      });
    });
  }

  function uploadEnvelope(token, envelope, existingFileId) {
    var content = JSON.stringify(envelope, null, 2);
    if (existingFileId) {
      var patchUrl = 'https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(existingFileId) + '?uploadType=media';
      return fetch(patchUrl, {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json; charset=UTF-8'
        },
        body: content
      }).then(function (res) {
        if (!res.ok) {
          return parseDriveError(res).then(function (msg) {
            throw new Error('Cập nhật bản sao lưu lên Drive thất bại: ' + msg);
          });
        }
        return res.json();
      });
    }

    var boundary = 'lich_gac_boundary_' + Date.now().toString(36);
    var metadata = JSON.stringify({
      name: CFG.backupFileName,
      parents: ['appDataFolder']
    });
    var multipartBody = ''
      + '--' + boundary + '\r\n'
      + 'Content-Type: application/json; charset=UTF-8\r\n\r\n'
      + metadata + '\r\n'
      + '--' + boundary + '\r\n'
      + 'Content-Type: application/json; charset=UTF-8\r\n\r\n'
      + content + '\r\n'
      + '--' + boundary + '--';

    return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'multipart/related; boundary=' + boundary
      },
      body: multipartBody
    }).then(function (res) {
      if (!res.ok) {
        return parseDriveError(res).then(function (msg) {
          throw new Error('Tạo bản sao lưu mới trên Drive thất bại: ' + msg);
        });
      }
      return res.json();
    });
  }

  /* ===================== HIGH-LEVEL ENCRYPTED SYNC ===================== */

  function requireReadyAndPassphrase(passphrase) {
    if (!isEnvironmentSupported()) {
      return Promise.reject(new Error(getEnvironmentReason()));
    }
    if (!isOnline()) {
      return Promise.reject(new Error('Đang ngoại tuyến. Vui lòng kết nối mạng rồi thử lại.'));
    }
    var minLen = CFG.minPassphraseLength || 6;
    if (typeof passphrase !== 'string' || passphrase.length < minLen) {
      return Promise.reject(new Error('Vui lòng nhập mật khẩu mã hóa (tối thiểu ' + minLen + ' ký tự).'));
    }
    return ensureValidToken().then(function (token) {
      if (!token) {
        throw new Error('Phiên Google Drive đã hết hạn hoặc chưa đăng nhập. Vui lòng bấm Kết nối lại.');
      }
      return token;
    });
  }

  function isStateUntouchedDefault(state) {
    if (!state || typeof state !== 'object') return true;
    var months = Object.keys(state.schedules || {});
    var absences = Array.isArray(state.absences) ? state.absences : [];
    return months.length === 0 && absences.length === 0 && !lsGet(KEYS.localUpdatedAt);
  }

  function buildMetaSummary(state) {
    return {
      appVersion: Constants.APP_VERSION || '1.4.0',
      monthsCount: Object.keys((state && state.schedules) || {}).length,
      personnelCount: Array.isArray(state && state.personnel) ? state.personnel.length : 0
    };
  }

  function pushEncryptedState(state, passphrase, knownFileId) {
    if (runtime.busy) {
      return Promise.reject(new Error('Đang có tiến trình đồng bộ khác chạy, vui lòng đợi giây lát.'));
    }

    return beginManualSync().then(function () {
      runtime.busy = true;
      emitSyncEvent({ type: 'busy', busy: true });

      var nowIso = new Date().toISOString();
      var tokenRef = null;

      return requireReadyAndPassphrase(passphrase).then(function (token) {
        tokenRef = token;
        return Crypto.encryptJSON(state, passphrase, {
          updatedAt: nowIso,
          meta: buildMetaSummary(state),
          minLength: CFG.minPassphraseLength || 6
        });
      }).then(function (envelope) {
        var fileIdPromise = knownFileId ? Promise.resolve(knownFileId) : findBackupFile(tokenRef).then(function (f) { return f ? f.id : null; });
        return fileIdPromise.then(function (fileId) {
          return uploadEnvelope(tokenRef, envelope, fileId).then(function (uploaded) {
            lsSet(KEYS.lastSynced, nowIso);
            lsSet(KEYS.lastAutoSync, String(Date.now()));
            lsSet(KEYS.lastCloudUpdatedAt, nowIso);
            lsSet(KEYS.localUpdatedAt, nowIso);
            lsSet(KEYS.unsynced, 'false');
            lsRemove(KEYS.conflictPending);
            return {
              action: 'pushed',
              updatedAt: nowIso,
              fileId: (uploaded && uploaded.id) || fileId,
              meta: envelope.meta
            };
          });
        });
      });
    }).finally(function () {
      runtime.busy = false;
      endManualSync();
      emitSyncEvent({ type: 'idle', busy: false });
    });
  }

  function pullEncryptedState(passphrase, preloadedCloud) {
    if (runtime.busy) {
      return Promise.reject(new Error('Đang có tiến trình đồng bộ khác chạy, vui lòng đợi giây lát.'));
    }

    return beginManualSync().then(function () {
      runtime.busy = true;
      emitSyncEvent({ type: 'busy', busy: true });

      return requireReadyAndPassphrase(passphrase).then(function (token) {
        return preloadedCloud ? Promise.resolve(preloadedCloud) : downloadEnvelope(token);
      }).then(function (cloud) {
        if (!cloud || !cloud.envelope) {
          throw new Error('Chưa có bản sao lưu nào của Lịch Gác trên Google Drive.');
        }
        return Crypto.decryptJSON(cloud.envelope, passphrase).then(function (rawState) {
          if (!rawState || typeof rawState !== 'object' || !Array.isArray(rawState.personnel)) {
            throw new Error('Dữ liệu giải mã không đúng cấu trúc trạng thái Lịch Gác.');
          }
          var cleanState = State.sanitizeState(rawState);
          var cloudUpdatedAt = (cloud.envelope && cloud.envelope.updatedAt) || cloud.modifiedTime || new Date().toISOString();
          var nowIso = new Date().toISOString();
          lsSet(KEYS.lastSynced, nowIso);
          lsSet(KEYS.lastAutoSync, String(Date.now()));
          lsSet(KEYS.lastCloudUpdatedAt, cloudUpdatedAt);
          lsSet(KEYS.localUpdatedAt, cloudUpdatedAt);
          lsSet(KEYS.unsynced, 'false');
          lsRemove(KEYS.conflictPending);
          return {
            action: 'pulled',
            state: cleanState,
            updatedAt: cloudUpdatedAt,
            meta: (cloud.envelope && cloud.envelope.meta) || {}
          };
        });
      });
    }).finally(function () {
      runtime.busy = false;
      endManualSync();
      emitSyncEvent({ type: 'idle', busy: false });
    });
  }

  /**
   * Đồng bộ thông minh 1 chạm (Thủ công — luôn ưu tiên cao hơn Auto-Sync nền và bỏ qua throttle 1 giờ):
   * - Kiểm tra bản trên Drive -> tự đẩy / tự tải / báo đã đồng bộ / hoặc trả về 'conflict' để người dùng chọn.
   */
  function smartSync(state, passphrase) {
    if (runtime.busy) {
      return Promise.reject(new Error('Đang có tiến trình đồng bộ khác chạy, vui lòng đợi giây lát.'));
    }

    return beginManualSync().then(function () {
      runtime.busy = true;
      emitSyncEvent({ type: 'busy', busy: true });

      var tokenRef = null;
      var cloudRef = null;

      return requireReadyAndPassphrase(passphrase).then(function (token) {
        tokenRef = token;
        return downloadEnvelope(token);
      }).then(function (cloud) {
        cloudRef = cloud;
        var cloudUpdatedAt = cloud ? ((cloud.envelope && cloud.envelope.updatedAt) || cloud.modifiedTime) : null;
        var decision = classifySyncAction({
          hasCloud: Boolean(cloud && cloud.envelope),
          cloudUpdatedAt: cloudUpdatedAt,
          lastCloudUpdatedAt: lsGet(KEYS.lastCloudUpdatedAt),
          localUpdatedAt: lsGet(KEYS.localUpdatedAt),
          hasUnsyncedLocal: lsGet(KEYS.unsynced) === 'true',
          isLocalUntouched: isStateUntouchedDefault(state)
        });

        if (decision.action === 'up_to_date') {
          var nowIso = new Date().toISOString();
          lsSet(KEYS.lastSynced, nowIso);
          lsSet(KEYS.lastAutoSync, String(Date.now()));
          lsRemove(KEYS.conflictPending);
          return { action: 'up_to_date', updatedAt: cloudUpdatedAt };
        }

        if (decision.action === 'conflict') {
          return {
            action: 'conflict',
            reason: decision.reason,
            cloud: {
              fileId: cloud.fileId,
              updatedAt: cloudUpdatedAt,
              meta: (cloud.envelope && cloud.envelope.meta) || {},
              raw: cloud
            },
            local: {
              updatedAt: lsGet(KEYS.localUpdatedAt) || null,
              meta: buildMetaSummary(state)
            }
          };
        }

        if (decision.action === 'push') {
          var pushIso = new Date().toISOString();
          return Crypto.encryptJSON(state, passphrase, {
            updatedAt: pushIso,
            meta: buildMetaSummary(state),
            minLength: CFG.minPassphraseLength || 6
          }).then(function (envelope) {
            return uploadEnvelope(tokenRef, envelope, cloudRef ? cloudRef.fileId : null).then(function (uploaded) {
              lsSet(KEYS.lastSynced, pushIso);
              lsSet(KEYS.lastAutoSync, String(Date.now()));
              lsSet(KEYS.lastCloudUpdatedAt, pushIso);
              lsSet(KEYS.localUpdatedAt, pushIso);
              lsSet(KEYS.unsynced, 'false');
              lsRemove(KEYS.conflictPending);
              return {
                action: 'pushed',
                updatedAt: pushIso,
                fileId: (uploaded && uploaded.id) || (cloudRef && cloudRef.fileId) || null,
                meta: envelope.meta
              };
            });
          });
        }

        // decision.action === 'pull'
        return Crypto.decryptJSON(cloud.envelope, passphrase).then(function (rawState) {
          if (!rawState || typeof rawState !== 'object' || !Array.isArray(rawState.personnel)) {
            throw new Error('Dữ liệu giải mã không đúng cấu trúc trạng thái Lịch Gác.');
          }
          var cleanState = State.sanitizeState(rawState);
          var pullIso = new Date().toISOString();
          lsSet(KEYS.lastSynced, pullIso);
          lsSet(KEYS.lastAutoSync, String(Date.now()));
          lsSet(KEYS.lastCloudUpdatedAt, cloudUpdatedAt || pullIso);
          lsSet(KEYS.localUpdatedAt, cloudUpdatedAt || pullIso);
          lsSet(KEYS.unsynced, 'false');
          lsRemove(KEYS.conflictPending);
          return {
            action: 'pulled',
            state: cleanState,
            updatedAt: cloudUpdatedAt || pullIso,
            meta: (cloud.envelope && cloud.envelope.meta) || {}
          };
        });
      });
    }).finally(function () {
      runtime.busy = false;
      endManualSync();
      emitSyncEvent({ type: 'idle', busy: false });
    });
  }

  /**
   * Auto-Sync chạy ngầm (tối thiểu 1 giờ/lần, không bật popup, nhường quyền ngay nếu người dùng bấm Sync thủ công,
   * dừng an toàn và bật cảnh báo khi phát hiện xung đột 2 chiều).
   */
  function runBackgroundAutoSync(getStateFn, onPulledFn) {
    if (!shouldRunBackgroundAutoSync()) {
      return Promise.resolve({ skipped: true, reason: 'not_due_or_not_ready' });
    }

    var passphrase = getSavedPassphrase();
    runtime.abortAutoSyncRequested = false;

    runtime.autoSyncPromise = ensureValidToken().then(function (token) {
      if (!token || runtime.abortAutoSyncRequested || runtime.manualSyncInProgress) {
        return { skipped: true, reason: 'preempted_or_no_token' };
      }

      return downloadEnvelope(token).then(function (cloud) {
        if (runtime.abortAutoSyncRequested || runtime.manualSyncInProgress) {
          return { skipped: true, reason: 'preempted_after_fetch' };
        }

        var currentState = typeof getStateFn === 'function' ? getStateFn() : null;
        if (!currentState) {
          return { skipped: true, reason: 'missing_state' };
        }

        var cloudUpdatedAt = cloud ? ((cloud.envelope && cloud.envelope.updatedAt) || cloud.modifiedTime) : null;
        var decision = classifySyncAction({
          hasCloud: Boolean(cloud && cloud.envelope),
          cloudUpdatedAt: cloudUpdatedAt,
          lastCloudUpdatedAt: lsGet(KEYS.lastCloudUpdatedAt),
          localUpdatedAt: lsGet(KEYS.localUpdatedAt),
          hasUnsyncedLocal: lsGet(KEYS.unsynced) === 'true',
          isLocalUntouched: isStateUntouchedDefault(currentState)
        });

        if (decision.action === 'up_to_date') {
          lsSet(KEYS.lastAutoSync, String(Date.now()));
          lsRemove(KEYS.conflictPending);
          return { skipped: false, synced: false, action: 'up_to_date' };
        }

        if (decision.action === 'conflict') {
          lsSet(KEYS.lastAutoSync, String(Date.now()));
          lsSet(KEYS.conflictPending, 'true');
          lsSet(KEYS.unsynced, 'true');
          emitSyncEvent({ type: 'auto-sync-conflict' });
          return { skipped: true, reason: 'conflict_needs_manual_review' };
        }

        if (decision.action === 'push') {
          var pushIso = new Date().toISOString();
          return Crypto.encryptJSON(currentState, passphrase, {
            updatedAt: pushIso,
            meta: buildMetaSummary(currentState),
            minLength: CFG.minPassphraseLength || 6
          }).then(function (envelope) {
            if (runtime.abortAutoSyncRequested || runtime.manualSyncInProgress) {
              return { skipped: true, reason: 'preempted_before_upload' };
            }
            return uploadEnvelope(token, envelope, cloud ? cloud.fileId : null).then(function () {
              lsSet(KEYS.lastSynced, pushIso);
              lsSet(KEYS.lastAutoSync, String(Date.now()));
              lsSet(KEYS.lastCloudUpdatedAt, pushIso);
              lsSet(KEYS.localUpdatedAt, pushIso);
              lsSet(KEYS.unsynced, 'false');
              lsRemove(KEYS.conflictPending);
              emitSyncEvent({ type: 'auto-sync-pushed', updatedAt: pushIso });
              return { synced: true, action: 'pushed', updatedAt: pushIso };
            });
          });
        }

        // decision.action === 'pull'
        return Crypto.decryptJSON(cloud.envelope, passphrase).then(function (rawState) {
          if (runtime.abortAutoSyncRequested || runtime.manualSyncInProgress) {
            return { skipped: true, reason: 'preempted_before_apply' };
          }
          if (!rawState || typeof rawState !== 'object' || !Array.isArray(rawState.personnel)) {
            return { skipped: true, reason: 'invalid_decrypted_state' };
          }
          var cleanState = State.sanitizeState(rawState);
          var pullIso = new Date().toISOString();
          lsSet(KEYS.lastSynced, pullIso);
          lsSet(KEYS.lastAutoSync, String(Date.now()));
          lsSet(KEYS.lastCloudUpdatedAt, cloudUpdatedAt || pullIso);
          lsSet(KEYS.localUpdatedAt, cloudUpdatedAt || pullIso);
          lsSet(KEYS.unsynced, 'false');
          lsRemove(KEYS.conflictPending);
          if (typeof onPulledFn === 'function') {
            onPulledFn(cleanState);
          }
          emitSyncEvent({ type: 'auto-sync-pulled', updatedAt: cloudUpdatedAt || pullIso });
          return { synced: true, action: 'pulled', updatedAt: cloudUpdatedAt || pullIso };
        });
      });
    }).catch(function (err) {
      return { skipped: true, error: err && err.message ? err.message : String(err) };
    }).finally(function () {
      runtime.autoSyncPromise = null;
      emitSyncEvent({ type: 'auto-sync-finished' });
    });

    return runtime.autoSyncPromise;
  }

  return {
    KEYS: KEYS,
    AUTO_SYNC_INTERVAL_MS: AUTO_SYNC_INTERVAL_MS,
    isEnvironmentSupported: isEnvironmentSupported,
    getEnvironmentReason: getEnvironmentReason,
    isWorkerAuthEnabled: isWorkerAuthEnabled,
    isConnected: isConnected,
    hasRefreshToken: hasRefreshToken,
    getAccessToken: getAccessToken,
    isRememberPassphrase: isRememberPassphrase,
    getSavedPassphrase: getSavedPassphrase,
    setPassphrase: setPassphrase,
    clearSavedPassphrase: clearSavedPassphrase,
    markLocalChanged: markLocalChanged,
    getStatus: getStatus,
    isAutoSyncDue: isAutoSyncDue,
    shouldRunBackgroundAutoSync: shouldRunBackgroundAutoSync,
    beginManualSync: beginManualSync,
    endManualSync: endManualSync,
    classifySyncAction: classifySyncAction,
    warmupWorker: warmupWorker,
    login: login,
    logout: logout,
    refreshTokenSilently: refreshTokenSilently,
    ensureValidToken: ensureValidToken,
    pushEncryptedState: pushEncryptedState,
    pullEncryptedState: pullEncryptedState,
    smartSync: smartSync,
    runBackgroundAutoSync: runBackgroundAutoSync
  };
});
