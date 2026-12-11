/**
 * tokenStore.js
 * Lưu trữ Token bảo mật cho Offline PWA theo IETF OAuth 2.0 Patterns C & D:
 * - Pattern C: Access Token chỉ giữ trong RAM (in-memory closure), không ghi xuống localStorage/sessionStorage.
 * - Pattern D: Refresh Token mã hóa bằng WebCrypto AES-256-GCM (CryptoKey non-extractable)
 *   trong IndexedDB riêng biệt (GuardSchedulerAuthVault).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants.js'));
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.TokenStore = factory(root.GuardApp.Constants);
  }
})(typeof self !== 'undefined' ? self : this, function (Constants) {
  'use strict';

  var CFG = (Constants && Constants.SYNC_CONFIG) || {};
  var PREFIX = CFG.storagePrefix || 'lich_gac_gd_';

  var VAULT_DB_NAME = 'GuardSchedulerAuthVault';
  var VAULT_STORE_NAME = 'vault';
  var VAULT_KEY_ID = 'aes_key';
  var VAULT_TOKEN_ID = 'refresh_token_enc';

  var HAS_REFRESH_VAULT_KEY = PREFIX + 'has_refresh_vault';
  var LEGACY_ACCESS_TOKEN_KEY = PREFIX + 'access_token';
  var LEGACY_EXPIRES_AT_KEY = PREFIX + 'token_expires_at';
  var LEGACY_REFRESH_TOKEN_KEY = PREFIX + 'refresh_token';

  var KEYS = {
    hasRefreshVault: HAS_REFRESH_VAULT_KEY,
    legacyAccessToken: LEGACY_ACCESS_TOKEN_KEY,
    legacyExpiresAt: LEGACY_EXPIRES_AT_KEY,
    legacyRefreshToken: LEGACY_REFRESH_TOKEN_KEY
  };

  // Pattern C: Access Token chỉ tồn tại trong bộ nhớ RAM của module
  var inMemoryAccessToken = null;
  var inMemoryExpiresAt = 0;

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
      // Bỏ qua nếu localStorage không khả dụng
    }
  }

  function lsRemove(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (e) {
      // Bỏ qua nếu localStorage không khả dụng
    }
  }

  function removeLegacyAccessKeys() {
    lsRemove(LEGACY_ACCESS_TOKEN_KEY);
    lsRemove(LEGACY_EXPIRES_AT_KEY);
  }

  function isVaultSupported() {
    return (
      typeof window !== 'undefined' &&
      Boolean(window.crypto && window.crypto.subtle) &&
      typeof indexedDB !== 'undefined'
    );
  }

  function openVaultDB() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB không khả dụng'));
        return;
      }
      try {
        var req = indexedDB.open(VAULT_DB_NAME, 1);
        req.onupgradeneeded = function (event) {
          var db = event.target.result;
          if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
            db.createObjectStore(VAULT_STORE_NAME);
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error('Không mở được Auth Vault')); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function idbGet(db, key) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(VAULT_STORE_NAME, 'readonly');
        var store = tx.objectStore(VAULT_STORE_NAME);
        var req = store.get(key);
        req.onsuccess = function () { resolve(req.result !== undefined ? req.result : null); };
        req.onerror = function () { reject(req.error); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function idbSet(db, key, value) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
        var store = tx.objectStore(VAULT_STORE_NAME);
        var req = store.put(value, key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || req.error); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function idbDelete(db, keys) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
        var store = tx.objectStore(VAULT_STORE_NAME);
        for (var i = 0; i < keys.length; i++) {
          store.delete(keys[i]);
        }
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function getOrCreateVaultKey(db) {
    return idbGet(db, VAULT_KEY_ID).then(function (existingKey) {
      if (existingKey) return existingKey;
      return window.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // extractable: false — không thể xuất khóa ra JS ngay cả khi có XSS
        ['encrypt', 'decrypt']
      ).then(function (newKey) {
        return idbSet(db, VAULT_KEY_ID, newKey).then(function () {
          return newKey;
        });
      });
    });
  }

  function setAccessToken(token, expiresInSeconds) {
    var ttlSeconds = parseInt(expiresInSeconds, 10) || 3600;
    inMemoryAccessToken = token || null;
    inMemoryExpiresAt = token ? (Date.now() + ttlSeconds * 1000) : 0;
    removeLegacyAccessKeys();
  }

  function getAccessToken(nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    if (inMemoryAccessToken && inMemoryExpiresAt) {
      if ((now + 60000) < inMemoryExpiresAt) {
        return inMemoryAccessToken;
      }
    }
    return null;
  }

  function clearAccessToken() {
    inMemoryAccessToken = null;
    inMemoryExpiresAt = 0;
    removeLegacyAccessKeys();
  }

  function hasRefreshTokenSync() {
    return lsGet(HAS_REFRESH_VAULT_KEY) === 'true' || Boolean(lsGet(LEGACY_REFRESH_TOKEN_KEY));
  }

  function saveRefreshToken(refreshToken) {
    if (!refreshToken) return Promise.resolve(false);
    if (!isVaultSupported()) {
      return Promise.resolve(false);
    }

    var dbRef = null;
    return openVaultDB().then(function (db) {
      dbRef = db;
      return getOrCreateVaultKey(db);
    }).then(function (key) {
      var iv = window.crypto.getRandomValues(new Uint8Array(12));
      var encoded = new TextEncoder().encode(String(refreshToken));
      return window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        encoded
      ).then(function (encryptedBuffer) {
        return idbSet(dbRef, VAULT_TOKEN_ID, {
          iv: Array.prototype.slice.call(iv),
          ciphertext: Array.prototype.slice.call(new Uint8Array(encryptedBuffer))
        });
      });
    }).then(function () {
      lsSet(HAS_REFRESH_VAULT_KEY, 'true');
      lsRemove(LEGACY_REFRESH_TOKEN_KEY);
      return true;
    }).catch(function () {
      return false;
    }).finally(function () {
      if (dbRef) {
        try { dbRef.close(); } catch (e) {}
      }
    });
  }

  function getRefreshToken() {
    var legacyToken = lsGet(LEGACY_REFRESH_TOKEN_KEY);
    if (legacyToken) {
      return saveRefreshToken(legacyToken).then(function () {
        return legacyToken;
      });
    }

    if (!isVaultSupported()) {
      return Promise.resolve(null);
    }

    var dbRef = null;
    return openVaultDB().then(function (db) {
      dbRef = db;
      return Promise.all([
        idbGet(db, VAULT_KEY_ID),
        idbGet(db, VAULT_TOKEN_ID)
      ]);
    }).then(function (pair) {
      var key = pair[0];
      var payload = pair[1];
      if (!key || !payload || !payload.iv || !payload.ciphertext) {
        return null;
      }
      var iv = new Uint8Array(payload.iv);
      var ciphertext = new Uint8Array(payload.ciphertext);
      return window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        ciphertext
      ).then(function (decryptedBuffer) {
        return new TextDecoder().decode(decryptedBuffer) || null;
      });
    }).catch(function () {
      return null;
    }).finally(function () {
      if (dbRef) {
        try { dbRef.close(); } catch (e) {}
      }
    });
  }

  function clearRefreshToken() {
    lsRemove(HAS_REFRESH_VAULT_KEY);
    lsRemove(LEGACY_REFRESH_TOKEN_KEY);

    if (typeof indexedDB === 'undefined') {
      return Promise.resolve();
    }

    var dbRef = null;
    return openVaultDB().then(function (db) {
      dbRef = db;
      return idbDelete(db, [VAULT_TOKEN_ID, VAULT_KEY_ID]);
    }).catch(function () {
      // Bỏ qua lỗi dọn dẹp vault
    }).finally(function () {
      if (dbRef) {
        try { dbRef.close(); } catch (e) {}
      }
    });
  }

  function migrateLegacyTokens() {
    removeLegacyAccessKeys();
    var legacyRefresh = lsGet(LEGACY_REFRESH_TOKEN_KEY);
    if (!legacyRefresh) {
      return Promise.resolve(false);
    }
    return saveRefreshToken(legacyRefresh);
  }

  return {
    VAULT_DB_NAME: VAULT_DB_NAME,
    KEYS: KEYS,
    isVaultSupported: isVaultSupported,
    setAccessToken: setAccessToken,
    getAccessToken: getAccessToken,
    clearAccessToken: clearAccessToken,
    hasRefreshTokenSync: hasRefreshTokenSync,
    saveRefreshToken: saveRefreshToken,
    getRefreshToken: getRefreshToken,
    clearRefreshToken: clearRefreshToken,
    migrateLegacyTokens: migrateLegacyTokens
  };
});
