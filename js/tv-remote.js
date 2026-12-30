/**
 * 雀聖AI - Fire TV リモコン (D-pad) / キーボード操作コントローラ
 *
 * - 十字キー (ArrowLeft / ArrowRight / ArrowUp / ArrowDown) と 決定 (Enter) / 戻る (Escape, Backspace) で
 *   ホーム画面・対局中の手牌・アクションボタン・モーダル・便利ツールをすべて操作可能にする。
 * - マウス/タッチ操作を妨げない (キー入力時のみ .tv-focused を表示)。
 */
(function(window) {
  'use strict';

  var currentFocusEl = null;

  function isVisible(el) {
    if (!el || el.disabled) return false;
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
    var st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
  }

  function clearFocusRing() {
    if (currentFocusEl) {
      currentFocusEl.classList.remove('tv-focused');
      currentFocusEl = null;
    }
    document.querySelectorAll('.tv-focused').forEach(function(el) {
      el.classList.remove('tv-focused');
    });
  }

  function setFocusEl(el) {
    clearFocusRing();
    if (!el || !isVisible(el)) return;
    currentFocusEl = el;
    el.classList.add('tv-focused');
    try { el.focus({ preventScroll: false }); } catch (e) { /* noop */ }
  }

  // 表示中の最前面コンテナから操作対象要素一覧を収集
  function getFocusableList() {
    // 1. 開いているモーダルがある場合はモーダル内に限定
    var modals = Array.prototype.slice.call(document.querySelectorAll('.modal-overlay:not(.hidden)'));
    if (modals.length > 0) {
      var topModal = modals[modals.length - 1];
      return Array.prototype.slice.call(topModal.querySelectorAll('button:not(:disabled), [tabindex]')).filter(isVisible);
    }

    // 2. ホーム画面表示中
    if (document.body.classList.contains('is-home')) {
      var home = document.getElementById('homeScreen');
      if (home) {
        return Array.prototype.slice.call(home.querySelectorAll('button:not(:disabled)')).filter(isVisible);
      }
    }

    // 3. 対局画面 (fs-mode)
    if (document.body.classList.contains('fs-mode')) {
      // アクションバー（ロン・ポン・チー・スキップ等）が出ている場合は最優先
      var actionBar = document.getElementById('gameActionBar');
      if (actionBar && isVisible(actionBar)) {
        var actBtns = Array.prototype.slice.call(actionBar.querySelectorAll('button:not(:disabled)')).filter(isVisible);
        if (actBtns.length > 0) return actBtns;
      }
      // 自分の手牌 + ツモ牌
      var tiles = Array.prototype.slice.call(
        document.querySelectorAll('#jibunHandTiles .mj-tile, #jibunTsumoTile .mj-tile')
      ).filter(isVisible);
      // 設定ドロワーが開いている場合
      var drawer = document.getElementById('gameSettingsDrawer');
      if (drawer && !drawer.classList.contains('collapsed')) {
        return Array.prototype.slice.call(drawer.querySelectorAll('button:not(:disabled)')).filter(isVisible);
      }
      return tiles;
    }

    // 4. 便利ツール画面
    return Array.prototype.slice.call(
      document.querySelectorAll('.app-header button, .mode-nav button, .tab-panel.active button, .palette-dock button')
    ).filter(isVisible);
  }


  // v124: REGZA等テレビブラウザ互換。古いWebKit系は ev.key が無く
  // keyCode/which だけ届くことがあるため、両方から正規化する。
  var KEYCODE_MAP = {
    37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown',
    13: 'Enter', 32: ' ', 27: 'Escape', 8: 'Backspace',
    461: 'Escape', 10009: 'Escape', 415: 'Enter', 10252: 'Enter'
  };
  var KEY_ALIASES = {
    Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown',
    Esc: 'Escape', Return: 'Enter', Select: 'Enter', OK: 'Enter',
    BrowserBack: 'Escape', GoBack: 'Escape'
  };
  function normalizeKey(ev) {
    if (!ev) return '';
    var k = ev.key || '';
    if (KEY_ALIASES[k]) return KEY_ALIASES[k];
    if (k && k !== 'Unidentified') return k;
    var code = ev.keyCode || ev.which || 0;
    return KEYCODE_MAP[code] || k || '';
  }

  function isTvScaled() {
    return document.documentElement &&
      document.documentElement.classList.contains('tv-scaled');
  }

  // v124: キーがページへ届いているか切り分ける診断表示（tv-scaled時のみ）。
  // 方向キーを押してもここが変わらなければ、ブラウザがキーを横取りしている。
  var diagEl = null;
  function showKeyDiag(ev, normalized) {
    if (!isTvScaled() || !document.body) return;
    if (!diagEl) {
      diagEl = document.createElement('div');
      diagEl.id = 'tvKeyDiag';
      diagEl.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:10020;' +
        'background:rgba(0,0,0,0.72);color:#fde68a;border:1px solid rgba(253,230,138,0.5);' +
        'border-radius:8px;padding:4px 10px;font-size:13px;font-weight:700;pointer-events:none;';
      document.body.appendChild(diagEl);
    }
    var label = currentFocusEl
      ? (currentFocusEl.id || (currentFocusEl.textContent || '').trim().slice(0, 12) || 'tile')
      : 'なし';
    diagEl.textContent = 'キー: ' + (normalized || ev.key || '?') +
      ' (' + (ev.keyCode || ev.which || 0) + ') 選択: ' + label;
  }

  // v124: 空間ナビゲーション。押した方向にある一番近い要素へ移動する
  // （ホームの2列グリッド等で上下左右が直感どおり動く）。
  function spatialNext(list, current, key) {
    if (!current || !current.getBoundingClientRect) return null;
    var r = current.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var best = null, bestScore = Infinity;
    list.forEach(function (el) {
      if (el === current) return;
      var b = el.getBoundingClientRect();
      if (!b.width && !b.height) return;
      var dx = (b.left + b.width / 2) - cx;
      var dy = (b.top + b.height / 2) - cy;
      var primary, secondary;
      if (key === 'ArrowRight') { primary = dx; secondary = Math.abs(dy); }
      else if (key === 'ArrowLeft') { primary = -dx; secondary = Math.abs(dy); }
      else if (key === 'ArrowDown') { primary = dy; secondary = Math.abs(dx); }
      else { primary = -dy; secondary = Math.abs(dx); }
      if (primary <= 4) return;
      var score = primary + secondary * 2.5;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    return best;
  }

  function handleBackKey() {
    // モーダルが開いていれば閉じるボタンをクリック
    var modals = Array.prototype.slice.call(document.querySelectorAll('.modal-overlay:not(.hidden)'));
    if (modals.length > 0) {
      var topModal = modals[modals.length - 1];
      var closeBtn = topModal.querySelector('.btn-close, #btnConfirmCancel, #btnCloseHelpFooter, #btnNextRound');
      if (closeBtn && isVisible(closeBtn)) { closeBtn.click(); return true; }
    }
    // 対局中の設定ドロワーが開いていれば閉じる
    var drawer = document.getElementById('gameSettingsDrawer');
    if (drawer && !drawer.classList.contains('collapsed')) {
      var gear = document.getElementById('btnToggleGameSettings');
      if (gear) { gear.click(); return true; }
    }
    // アクションバーが出ていればスキップ
    var passBtn = document.getElementById('btnActionPass');
    if (passBtn && isVisible(passBtn)) {
      passBtn.click();
      return true;
    }
    // 対局画面ならホームへ戻る
    if (document.body.classList.contains('fs-mode')) {
      var exitBtn = document.getElementById('btnExitGame');
      if (exitBtn) { exitBtn.click(); return true; }
    }
    // ツール画面ならホームへ戻る
    if (!document.body.classList.contains('is-home')) {
      var homeBtn = document.getElementById('btnBackToHome');
      if (homeBtn) { homeBtn.click(); return true; }
    }
    return false;
  }

  // 初期フォーカス先を決定（アクションバー時はロン>ツモ>リーチ>スキップ、
    // ポン/チーのみの時は誤鳴き防止でスキップ。手牌時は一番右のツモ牌）
    function getDefaultFocusEl(list) {
      if (document.body.classList.contains('fs-mode')) {
        var actionBar = document.getElementById('gameActionBar');
        if (actionBar && isVisible(actionBar)) {
          var priorityIds = ['btnActionRon', 'btnActionTsumo', 'btnActionRiichi', 'btnActionPass'];
          for (var pi = 0; pi < priorityIds.length; pi++) {
            var btn = document.getElementById(priorityIds[pi]);
            if (btn && isVisible(btn)) return btn;
          }
        }
        var tsumoTile = document.querySelector('#jibunTsumoTile .mj-tile');
        if (tsumoTile && isVisible(tsumoTile)) return tsumoTile;
        if (list.length > 0 && list[list.length - 1].classList.contains('mj-tile')) {
          return list[list.length - 1];
        }
      }
      return list[0];
    }


  document.addEventListener('keydown', function(ev) {
    var key = normalizeKey(ev);
    showKeyDiag(ev, key);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'Escape', 'Backspace'].indexOf(key) === -1) {
      return;
    }
    // 入力フォーム内では矢印キーの通常動作を優先
    var tag = ev.target && ev.target.tagName;
    if ((tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') && key !== 'Escape') {
      return;
    }

    if (key === 'Escape' || key === 'Backspace') {
      if (handleBackKey()) {
        ev.preventDefault();
        clearFocusRing();
      }
      return;
    }

    var list = getFocusableList();
    if (!list.length) return;

    if (key === 'Enter' || key === ' ') {
      if (currentFocusEl && list.indexOf(currentFocusEl) !== -1) {
        ev.preventDefault();
        currentFocusEl.click();
      } else {
        ev.preventDefault();
        setFocusEl(getDefaultFocusEl(list));
      }
      return;
    }

    ev.preventDefault();
    var idx = currentFocusEl ? list.indexOf(currentFocusEl) : -1;
    if (idx === -1) {
      setFocusEl(getDefaultFocusEl(list));
      return;
    }

    // 対局中で手牌にフォーカスしている場合、上キーでクイックバー/右上アイコンへ移動
    if (document.body.classList.contains('fs-mode') && key === 'ArrowUp' &&
        currentFocusEl.classList.contains('mj-tile')) {
      var hudBtns = Array.prototype.slice.call(
        document.querySelectorAll('.jibun-inline-quick button, .hud-top-right button')
      ).filter(isVisible);
      if (hudBtns.length > 0) {
        setFocusEl(hudBtns[0]);
        return;
      }
    }

    // 手牌の左右は並び順どおり（空間ナビだとツモ牌で跳ぶため）
    if (currentFocusEl.classList.contains('mj-tile') &&
        (key === 'ArrowLeft' || key === 'ArrowRight')) {
      var step = key === 'ArrowRight' ? 1 : -1;
      var nextIdx = (idx + step + list.length) % list.length;
      setFocusEl(list[nextIdx]);
      showKeyDiag(ev, key);
      return;
    }
    var spatial = spatialNext(list, currentFocusEl, key);
    if (spatial) {
      setFocusEl(spatial);
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      // 端では反対側へ回り込む
      var wrapStep = key === 'ArrowRight' ? 1 : -1;
      setFocusEl(list[(idx + wrapStep + list.length) % list.length]);
    }
    // 上下の端ではその場に留まる
    showKeyDiag(ev, key);
  }, true);

  // v124: テレビ表示では初期フォーカスを自動で出す（長押しカーソル不要）。
  // 画面切替・アクションバー出現・手牌更新のたびに、フォーカスが
  // 消えていたら既定位置へ戻す。1秒間隔の軽い確認のみ。
  function ensureTvFocus() {
    if (!isTvScaled() || !document.body) return;
    var list = getFocusableList();
    if (!list.length) return;
    if (!currentFocusEl || list.indexOf(currentFocusEl) === -1 ||
        !currentFocusEl.classList.contains('tv-focused')) {
      setFocusEl(getDefaultFocusEl(list));
    }
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(ensureTvFocus, 400);
    });
    setInterval(ensureTvFocus, 1000);
  }

  // タッチ・マウス操作時はTVフォーカス枠を消す
  document.addEventListener('pointerdown', function () {
    if (!isTvScaled()) clearFocusRing();
  }, { passive: true });

  // Fire TV / 非カメラ端末判定 (OCR表示制御 & CPU対局特化モード)
  function isFireTvDevice() {
    var ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    return /AFT|FireTV|Silk|JanseiAI-FireTV/i.test(ua);
  }
  function isTvOrDesktopNoCamera() {
    var hasTouch = typeof window !== 'undefined' && ('ontouchstart' in window || (navigator && navigator.maxTouchPoints > 0));
    return isFireTvDevice() || !hasTouch;
  }
  if (typeof document !== 'undefined' && isFireTvDevice()) {
    document.body.classList.add('firetv-mode');
  }

  window.MahjongTvRemote = {
    pickDefaultActionId: function (visibleIds) {
      var priority = ['btnActionRon', 'btnActionTsumo', 'btnActionRiichi', 'btnActionPass'];
      for (var i = 0; i < priority.length; i++) {
        if (visibleIds && visibleIds.indexOf(priority[i]) !== -1) return priority[i];
      }
      return 'btnActionPass';
    },
    clearFocusRing: clearFocusRing,
    normalizeKey: normalizeKey,
    spatialNext: spatialNext,
    isTvOrDesktopNoCamera: isTvOrDesktopNoCamera
  };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
