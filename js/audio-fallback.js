/**
 * 雀聖AI - HTMLAudio フォールバック (SW v122)
 *
 * REGZA等のテレビブラウザでは AudioContext が存在し running になっても
 * Web Audio 合成音が出力されない場合がある。そのため:
 * - 大画面テレビ表示 (html.tv-scaled = CSS幅1600px以上) では最初から
 *   HTMLAudio (<audio> 要素 + 音声ファイル) 方式を優先する。
 * - それ以外でも、初回操作後に AudioContext が running にならなければ
 *   自動で HTMLAudio 方式へ切り替える。
 * - 画面左下の小さなボタンで方式を手動切替できる (自動→ファイル→合成)。
 *   現在の方式もそこに表示する (切り分け用)。
 * スマホ・PC・Fire TV (1600px未満) では従来どおり Web Audio 合成が既定。
 */
(function (window) {
  'use strict';
  var STORAGE_KEY = 'mahjong_audio_mode'; // 'auto' | 'html' | 'webaudio'
  var SFX_FILES = {
    discard: 'assets/audio/sfx-discard.wav',
    select: 'assets/audio/sfx-select.wav',
    click: 'assets/audio/sfx-click.wav',
    riichi: 'assets/audio/sfx-riichi.wav',
    call: 'assets/audio/sfx-call.wav',
    agari: 'assets/audio/sfx-agari.wav',
    agariYakuman: 'assets/audio/sfx-agari-yakuman.wav'
  };
  var BGM_FILES = {
    normal: 'assets/audio/bgm-normal.mp3',
    tense: 'assets/audio/bgm-tense.mp3'
  };
  var BGM_VOLUMES = { low: 0.16, medium: 0.28, high: 0.42 };

  function readMode() {
    try {
      var v = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
      if (v === 'html' || v === 'webaudio' || v === 'auto') return v;
    } catch (e) { /* noop */ }
    return 'auto';
  }
  var mode = readMode();
  var detectedBad = false;   // AudioContext が running にならなかった
  var probed = false;

  function isTvScaled() {
    try {
      return !!(document.documentElement &&
        document.documentElement.classList.contains('tv-scaled'));
    } catch (e) { return false; }
  }
  function useHtml() {
    if (mode === 'html') return true;
    if (mode === 'webaudio') return false;
    return detectedBad || isTvScaled();
  }

  // ---------- HTMLAudio 再生 ----------
  var sfxPool = {}; // name -> [audio,...]
  function playSfxFile(name, arg) {
    try {
      var key = (name === 'agari' && arg) ? 'agariYakuman' : name;
      var src = SFX_FILES[key];
      if (!src || typeof window.Audio !== 'function') return;
      var pool = sfxPool[key] || (sfxPool[key] = []);
      var audio = null;
      for (var i = 0; i < pool.length; i++) {
        if (pool[i].paused || pool[i].ended) { audio = pool[i]; break; }
      }
      if (!audio) {
        if (pool.length >= 4) audio = pool[0];
        else { audio = new window.Audio(src); audio.preload = 'auto'; pool.push(audio); }
      }
      audio.volume = 0.9;
      try { audio.currentTime = 0; } catch (e) { /* noop */ }
      var p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(function () { /* 無音で継続 */ });
    } catch (e) { /* 効果音の失敗で対局を止めない */ }
  }

  var bgmAudio = null;
  var bgmWant = false;
  var bgmMode = 'normal';
  function ensureBgmAudio() {
    if (bgmAudio || typeof window.Audio !== 'function') return bgmAudio;
    bgmAudio = new window.Audio(BGM_FILES[bgmMode]);
    bgmAudio.loop = true;
    bgmAudio.preload = 'auto';
    bgmAudio.volume = BGM_VOLUMES.medium;
    return bgmAudio;
  }
  function startBgmFile() {
    var a = ensureBgmAudio();
    if (!a) return false;
    try {
      var want = BGM_FILES[bgmMode];
      if (a.src.indexOf(want) < 0) a.src = want;
      var p = a.play();
      if (p && typeof p.catch === 'function') p.catch(function () { /* 次の操作で再試行 */ });
      return true;
    } catch (e) { return false; }
  }
  function stopBgmFile() {
    try { if (bgmAudio) bgmAudio.pause(); } catch (e) { /* noop */ }
  }

  // ---------- 既存APIのラップ ----------
  var sfx = window.MahjongSfx;
  var bgm = window.MahjongBgm;
  var origSfxPlay = sfx && sfx.play;
  var origBgm = bgm ? {
    start: bgm.start, stop: bgm.stop, setMode: bgm.setMode,
    setEnabled: bgm.setEnabled, setVolumeLevel: bgm.setVolumeLevel
  } : null;

  if (sfx && origSfxPlay) {
    sfx.play = function (name, arg) {
      if (useHtml()) {
        if (sfx.isMuted && sfx.isMuted()) return;
        playSfxFile(name, arg);
        return;
      }
      return origSfxPlay.call(sfx, name, arg);
    };
  }
  if (bgm && origBgm) {
    bgmMode = bgm.getMode ? bgm.getMode() : 'normal';
    bgm.start = function () {
      bgmWant = true;
      if (useHtml()) {
        if (bgm.isEnabled && !bgm.isEnabled()) { bgmWant = false; return false; }
        return startBgmFile();
      }
      return origBgm.start.call(bgm);
    };
    bgm.stop = function () {
      bgmWant = false;
      stopBgmFile();
      return origBgm.stop.call(bgm);
    };
    bgm.setMode = function (m) {
      var r = origBgm.setMode.call(bgm, m);
      bgmMode = r;
      if (useHtml() && bgmWant) startBgmFile();
      return r;
    };
    bgm.setEnabled = function (v) {
      var r = origBgm.setEnabled.call(bgm, v);
      if (!r) stopBgmFile();
      else if (useHtml() && bgmWant) startBgmFile();
      return r;
    };
    bgm.setVolumeLevel = function (level) {
      var r = origBgm.setVolumeLevel.call(bgm, level);
      if (bgmAudio && BGM_VOLUMES[r] !== undefined) bgmAudio.volume = BGM_VOLUMES[r];
      return r;
    };
    if (bgm.getVolumeLevel && BGM_VOLUMES[bgm.getVolumeLevel()] !== undefined) {
      ensureBgmAudio();
      if (bgmAudio) bgmAudio.volume = BGM_VOLUMES[bgm.getVolumeLevel()];
    }
  }

  // ---------- 方式表示・手動切替ボタン ----------
  var badge = null;
  function badgeText() {
    var eff = useHtml() ? 'ファイル' : '合成';
    var label = mode === 'auto' ? '自動' : (mode === 'html' ? 'ファイル固定' : '合成固定');
    return '音声:' + label + '(' + eff + ')';
  }
  function refreshBadge() { if (badge) badge.textContent = badgeText(); }
  function applyMode() {
    refreshBadge();
    if (useHtml()) {
      if (origBgm) origBgm.stop.call(bgm);
      if (bgmWant && bgm && bgm.isEnabled()) startBgmFile();
    } else {
      stopBgmFile();
      if (bgmWant && origBgm) { if (bgm.unlock) bgm.unlock(); origBgm.start.call(bgm); }
    }
  }
  function installBadge() {
    try {
      if (!document.body || badge) return;
      badge = document.createElement('button');
      badge.type = 'button';
      badge.id = 'audioModeBadge';
      badge.title = '音声方式の切替（自動→ファイル→合成）';
      badge.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:9998;' +
        'background:rgba(0,0,0,.55);color:#e7f5ee;border:1px solid rgba(255,255,255,.35);' +
        'padding:5px 9px;border-radius:999px;font-size:12px;cursor:pointer';
      badge.addEventListener('click', function () {
        mode = mode === 'auto' ? 'html' : (mode === 'html' ? 'webaudio' : 'auto');
        try { window.localStorage.setItem(STORAGE_KEY, mode); } catch (e) { /* noop */ }
        applyMode();
        if (sfx && sfx.play) sfx.play('click');
      });
      document.body.appendChild(badge);
      refreshBadge();
    } catch (e) { /* noop */ }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installBadge);
  } else installBadge();

  // ---------- 自動判定: AudioContext が running になるか ----------
  function probe() {
    if (probed || mode !== 'auto' || isTvScaled()) return;
    probed = true;
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) { detectedBad = true; applyMode(); return; }
    try {
      var ctx = new Ctor();
      var done = function () {
        if (ctx.state !== 'running') { detectedBad = true; applyMode(); }
        try { if (ctx.close) ctx.close(); } catch (e) { /* noop */ }
      };
      var p = ctx.resume && ctx.resume();
      if (p && typeof p.then === 'function') {
        p.then(function () { setTimeout(done, 150); }).catch(function () {
          detectedBad = true; applyMode();
        });
      } else setTimeout(done, 600);
    } catch (e) { detectedBad = true; applyMode(); }
  }
  function onGesture() {
    probe();
    // テレビ等でHTMLAudio方式のとき、操作起点でBGM開始待ちを拾う
    if (useHtml() && bgmWant && bgm && bgm.isEnabled() &&
        (!bgmAudio || bgmAudio.paused)) startBgmFile();
    refreshBadge();
  }
  ['click', 'keydown', 'pointerdown', 'touchend'].forEach(function (t) {
    document.addEventListener(t, onGesture, { capture: true, passive: true });
  });

  window.MahjongAudioFallback = {
    useHtml: useHtml,
    getMode: function () { return mode; },
    isTvScaled: isTvScaled
  };
})(typeof window !== 'undefined' ? window : this);
