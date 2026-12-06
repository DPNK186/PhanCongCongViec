/**
 * crypto.js
 * Lớp mã hóa đầu-cuối (End-to-End Encryption) bằng Web Crypto API chuẩn trình duyệt & Node.js.
 * - Dẫn xuất khóa: PBKDF2-HMAC-SHA256 (mặc định 600.000 vòng lặp, salt ngẫu nhiên 16 bytes + domain separation)
 * - Mã hóa xác thực: AES-256-GCM (IV ngẫu nhiên 12 bytes, tự phát hiện sai mật khẩu / sửa đổi dữ liệu)
 * - Tương thích ngược giải mã gói tin LG-ENC-V1 cũ và nâng cấp sang LG-ENC-V2 khi sao lưu mới.
 * - Không phụ thuộc thư viện ngoài; tương thích UMD (window.GuardApp.Crypto & module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.Crypto = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ENVELOPE_APP = 'lich-gac-dpne03';
  var ENVELOPE_FORMAT_V1 = 'LG-ENC-V1';
  var ENVELOPE_FORMAT = 'LG-ENC-V2';
  var DOMAIN_SEPARATOR = 'lich-gac-dpne03::e2ee::v2::';
  var KDF_NAME = 'PBKDF2-SHA256';
  var ALG_NAME = 'AES-256-GCM';
  var DEFAULT_ITERATIONS = 600000;
  var MIN_ITERATIONS = 1000;
  var MAX_ITERATIONS = 2000000;
  var SALT_BYTES = 16;
  var IV_BYTES = 12;

  function getCryptoImpl() {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
      return globalThis.crypto;
    }
    if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
      return window.crypto;
    }
    if (typeof self !== 'undefined' && self.crypto && self.crypto.subtle) {
      return self.crypto;
    }
    if (typeof require === 'function') {
      try {
        var nodeCrypto = require('crypto');
        if (nodeCrypto && nodeCrypto.webcrypto && nodeCrypto.webcrypto.subtle) {
          return nodeCrypto.webcrypto;
        }
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  function isSupported() {
    var c = getCryptoImpl();
    return Boolean(c && c.subtle && typeof c.getRandomValues === 'function');
  }

  function encodeUTF8(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(String(str));
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(String(str), 'utf8'));
    }
    throw new Error('Trình duyệt không hỗ trợ TextEncoder.');
  }

  function decodeUTF8(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('utf8');
    }
    throw new Error('Trình duyệt không hỗ trợ TextDecoder.');
  }

  function bytesToBase64(uint8) {
    if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
      return Buffer.from(uint8).toString('base64');
    }
    var CHUNK = 0x8000;
    var parts = [];
    for (var i = 0; i < uint8.length; i += CHUNK) {
      var sub = uint8.subarray(i, i + CHUNK);
      parts.push(String.fromCharCode.apply(null, sub));
    }
    return btoa(parts.join(''));
  }

  function base64ToBytes(b64) {
    if (typeof b64 !== 'string' || !b64.trim()) {
      throw new Error('Chuỗi Base64 không hợp lệ.');
    }
    if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function createCryptoError(message, code) {
    var err = new Error(message);
    err.code = code || 'CRYPTO_ERROR';
    return err;
  }

  function isEncryptedEnvelope(obj) {
    return Boolean(
      obj &&
      typeof obj === 'object' &&
      (obj.format === ENVELOPE_FORMAT || obj.format === ENVELOPE_FORMAT_V1) &&
      obj.alg === ALG_NAME &&
      typeof obj.salt === 'string' &&
      typeof obj.iv === 'string' &&
      typeof obj.ciphertext === 'string'
    );
  }

  function buildKeyMaterial(passphrase, useDomainSeparation) {
    return useDomainSeparation ? (DOMAIN_SEPARATOR + String(passphrase)) : String(passphrase);
  }

  function deriveAesKey(cryptoImpl, passphrase, saltBytes, iterations, usages, useDomainSeparation) {
    var passBytes = encodeUTF8(buildKeyMaterial(passphrase, useDomainSeparation));
    return cryptoImpl.subtle.importKey(
      'raw',
      passBytes,
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    ).then(function (baseKey) {
      return cryptoImpl.subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt: saltBytes,
          iterations: iterations,
          hash: 'SHA-256'
        },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        usages
      );
    });
  }

  /**
   * Mã hóa một đối tượng JSON bất kỳ thành gói tin LG-ENC-V2 (600.000 vòng PBKDF2 + domain separation).
   * @param {Object} payloadObj - Dữ liệu trạng thái cần mã hóa
   * @param {string} passphrase - Mật khẩu đồng bộ do người dùng nhập
   * @param {Object} [options] - { iterations, updatedAt, meta, minLength, legacyV1 }
   * @returns {Promise<Object>} Gói tin mã hóa JSON sẵn sàng tải lên Google Drive
   */
  function encryptJSON(payloadObj, passphrase, options) {
    var opts = options || {};
    var cryptoImpl = getCryptoImpl();
    if (!cryptoImpl) {
      return Promise.reject(createCryptoError(
        'Trình duyệt không hỗ trợ Web Crypto API (yêu cầu HTTPS hoặc localhost).',
        'CRYPTO_UNSUPPORTED'
      ));
    }

    var minLen = typeof opts.minLength === 'number' ? opts.minLength : 6;
    if (typeof passphrase !== 'string' || passphrase.length < minLen) {
      return Promise.reject(createCryptoError(
        'Mật khẩu mã hóa phải có ít nhất ' + minLen + ' ký tự.',
        'INVALID_PASSPHRASE'
      ));
    }

    var iterations = Number(opts.iterations) || DEFAULT_ITERATIONS;
    if (!isFinite(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
      iterations = DEFAULT_ITERATIONS;
    }

    var useDomainSep = !opts.legacyV1;
    var format = useDomainSep ? ENVELOPE_FORMAT : ENVELOPE_FORMAT_V1;

    var plaintextBytes;
    try {
      plaintextBytes = encodeUTF8(JSON.stringify(payloadObj));
    } catch (e) {
      return Promise.reject(createCryptoError('Không thể tuần tự hóa dữ liệu JSON: ' + e.message, 'SERIALIZE_ERROR'));
    }

    var salt = new Uint8Array(SALT_BYTES);
    var iv = new Uint8Array(IV_BYTES);
    cryptoImpl.getRandomValues(salt);
    cryptoImpl.getRandomValues(iv);

    return deriveAesKey(cryptoImpl, passphrase, salt, iterations, ['encrypt'], useDomainSep).then(function (aesKey) {
      return cryptoImpl.subtle.encrypt(
        { name: 'AES-GCM', iv: iv },
        aesKey,
        plaintextBytes
      );
    }).then(function (cipherBuffer) {
      return {
        app: ENVELOPE_APP,
        format: format,
        kdf: KDF_NAME,
        iterations: iterations,
        domainSeparated: useDomainSep,
        alg: ALG_NAME,
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv),
        ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
        updatedAt: opts.updatedAt || new Date().toISOString(),
        meta: opts.meta && typeof opts.meta === 'object' ? opts.meta : {}
      };
    });
  }

  /**
   * Giải mã gói tin LG-ENC-V2 (hoặc LG-ENC-V1 cũ) về lại đối tượng JSON gốc.
   * @param {Object|string} envelopeOrJson - Đối tượng gói tin mã hóa hoặc chuỗi JSON
   * @param {string} passphrase - Mật khẩu đồng bộ
   * @returns {Promise<Object>} Đối tượng dữ liệu gốc sau khi giải mã
   */
  function decryptJSON(envelopeOrJson, passphrase) {
    var cryptoImpl = getCryptoImpl();
    if (!cryptoImpl) {
      return Promise.reject(createCryptoError(
        'Trình duyệt không hỗ trợ Web Crypto API (yêu cầu HTTPS hoặc localhost).',
        'CRYPTO_UNSUPPORTED'
      ));
    }

    if (typeof passphrase !== 'string' || !passphrase) {
      return Promise.reject(createCryptoError(
        'Vui lòng nhập mật khẩu mã hóa để giải mã bản sao lưu.',
        'MISSING_PASSPHRASE'
      ));
    }

    var envelope = envelopeOrJson;
    if (typeof envelopeOrJson === 'string') {
      try {
        envelope = JSON.parse(envelopeOrJson);
      } catch (e) {
        return Promise.reject(createCryptoError('Tệp sao lưu không phải JSON hợp lệ.', 'INVALID_ENVELOPE'));
      }
    }

    if (!isEncryptedEnvelope(envelope)) {
      return Promise.reject(createCryptoError(
        'Định dạng tệp sao lưu mã hóa không hợp lệ (yêu cầu LG-ENC-V1/V2 / AES-256-GCM).',
        'INVALID_ENVELOPE'
      ));
    }

    var iterations = Number(envelope.iterations);
    if (!isFinite(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
      return Promise.reject(createCryptoError('Tham số PBKDF2 không hợp lệ.', 'INVALID_ENVELOPE'));
    }

    var useDomainSep = envelope.format === ENVELOPE_FORMAT || envelope.domainSeparated === true;

    var saltBytes;
    var ivBytes;
    var cipherBytes;
    try {
      saltBytes = base64ToBytes(envelope.salt);
      ivBytes = base64ToBytes(envelope.iv);
      cipherBytes = base64ToBytes(envelope.ciphertext);
    } catch (e) {
      return Promise.reject(createCryptoError('Dữ liệu mã hóa Base64 bị hỏng.', 'CORRUPTED_DATA'));
    }

    if (saltBytes.length < 8 || ivBytes.length !== IV_BYTES || cipherBytes.length < 16) {
      return Promise.reject(createCryptoError('Kích thước salt/IV/ciphertext không hợp lệ.', 'CORRUPTED_DATA'));
    }

    return deriveAesKey(cryptoImpl, passphrase, saltBytes, iterations, ['decrypt'], useDomainSep).then(function (aesKey) {
      return cryptoImpl.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBytes },
        aesKey,
        cipherBytes
      );
    }).catch(function () {
      throw createCryptoError(
        'Giải mã thất bại: Sai mật khẩu mã hóa hoặc tệp sao lưu trên Drive bị hỏng.',
        'WRONG_PASSPHRASE_OR_CORRUPTED'
      );
    }).then(function (plainBuffer) {
      try {
        var jsonStr = decodeUTF8(new Uint8Array(plainBuffer));
        return JSON.parse(jsonStr);
      } catch (e) {
        throw createCryptoError('Dữ liệu sau khi giải mã không phải JSON hợp lệ.', 'CORRUPTED_DATA');
      }
    });
  }

  return {
    ENVELOPE_APP: ENVELOPE_APP,
    ENVELOPE_FORMAT: ENVELOPE_FORMAT,
    ENVELOPE_FORMAT_V1: ENVELOPE_FORMAT_V1,
    DOMAIN_SEPARATOR: DOMAIN_SEPARATOR,
    KDF_NAME: KDF_NAME,
    ALG_NAME: ALG_NAME,
    DEFAULT_ITERATIONS: DEFAULT_ITERATIONS,
    isSupported: isSupported,
    isEncryptedEnvelope: isEncryptedEnvelope,
    encryptJSON: encryptJSON,
    decryptJSON: decryptJSON
  };
});
