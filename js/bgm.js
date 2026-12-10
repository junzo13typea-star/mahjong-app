/**
 * 雀聖AI - マルチトラック BGM エンジン (Web Audio 合成・外部ファイル不要)
 *
 * - 通常対局 (normal: BPM 92, 16小節和モダンラウンジ) と
 *   リーチ緊張 (tense: BPM 132, 16小節ドラマチック・バトル) の2曲を搭載。
 * - メロディ(和笛/琴風) + コードパッド(エレピ) + リズムベース + パーカッション(キック/スネア/ハイハット)
 *   + 空間ディレイエコーにより、単調さをなくした立体的なゲームBGMを鳴らす。
 */
(function(window) {
  'use strict';

  var STORAGE_ENABLED_KEY = 'mahjong_bgm_enabled';
  var STORAGE_VOLUME_KEY = 'mahjong_bgm_volume';

  var VOLUME_GAINS = { low: 0.09, medium: 0.17, high: 0.28 };
  var VOLUME_LEVELS = ['low', 'medium', 'high'];
  var VOLUME_LABELS = { low: '小', medium: '中', high: '大' };

  // 16小節 × 8ステップ (8分音符)
  // normal: Aマイナー和モダン進行 (Am9 -> Fmaj7 -> Dm9 -> E7 -> Am9 -> G6 -> Fmaj7 -> E7) × 2構成
  var BGM_PATTERNS = {
    normal: {
      bpm: 92,
      stepsPerBar: 8,
      melody: [
        // Aメロ (8小節)
        [76, null, 72, 74, 76, null, 79, null],
        [76, null, 74, 72, 69, null, null, null],
        [74, null, 76, 74, 72, null, 69, null],
        [71, null, 72, 71, 68, null, null, null],
        [69, null, 72, 74, 76, null, 81, null],
        [79, null, 76, 74, 72, null, 74, null],
        [76, null, 74, 72, 74, null, 72, 69],
        [71, null, 74, 76, 79, null, 76, null],
        // Bメロ (8小節: 少し盛り上がり変化をつける)
        [81, null, 79, 76, 74, null, 76, null],
        [79, null, 76, 74, 72, null, null, null],
        [74, 76, 79, null, 81, null, 79, 76],
        [74, null, 72, 71, 68, null, null, null],
        [72, null, 74, 76, 79, null, 81, 83],
        [84, null, 81, 79, 76, null, 74, null],
        [76, null, 74, 72, 69, null, 71, null],
        [69, null, null, null, null, null, null, null]
      ],
      chords: [
        [57, 60, 64, 67], // Am7
        [53, 57, 60, 64], // Fmaj7
        [50, 53, 57, 60], // Dm7
        [52, 56, 59, 62], // E7
        [57, 60, 64, 67], // Am7
        [55, 59, 62, 64], // G6
        [53, 57, 60, 64], // Fmaj7
        [52, 56, 59, 62], // E7
        [57, 60, 64, 69], // Am(add9)
        [55, 59, 62, 67], // G
        [53, 57, 60, 64], // Fmaj7
        [52, 56, 59, 64], // E7sus4->E
        [48, 52, 55, 59], // Cmaj7
        [50, 53, 57, 60], // Dm7
        [52, 56, 59, 62], // E7
        [57, 60, 64, 67]  // Am7
      ],
      bass: [
        [45, null, null, 45, null, null, 48, 52],
        [41, null, null, 41, null, null, 45, 48],
        [38, null, null, 38, null, null, 41, 45],
        [40, null, null, 40, null, null, 44, 47],
        [45, null, null, 45, null, null, 48, 52],
        [43, null, null, 43, null, null, 47, 50],
        [41, null, null, 41, null, null, 45, 48],
        [40, null, 47, 40, 44, null, 47, null],
        [45, null, null, 45, 48, null, 52, null],
        [43, null, null, 43, 47, null, 50, null],
        [41, null, null, 41, 45, null, 48, null],
        [40, null, 40, null, 44, null, 47, null],
        [36, null, null, 36, 40, null, 43, null],
        [38, null, null, 38, 41, null, 45, null],
        [40, null, null, 40, 44, null, 47, null],
        [45, null, 52, 48, 45, null, null, null]
      ],
      // K: kick, S: rim/snare, H: hihat
      drums: [
        ['K', 'H', 'H', 'K', 'S', 'H', 'K', 'H'],
        ['K', 'H', 'H', 'K', 'S', 'H', 'H', 'S'],
        ['K', 'H', 'H', 'K', 'S', 'H', 'K', 'H'],
        ['K', 'H', 'S', 'H', 'K', 'H', 'S', 'S']
      ]
    },
    tense: {
      bpm: 132,
      stepsPerBar: 8,
      melody: [
        // リーチ緊張 A (8小節)
        [76, null, 75, 76, 79, null, 76, null],
        [74, null, 72, 74, 76, null, 71, null],
        [72, null, 74, 76, 79, null, 83, null],
        [81, null, 79, 76, 74, null, 71, null],
        [76, 76, null, 79, 81, null, 79, 76],
        [74, 74, null, 76, 79, null, 76, 74],
        [72, null, 74, 76, 74, null, 72, 71],
        [71, null, 75, 78, 83, null, null, null],
        // リーチ緊張 B (8小節)
        [88, null, 86, 83, 84, null, 83, 81],
        [79, null, 81, 83, 81, null, 79, 76],
        [79, null, 83, 86, 88, null, 86, 83],
        [84, null, 83, 81, 79, null, 78, null],
        [76, 79, 83, null, 84, 83, 81, 79],
        [78, 81, 83, null, 86, 84, 83, 81],
        [83, null, 81, 79, 78, null, 75, null],
        [76, null, null, null, 79, null, 83, null]
      ],
      chords: [
        [52, 55, 59, 64], // Em
        [50, 55, 59, 62], // G/D
        [48, 52, 55, 60], // C
        [47, 51, 54, 59], // B
        [52, 55, 59, 64], // Em
        [50, 54, 57, 62], // D
        [48, 52, 55, 60], // C
        [47, 51, 54, 59], // B7
        [52, 55, 59, 64], // Em
        [48, 52, 55, 60], // C
        [45, 48, 52, 57], // Am
        [47, 51, 54, 59], // B
        [52, 55, 59, 64], // Em
        [50, 54, 57, 62], // D
        [47, 51, 54, 59], // B7
        [52, 55, 59, 64]  // Em
      ],
      bass: [
        [40, 40, 47, 40, 40, 40, 47, 40],
        [38, 38, 45, 38, 38, 38, 45, 38],
        [36, 36, 43, 36, 36, 36, 43, 36],
        [35, 35, 42, 35, 35, 42, 47, 42],
        [40, 40, 47, 40, 40, 40, 47, 40],
        [38, 38, 45, 38, 38, 38, 45, 38],
        [36, 36, 43, 36, 36, 36, 43, 36],
        [35, 35, 42, 35, 47, null, 42, 35],
        [40, 40, 52, 40, 40, 40, 52, 40],
        [36, 36, 48, 36, 36, 36, 48, 36],
        [33, 33, 45, 33, 33, 33, 45, 33],
        [35, 35, 47, 35, 35, 42, 47, 42],
        [40, 40, 47, 40, 36, 36, 43, 36],
        [38, 38, 45, 38, 35, 35, 42, 35],
        [35, 35, 42, 35, 47, 42, 39, 35],
        [40, null, 47, null, 40, null, 47, null]
      ],
      drums: [
        ['K', 'H', 'S', 'H', 'K', 'K', 'S', 'H'],
        ['K', 'H', 'S', 'K', 'H', 'K', 'S', 'S']
      ]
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

  function readStored(key, fallback) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        var v = localStorage.getItem(key);
        if (v !== null && v !== undefined) return v;
      }
    } catch (e) { /* noop */ }
    return fallback;
  }

  function writeStored(key, value) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(key, value);
      }
    } catch (e) { /* noop */ }
  }

  var enabled = readStored(STORAGE_ENABLED_KEY, '1') !== '0';
  var volumeLevel = normalizeVolumeLevel(readStored(STORAGE_VOLUME_KEY, 'medium'));
  var currentMode = 'normal';
  var playing = false;
  var wantPlay = false;
  var unlocked = false;

  var ctx = null;
  var bgmGain = null;
  var wetBus = null;
  var noiseBuffer = null;
  var timerId = null;
  var barIdx = 0;
  var stepIdx = 0;
  var nextStepTime = 0;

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

      // 空間エコー（ステレオ/ディレイ感でシンセの単調さをなくす）
      if (typeof ctx.createDelay === 'function') {
        var delay = ctx.createDelay(1.0);
        delay.delayTime.value = 0.28;
        var fb = ctx.createGain();
        fb.gain.value = 0.24;
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2200;
        var wet = ctx.createGain();
        wet.gain.value = 0.32;
        delay.connect(lp);
        lp.connect(fb);
        fb.connect(delay);
        lp.connect(wet);
        wet.connect(bgmGain);
        wetBus = delay;
      } else {
        wetBus = bgmGain;
      }
    } catch (e) {
      ctx = null;
      bgmGain = null;
      wetBus = null;
    }
    return ctx;
  }

  function getNoiseBuffer(c) {
    if (noiseBuffer) return noiseBuffer;
    var len = Math.floor(c.sampleRate * 0.25);
    noiseBuffer = c.createBuffer(1, len, c.sampleRate);
    var data = noiseBuffer.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return noiseBuffer;
  }

  function unlock() {
    unlocked = true;
    ensureContext();
    if (wantPlay && enabled) start();
  }

  (function installUnlockListeners() {
    try {
      if (typeof document !== 'undefined' && document &&
          typeof document.addEventListener === 'function') {
        var opts = { passive: true };
        document.addEventListener('pointerdown', unlock, opts);
        document.addEventListener('keydown', unlock, opts);
        document.addEventListener('touchend', unlock, opts);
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
    } catch (e) { /* noop */ }
  })();

  // ---------- 楽器合成 ----------
  // メロディ: 琴・和笛ハイブリッド (デチューン2音 + ローパス減衰)
  function playLead(c, when, freq, gainVal, dur) {
    var filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.5, when);
    filter.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 1.4), when + dur);

    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gainVal, when + 0.015);
    g.gain.exponentialRampToValueAtTime(gainVal * 0.45, when + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0008, when + dur);

    filter.connect(g);
    g.connect(bgmGain);
    if (wetBus && wetBus !== bgmGain) g.connect(wetBus);

    [-4, 4].forEach(function(detune) {
      var osc = c.createOscillator();
      osc.type = currentMode === 'tense' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, when);
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + dur + 0.04);
    });
  }

  // コードパッド / エレピ和音
  function playChord(c, when, notes, gainVal, dur) {
    if (!notes || !notes.length) return;
    var filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, when);

    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gainVal, when + 0.04);
    g.gain.exponentialRampToValueAtTime(gainVal * 0.5, when + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0008, when + dur);

    filter.connect(g);
    g.connect(bgmGain);
    if (wetBus && wetBus !== bgmGain) g.connect(wetBus);

    notes.forEach(function(midi) {
      var osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(midiToFreq(midi), when);
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + dur + 0.04);
    });
  }

  // グルーヴベース
  function playBass(c, when, freq, gainVal, dur) {
    var osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, when);
    var lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gainVal, when + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, when + dur);
    osc.connect(lp); lp.connect(g); g.connect(bgmGain);
    osc.start(when);
    osc.stop(when + dur + 0.04);
  }

  // パーカッション
  function playDrum(c, when, kind) {
    if (kind === 'K') {
      var osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, when);
      osc.frequency.exponentialRampToValueAtTime(42, when + 0.11);
      var gk = c.createGain();
      gk.gain.setValueAtTime(0.32, when);
      gk.gain.exponentialRampToValueAtTime(0.001, when + 0.14);
      osc.connect(gk); gk.connect(bgmGain);
      osc.start(when);
      osc.stop(when + 0.16);
    } else if (kind === 'S' || kind === 'H') {
      var src = c.createBufferSource();
      src.buffer = getNoiseBuffer(c);
      var f = c.createBiquadFilter();
      f.type = kind === 'S' ? 'bandpass' : 'highpass';
      f.frequency.value = kind === 'S' ? 1800 : 6200;
      f.Q.value = kind === 'S' ? 1.2 : 0.8;
      var gn = c.createGain();
      var dur = kind === 'S' ? 0.09 : 0.04;
      gn.gain.setValueAtTime(kind === 'S' ? 0.14 : 0.06, when);
      gn.gain.exponentialRampToValueAtTime(0.001, when + dur);
      src.connect(f); f.connect(gn); gn.connect(bgmGain);
      src.start(when);
      src.stop(when + dur + 0.02);
    }
  }

  function stepDuration(pattern) {
    return 60 / pattern.bpm / 2;
  }

  function scheduleStep(when) {
    var pattern = BGM_PATTERNS[currentMode];
    var stepDur = stepDuration(pattern);

    // メロディ
    var melBar = pattern.melody[barIdx % pattern.melody.length];
    var note = melBar[stepIdx];
    if (note !== null && note !== undefined) {
      playLead(ctx, when, midiToFreq(note), currentMode === 'tense' ? 0.34 : 0.36, Math.min(stepDur * 2.5, 0.95));
    }

    // コード (小節頭 & 5拍目に軽く鳴らし直す)
    if (stepIdx === 0 || (currentMode === 'tense' && stepIdx === 4)) {
      var chordNotes = pattern.chords[barIdx % pattern.chords.length];
      playChord(ctx, when, chordNotes, currentMode === 'tense' ? 0.14 : 0.16, stepDur * (currentMode === 'tense' ? 3.8 : 7.5));
    }

    // ベース
    var bassBar = pattern.bass[barIdx % pattern.bass.length];
    var bassNote = bassBar[stepIdx];
    if (bassNote !== null && bassNote !== undefined) {
      playBass(ctx, when, midiToFreq(bassNote), 0.32, stepDur * 1.4);
    }

    // ドラム
    var drumBar = pattern.drums[barIdx % pattern.drums.length];
    var drumKind = drumBar[stepIdx];
    if (drumKind) {
      playDrum(ctx, when, drumKind);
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

  function tick() {
    if (!playing || !ctx) return;
    try {
      var ahead = ctx.currentTime + 0.55;
      while (nextStepTime < ahead) {
        scheduleStep(nextStepTime);
        nextStepTime += stepDuration(BGM_PATTERNS[currentMode]);
        advanceStep();
      }
    } catch (e) { /* noop */ }
  }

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
      nextStepTime = c.currentTime + 0.08;
      if (timerId !== null && typeof clearInterval === 'function') clearInterval(timerId);
      if (typeof setInterval === 'function') timerId = setInterval(tick, 180);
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
    var next = resolveBgmMode(mode);
    if (next !== currentMode) {
      currentMode = next;
      barIdx = 0;
      stepIdx = 0;
    }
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
