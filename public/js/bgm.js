/**
 * 雀聖AI - BGM (Web Audio 合成・音声ファイル不使用)
 *
 * - 対局用 (normal) とリーチ時緊張版 (tense) の2ループを Web Audio の
 *   オシレータ合成のみで鳴らす。外部ファイル・外部ダウンロードは一切ない。
 * - AudioContext は初回ユーザー操作 (pointerdown / keydown / touchend) で生成・
 *   resume する (ブラウザの自動再生ポリシー対応。sfx.js と同じ方式)。
 *   開始が操作より先に呼ばれた場合は解放待ちにし、最初の操作で開始する。
 * - ON/OFF と音量 (小/中/大) は localStorage に保存する。
 * - 対局ロジックには一切関与しない (再生は fire-and-forget、待機を生まない)。
 * - タブが非表示の間は AudioContext を suspend し、表示時に resume する。
 */
(function(window) {
  'use strict';

  var STORAGE_ENABLED_KEY = 'mahjong_bgm_enabled';
  var STORAGE_VOLUME_KEY = 'mahjong_bgm_volume';

  // 音量3段階 (マスターゲイン。効果音の 0.5 より控えめにし、BGMが埋もれない程度に)
  var VOLUME_GAINS = { low: 0.08, medium: 0.15, high: 0.25 };
  var VOLUME_LEVELS = ['low', 'medium', 'high'];
  var VOLUME_LABELS = { low: '小', medium: '中', high: '大' };

  // 2つのループパターン。melody は 8小節 × 8ステップ (8分音符)、
  // 数値 = MIDIノート、null = 休符。bass は小節ごとのドローン (MIDI)。
  // bassEverySteps: ドローンを鳴らし直す間隔 (normal=小節頭のみ、tense=半小節ごと)。
  // normal は Aマイナー・ペンタトニックのゆったりした箏風の爪弾き、
  // tense は Eマイナー寄りの速い刻みで緊張感を出す。
  var BGM_PATTERNS = {
    normal: {
      bpm: 72,
      stepsPerBar: 8,
      bassEverySteps: 8,
      melody: [
        [69, null, 72, null, 76, null, 74, null],
        [72, null, 76, null, 79, null, 76, null],
        [76, null, 74, null, 72, null, 69, null],
        [74, null, 72, null, 69, null, null, null],
        [69, null, 72, null, 74, null, 76, null],
        [79, null, 76, null, 74, null, 72, null],
        [76, null, 79, null, 81, null, 79, null],
        [76, null, 74, null, 72, null, 69, null]
      ],
      bass: [45, 45, 52, 45, 45, 48, 52, 45]
    },
    tense: {
      bpm: 112,
      stepsPerBar: 8,
      bassEverySteps: 4,
      melody: [
        [64, 67, 69, 67, 71, 69, 67, 64],
        [69, 71, 74, 71, 69, 67, 69, null],
        [76, 74, 71, 74, 76, 74, 71, 69],
        [71, 69, 67, 64, 67, 64, null, null],
        [64, 67, 69, 71, 74, 71, 69, 67],
        [69, 71, 74, 76, 74, 71, 69, 71],
        [76, 76, 74, 71, 74, 71, 69, 67],
        [71, 69, 67, 64, null, null, null, null]
      ],
      bass: [40, 40, 47, 40, 45, 47, 48, 47]
    }
  };

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function normalizeVolumeLevel(level) {
    return VOLUME_LEVELS.indexOf(level) >= 0 ? level : 'medium';
  }

  function resolveBgmMode(mode) {
    return mode === 'tense' ? 'tense' : 'normal';
  }

  // ---------- 保存された設定 ----------
  function readStored(key, fallback) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        var v = localStorage.getItem(key);
        if (v !== null && v !== undefined) return v;
      }
    } catch (e) { /* localStorage 不可の環境では既定値 */ }
    return fallback;
  }

  function writeStored(key, value) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(key, value);
      }
    } catch (e) { /* 保存できなくても動作は継続 */ }
  }

  var enabled = readStored(STORAGE_ENABLED_KEY, '1') !== '0';
  var volumeLevel = normalizeVolumeLevel(readStored(STORAGE_VOLUME_KEY, 'medium'));
  var currentMode = 'normal';
  var playing = false;
  var wantPlay = false;   // 解放待ち (自動再生ポリシーで開始が遅れた場合)
  var unlocked = false;

  var ctx = null;          // AudioContext (遅延生成)
  var bgmGain = null;      // BGM用マスターゲイン
  var timerId = null;      // 先読みスケジューラのタイマー
  var barIdx = 0;
  var stepIdx = 0;
  var nextStepTime = 0;

  // ---------- AudioContext 管理 ----------
  function getAudioCtor() {
    if (typeof window === 'undefined' || !window) return null;
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try { ctx.resume(); } catch (e) { /* noop */ }
      }
      return ctx;
    }
    var Ctor = getAudioCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      bgmGain = ctx.createGain();
      bgmGain.gain.value = VOLUME_GAINS[volumeLevel];
      bgmGain.connect(ctx.destination);
    } catch (e) {
      ctx = null;
      bgmGain = null;
    }
    return ctx;
  }

  function unlock() {
    unlocked = true;
    ensureContext();
    if (wantPlay && enabled) start();
  }

  // 初回ユーザー操作で AudioContext を解放する (sfx.js と同じ方式)
  (function installUnlockListeners() {
    try {
      if (typeof document !== 'undefined' && document &&
          typeof document.addEventListener === 'function') {
        var opts = { passive: true };
        document.addEventListener('pointerdown', unlock, opts);
        document.addEventListener('keydown', unlock, opts);
        document.addEventListener('touchend', unlock, opts);
        // タブ非表示中は止め、表示時に再開する (音が裏で鳴り続けないように)
        document.addEventListener('visibilitychange', function() {
          try {
            if (!ctx) return;
            if (document.hidden) {
              if (ctx.state === 'running' && typeof ctx.suspend === 'function') ctx.suspend();
            } else if (playing && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
              ctx.resume();
            }
          } catch (e) { /* noop */ }
        });
      }
    } catch (e) { /* リスナを張れなくても致命的ではない */ }
  })();

  // ---------- 合成プリミティブ ----------
  // 箏風の爪弾き: triangle の立ち上がり＋短い減衰、1オクターブ上の sine を薄く重ねる
  function pluck(c, when, freq, gainVal, dur) {
    var osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, when);
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gainVal, when + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    osc.connect(g); g.connect(bgmGain);
    osc.start(when);
    osc.stop(when + dur + 0.05);
    var overtone = c.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, when);
    var g2 = c.createGain();
    g2.gain.setValueAtTime(0.0001, when);
    g2.gain.exponentialRampToValueAtTime(gainVal * 0.25, when + 0.008);
    g2.gain.exponentialRampToValueAtTime(0.001, when + dur * 0.7);
    overtone.connect(g2); g2.connect(bgmGain);
    overtone.start(when);
    overtone.stop(when + dur * 0.7 + 0.05);
  }

  // 低音ドローン: sine のゆっくりした立ち上がりと減衰
  function drone(c, when, freq, gainVal, dur) {
    var osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, when);
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gainVal, when + 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    osc.connect(g); g.connect(bgmGain);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  function stepDuration(pattern) {
    return 60 / pattern.bpm / 2; // 8分音符
  }

  function scheduleStep(when) {
    var pattern = BGM_PATTERNS[currentMode];
    var bar = pattern.melody[barIdx];
    var note = bar[stepIdx];
    var stepDur = stepDuration(pattern);
    if (note !== null && note !== undefined) {
      pluck(ctx, when, midiToFreq(note), 0.5, Math.min(stepDur * 2.4, 1.1));
    }
    if (stepIdx % pattern.bassEverySteps === 0) {
      drone(ctx, when, midiToFreq(pattern.bass[barIdx]), 0.22,
        stepDur * pattern.bassEverySteps);
    }
  }

  function advanceStep() {
    var pattern = BGM_PATTERNS[currentMode];
    stepIdx++;
    if (stepIdx >= pattern.stepsPerBar) {
      stepIdx = 0;
      barIdx = (barIdx + 1) % pattern.melody.length;
    }
  }

  // 先読みスケジューラ: 0.6秒先まで音符を予約する (200ms間隔で呼ぶ)
  function tick() {
    if (!playing || !ctx) return;
    try {
      var ahead = ctx.currentTime + 0.6;
      while (nextStepTime < ahead) {
        scheduleStep(nextStepTime);
        nextStepTime += stepDuration(BGM_PATTERNS[currentMode]);
        advanceStep();
      }
    } catch (e) { /* スケジュールの失敗で対局を止めない */ }
  }

  // ---------- 公開 API ----------
  function start() {
    try {
      if (!enabled) { wantPlay = false; return false; }
      if (playing) return true;
      if (!unlocked) unlock();
      var c = ensureContext();
      if (!c || !bgmGain) { wantPlay = true; return false; }
      if (c.state === 'suspended') {
        try { c.resume(); } catch (e) { /* noop */ }
        if (c.state === 'suspended') { wantPlay = true; return false; }
      }
      wantPlay = false;
      playing = true;
      barIdx = 0;
      stepIdx = 0;
      nextStepTime = c.currentTime + 0.1;
      if (timerId !== null && typeof clearInterval === 'function') clearInterval(timerId);
      if (typeof setInterval === 'function') timerId = setInterval(tick, 200);
      tick();
      return true;
    } catch (e) { return false; }
  }

  function stop() {
    try {
      wantPlay = false;
      playing = false;
      if (timerId !== null && typeof clearInterval === 'function') clearInterval(timerId);
      timerId = null;
    } catch (e) { /* noop */ }
    return false;
  }

  function setMode(mode) {
    currentMode = resolveBgmMode(mode);
    return currentMode;
  }

  function setEnabled(v) {
    enabled = !!v;
    writeStored(STORAGE_ENABLED_KEY, enabled ? '1' : '0');
    if (!enabled) stop();
    return enabled;
  }

  function setVolumeLevel(level) {
    volumeLevel = normalizeVolumeLevel(level);
    writeStored(STORAGE_VOLUME_KEY, volumeLevel);
    if (bgmGain) {
      try { bgmGain.gain.value = VOLUME_GAINS[volumeLevel]; } catch (e) { /* noop */ }
    }
    return volumeLevel;
  }

  var api = {
    start: start,
    stop: stop,
    unlock: unlock,
    setMode: setMode,
    getMode: function() { return currentMode; },
    isPlaying: function() { return playing; },
    isEnabled: function() { return enabled; },
    setEnabled: setEnabled,
    toggleEnabled: function() { return setEnabled(!enabled); },
    setVolumeLevel: setVolumeLevel,
    getVolumeLevel: function() { return volumeLevel; },
    getVolumeLabel: function() { return VOLUME_LABELS[volumeLevel]; },
    getVolumeGain: function() { return VOLUME_GAINS[volumeLevel]; }
  };

  window.MahjongBgm = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
