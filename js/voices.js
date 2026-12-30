/**
 * 雀聖AI - CPUボイス再生基盤 (M10 / SW v46)
 *
 * - 対局中の CPU のセリフ (リーチ・ポン・チー・カン・和了・振り込み) を、
 *   assets/voices/ に置かれた音声ファイルが存在すれば再生する。
 *   ファイルが無ければ無音のまま (吹き出し表示は従来どおり出る)。
 *   27本すべて揃わなくても、存在するファイルだけ再生する設計。
 * - 音声ファイルそのものの生成・取得はしない (本人が AI Studio で生成し、
 *   assets/voices/ へ置く。置き場所と命名は台本リストを参照)。
 * - 台本リスト: goals/three-app-overnight-improvement/files/
 *   mahjong-voice-script-ai-studio-20261125.md (全27本・セリフは game.js の
 *   CPU_LINES と同一。吹き出しと声が一致する)。
 * - ファイル単位のゲイン: レンの9本は実測 LUFS (2026-11-25) から
 *   目標 -21 LUFS へそろえる (特に dealIn_1 は約9dB低いため +8.8dB)。
 *   葵・龍馬は未計測のため gain 1.0 (生成後に実測して表へ追記する)。
 *   gain > 1 は <audio> の volume では表せないため、Web Audio の
 *   GainNode 経由で鳴らす (AudioContext が無い環境では volume に
 *   min(gain, 1) を使った縮退再生)。
 * - 存在確認: 初回ユーザー操作後に fetch HEAD で27本を軽く確認し、
 *   あるファイルだけ <audio> を先読みする。fetch が使えない環境
 *   (file:// 等) では遅延確認に切り替える (<audio> の error イベントで
 *   そのファイルを「無し」と記録し、以後は試さない)。
 * - ON/OFF は localStorage 'mahjong_voice_enabled' に保存 (既定ON)。
 * - 同時に鳴るボイスは1本だけ (新しいセリフが来たら前の再生を止める)。
 * - 対局ロジックには一切関与しない (再生は fire-and-forget、待機を生まない)。
 */
