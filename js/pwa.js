/**
 * pwa.js
 * Quản lý Service Worker, banner tự động tải lại sau 3 giây khi có bản cập nhật mới,
 * và banner gợi ý Lưu trang (iOS Safari) / Lưu ứng dụng (Android Chrome).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GuardApp = root.GuardApp || {};
    root.GuardApp.PWA = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DISMISS_KEY = 'lich_gac_install_dismiss_ts';
  var DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  var swRegistration = null;
  var deferredPrompt = null;
  var updateTimerId = null;
  var reloading = false;
  var hadController = false;

  function isStandalone() {
    if (typeof window === 'undefined') return false;
    var mq = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    return Boolean(mq || window.navigator.standalone === true);
  }

  function isIOS() {
    if (typeof navigator === 'undefined') return false;
    var ua = navigator.userAgent || '';
    var iOSDevice = /iPad|iPhone|iPod/i.test(ua);
    var iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return iOSDevice || iPadOS;
  }

  function isAndroid() {
    if (typeof navigator === 'undefined') return false;
    return /Android/i.test(navigator.userAgent || '');
  }

  function isSupportedOrigin() {
    if (typeof location === 'undefined') return false;
    return location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  }

  function wasRecentlyDismissed() {
    try {
      var ts = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return ts > 0 && (Date.now() - ts) < DISMISS_TTL_MS;
    } catch (e) {
      return false;
    }
  }

  function rememberDismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch (e) {
      // Bỏ qua nếu bị chặn storage
    }
  }

  function activateWaitingAndReload(worker) {
    if (reloading) return;
    hadController = true;
    if (worker) {
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch (e) {
        window.location.reload();
      }
      // Fallback nếu controllerchange không kích hoạt kịp
      setTimeout(function () {
        if (!reloading) {
          reloading = true;
          window.location.reload();
        }
      }, 900);
    } else {
      reloading = true;
      window.location.reload();
    }
  }

  function showUpdateBanner(waitingWorker) {
    var banner = document.getElementById('pwa-update-banner');
    if (!banner) return;

    var seconds = 3;
    banner.innerHTML = ''
      + '<div class="pwa-banner-inner">'
      + '  <span class="pwa-banner-text">Đã có phiên bản mới! Ứng dụng sẽ tự động tải lại sau <strong id="pwa-countdown">3</strong> giây...</span>'
      + '  <button type="button" class="btn btn-sm btn-primary" id="btn-pwa-reload-now">Tải lại ngay</button>'
      + '</div>';
    banner.classList.remove('hidden');

    var btnNow = document.getElementById('btn-pwa-reload-now');
    if (btnNow) {
      btnNow.addEventListener('click', function () {
        if (updateTimerId) {
          clearInterval(updateTimerId);
          updateTimerId = null;
        }
        activateWaitingAndReload(waitingWorker);
      });
    }

    if (updateTimerId) clearInterval(updateTimerId);
    updateTimerId = setInterval(function () {
      seconds -= 1;
      var cd = document.getElementById('pwa-countdown');
      if (cd) cd.textContent = String(Math.max(0, seconds));
      if (seconds <= 0) {
        clearInterval(updateTimerId);
        updateTimerId = null;
        activateWaitingAndReload(waitingWorker);
      }
    }, 1000);
  }

  function hideInstallBanner() {
    var banner = document.getElementById('pwa-install-banner');
    if (banner) banner.classList.add('hidden');
  }

  function showInstallBanner(mode, forceShow) {
    if (isStandalone()) return;
    if (!forceShow && wasRecentlyDismissed()) return;
    var banner = document.getElementById('pwa-install-banner');
    if (!banner) return;

    var textHtml = '';
    var actionBtnHtml = '';

    if (mode === 'android-prompt') {
      textHtml = '<strong>Lưu ứng dụng Lịch Gác (ĐPNE03)</strong> vào màn hình chính để mở nhanh và dùng ngoại tuyến.';
      actionBtnHtml = '<button type="button" class="btn btn-sm btn-primary" id="btn-pwa-install-now">Lưu ứng dụng</button>';
    } else if (mode === 'ios-guide') {
      textHtml = '<strong>Lưu trang Lịch Gác trên iOS:</strong> Bấm nút <strong>Chia sẻ (Share)</strong> trên Safari, rồi chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.';
    } else if (mode === 'android-guide') {
      textHtml = '<strong>Lưu ứng dụng trên Android:</strong> Mở menu <strong>&#8942;</strong> của trình duyệt, rồi chọn <strong>Cài đặt ứng dụng</strong> hoặc <strong>Thêm vào MH chính</strong>.';
    } else {
      return;
    }

    banner.innerHTML = ''
      + '<div class="pwa-install-card">'
      + '  <img src="./assets/icon.svg" alt="Lịch Gác" width="36" height="36" decoding="async" class="pwa-install-icon">'
      + '  <div class="pwa-install-copy">' + textHtml + '</div>'
      + '  <div class="pwa-install-actions">'
      + actionBtnHtml
      + '    <button type="button" class="btn btn-sm btn-secondary" id="btn-pwa-dismiss">' + (mode === 'android-prompt' ? 'Để sau' : 'Đã hiểu') + '</button>'
      + '  </div>'
      + '</div>';
    banner.classList.remove('hidden');

    var installBtn = document.getElementById('btn-pwa-install-now');
    if (installBtn) {
      installBtn.addEventListener('click', function () {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () {
          deferredPrompt = null;
          hideInstallBanner();
        }).catch(function () {
          hideInstallBanner();
        });
      });
    }

    var dismissBtn = document.getElementById('btn-pwa-dismiss');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        rememberDismiss();
        hideInstallBanner();
      });
    }
  }

  function registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !isSupportedOrigin()) {
      return;
    }

    hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (!reloading) {
        reloading = true;
        window.location.reload();
      }
    });

    navigator.serviceWorker.register('./sw.js').then(function (reg) {
      swRegistration = reg;

      if (reg.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(reg.waiting);
      }

      reg.addEventListener('updatefound', function () {
        var newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', function () {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner(newWorker);
          }
        });
      });

      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && swRegistration) {
          swRegistration.update().catch(function () {});
        }
      });
    }).catch(function () {
      // Bỏ qua nếu môi trường không hỗ trợ SW
    });
  }

  function checkForUpdates(callback) {
    if (!swRegistration) {
      if (callback) callback({ supported: false, hasUpdate: false });
      return;
    }
    swRegistration.update().then(function () {
      var hasWaiting = Boolean(swRegistration.waiting || swRegistration.installing);
      if (swRegistration.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(swRegistration.waiting);
      }
      if (callback) callback({ supported: true, hasUpdate: hasWaiting });
    }).catch(function () {
      if (callback) callback({ supported: true, hasUpdate: false });
    });
  }

  function triggerInstallOrGuide() {
    if (isStandalone()) return 'standalone';
    if (deferredPrompt) {
      showInstallBanner('android-prompt', true);
      return 'android-prompt';
    }
    if (isIOS()) {
      showInstallBanner('ios-guide', true);
      return 'ios-guide';
    }
    if (isAndroid()) {
      showInstallBanner('android-guide', true);
      return 'android-guide';
    }
    showInstallBanner('android-guide', true);
    return 'desktop-guide';
  }

  function getStatus() {
    return {
      standalone: isStandalone(),
      swSupported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator && isSupportedOrigin(),
      swRegistered: Boolean(swRegistration),
      canPromptInstall: Boolean(deferredPrompt),
      platform: isIOS() ? 'iOS' : (isAndroid() ? 'Android' : 'Desktop')
    };
  }

  function scheduleServiceWorkerRegistration() {
    function run() {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(registerServiceWorker, { timeout: 1500 });
      } else {
        setTimeout(registerServiceWorker, 800);
      }
    }
    if (typeof document !== 'undefined' && document.readyState === 'complete') {
      run();
    } else {
      window.addEventListener('load', run, { once: true });
    }
  }

  function init() {
    if (typeof window === 'undefined') return;
    scheduleServiceWorkerRegistration();

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      showInstallBanner('android-prompt', false);
    });

    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      hideInstallBanner();
    });

    if (!isStandalone()) {
      if (isIOS()) {
        showInstallBanner('ios-guide', false);
      } else if (isAndroid()) {
        // Nếu Android không bắn beforeinstallprompt ngay (vd trình duyệt khác Chrome), hiện hướng dẫn gọn sau 1.2s
        setTimeout(function () {
          if (!deferredPrompt && !isStandalone()) {
            showInstallBanner('android-guide', false);
          }
        }, 1200);
      }
    }
  }

  return {
    init: init,
    checkForUpdates: checkForUpdates,
    triggerInstallOrGuide: triggerInstallOrGuide,
    getStatus: getStatus
  };
});
