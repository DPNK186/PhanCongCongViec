#!/usr/bin/env node
/**
 * scripts/deploy.js
 * Cong cu deploy nhanh cho du an Lich Gac (DPNE03).
 * - Luon hoi version moi; bam Enter de giu nguyen version hien tai va git push.
 * - Neu nhap version moi: kiem tra tang tien chuan SemVer (1.2.3 -> 1.2.4 | 1.3.0 | 2.0.0),
 *   tu dong cap nhat tat ca vi tri version trong du an, chay kiem thu (node --check + verify.js),
 *   sau do git add -u, git commit va git push.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var readline = require('readline');
var cp = require('child_process');

var ROOT = path.resolve(__dirname, '..');

var JS_CHECK_FILES = [
  'sw.js',
  'js/constants.js',
  'js/icons.js',
  'js/state.js',
  'js/personnel.js',
  'js/scheduler.js',
  'js/advisory.js',
  'js/export.js',
  'js/crypto.js',
  'js/sync.js',
  'js/ui.js',
  'js/pwa.js',
  'js/app.js',
  'tests/verify.js'
];

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function getLocalTodayISO() {
  var d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function parseSemVer(str) {
  var clean = String(str || '').trim().replace(/^v/i, '');
  var m = /^(\d+)\.(\d+)\.(\d+)$/.exec(clean);
  if (!m) return null;
  return {
    raw: clean,
    major: parseInt(m[1], 10),
    minor: parseInt(m[2], 10),
    patch: parseInt(m[3], 10)
  };
}

function getAllowedNextVersions(cur) {
  return {
    patch: cur.major + '.' + cur.minor + '.' + (cur.patch + 1),
    minor: cur.major + '.' + (cur.minor + 1) + '.0',
    major: (cur.major + 1) + '.0.0'
  };
}

function isValidStepIncrease(curStr, nextStr) {
  var cur = parseSemVer(curStr);
  var next = parseSemVer(nextStr);
  if (!cur || !next) return false;
  var allowed = getAllowedNextVersions(cur);
  return next.raw === allowed.patch || next.raw === allowed.minor || next.raw === allowed.major;
}

function readCurrentVersion() {
  var constantsPath = path.join(ROOT, 'js', 'constants.js');
  var content = fs.readFileSync(constantsPath, 'utf8');
  var m = /var\s+APP_VERSION\s*=\s*'([^']+)'/.exec(content);
  if (!m) {
    throw new Error('Khong tim thay APP_VERSION trong js/constants.js');
  }
  return m[1].trim();
}

function updateFileRegex(relPath, replacements) {
  var fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return { file: relPath, changed: false, missing: true };
  var orig = fs.readFileSync(fullPath, 'utf8');
  var next = orig;
  for (var i = 0; i < replacements.length; i++) {
    next = next.replace(replacements[i].pattern, replacements[i].replace);
  }
  if (next !== orig) {
    fs.writeFileSync(fullPath, next, 'utf8');
    return { file: relPath, changed: true };
  }
  return { file: relPath, changed: false };
}

function bumpAllVersions(oldVer, newVer) {
  var today = getLocalTodayISO();
  var results = [];

  results.push(updateFileRegex('js/constants.js', [
    { pattern: /(var\s+APP_VERSION\s*=\s*')[^']+(')/, replace: '$1' + newVer + '$2' },
    { pattern: /(var\s+APP_RELEASE_DATE\s*=\s*')[^']+(')/, replace: '$1' + today + '$2' }
  ]));

  results.push(updateFileRegex('sw.js', [
    { pattern: /(var\s+CACHE_NAME\s*=\s*'lich-gac-dpne03-v)[^']+(')/, replace: '$1' + newVer + '$2' }
  ]));

  results.push(updateFileRegex('index.html', [
    { pattern: /(class="brand-subtitle">v)\d+\.\d+\.\d+(\s*·\s*ĐPNE03<\/p>)/, replace: '$1' + newVer + '$2' }
  ]));

  results.push(updateFileRegex('README.md', [
    { pattern: /(#\s+Lịch Gác\s*\(v)\d+\.\d+\.\d+(\s*·\s*ĐPNE03\))/, replace: '$1' + newVer + '$2' },
    { pattern: /(##\s+1\.\s+Tính năng nổi bật\s*\(v)\d+\.\d+\.\d+(\))/, replace: '$1' + newVer + '$2' }
  ]));

  results.push(updateFileRegex('GEMINI.md', [
    { pattern: /(-\s+\*\*Phiên bản hiện tại:\*\*\s*`v)\d+\.\d+\.\d+(`)/, replace: '$1' + newVer + '$2' }
  ]));

  return results;
}

function runCmd(cmd, args, opts) {
  var res = cp.spawnSync(cmd, args, Object.assign({
    cwd: ROOT,
    stdio: 'inherit',
    shell: false
  }, opts || {}));
  return res.status === 0;
}

function runCmdCapture(cmd, args) {
  var res = cp.spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: false
  });
  return {
    ok: res.status === 0,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim()
  };
}

function runChecks() {
  console.log('\n[1/3] Kiem tra cu phap JS (node --check)...');
  for (var i = 0; i < JS_CHECK_FILES.length; i++) {
    var rel = JS_CHECK_FILES[i];
    if (!runCmd(process.execPath, ['--check', rel])) {
      console.error('[LOI] Cu phap khong hop le tai: ' + rel);
      return false;
    }
  }
  console.log('      -> Tat ca ' + JS_CHECK_FILES.length + ' tep JS dat 100%.');

  console.log('[2/3] Chay bo kiem thu tu dong (node tests/verify.js)...');
  if (!runCmd(process.execPath, ['tests/verify.js'])) {
    console.error('[LOI] Co test case that bai. Huy deploy.');
    return false;
  }
  return true;
}

function ask(rl, question) {
  return new Promise(function (resolve) {
    rl.question(question, function (answer) {
      resolve(answer);
    });
  });
}

function main() {
  if (process.argv.indexOf('--self-test') !== -1) {
    var assert = require('assert');
    assert.strictEqual(isValidStepIncrease('1.2.3', '1.2.4'), true);
    assert.strictEqual(isValidStepIncrease('1.2.3', '1.3.0'), true);
    assert.strictEqual(isValidStepIncrease('1.2.3', '2.0.0'), true);
    assert.strictEqual(isValidStepIncrease('1.2.3', 'v1.2.4'), true);
    assert.strictEqual(isValidStepIncrease('1.2.3', '1.2.5'), false);
    assert.strictEqual(isValidStepIncrease('1.2.3', '1.3.1'), false);
    assert.strictEqual(isValidStepIncrease('1.2.3', '2.1.0'), false);
    assert.strictEqual(isValidStepIncrease('1.2.3', '1.2.3'), false);
    assert.strictEqual(isValidStepIncrease('1.2.3', '1.2.2'), false);
    console.log('[PASS] deploy.js SemVer self-test OK');
    process.exit(0);
  }

  var curVer = readCurrentVersion();
  var parsedCur = parseSemVer(curVer);
  if (!parsedCur) {
    console.error('[LOI] Version hien tai khong dung chuan SemVer: ' + curVer);
    process.exit(1);
  }
  var allowed = getAllowedNextVersions(parsedCur);
  var branchInfo = runCmdCapture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  var branch = branchInfo.ok ? branchInfo.stdout : 'unknown';

  console.log('====================================================');
  console.log('  DEPLOY NHANH - LICH GAC (DPNE03)');
  console.log('  Nhanh Git      : ' + branch);
  console.log('  Version hien tai: v' + curVer);
  console.log('  Goi y tang tien : ' + allowed.patch + ' (patch) | ' + allowed.minor + ' (minor) | ' + allowed.major + ' (major)');
  console.log('====================================================');

  var statusInfo = runCmdCapture('git', ['status', '--short']);
  if (statusInfo.stdout) {
    console.log('\nTrang thai thay doi hien tai:\n' + statusInfo.stdout);
  } else {
    console.log('\nTrang thai Git: sach (chua co thay doi chua commit).');
  }

  var rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  (async function () {
    try {
      var targetVer = curVer;
      var bumped = false;

      while (true) {
        var rawInput = await ask(rl, '\nNhap version moi (bam Enter de giu nguyen v' + curVer + '): ');
        var trimmed = rawInput.trim();
        if (!trimmed) {
          console.log('-> Giu nguyen version hien tai: v' + curVer);
          break;
        }
        var cleaned = trimmed.replace(/^v/i, '');
        if (!isValidStepIncrease(curVer, cleaned)) {
          console.log('[CANH BAO] Version "' + trimmed + '" khong dung quy tac tang tien tu v' + curVer + '!');
          console.log('           Chi chap nhan: ' + allowed.patch + ' | ' + allowed.minor + ' | ' + allowed.major);
          continue;
        }
        targetVer = cleaned;
        bumped = true;
        break;
      }

      if (bumped) {
        console.log('\nDang cap nhat version len v' + targetVer + ' trong toan bo ma nguon...');
        var updates = bumpAllVersions(curVer, targetVer);
        for (var u = 0; u < updates.length; u++) {
          if (updates[u].changed) {
            console.log('  [OK] ' + updates[u].file);
          }
        }
        var changelogPath = path.join(ROOT, 'CHANGELOG.md');
        if (fs.existsSync(changelogPath)) {
          var clText = fs.readFileSync(changelogPath, 'utf8');
          if (clText.indexOf('## [' + targetVer + ']') === -1) {
            console.log('  [LUU Y] CHANGELOG.md chua co muc ## [' + targetVer + ']. Ban co the bo sung sau neu can.');
          }
        }
      }

      if (!runChecks()) {
        rl.close();
        process.exit(1);
      }

      console.log('\n[3/3] Dong bo Git & Push...');
      // Chi stage cac tep da theo doi (-u) de tranh commit nham thu muc .agents/ hoac file nhay cam
      if (!runCmd('git', ['add', '-u'])) {
        rl.close();
        process.exit(1);
      }

      var stagedCheck = runCmdCapture('git', ['diff', '--cached', '--name-only']);
      if (stagedCheck.stdout) {
        var defaultMsg = bumped
          ? ('release(v' + targetVer + '): bump version and deploy')
          : ('chore: deploy v' + targetVer);
        var customMsg = await ask(rl, 'Nhap commit message (Enter dung mac dinh: "' + defaultMsg + '"): ');
        var finalMsg = customMsg.trim() || defaultMsg;

        if (!runCmd('git', ['commit', '-m', finalMsg])) {
          rl.close();
          process.exit(1);
        }
      } else {
        console.log('-> Khong co thay doi moi can commit. Tiep tuc git push...');
      }

      if (!runCmd('git', ['push'])) {
        console.error('[LOI] git push that bai.');
        rl.close();
        process.exit(1);
      }

      console.log('\n[HOAN TAT] Da deploy thanh cong phien ban v' + targetVer + ' len remote!');
      rl.close();
    } catch (err) {
      console.error('[LOI] ' + (err && err.message ? err.message : String(err)));
      rl.close();
      process.exit(1);
    }
  })();
}

main();
