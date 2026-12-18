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

  document.addEventListener('keydown', function(ev) {
    var key = ev.key;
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

    // 初期フォーカス先を決定（アクションバー時はロン>ツモ>リーチ>スキップ、
    // ポン/チーのみの時は誤鳴き防止でスキップ。手牌時は一番右のツモ牌）
    function getDefaultFocusEl() {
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

    if (key === 'Enter' || key === ' ') {
      if (currentFocusEl && list.indexOf(currentFocusEl) !== -1) {
        ev.preventDefault();
        currentFocusEl.click();
      } else {
        ev.preventDefault();
        setFocusEl(getDefaultFocusEl());
      }
      return;
    }

    ev.preventDefault();
    var idx = currentFocusEl ? list.indexOf(currentFocusEl) : -1;
    if (idx === -1) {
      setFocusEl(getDefaultFocusEl());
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

    var step = (key === 'ArrowRight' || key === 'ArrowDown') ? 1 : -1;
    var nextIdx = (idx + step + list.length) % list.length;
    setFocusEl(list[nextIdx]);
  });

  // タッチ・マウス操作時はTVフォーカス枠を消す
  document.addEventListener('pointerdown', clearFocusRing, { passive: true });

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
    isTvOrDesktopNoCamera: isTvOrDesktopNoCamera
  };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