(function(window) {
  'use strict';

  var STORAGE_ENABLED_KEY = 'mahjong_voice_enabled';
  var BASE_PATH = 'assets/voices/';
  var TARGET_LUFS = -21;   // ゲイン正規化の目標値
  var MAX_GAIN = 3.0;      // 1ファイルあたりのゲイン上限 (クリップ防止)

  // 台本リスト (キャラ × 場面 × バリアント)。
  // [ファイル名, セリフ (CPU_LINES と同一), 実測 LUFS (未計測は null)]。
  // セリフは吹き出しと声を一致させるための参照用で、再生には使わない。
  // 場面は6種: riichi 2本・pon 1本・chi 1本・kan 1本・agari 2本・dealIn 2本。
  var VOICE_SCRIPT = {
    ren: {
      riichi: [
        ['ren_riichi_1.wav', 'リーチ。逃がさないよ', -22.9],
        ['ren_riichi_2.wav', 'ここからが本番だね', -20.6]
      ],
      pon: [['ren_pon_1.wav', 'ポン。流れを変える', -22.2]],
      chi: [['ren_chi_1.wav', 'チー。進めるよ', -20.9]],
      kan: [['ren_kan_1.wav', 'カン。大きく行くよ', -22.7]],
      agari: [
        ['ren_agari_1.wav', 'いただき。計算通り', -22.4],
        ['ren_agari_2.wav', 'ふっ、いい手でしょ', -24.8]
      ],
      dealIn: [
        ['ren_dealIn_1.wav', 'っ…やられた', -29.8],
        ['ren_dealIn_2.wav', '今のは効いたな…', -21.4]
      ]
    },
    aoi: {
      riichi: [
        ['aoi_riichi_1.wav', 'リーチです。覚悟してね', null],
        ['aoi_riichi_2.wav', 'リーチ！逃げられないよ', null]
      ],
      pon: [['aoi_pon_1.wav', 'ポン！もらいます', null]],
      chi: [['aoi_chi_1.wav', 'チー、いただきます', null]],
      kan: [['aoi_kan_1.wav', 'カン！勝負どころね', null]],
      agari: [
        ['aoi_agari_1.wav', 'ありがとう、いただきました♪', null],
        ['aoi_agari_2.wav', 'やった！決まったよ', null]
      ],
      dealIn: [
        ['aoi_dealIn_1.wav', 'うっ…やられた…', null],
        ['aoi_dealIn_2.wav', 'そんな…痛いよ…', null]
      ]
    },
    ryoma: {
      riichi: [
        ['ryoma_riichi_1.wav', 'リーチじゃ。わしは本気じゃぞ', null],
        ['ryoma_riichi_2.wav', 'リーチ。のう、震えとるか？', null]
      ],
      pon: [['ryoma_pon_1.wav', 'ポンじゃ。遠慮せん', null]],
      chi: [['ryoma_chi_1.wav', 'チーじゃ、すまんの', null]],
      kan: [['ryoma_kan_1.wav', 'カンじゃ！派手にいくぞ', null]],
      agari: [
        ['ryoma_agari_1.wav', 'ほっほっほ、わしの勝ちじゃ', null],
        ['ryoma_agari_2.wav', 'うむ、見事な手じゃった', null]
      ],
      dealIn: [
        ['ryoma_dealIn_1.wav', 'むむ…やりおるわい', null],
        ['ryoma_dealIn_2.wav', 'いてて…効いたぞい', null]
      ]
    },
    player: {
      riichi: [['player_riichi_1.wav', 'リーチ！', null]],
      pon: [['player_pon_1.wav', 'ポン！', null]],
      chi: [['player_chi_1.wav', 'チー！', null]],
      kan: [['player_kan_1.wav', 'カン！', null]],
      agari: [['player_agari_1.wav', 'ツモ！／ロン！', null]],
      dealIn: [['player_dealIn_1.wav', 'っ…！', null]]
    }
  };

  var CHAR_KEY_FOR_LABEL = { 'あなた': 'player', 'レン': 'ren', '葵': 'aoi', '龍馬': 'ryoma' };
  var VOICE_SCENES = ['riichi', 'pon', 'chi', 'kan', 'agari', 'dealIn'];

  // ---------- 純粋関数 (テストから抽出して検証する) ----------
  function gainFromLufs(lufs) {
    if (lufs === null || lufs === undefined || typeof lufs !== 'number' || isNaN(lufs)) return 1.0;
    var g = Math.pow(10, (TARGET_LUFS - lufs) / 20);
    if (g > MAX_GAIN) g = MAX_GAIN;
    if (g < 0.1) g = 0.1;
    return g;
  }

  function charKeyForLabel(label) {
    return CHAR_KEY_FOR_LABEL[label] || null;
  }

  // (キャラ, 場面, バリアント番号) → 台本エントリ [file, line, lufs]。
  // バリアント番号は範囲外なら端に丸める (吹き出しの行番号と対応付けるため)。
  // 不正なキャラ・場面は null。
  function resolveVoiceEntry(charKey, scene, variantIdx) {
    var charTable = VOICE_SCRIPT[charKey];
    if (!charTable) return null;
    var list = charTable[scene];
    if (!Array.isArray(list) || !list.length) return null;
    var idx = variantIdx;
    if (typeof idx !== 'number' || isNaN(idx)) idx = 0;
    idx = Math.floor(idx);
    if (idx < 0) idx = 0;
    if (idx >= list.length) idx = list.length - 1;
    return list[idx];
  }

  function resolveVoiceFile(charKey, scene, variantIdx) {
    var entry = resolveVoiceEntry(charKey, scene, variantIdx);
    return entry ? entry[0] : null;
  }

  function voiceGainFor(charKey, scene, variantIdx) {
    var entry = resolveVoiceEntry(charKey, scene, variantIdx);
    return entry ? gainFromLufs(entry[2]) : 1.0;
  }

  function totalVoiceCount() {
    var n = 0;
    Object.keys(VOICE_SCRIPT).forEach(function(k) {
      VOICE_SCENES.forEach(function(s) {
        var list = VOICE_SCRIPT[k][s];
        if (Array.isArray(list)) n += list.length;
      });
    });
    return n;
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
  var unlocked = false;
  var probed = false;

  var ctx = null;             // AudioContext (遅延生成。ゲイン調整用)
  var elements = {};          // file → { audio, gainNode }
  var unavailable = {};       // file → true (存在しないと分かったもの)
  var knownAvailable = {};    // file → true (HEAD または再生成功で確認済み)
  var currentFile = null;     // 再生中のファイル (同時に1本だけ)

  // ---------- AudioContext 管理 (sfx.js / bgm.js と同じ方式) ----------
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
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  function getAudioElementCtor() {
    if (typeof window === 'undefined' || !window) return null;
    return window.Audio || null;
  }

  // <audio> 要素を1ファイルにつき1つだけ作る。
  // AudioContext がある場合は MediaElementSource + GainNode で繋ぎ、
  // ファイル単位のゲインを掛けられるようにする。
  function getVoiceElement(file, gain) {
    var entry = elements[file];
    if (entry) {
      if (entry.gainNode) {
        try { entry.gainNode.gain.value = gain; } catch (e) { /* noop */ }
      } else if (entry.audio) {
        try { entry.audio.volume = Math.min(gain, 1); } catch (e) { /* noop */ }
      }
      return entry;
    }
    var AudioCtor = getAudioElementCtor();
    if (!AudioCtor) return null;
    var audio;
    try {
      audio = new AudioCtor();
      audio.preload = 'auto';
      audio.src = BASE_PATH + file;
    } catch (e) {
      return null;
    }
    entry = { audio: audio, gainNode: null };
    // 404・デコード失敗は error イベントで検知し、そのファイルは以後試さない
    try {
      if (typeof audio.addEventListener === 'function') {
        audio.addEventListener('error', function() {
          unavailable[file] = true;
          delete knownAvailable[file];
          if (currentFile === file) currentFile = null;
        });
        audio.addEventListener('ended', function() {
          if (currentFile === file) currentFile = null;
        });
      }
    } catch (e) { /* リスナを張れなくても致命的ではない */ }
    // GainNode 経由で鳴らす (AudioContext が running の場合のみ)。
    // v122: REGZA等では context が suspended のまま出力されないことがあり、
    // MediaElementSource に繋ぐと <audio> 本来の出力まで奪われて無音になる。
    // running でなければ素の <audio> 再生に落とす。
    var c = ensureContext();
    if (c && c.state === 'running' && typeof c.createMediaElementSource === 'function' &&
        typeof c.createGain === 'function') {
      try {
        var src = c.createMediaElementSource(audio);
        var g = c.createGain();
        g.gain.value = gain;
        src.connect(g);
        g.connect(c.destination);
        entry.gainNode = g;
      } catch (e) {
        // 既に source 化済みの要素などで失敗した場合は素の再生に落とす
        entry.gainNode = null;
        try { audio.volume = Math.min(gain, 1); } catch (e2) { /* noop */ }
      }
    } else {
      try { audio.volume = Math.min(gain, 1); } catch (e) { /* noop */ }
    }
    elements[file] = entry;
    return entry;
  }

  function stopCurrent() {
    try {
      if (currentFile && elements[currentFile] && elements[currentFile].audio) {
        var a = elements[currentFile].audio;
        if (typeof a.pause === 'function') a.pause();
      }
    } catch (e) { /* noop */ }
    currentFile = null;
  }

  // 存在確認: fetch HEAD で27本を軽く確認する (初回ユーザー操作後に1回だけ)。
  // あるファイルは <audio> を先読みして初回再生の遅れを減らす。
  // fetch が無い環境では何もせず、遅延確認 (error イベント) に任せる。
  function probe() {
    if (probed) return;
    probed = true;
    try {
      if (typeof fetch !== 'function') return;
      // 実在する音声ファイルが配置されているキャラのみプローブして不要な404を抑止
      ['レン'].forEach(function(charKey) {
        VOICE_SCENES.forEach(function(scene) {
          var list = VOICE_SCRIPT[charKey][scene] || [];
          list.forEach(function(entry) {
            var file = entry[0];
            var gain = gainFromLufs(entry[2]);
            fetch(BASE_PATH + file, { method: 'HEAD' }).then(function(res) {
              if (res && res.ok) {
                knownAvailable[file] = true;
                getVoiceElement(file, gain);
              } else {
                unavailable[file] = true;
              }
            }).catch(function() { /* HEAD の失敗は無視 (遅延確認に任せる) */ });
          });
        });
      });
    } catch (e) { /* 存在確認の失敗で対局を止めない */ }
  }

  function unlock() {
    unlocked = true;
    ensureContext();
    probe();
  }

  // 初回ユーザー操作で AudioContext を解放し、存在確認を始める
  (function installUnlockListeners() {
    try {
      if (typeof document !== 'undefined' && document &&
          typeof document.addEventListener === 'function') {
        var opts = { passive: true };
        document.addEventListener('pointerdown', unlock, opts);
        document.addEventListener('keydown', unlock, opts);
        document.addEventListener('touchend', unlock, opts);
      }
    } catch (e) { /* リスナを張れなくても致命的ではない */ }
  })();

  // ---------- 公開 API ----------
  // 再生を試みる。再生できた (試みた) 場合は true、無音のままの場合は false。
  // 音声ファイルが存在しない・未対応環境・OFF設定では false を返し、何もしない。
  function play(charKey, scene, variantIdx) {
    try {
      if (!enabled) return false;
      var entry = resolveVoiceEntry(charKey, scene, variantIdx);
      if (!entry) return false;
      var file = entry[0];
      if (unavailable[file]) return false;
      if (!unlocked) unlock();
      ensureContext(); // suspended なら resume を試みる
      var gain = gainFromLufs(entry[2]);
      var el = getVoiceElement(file, gain);
      if (!el || !el.audio) return false;
      stopCurrent();
      var audio = el.audio;
      try { audio.currentTime = 0; } catch (e) { /* noop */ }
      currentFile = file;
      var p = null;
      try { p = audio.play(); } catch (e) { /* play() の同期失敗は無視 */ }
      if (p && typeof p.catch === 'function') {
        // NotAllowedError (自動再生ポリシー) などは無音で済ませる。
        // ファイル不存在は error イベント側で記録するため、ここでは無し扱いにしない。
        p.catch(function() { if (currentFile === file) currentFile = null; });
      }
      knownAvailable[file] = true;
      return true;
    } catch (e) { return false; }
  }

  // game.js の showSpeech から呼ぶ: 吹き出しのキャラ名 (短名) と同じ行番号で鳴らす
  function playByLabel(label, scene, variantIdx) {
    var key = charKeyForLabel(label);
    if (!key) return false;
    return play(key, scene, variantIdx);
  }

  function setEnabled(v) {
    enabled = !!v;
    writeStored(STORAGE_ENABLED_KEY, enabled ? '1' : '0');
    if (!enabled) stopCurrent();
    return enabled;
  }

  var api = {
    play: play,
    playByLabel: playByLabel,
    unlock: unlock,
    probe: probe,
    stop: stopCurrent,
    isEnabled: function() { return enabled; },
    setEnabled: setEnabled,
    toggleEnabled: function() { return setEnabled(!enabled); },
    resolveVoiceFile: resolveVoiceFile,
    voiceGainFor: voiceGainFor,
    charKeyForLabel: charKeyForLabel,
    getTotalCount: totalVoiceCount,
    getKnownAvailableCount: function() { return Object.keys(knownAvailable).length; },
    getKnownUnavailableCount: function() { return Object.keys(unavailable).length; },
    isFileKnownUnavailable: function(file) { return !!unavailable[file]; },
    getBasePath: function() { return BASE_PATH; }
  };

  window.MahjongVoices = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
