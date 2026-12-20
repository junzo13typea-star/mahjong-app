/**
 * 雀聖AI - Three.js 本格3D麻雀卓エンジン (WebGL) v3
 *
 * - 角丸ベベル付き3D牌ジオメトリ＋高精細256x352象牙彫り込みテクスチャ
 * - 正しい物理配置: 外側(木枠沿い)=4家の手牌 → その内側=4辺の2段牌山 → 中央=河＆コンパス
 * - 雀魂・天鳳スタイルの牌モーション＆衝撃波エフェクト
 *   （3D手モデルは使わず、サイコロ投擲・山からのツモ飛翔・打牌バウンド＆衝撃波で臨場感を演出）
 */
(function (window) {
  'use strict';

  var THREE = window.THREE;
  var initialized = false;
  var webglSupported = false;
  var renderer = null;
  var scene = null;
  var camera = null;
  var canvasEl = null;
  var animFrameId = null;

  var tableGroup = null;
  var wallsGroup = null;
  var kawaGroup = null;
  var enemyGroup = null;
  var sticksGroup = null;
  var fxGroup = null;

  // 牌モーション＆衝撃波エフェクト
  var flyingTileMesh = null;
  var activeTileAnim = null;
  var impactRings = [];
  var diceMeshes = [];
  var activeDiceAnim = null;
  var cameraKick = 0;
  var currentDrawWorldPos = { x: 2.8, y: 0.45, z: -3.85, rotY: 0 };
  var lastSyncedState = null;
  var orbitYaw = 0;
  var orbitPitch = 0;
  var targetOrbitYaw = 0;
  var targetOrbitPitch = 0;
  var isDraggingCamera = false;

  var faceTexCache = {};
  var faceMatCache = {};
  var diceTexCache = {};
  var lastWallSignature = '';
  var lastKawaSignature = '';
  var lastEnemySignature = '';
  var lastSticksSignature = '';
  var lastCenterSignature = '';
  var centerConsoleCanvas = null;
  var centerConsoleTex = null;
  var lastRenderMs = 0;
  var needsRender = true;
  var isLowPowerDevice = (typeof navigator !== 'undefined') && /AFT|Silk|Android|iPhone|iPad|Mobile|JanseiAI-FireTV/i.test(navigator.userAgent || '');

  function makeMat(opts) {
    if (isLowPowerDevice) {
      var lOpts = {};
      if (opts.color !== undefined) lOpts.color = opts.color;
      if (opts.map !== undefined) lOpts.map = opts.map;
      if (opts.transparent !== undefined) lOpts.transparent = opts.transparent;
      if (opts.opacity !== undefined) lOpts.opacity = opts.opacity;
      if (opts.depthWrite !== undefined) lOpts.depthWrite = opts.depthWrite;
      if (opts.emissive !== undefined) lOpts.emissive = opts.emissive;
      return new THREE.MeshLambertMaterial(lOpts);
    }
    return new THREE.MeshStandardMaterial(opts);
  }
  var sharedTileBodyGeo = null;
  var sharedTileBackGeo = null;
  var sharedFacePlaneGeo = null;
  var backMatNormal = null;
  var backMatOpaque = null;
  var sideMatNormal = null;
  var clearSideMat = null;
  var clearBackMat = null;

  var TILE_W = 0.50;
  var TILE_H = 0.70;
  var TILE_D = 0.34;

  var latestRingMesh = null;
  var latestArrowMesh = null;
  var turnGlowMesh = null;

  function checkWebGL() {
    try {
      if (!window.THREE) return false;
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) {
      return false;
    }
  }

  // ---------- 高精細フェルト＆木目＆中央LEDテクスチャ ----------
  function createFeltTexture() {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    var ctx = c.getContext('2d');
    var grad = ctx.createRadialGradient(256, 256, 24, 256, 256, 370);
    grad.addColorStop(0, '#0a6b4e');
    grad.addColorStop(0.55, '#054935');
    grad.addColorStop(1, '#02261b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // リアルな起毛フェルト織目ノイズ
    for (var i = 0; i < 6500; i++) {
      var nx = (i * 73) % 512;
      var ny = (i * 137 + Math.floor(i / 512) * 19) % 512;
      ctx.fillStyle = (i % 2 === 0) ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(nx, ny, 2, 1);
    }

    // 河エリアの薄い白ガイドライン（全自動卓の定位置感）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    ctx.strokeRect(124, 124, 264, 264);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(118, 118, 276, 276);

    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function createWoodTexture() {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#4a250d');
    g.addColorStop(0.5, '#381a08');
    g.addColorStop(1, '#2a1204');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // マホガニー木目ストライプ
    for (var y = 0; y < 256; y += 3) {
      ctx.strokeStyle = (y % 6 === 0) ? 'rgba(20, 8, 2, 0.28)' : 'rgba(130, 75, 32, 0.14)';
      ctx.lineWidth = 1 + (y % 2);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y + Math.sin(y * 0.1) * 3, 170, y - Math.cos(y * 0.1) * 3, 256, y);
      ctx.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    return tex;
  }

  function updateCenterConsoleTexture(state) {
    if (!centerConsoleCanvas) {
      centerConsoleCanvas = document.createElement('canvas');
      centerConsoleCanvas.width = 512;
      centerConsoleCanvas.height = 512;
      centerConsoleTex = new THREE.CanvasTexture(centerConsoleCanvas);
      centerConsoleTex.anisotropy = 4;
    }
    var ctx = centerConsoleCanvas.getContext('2d');
    var W = 512, H = 512;

    // 漆黒デジタルパネル背景
    ctx.fillStyle = '#0a0f14';
    ctx.fillRect(0, 0, W, H);

    // 外枠の金縁ライン
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, W - 16, H - 16);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 22, W - 44, H - 44);

    // 中央のサイコロボックス窓（ダークガラス調）
    ctx.fillStyle = '#05080b';
    roundRectPath(ctx, 166, 166, 180, 180, 18);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.stroke();

    // 中央の局・本場表示
    var rLabel = (state && state.roundLabel) ? state.roundLabel : '東1局';
    var honba = (state && state.honba) ? state.honba : 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fbbf24';
    ctx.font = '900 44px "Noto Sans JP", sans-serif';
    ctx.fillText(rLabel, 256, 232);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 24px "Noto Sans JP", sans-serif';
    ctx.fillText(honba + '本場 / 残' + ((state && state.wallCount) || 0), 256, 286);

    // 4席の向きに合わせたLED風 風＋点数表示 (0:下, 1:右, 2:上[画面から読めるよう正立], 3:左)
    var players = (state && state.players) || [];
    var turn = (state && typeof state.currentTurn === 'number') ? state.currentTurn : -1;
    var windChars = { '1z': '東', '2z': '南', '3z': '西', '4z': '北' };
    var seatCfg = [
      { rot: 0, ySign: 1 },
      { rot: -Math.PI / 2, ySign: 1 },
      { rot: 0, ySign: -1 },
      { rot: Math.PI / 2, ySign: 1 }
    ];

    for (var s = 0; s < 4; s++) {
      var p = players[s];
      if (!p) continue;
      var cfg = seatCfg[s];
      ctx.save();
      ctx.translate(256, 256);
      ctx.rotate(cfg.rot);

      var isActive = (s === turn);
      var barY = cfg.ySign > 0 ? 148 : -155;
      var boxY = cfg.ySign > 0 ? 168 : -212;
      var textY = cfg.ySign > 0 ? 191 : -189;

      // 席の手前側LEDバー
      ctx.fillStyle = isActive ? '#fbbf24' : 'rgba(148, 163, 184, 0.25)';
      ctx.fillRect(-110, barY, 220, isActive ? 7 : 3);

      // 風バッジ（東/南/西/北）
      var wChar = windChars[p.seatWind] || '東';
      ctx.fillStyle = (p.seatWind === '1z') ? '#dc2626' : '#1e293b';
      roundRectPath(ctx, -125, boxY, 44, 44, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 28px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(wChar, -103, textY);

      // デジタル点数表示
      ctx.fillStyle = isActive ? '#fde047' : '#4ade80';
      ctx.font = '900 40px "Courier New", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(String(p.score != null ? p.score : 25000), 122, textY + 1);
      ctx.restore();
    }

    centerConsoleTex.needsUpdate = true;
    return centerConsoleTex;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawCalligraphyCanvas(ctx, key, cx, cy, sizeW, sizeH, color) {
    var paths = (window.TILE_CALLIGRAPHY && window.TILE_CALLIGRAPHY[key]) || [];
    if (!paths.length || typeof Path2D !== 'function') return false;
    ctx.save();
    ctx.translate(cx - sizeW / 2, cy - sizeH / 2);
    ctx.scale(sizeW / 100, sizeH / 100);
    ctx.fillStyle = color;
    paths.forEach(function (d) {
      ctx.fill(new Path2D(d));
    });
    ctx.restore();
    return true;
  }

  function getFaceTexture(tileCode, isClear) {
    var key = tileCode + (isClear ? '_c10_fine' : '_n10_fine');
    if (faceTexCache[key]) return faceTexCache[key];

    var W = 256, H = 352;
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');

    // 角丸クリッピング
    ctx.clearRect(0, 0, W, H);
    roundRectPath(ctx, 4, 4, W - 8, H - 8, 22);
    ctx.save();
    ctx.clip();

    if (isClear) {
      var gc = ctx.createLinearGradient(0, 0, W, H);
      gc.addColorStop(0, 'rgba(240, 250, 255, 0.92)');
      gc.addColorStop(0.5, 'rgba(224, 242, 254, 0.80)');
      gc.addColorStop(1, 'rgba(186, 230, 253, 0.74)');
      ctx.fillStyle = gc;
      ctx.fillRect(0, 0, W, H);
      // ガラス反射ハイライト
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(W * 0.75, 0); ctx.lineTo(0, H * 0.45);
      ctx.closePath(); ctx.fill();
    } else {
      // 上質な象牙アイボリーグラデーション＋上部ツヤハイライト
      var gn = ctx.createLinearGradient(0, 0, W * 0.25, H);
      gn.addColorStop(0, '#f8f5ec');
      gn.addColorStop(0.45, '#efe8d8');
      gn.addColorStop(1, '#dfd5be');
      ctx.fillStyle = gn;
      ctx.fillRect(0, 0, W, H);

      // 表面の緩やかなツヤ帯（市販牌の光沢感）
      var gloss = ctx.createLinearGradient(0, 0, 0, H * 0.42);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(0, 0, W, H * 0.42);
    }

    // 外枠＋内側ベベルハイライト
    ctx.strokeStyle = isClear ? 'rgba(56, 189, 248, 0.9)' : 'rgba(196, 186, 165, 0.85)';
    ctx.lineWidth = 6;
    roundRectPath(ctx, 6, 6, W - 12, H - 12, 20);
    ctx.stroke();

    if (!isClear) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 2;
      roundRectPath(ctx, 11, 11, W - 22, H - 22, 16);
      ctx.stroke();
    }

    var defs = window.TILE_DEFS || {};
    var def = defs[tileCode] || { type: 'unknown', num: 0, kanji: '?', color: '#0f172a' };

    // 彫り込みシャドウ付きで図柄を描画（Webフォント Yuji Mai を最優先にして Fire TV / Android でも筆文字を保証）
    var brushFont = '"Yuji Mai", "HiraGyoshoProN-W6", "Hiragino Gyosho ProN", "Shippori Mincho", "Zen Old Mincho", "Hiragino Mincho ProN", serif';
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;

    if (def.type === 'man') {
      var numCol = def.isRed ? '#c41e1e' : '#111827';
      var manChar = def.num === 5 ? '伍' : (def.kanji || String(def.num));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = numCol;
      ctx.font = '700 124px ' + brushFont;
      ctx.fillText(manChar, 128, 102);
      ctx.fillStyle = '#c41e1e';
      ctx.font = '700 112px ' + brushFont;
      ctx.fillText('萬', 128, 246);
    } else if (def.type === 'honor') {
      if (def.num !== 5) {
        var hCol = def.num === 6 ? '#1e4631' : (def.num === 7 ? '#c41e1e' : '#111827');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = hCol;
        ctx.font = '700 182px ' + brushFont;
        ctx.fillText(def.kanji, 128, 180);
      } else {
        // 白は無地（わずかな凹み感のみ）
        ctx.strokeStyle = 'rgba(180, 170, 150, 0.22)';
        ctx.lineWidth = 2;
        roundRectPath(ctx, 28, 28, W - 56, H - 56, 14);
        ctx.stroke();
      }
    } else if (def.type === 'pin') {
      drawPinCanvas(ctx, def.num, def.isRed);
    } else if (def.type === 'sou') {
      drawSouCanvas(ctx, def.num, def.isRed);
    }
    ctx.restore();

    if (def.isRed) {
      var rg = ctx.createRadialGradient(210, 44, 2, 212, 46, 14);
      rg.addColorStop(0, '#fca5a5');
      rg.addColorStop(0.5, '#ef4444');
      rg.addColorStop(1, '#991b1b');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(212, 46, 13, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    faceTexCache[key] = tex;
    return tex;
  }

  function drawPinDot(ctx, x, y, r, color) {
    // 伝統6弁花紋ピンズ（濃色外輪＋色輪＋白抜き6花弁＋中心玉）
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.86, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(2.5, r * 0.11);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.64, 0, Math.PI * 2);
    ctx.stroke();

    // 6弁の放射花紋
    ctx.fillStyle = '#f8fafc';
    for (var p = 0; p < 6; p++) {
      var a = (Math.PI * 2 * p) / 6;
      ctx.save();
      ctx.translate(x + Math.cos(a) * r * 0.34, y + Math.sin(a) * r * 0.34);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.20, r * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPinCanvas(ctx, num, isRed) {
    var blue = isRed ? '#c41e1e' : '#16386b';
    var red = '#c41e1e';
    var green = isRed ? '#c41e1e' : '#1e4631';
    if (num === 1) {
      // 緻密な伝統一筒（16玉外輪＋スカラップ花紋＋中心紅玉）
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(128, 176, 94, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1e3a5f';
      ctx.beginPath(); ctx.arc(128, 176, 88, 0, Math.PI * 2); ctx.fill();
      for (var i = 0; i < 16; i++) {
        var a = (Math.PI * 2 * i) / 16;
        ctx.fillStyle = i % 2 === 0 ? '#fde047' : '#f8fafc';
        ctx.beginPath();
        ctx.arc(128 + 77 * Math.cos(a), 176 + 77 * Math.sin(a), 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(128, 176, 66, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = green;
      ctx.beginPath(); ctx.arc(128, 176, 56, 0, Math.PI * 2); ctx.fill();
      // 8弁の白抜き花紋
      ctx.fillStyle = '#f8fafc';
      for (var j = 0; j < 8; j++) {
        var ja = (Math.PI * 2 * j) / 8;
        ctx.save();
        ctx.translate(128 + 38 * Math.cos(ja), 176 + 38 * Math.sin(ja));
        ctx.rotate(ja);
        ctx.beginPath();
        ctx.ellipse(0, 0, 12, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(128, 176, 27, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = red;
      ctx.beginPath(); ctx.arc(128, 176, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath(); ctx.arc(128, 176, 6, 0, Math.PI * 2); ctx.fill();
      return;
    }
    var map = {
      2: [[128, 96, blue], [128, 256, blue]],
      3: [[68, 88, blue], [128, 176, red], [188, 264, blue]],
      4: [[76, 100, blue], [180, 100, blue], [76, 252, blue], [180, 252, blue]],
      5: [[72, 92, blue], [184, 92, blue], [128, 176, red], [72, 260, blue], [184, 260, blue]],
      6: [[80, 80, blue], [176, 80, blue], [80, 176, red], [176, 176, red], [80, 272, red], [176, 272, red]],
      7: [[64, 68, blue], [128, 100, blue], [192, 132, blue], [80, 216, red], [176, 216, red], [80, 288, red], [176, 288, red]],
      8: [[80, 68, blue], [176, 68, blue], [80, 140, blue], [176, 140, blue], [80, 212, blue], [176, 212, blue], [80, 284, blue], [176, 284, blue]],
      9: [[68, 76, blue], [128, 76, blue], [188, 76, blue], [68, 176, red], [128, 176, red], [188, 176, red], [68, 276, green], [128, 276, green], [188, 276, green]]
    };
    var r = num >= 6 ? 32 : 39;
    (map[num] || []).forEach(function (d) { drawPinDot(ctx, d[0], d[1], r, d[2]); });
  }

  function drawSouStick(ctx, x, y, w, h, color, rot) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    // 伝統彫刻竹節シルエット（上下の張り出し・中央の節・くびれ・白抜き縦溝）
    var hw = w * 0.44;
    var cw = w * 0.62;
    var hh = h * 0.5;
    ctx.beginPath();
    ctx.moveTo(-cw, -hh);
    ctx.lineTo(cw, -hh);
    ctx.quadraticCurveTo(cw, -hh + 10, hw, -hh + 13);
    ctx.lineTo(hw, -7);
    ctx.quadraticCurveTo(cw, 0, hw, 7);
    ctx.lineTo(hw, hh - 13);
    ctx.quadraticCurveTo(cw, hh - 10, cw, hh);
    ctx.lineTo(-cw, hh);
    ctx.quadraticCurveTo(-cw, hh - 10, -hw, hh - 13);
    ctx.lineTo(-hw, 7);
    ctx.quadraticCurveTo(-cw, 0, -hw, -7);
    ctx.lineTo(-hw, -hh + 13);
    ctx.quadraticCurveTo(-cw, -hh + 10, -cw, -hh);
    ctx.closePath();

    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 上下の白抜き縦溝＋中央の白節帯
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-2.5, -hh + 9, 5, hh - 16);
    ctx.fillRect(-2.5, 7, 5, hh - 16);
    ctx.fillRect(-cw * 0.85, -3, cw * 1.7, 6);
    ctx.fillStyle = color;
    ctx.fillRect(-hw * 0.8, -1.2, hw * 1.6, 2.4);
    ctx.restore();
  }

  function drawSouCanvas(ctx, num, isRed) {
    var g = isRed ? '#c41e1e' : '#1e4631';
    var b = isRed ? '#c41e1e' : '#1e4631';
    var r = '#c41e1e';
    if (num === 1) {
      // 古典牌準拠: 円形斑点尾羽＋白い優雅な胴体＋赤い嘴と脚の孔雀
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(128, 108, 62, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 3.5; ctx.stroke();
      [[128, 72], [96, 86], [160, 86], [82, 114], [112, 108], [144, 108], [174, 114], [98, 138], [128, 134], [158, 138]].forEach(function (ep) {
        ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(ep[0], ep[1], 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(ep[0], ep[1], 5, 0, Math.PI * 2); ctx.fill();
      });
      // 白い胴体と首
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(78, 150);
      ctx.bezierCurveTo(60, 152, 54, 172, 66, 188);
      ctx.bezierCurveTo(78, 206, 88, 224, 98, 240);
      ctx.bezierCurveTo(128, 256, 178, 254, 210, 240);
      ctx.bezierCurveTo(188, 212, 166, 192, 134, 192);
      ctx.bezierCurveTo(106, 192, 94, 172, 88, 156);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 4; ctx.stroke();
      // 翼
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(100, 204);
      ctx.quadraticCurveTo(148, 196, 186, 228);
      ctx.quadraticCurveTo(140, 236, 100, 222);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // 嘴・目・冠・赤脚
      ctx.fillStyle = r;
      ctx.beginPath(); ctx.moveTo(60, 158); ctx.lineTo(34, 166); ctx.lineTo(60, 172); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.beginPath(); ctx.arc(72, 160, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = r; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(114, 246); ctx.lineTo(106, 282); ctx.lineTo(94, 290); ctx.moveTo(106, 282); ctx.lineTo(114, 292); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(144, 248); ctx.lineTo(148, 282); ctx.lineTo(136, 292); ctx.moveTo(148, 282); ctx.lineTo(160, 290); ctx.stroke();
      return;
    }
    var map = {
      2: [[128, 96, b], [128, 256, g]],
      3: [[128, 88, g], [76, 248, g], [180, 248, g]],
      4: [[76, 100, g], [180, 100, g], [76, 252, g], [180, 252, g]],
      5: [[68, 92, g], [188, 92, g], [128, 176, r], [68, 260, g], [188, 260, g]],
      6: [[72, 100, g], [128, 100, g], [184, 100, g], [72, 252, g], [128, 252, g], [184, 252, g]],
      7: [[128, 68, r], [72, 168, g], [128, 168, g], [184, 168, g], [72, 276, g], [128, 276, g], [184, 276, g]],
      8: [[56, 88, g], [200, 88, g], [104, 92, g, 0.48], [152, 92, g, -0.48], [56, 264, g], [200, 264, g], [104, 260, g, -0.48], [152, 260, g, 0.48]],
      9: [[72, 76, g], [128, 76, r], [184, 76, g], [72, 176, g], [128, 176, r], [184, 176, g], [72, 276, g], [128, 276, r], [184, 276, g]]
    };
    var sw = num >= 6 ? 31 : 37;
    var sh = num >= 7 ? 84 : 106;
    (map[num] || []).forEach(function (s) {
      drawSouStick(ctx, s[0], s[1], sw, sh, s[2], s[3] || 0);
    });
  }

  // ---------- 角丸ベベル付き3D牌ジオメトリ ----------
  function createRoundedTileGeos() {
    if (sharedTileBodyGeo) return;
    var w = TILE_W - 0.04;
    var h = TILE_H - 0.04;
    var r = 0.055;
    var shape = new THREE.Shape();
    shape.moveTo(-w / 2 + r, -h / 2);
    shape.lineTo(w / 2 - r, -h / 2);
    shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    shape.lineTo(w / 2, h / 2 - r);
    shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    shape.lineTo(-w / 2 + r, h / 2);
    shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    shape.lineTo(-w / 2, -h / 2 + r);
    shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);

    // 象牙本体（上側約68%・軽量ポリゴン設定）
    sharedTileBodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: TILE_D * 0.64,
      curveSegments: 3,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.02,
      bevelThickness: 0.02
    });
    sharedTileBodyGeo.rotateX(-Math.PI / 2);

    // 竹/琥珀背面層（下側約32%・軽量ポリゴン設定）
    sharedTileBackGeo = new THREE.ExtrudeGeometry(shape, {
      depth: TILE_D * 0.30,
      curveSegments: 3,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.018,
      bevelThickness: 0.018
    });
    sharedTileBackGeo.rotateX(-Math.PI / 2);

    sharedFacePlaneGeo = new THREE.PlaneGeometry(TILE_W * 0.94, TILE_H * 0.94);
    sharedFacePlaneGeo.rotateX(-Math.PI / 2);
  }

  var sharedShadowGeo = null;
  var sharedShadowMat = null;

  function getTileShadowTexture() {
    var c = document.createElement('canvas');
    c.width = 64; c.height = 80;
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(32, 40, 8, 32, 40, 34);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
    g.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 80);
    return new THREE.CanvasTexture(c);
  }

  function initSharedMaterials() {
    if (sideMatNormal) return;
    createRoundedTileGeos();
    sharedShadowGeo = new THREE.PlaneGeometry(TILE_W * 1.32, TILE_H * 1.24);
    sharedShadowMat = new THREE.MeshBasicMaterial({
      map: getTileShadowTexture(),
      transparent: true,
      depthWrite: false
    });
    sideMatNormal = makeMat({ color: 0xf5f2eb, roughness: 0.55, metalness: 0.02 });
    backMatNormal = makeMat({ color: 0xd97706, roughness: 0.28, metalness: 0.05 });
    backMatOpaque = makeMat({ color: 0x0f172a, roughness: 0.22, metalness: 0.35 });
    clearSideMat = makeMat({
      color: 0xe0f2fe, transparent: true, opacity: 0.55, roughness: 0.12, depthWrite: false
    });
    clearBackMat = makeMat({
      color: 0x38bdf8, transparent: true, opacity: 0.35, roughness: 0.12, depthWrite: false
    });
  }

  // 2層丸角ベベル＋高精細表面プレートによる本物の3D麻雀牌
  function getFaceMaterial(tileCode, isClear) {
    var code = tileCode || '1m';
    var matKey = code + (isClear ? '_c' : '_n');
    if (faceMatCache[matKey]) return faceMatCache[matKey];
    var tex = getFaceTexture(code, isClear);
    var faceMat = makeMat({
      map: tex,
      transparent: true,
      opacity: isClear ? 0.94 : 1.0,
      roughness: isClear ? 0.35 : 0.78,
      metalness: 0.0
    });
    faceMatCache[matKey] = faceMat;
    return faceMat;
  }

  function createTileMesh(tileCode, opts) {
    initSharedMaterials();
    opts = opts || {};
    var isClear = !!opts.isClear;
    var isBackOnly = !!opts.isBackOnly;
    var isOpaqueBack = !!opts.isOpaqueBack;

    var group = new THREE.Group();
    var bodyMat = isClear ? clearSideMat : sideMatNormal;
    var backMat = isOpaqueBack ? backMatOpaque : (isClear ? clearBackMat : backMatNormal);

    // 背面層（下）
    var backMesh = new THREE.Mesh(sharedTileBackGeo, backMat);
    backMesh.position.y = -TILE_D / 2 + 0.02;
    group.add(backMesh);

    // 象牙本体層（上）
    var bodyMesh = new THREE.Mesh(sharedTileBodyGeo, bodyMat);
    bodyMesh.position.y = -TILE_D / 2 + TILE_D * 0.34;
    group.add(bodyMesh);

    if (!isBackOnly) {
      var faceMat = getFaceMaterial(tileCode, isClear);
      var faceMesh = new THREE.Mesh(sharedFacePlaneGeo, faceMat);
      faceMesh.position.y = TILE_D / 2 + 0.025;
      group.add(faceMesh);
    }

    if (!isClear && !opts.noShadow && sharedShadowGeo && sharedShadowMat) {
      var shadowMesh = new THREE.Mesh(sharedShadowGeo, sharedShadowMat);
      shadowMesh.rotation.x = -Math.PI / 2;
      var sy = opts.shadowTop ? (TILE_D / 2 + 0.004) : (-TILE_D / 2 + 0.004);
      shadowMesh.position.set(0.035, sy, 0.045);
      group.add(shadowMesh);
    }

    return group;
  }

  // ---------- 3Dサイコロ ----------
  function getDiceTexture(num) {
    if (diceTexCache[num]) return diceTexCache[num];
    var c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 122, 122);

    var pips = {
      1: [[64, 64]],
      2: [[36, 36], [92, 92]],
      3: [[34, 34], [64, 64], [94, 94]],
      4: [[36, 36], [92, 36], [36, 92], [92, 92]],
      5: [[34, 34], [94, 34], [64, 64], [34, 94], [94, 94]],
      6: [[38, 30], [90, 30], [38, 64], [90, 64], [38, 98], [90, 98]]
    };
    ctx.fillStyle = num === 1 ? '#dc2626' : '#0f172a';
    var r = num === 1 ? 18 : 11;
    (pips[num] || []).forEach(function (p) {
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2); ctx.fill();
    });
    var tex = new THREE.CanvasTexture(c);
    diceTexCache[num] = tex;
    return tex;
  }

  function createDieMesh() {
    var geo = new THREE.BoxGeometry(0.48, 0.48, 0.48);
    var mats = [
      new THREE.MeshStandardMaterial({ map: getDiceTexture(3), roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(4), roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(1), roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(6), roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(2), roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(5), roughness: 0.45 })
    ];
    var m = new THREE.Mesh(geo, mats);
    m.castShadow = true;
    return m;
  }

  function rotationForDieTop(num) {
    switch (num) {
      case 1: return { x: 0, z: 0 };
      case 6: return { x: Math.PI, z: 0 };
      case 2: return { x: -Math.PI / 2, z: 0 };
      case 5: return { x: Math.PI / 2, z: 0 };
      case 3: return { x: 0, z: Math.PI / 2 };
      case 4: return { x: 0, z: -Math.PI / 2 };
      default: return { x: 0, z: 0 };
    }
  }

  // ---------- 衝撃波エフェクト (雀魂・天鳳風着卓リング) ----------
  function spawnImpactRing(x, z, colorHex, maxScale, duration) {
    if (!fxGroup) return;
    var geo = new THREE.RingGeometry(0.28, 0.42, 28);
    var mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.04, z);
    fxGroup.add(mesh);
    impactRings.push({
      mesh: mesh,
      startTime: performance.now(),
      duration: duration || 420,
      maxScale: maxScale || 2.4
    });
  }

  // ---------- 卓の構築 ----------
  function buildTable() {
    tableGroup = new THREE.Group();

    var feltGeo = new THREE.PlaneGeometry(16.6, 13.8);
    var feltMat = makeMat({
      map: createFeltTexture(),
      roughness: 0.85,
      metalness: 0.04
    });
    var felt = new THREE.Mesh(feltGeo, feltMat);
    felt.rotation.x = -Math.PI / 2;
    tableGroup.add(felt);

    // マホガニー木目枠＋金属コーナーガード＋点棒入れトレイ（本物の全自動卓ビジュアル）
    var woodMat = makeMat({ map: createWoodTexture(), roughness: 0.34, metalness: 0.14 });
    var brassMat = makeMat({ color: 0xd97706, roughness: 0.28, metalness: 0.68 });
    var trayMat = makeMat({ color: 0x111827, roughness: 0.6, metalness: 0.2 });

    var frameBars = [
      [0, 0.22, -7.15, 17.7, 0.44, 0.62],
      [0, 0.22, 7.15, 17.7, 0.44, 0.62],
      [-8.55, 0.22, 0, 0.62, 0.44, 13.8],
      [8.55, 0.22, 0, 0.62, 0.44, 13.8]
    ];
    frameBars.forEach(function (b) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(b[3], b[4], b[5]), woodMat);
      m.position.set(b[0], b[1], b[2]);
      tableGroup.add(m);
    });

    // 四隅の真鍮コーナーガード
    [[-8.55, -7.15], [8.55, -7.15], [-8.55, 7.15], [8.55, 7.15]].forEach(function (c) {
      var corner = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.47, 0.76), brassMat);
      corner.position.set(c[0], 0.23, c[1]);
      tableGroup.add(corner);
    });

    // 4辺の点棒入れ凹みトレイ
    [
      [0, 0.45, 7.12, 3.6, 0.04, 0.24],
      [0, 0.45, -7.12, 3.6, 0.04, 0.24],
      [8.52, 0.45, 0, 0.24, 0.04, 3.6],
      [-8.52, 0.45, 0, 0.24, 0.04, 3.6]
    ].forEach(function (tr) {
      var tray = new THREE.Mesh(new THREE.BoxGeometry(tr[3], tr[4], tr[5]), trayMat);
      tray.position.set(tr[0], tr[1], tr[2]);
      tableGroup.add(tray);
    });

    // 中央の全自動卓デジタル点数＆サイコロコンソール
    var consoleBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.38, 0.06, 2.38),
      makeMat({ color: 0x0f172a, roughness: 0.3, metalness: 0.45 })
    );
    consoleBase.position.set(0, 0.03, 0);
    tableGroup.add(consoleBase);

    var consoleFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.24, 2.24),
      new THREE.MeshBasicMaterial({ map: updateCenterConsoleTexture(null) })
    );
    consoleFace.rotation.x = -Math.PI / 2;
    consoleFace.position.set(0, 0.064, 0);
    tableGroup.add(consoleFace);

    scene.add(tableGroup);

    wallsGroup = new THREE.Group();
    kawaGroup = new THREE.Group();
    enemyGroup = new THREE.Group();
    sticksGroup = new THREE.Group();
    fxGroup = new THREE.Group();
    scene.add(wallsGroup);
    scene.add(kawaGroup);
    scene.add(enemyGroup);
    scene.add(sticksGroup);
    scene.add(fxGroup);

    flyingTileMesh = createTileMesh('1m', { noShadow: true });
    flyingTileMesh.scale.set(1.18, 1.0, 1.18);
    flyingTileMesh.visible = false;
    fxGroup.add(flyingTileMesh);

    var turnGeo = new THREE.PlaneGeometry(1.75, 0.16);
    var turnMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide
    });
    turnGlowMesh = new THREE.Mesh(turnGeo, turnMat);
    turnGlowMesh.rotation.x = -Math.PI / 2;
    turnGlowMesh.visible = false;
    fxGroup.add(turnGlowMesh);

    for (var i = 0; i < 2; i++) {
      var d = createDieMesh();
      d.visible = false;
      fxGroup.add(d);
      diceMeshes.push(d);
    }

    var ringGeo = new THREE.RingGeometry(0.34, 0.44, 24);
    var ringMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide });
    latestRingMesh = new THREE.Mesh(ringGeo, ringMat);
    latestRingMesh.rotation.x = -Math.PI / 2;
    latestRingMesh.visible = false;
    fxGroup.add(latestRingMesh);

    var arrowGeo = new THREE.ConeGeometry(0.14, 0.28, 4);
    var arrowMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x16a34a });
    latestArrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
    latestArrowMesh.rotation.x = Math.PI;
    latestArrowMesh.visible = false;
    fxGroup.add(latestArrowMesh);
  }

  function clearGroup(g) {
    if (!g) return;
    while (g.children.length > 0) g.remove(g.children[0]);
  }

  // ---------- 状態同期 (正しい物理配置: 外側手牌 → 内側牌山 → 中央河) ----------
  function syncState(state) {
    if (!initialized || !webglSupported || !state) return;
    lastSyncedState = state;
    needsRender = true;
    var isClearMode = !!state.clearMode;

    var centerSig = [
      state.currentTurn,
      state.roundLabel || '',
      state.honba || 0,
      state.wallCount || 0,
      (state.players || []).map(function (p) { return (p.seatWind || '') + ':' + (p.score || 0); }).join(',')
    ].join('|');
    if (centerSig !== lastCenterSignature) {
      lastCenterSignature = centerSig;
      updateCenterConsoleTexture(state);
    }

    if (turnGlowMesh) {
      var turnIdx = typeof state.currentTurn === 'number' ? state.currentTurn : -1;
      var to = SEAT_ORIGINS[turnIdx];
      if (to) {
        turnGlowMesh.position.set(to.x * 0.16, 0.045, to.z * 0.16);
        turnGlowMesh.rotation.z = to.rotY;
        turnGlowMesh.visible = true;
      } else {
        turnGlowMesh.visible = false;
      }
    }

    // 1. 3D牌山: 透明牌モード時はドラ王牌(7幢)のみ表示し、通常モード時は4辺の牌山を表示（変化がなければ再構築をスキップ）
    var doraIndicators = state.doraIndicators || [];
    var wallSig = [isClearMode ? 1 : 0, state.wallCount || 0, state.gateSeat || 0, state.diceSum || 7, state.playerCount || 4, doraIndicators.join(',')].join('|');
    if (wallSig !== lastWallSignature) {
      lastWallSignature = wallSig;
      clearGroup(wallsGroup);
      if (isClearMode) {
      for (var dk = 0; dk < 7; dk++) {
        var wx = 4.20;
        var wz = -1.95 + dk * 0.50;
        for (var dLayer = 1; dLayer >= 0; dLayer--) {
          var isDoraFlip = (dLayer === 1 && dk >= 2 && (dk - 2) < doraIndicators.length);
          var dTileCode = isDoraFlip ? doraIndicators[dk - 2] : null;
          var dm = createTileMesh(dTileCode, {
            isBackOnly: !isDoraFlip,
            isClear: true,
            isOpaqueBack: !isDoraFlip
          });
          dm.position.set(wx, TILE_D / 2 + dLayer * (TILE_D + 0.02), wz);
          dm.rotation.set(isDoraFlip ? 0 : Math.PI, -Math.PI / 2, 0);
          if (isDoraFlip) dm.scale.set(1.18, 1.0, 1.18);
          wallsGroup.add(dm);
        }
      }
      currentDrawWorldPos = { x: 4.20, y: 0.45, z: -2.25, rotY: -Math.PI / 2 };
    } else {
      var stacksPerSide = 14;
      var totalStacks = stacksPerSide * 4;
      var cwSides = [
        { x: 0, z: 4.62, dx: -0.49, dz: 0, rotY: Math.PI },
        { x: -5.50, z: 0, dx: 0, dz: -0.49, rotY: Math.PI / 2 },
        { x: 0, z: -4.55, dx: 0.49, dz: 0, rotY: 0 },
        { x: 5.50, z: 0, dx: 0, dz: 0.49, rotY: -Math.PI / 2 }
      ];
      var gateToCwSide = { 0: 0, 3: 1, 2: 2, 1: 3 };
      var startSide = gateToCwSide[state.gateSeat] || 0;
      var diceOffset = Math.min(13, Math.max(2, state.diceSum || 7));
      var breakStackIdx = (startSide * stacksPerSide + diceOffset) % totalStacks;
      function stackPos(gIdx) {
        var sIdx = Math.floor(gIdx / stacksPerSide);
        var inSide = gIdx % stacksPerSide;
        var s = cwSides[sIdx];
        var off = inSide - (stacksPerSide - 1) / 2;
        return { x: s.x + off * s.dx, z: s.z + off * s.dz, rotY: s.rotY };
      }
      var deadStacks = {};
      for (var dk2 = 0; dk2 < 7; dk2++) {
        var dIdx = (breakStackIdx - 1 - dk2 + totalStacks) % totalStacks;
        deadStacks[dIdx] = true;
        var dp = stackPos(dIdx);
        for (var dLayer2 = 1; dLayer2 >= 0; dLayer2--) {
          var isDoraFlip2 = (dLayer2 === 1 && dk2 >= 2 && (dk2 - 2) < doraIndicators.length);
          var dTileCode2 = isDoraFlip2 ? doraIndicators[dk2 - 2] : null;
          var dm2 = createTileMesh(dTileCode2, { isBackOnly: !isDoraFlip2, noShadow: dLayer2 > 0, shadowTop: !isDoraFlip2 });
          dm2.position.set(dp.x, TILE_D / 2 + dLayer2 * (TILE_D + 0.02), dp.z);
          dm2.rotation.set(isDoraFlip2 ? 0 : Math.PI, isDoraFlip2 ? (dp.rotY + Math.PI) : dp.rotY, 0);
          if (isDoraFlip2) dm2.scale.set(1.18, 1.0, 1.18);
          wallsGroup.add(dm2);
        }
      }
      var maxWall = state.playerCount === 3 ? 55 : 70;
      var ratio = maxWall > 0 ? Math.max(0, Math.min(1, (state.wallCount || 0) / maxWall)) : 0;
      var liveTotalTiles = 49 * 2;
      var activeLiveTiles = Math.ceil(liveTotalTiles * ratio);
      var drawnLiveTiles = liveTotalTiles - activeLiveTiles;
      var nextDrawSet = false;
      var liveSlot = 0;
      for (var lk = 0; lk < totalStacks; lk++) {
        var lIdx = (breakStackIdx + lk) % totalStacks;
        if (deadStacks[lIdx]) continue;
        var lp = stackPos(lIdx);
        for (var lLayer = 1; lLayer >= 0; lLayer--) {
          if (liveSlot >= drawnLiveTiles) {
            var ly = TILE_D / 2 + lLayer * (TILE_D + 0.02);
            if (!nextDrawSet) {
              currentDrawWorldPos = { x: lp.x, y: ly, z: lp.z, rotY: lp.rotY };
              nextDrawSet = true;
            }
            var lm = createTileMesh(null, { isBackOnly: true, noShadow: lLayer > 0, shadowTop: true });
            lm.position.set(lp.x, ly, lp.z);
            lm.rotation.set(Math.PI, lp.rotY, 0);
            wallsGroup.add(lm);
          }
          liveSlot++;
        }
      }
    }
    }

    // 2. 3D河（変化がなければ再構築をスキップ）
    var kawaSig = [
      isClearMode ? 1 : 0,
      state.justDiscarded ? (state.justDiscarded.playerIdx + ':' + state.justDiscarded.tile) : '',
      (state.players || []).map(function (p) {
        return (p.kawa || []).map(function (it) {
          return it.tile + (it.isRiichi ? 'r' : '') + (it.isCalled ? 'c' : '') + (it.isClear === false ? 'o' : '');
        }).join(',');
      }).join(';')
    ].join('|');
    if (kawaSig !== lastKawaSignature) {
      lastKawaSignature = kawaSig;
      clearGroup(kawaGroup);
      if (latestRingMesh) latestRingMesh.visible = false;
      if (latestArrowMesh) latestArrowMesh.visible = false;

    // 4人の河を余裕のある「風車型」に配置（斜め3Dカメラでも厚みによる重なりを完全防止）
    var kawaBases = [
      { x: -1.55, z: 1.85, dx: 0.61, dz: 0, rx: 0, rz: 0.83, rotY: 0 },
      { x: 2.75, z: 1.25, dx: 0, dz: -0.61, rx: 0.83, rz: 0, rotY: Math.PI / 2 },
      { x: 1.55, z: -1.85, dx: -0.61, dz: 0, rx: 0, rz: -0.83, rotY: Math.PI },
      { x: -2.75, z: -1.25, dx: 0, dz: 0.61, rx: -0.83, rz: 0, rotY: -Math.PI / 2 }
    ];
    (state.players || []).forEach(function (p, pIdx) {
      var b = kawaBases[pIdx];
      if (!b || !p.kawa) return;
      p.kawa.forEach(function (item, kIdx) {
        var col = kIdx % 6;
        var row = Math.floor(kIdx / 6);
        var m = createTileMesh(item.tile, {
          isClear: isClearMode && item.isClear !== false,
          isOpaqueBack: isClearMode && item.isClear === false
        });
        if (item.isCalled) {
          m.traverse(function (ch) {
            if (ch.isMesh && ch.material) {
              ch.material = ch.material.clone();
              ch.material.transparent = true;
              ch.material.opacity = 0.42;
              if (ch.material.color) ch.material.color.multiplyScalar(0.65);
            }
          });
        }
        m.scale.set(1.18, 1.0, 1.18);
        var px = b.x + col * b.dx + row * b.rx;
        var pz = b.z + col * b.dz + row * b.rz;
        m.position.set(px, TILE_D / 2, pz);
        m.rotation.y = b.rotY + (item.isRiichi ? Math.PI / 2 : 0);
        kawaGroup.add(m);

        if (state.justDiscarded && state.justDiscarded.playerIdx === pIdx && kIdx === p.kawa.length - 1) {
          if (latestRingMesh) {
            latestRingMesh.position.set(px, 0.03, pz);
            latestRingMesh.visible = true;
          }
          if (latestArrowMesh) {
            latestArrowMesh.position.set(px, 0.68, pz);
            latestArrowMesh.visible = true;
          }
        }
      });
    });
    }

    // 3. 3D手牌（相手）＆鳴き牌（全員）— 変化がなければ再構築をスキップ
    var enemySig = [
      isClearMode ? 1 : 0,
      state.ryukyokuReveal ? 1 : 0,
      state.playerCount || 4,
      (state.players || []).map(function (p, idx) {
        var hKey = (idx === 0) ? 0 : ((isClearMode || state.ryukyokuReveal) ? (p.hand || []).join(',') : (p.hand || []).length);
        var mKey = (p.melds || []).map(function (m) { return m.type + ':' + (m.from || 0) + ':' + (m.tiles || []).join(','); }).join('/');
        return hKey + '|' + (idx === 0 ? '' : (p.tsumoTile || '')) + '|' + mKey;
      }).join(';')
    ].join('#');
    if (enemySig !== lastEnemySignature) {
      lastEnemySignature = enemySig;
      clearGroup(enemyGroup);
    var enemyBases = {
      1: { x: 6.35, z: 0, dx: 0, dz: -0.54, rotY: -Math.PI / 2, shiftX: 0, shiftZ: 1 },
      2: { x: 0, z: -5.48, dx: -0.54, dz: 0, rotY: 0, shiftX: 1, shiftZ: 0 },
      3: { x: -6.35, z: 0, dx: 0, dz: 0.54, rotY: Math.PI / 2, shiftX: 0, shiftZ: -1 }
    };
    var meldBases = {
      0: { x: 5.75, z: 5.05, ux: -1, uz: 0, rotY: 0 }, // 自分の副露を卓上の右下へ3D配置
      1: { x: 6.65, z: -4.95, ux: 0, uz: 1, rotY: Math.PI / 2 },
      2: { x: -3.65, z: -5.48, ux: -1, uz: 0, rotY: Math.PI }, // 対面副露はレン手牌左側へ逃がし、奥・左牌山と完全に分離
      3: { x: -6.65, z: 4.95, ux: 0, uz: -1, rotY: -Math.PI / 2 }
    };
    (state.players || []).forEach(function (p, pIdx) {
      var eb = enemyBases[pIdx];
      var meldCount = (p.melds && p.melds.length) ? p.melds.length : 0;
      if (pIdx > 0 && eb) {
        var handShift = Math.min(2.2, meldCount * 0.95);
        var total = p.hand.length + (p.tsumoTile ? 1 : 0);
        for (var i = 0; i < total; i++) {
          var isTsumoSlot = (p.tsumoTile && i === total - 1);
          var code = isTsumoSlot ? p.tsumoTile : p.hand[i];
          var isClr = isTsumoSlot ? (p.tsumoClear !== false) : (p.handClear && p.handClear[i] !== false);
          var revealed = !!state.ryukyokuReveal;
          var showFace = revealed || (isClearMode && isClr);

          var tileMesh = createTileMesh(code, {
            isBackOnly: !showFace,
            isClear: isClearMode && isClr,
            isOpaqueBack: isClearMode && !isClr,
            noShadow: true
          });
          var off = i - (total - 1) / 2 + (isTsumoSlot ? 0.35 : 0);
          tileMesh.position.set(
            eb.x + eb.shiftX * handShift + off * eb.dx,
            revealed ? TILE_D / 2 : TILE_H / 2,
            eb.z + eb.shiftZ * handShift + off * eb.dz
          );
          tileMesh.rotation.order = 'YXZ';
          tileMesh.rotation.y = eb.rotY;
          // 透明牌モードで表が見えている時は少し手前へ傾けて対面・左右の牌を読みやすくする
          tileMesh.rotation.x = revealed ? 0 : (showFace ? (Math.PI / 2 - 0.24) : -Math.PI / 2);
          enemyGroup.add(tileMesh);
        }
      }

      // 相手鳴き牌（ポン・チー・暗槓・明槓）— 誰から鳴いたかに応じて1枚だけ倒す（暗槓は両端裏向き）
      var mb = meldBases[pIdx];
      if (mb && meldCount > 0) {
        var mCursor = 0;
        var pCount = state.playerCount || 4;
        p.melds.forEach(function (meld) {
          var tiles = meld.tiles || [];
          var sideIdx = -1;
          if (meld.type !== 'ankan') {
            // 3D鳴き座標は各席の右端→左端に向かって並ぶため、上家(diff=3)が末尾、下家(diff=1)が先頭
            if (meld.type === 'chi') {
              sideIdx = tiles.length - 1;
            } else if (typeof meld.from === 'number') {
              var diff = (meld.from - pIdx + pCount) % pCount;
              sideIdx = pCount === 3
                ? (diff === 1 ? 0 : tiles.length - 1)
                : (diff === 1 ? 0 : (diff === 2 ? 1 : tiles.length - 1));
            } else {
              sideIdx = tiles.length - 1;
            }
          }
          tiles.forEach(function (mt, mIdx) {
            var isAnkanBack = (meld.type === 'ankan' && (mIdx === 0 || mIdx === 3));
            var mm = createTileMesh(mt, {
              isBackOnly: isAnkanBack,
              isClear: isClearMode,
              isOpaqueBack: isClearMode && isAnkanBack
            });
            var isSideways = (mIdx === sideIdx);
            var span = isSideways ? TILE_H : TILE_W;
            mCursor += span / 2;
            mm.position.set(
              mb.x + mCursor * mb.ux,
              TILE_D / 2,
              mb.z + mCursor * mb.uz
            );
            mm.rotation.set(isAnkanBack ? Math.PI : 0, mb.rotY + (isSideways ? Math.PI / 2 : 0), 0);
            enemyGroup.add(mm);
            mCursor += span / 2 + 0.04;
          });
          mCursor += 0.20;
        });
      }
    });
    }

    // 4. 3Dリーチ棒（変化がなければ再構築をスキップ）
    var sticksSig = (state.players || []).map(function (p) { return p && p.isRiichi ? '1' : '0'; }).join('');
    if (sticksSig !== lastSticksSignature) {
      lastSticksSignature = sticksSig;
      clearGroup(sticksGroup);
    var stickPosByPlayer = [
      { x: 0, z: 1.50, rotY: 0 },
      { x: 1.65, z: 0, rotY: Math.PI / 2 },
      { x: 0, z: -1.50, rotY: 0 },
      { x: -1.65, z: 0, rotY: Math.PI / 2 }
    ];
    (state.players || []).forEach(function (p, pIdx) {
      if (!p || !p.isRiichi) return;
      var sp = stickPosByPlayer[pIdx];
      if (!sp) return;
      var sg = new THREE.Group();
      var body = new THREE.Mesh(
        new THREE.BoxGeometry(1.05, 0.08, 0.16),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 })
      );
      body.castShadow = true;
      sg.add(body);
      var redDot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 0.09, 12),
        new THREE.MeshBasicMaterial({ color: 0xdc2626 })
      );
      sg.add(redDot);
      sg.position.set(sp.x, 0.06, sp.z);
      sg.rotation.y = sp.rotY;
      sticksGroup.add(sg);
    });
    }
  }

  // ---------- 臨場感ある3D手仕草アニメーション ----------
  var SEAT_ORIGINS = [
    { x: 0, z: 6.2, rotY: 0 },
    { x: 6.2, z: 0, rotY: Math.PI / 2 },
    { x: 0, z: -6.2, rotY: Math.PI },
    { x: -6.2, z: 0, rotY: -Math.PI / 2 }
  ];

  function playDiceRoll(dealerIdx, r1, r2) {
    if (!initialized || !webglSupported) return;
    needsRender = true;
    var o = SEAT_ORIGINS[dealerIdx] || SEAT_ORIGINS[0];
    cameraKick = 0.45;

    activeDiceAnim = {
      startTime: performance.now(),
      duration: 880,
      fromX: o.x * 0.58, fromZ: o.z * 0.58,
      ringFired: false,
      targets: [
        { x: -0.52, z: 1.25, endRot: rotationForDieTop(r1) },
        { x: 0.52, z: 1.18, endRot: rotationForDieTop(r2) }
      ]
    };
  }

  // 実際の開門ツモ位置から対象プレイヤーの手元へ牌が滑らかに飛翔するツモ演出
  function playTsumoGesture(playerIdx) {
    if (!initialized || !webglSupported) return;
    needsRender = true;
    if (flyingTileMesh && flyingTileMesh.children[2]) {
      flyingTileMesh.children[2].visible = false;
    }
    var o = SEAT_ORIGINS[playerIdx] || SEAT_ORIGINS[0];
    var src = currentDrawWorldPos || { x: 0, y: 0.45, z: -4.15 };
    activeTileAnim = {
      kind: 'tsumo',
      startTime: performance.now(),
      duration: 340,
      fromX: src.x, fromY: src.y + 0.15, fromZ: src.z,
      toX: o.x * 0.92, toY: 0.35, toZ: o.z * 0.92,
      rotY: o.rotY,
      arcHeight: 0.75,
      ringFired: false
    };
  }

  // 手元から河へ放物線を描いて着卓し、衝撃波リングが広がる打牌演出
  function playDiscardGesture(playerIdx, isRiichi, tileCode) {
    if (!initialized || !webglSupported) return;
    needsRender = true;
    if (flyingTileMesh && flyingTileMesh.children[2]) {
      if (tileCode) {
        flyingTileMesh.children[2].material = getFaceMaterial(tileCode, false);
        flyingTileMesh.children[2].visible = true;
      } else {
        flyingTileMesh.children[2].visible = false;
      }
    }
    var o = SEAT_ORIGINS[playerIdx] || SEAT_ORIGINS[0];
    if (isRiichi) cameraKick = 0.5;
    activeTileAnim = {
      kind: isRiichi ? 'riichi' : 'discard',
      startTime: performance.now(),
      duration: isRiichi ? 420 : 280,
      fromX: o.x * 0.90, fromY: 0.45, fromZ: o.z * 0.90,
      toX: o.x * 0.36, toY: 0.18, toZ: o.z * 0.36,
      rotY: o.rotY,
      arcHeight: isRiichi ? 0.95 : 0.55,
      ringFired: false
    };
  }

  function resize() {
    if (!renderer || !camera || !canvasEl) return;
    needsRender = true;
    var parent = canvasEl.parentElement;
    var w = parent ? parent.clientWidth : window.innerWidth;
    var h = parent ? parent.clientHeight : window.innerHeight;
    if (w <= 0 || h <= 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function animate(now) {
    animFrameId = requestAnimationFrame(animate);
    if (!renderer || !scene || !camera) return;

    var hasActiveAnim = !!(
      activeTileAnim ||
      activeDiceAnim ||
      impactRings.length > 0 ||
      isDraggingCamera ||
      cameraKick > 0.001 ||
      Math.abs(orbitYaw) > 0.001 ||
      Math.abs(orbitPitch) > 0.001 ||
      Math.abs(targetOrbitYaw) > 0.001 ||
      Math.abs(targetOrbitPitch) > 0.001
    );
    var arrowVisible = !!(latestArrowMesh && latestArrowMesh.visible);
    if (!needsRender && !hasActiveAnim && !arrowVisible) return;
    // Fire TV / モバイル環境では描画間隔を制御してGPU負荷・発熱を抑える
    var minInterval = hasActiveAnim ? (isLowPowerDevice ? 28 : 0) : (isLowPowerDevice ? 80 : 32);
    if (!needsRender && (now - lastRenderMs) < minInterval) return;
    lastRenderMs = now;
    needsRender = false;

    if (cameraKick > 0.001) {
      cameraKick *= 0.92;
    }
    if (!isDraggingCamera) {
      targetOrbitYaw *= 0.965;
      targetOrbitPitch *= 0.965;
    }
    orbitYaw += (targetOrbitYaw - orbitYaw) * 0.16;
    orbitPitch += (targetOrbitPitch - orbitPitch) * 0.16;

    if (cameraKick > 0.001 || Math.abs(orbitYaw) > 0.001 || Math.abs(orbitPitch) > 0.001) {
      var baseDist = 10.89 - cameraKick * 0.55;
      var elev = 0.77 - orbitPitch;
      var cx = Math.sin(orbitYaw) * baseDist * Math.cos(elev);
      var cz = Math.cos(orbitYaw) * baseDist * Math.cos(elev);
      var cy = Math.sin(elev) * baseDist;
      camera.position.set(cx, cy, cz);
      camera.lookAt(0, 0, 0.55);
    } else {
      camera.position.set(0, 7.6, 7.8);
      camera.lookAt(0, 0, 0.55);
    }

    // 牌の放物線飛翔＆着卓バウンドアニメーション（雀魂・天鳳型）
    if (flyingTileMesh && activeTileAnim) {
      var t = (now - activeTileAnim.startTime) / activeTileAnim.duration;
      if (t >= 1) {
        flyingTileMesh.visible = false;
        if (!activeTileAnim.ringFired) {
          activeTileAnim.ringFired = true;
          if (activeTileAnim.kind === 'riichi') {
            spawnImpactRing(activeTileAnim.toX, activeTileAnim.toZ, 0xef4444, 3.2, 520);
            spawnImpactRing(activeTileAnim.toX, activeTileAnim.toZ, 0xfbbf24, 2.2, 420);
          } else if (activeTileAnim.kind === 'discard') {
            spawnImpactRing(activeTileAnim.toX, activeTileAnim.toZ, 0x4ade80, 1.8, 320);
          } else {
            spawnImpactRing(activeTileAnim.fromX, activeTileAnim.fromZ, 0xfde047, 1.4, 280);
          }
        }
        activeTileAnim = null;
      } else if (t >= 0) {
        flyingTileMesh.visible = true;
        var ease = 1 - Math.pow(1 - t, 2.2);
        var arc = Math.sin(t * Math.PI) * activeTileAnim.arcHeight;
        flyingTileMesh.position.set(
          activeTileAnim.fromX + (activeTileAnim.toX - activeTileAnim.fromX) * ease,
          activeTileAnim.fromY + (activeTileAnim.toY - activeTileAnim.fromY) * ease + arc,
          activeTileAnim.fromZ + (activeTileAnim.toZ - activeTileAnim.fromZ) * ease
        );
        flyingTileMesh.rotation.set(
          activeTileAnim.kind === 'tsumo' ? -Math.sin(t * Math.PI) * 0.35 : Math.sin(t * Math.PI) * 0.45,
          activeTileAnim.rotY + (activeTileAnim.kind === 'riichi' ? ease * (Math.PI / 2) : 0),
          0
        );
      }
    }

    // 衝撃波リング更新
    for (var ri = impactRings.length - 1; ri >= 0; ri--) {
      var ir = impactRings[ri];
      var rt = (now - ir.startTime) / ir.duration;
      if (rt >= 1) {
        fxGroup.remove(ir.mesh);
        ir.mesh.geometry.dispose();
        ir.mesh.material.dispose();
        impactRings.splice(ri, 1);
      } else {
        var s = 0.6 + rt * ir.maxScale;
        ir.mesh.scale.set(s, s, 1);
        ir.mesh.material.opacity = (1 - rt) * 0.85;
      }
    }

    if (activeDiceAnim) {
      var dt = (now - activeDiceAnim.startTime) / activeDiceAnim.duration;
      if (dt >= 0 && dt < 1.8) {
        var prog = Math.min(1, dt);
        diceMeshes.forEach(function (dm, idx) {
          dm.visible = true;
          var tgt = activeDiceAnim.targets[idx];
          dm.position.x = activeDiceAnim.fromX + (tgt.x - activeDiceAnim.fromX) * prog;
          dm.position.z = activeDiceAnim.fromZ + (tgt.z - activeDiceAnim.fromZ) * prog;
          var bounce = Math.abs(Math.sin(prog * Math.PI * 3.2)) * (1 - prog) * 1.9;
          dm.position.y = 0.22 + bounce;
          if (prog < 0.98) {
            dm.rotation.x = (1 - prog) * (10 + idx * 3) + tgt.endRot.x;
            dm.rotation.z = (1 - prog) * (8 - idx * 2) + tgt.endRot.z;
          } else {
            dm.rotation.set(tgt.endRot.x, 0, tgt.endRot.z);
            if (!activeDiceAnim.ringFired) {
              activeDiceAnim.ringFired = true;
              spawnImpactRing(0, 1.2, 0xfbbf24, 3.0, 460);
            }
          }
        });
      } else if (dt >= 1.8) {
        diceMeshes.forEach(function (dm) { dm.visible = false; });
        activeDiceAnim = null;
      }
    }

    if (latestArrowMesh && latestArrowMesh.visible) {
      latestArrowMesh.position.y = 0.68 + Math.sin(now * 0.008) * 0.1;
      latestArrowMesh.rotation.y = now * 0.003;
    }

    renderer.render(scene, camera);
  }

  function init(canvasId) {
    if (initialized) { resize(); return webglSupported; }
    webglSupported = checkWebGL();
    if (!webglSupported) return false;

    canvasEl = document.getElementById(canvasId || 'table3dCanvas');
    if (!canvasEl) return false;

    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvasEl,
        antialias: !isLowPowerDevice,
        alpha: true,
        powerPreference: 'high-performance'
      });
      renderer.setPixelRatio(isLowPowerDevice ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.shadowMap.enabled = false;
      if (!isLowPowerDevice && THREE.ACESFilmicToneMapping) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.78;
      }

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 100);
      camera.position.set(0, 7.6, 7.8);
      camera.lookAt(0, 0, 0.55);

      var amb = new THREE.AmbientLight(0xf1f5f9, isLowPowerDevice ? 0.56 : 0.46);
      scene.add(amb);

      var spot = new THREE.SpotLight(0xfffbeb, 0.48);
      spot.position.set(-3.5, 14, -4);
      spot.angle = Math.PI / 2.8;
      spot.penumbra = 0.55;
      scene.add(spot);

      var rim = new THREE.DirectionalLight(0xa7f3d0, 0.22);
      rim.position.set(6, 7, 5);
      scene.add(rim);

      buildTable();
      resize();

      // Webフォント (Yuji Mai) 読み込み完了後にテクスチャキャッシュを再構築して筆文字を確実に反映
      if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () {
          if (!initialized) return;
          faceTexCache = {};
          faceMatCache = {};
          lastWallSignature = '';
          lastKawaSignature = '';
          lastEnemySignature = '';
          if (lastSyncedState) syncState(lastSyncedState);
        });
      }

      if (typeof window.addEventListener === 'function') {
        window.addEventListener('resize', resize, { passive: true });
        // スワイプ／ドラッグで3D卓カメラを傾け、他家の配牌を覗き見できるようにする
        var dragStartX = 0, dragStartY = 0;
        var baseYaw = 0, basePitch = 0;
        var bindSwipeTarget = document.querySelector('#tab-game .mahjong-table-viewport') || window;
        var onStart = function (cx, cy, target) {
          if (target && target.closest && target.closest('button, .mj-tile, .mahjong-tile, .modal-content, .player-info-card')) return;
          isDraggingCamera = true;
          dragStartX = cx;
          dragStartY = cy;
          baseYaw = targetOrbitYaw;
          basePitch = targetOrbitPitch;
        };
        var onMove = function (cx, cy) {
          if (!isDraggingCamera) return;
          var dx = cx - dragStartX;
          var dy = cy - dragStartY;
          targetOrbitYaw = Math.max(-0.72, Math.min(0.72, baseYaw - dx * 0.0042));
          targetOrbitPitch = Math.max(-0.12, Math.min(0.42, basePitch + dy * 0.0032));
        };
        var onEnd = function () {
          isDraggingCamera = false;
        };
        bindSwipeTarget.addEventListener('touchstart', function (e) {
          if (e.touches && e.touches.length === 1) onStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
        }, { passive: true });
        bindSwipeTarget.addEventListener('touchmove', function (e) {
          if (e.touches && e.touches.length === 1) onMove(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: true });
        bindSwipeTarget.addEventListener('touchend', onEnd, { passive: true });
        bindSwipeTarget.addEventListener('mousedown', function (e) {
          onStart(e.clientX, e.clientY, e.target);
        });
        window.addEventListener('mousemove', function (e) {
          onMove(e.clientX, e.clientY);
        });
        window.addEventListener('mouseup', onEnd);
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () {
          faceTexCache = {};
          faceMatCache = {};
          lastWallSignature = '';
          lastKawaSignature = '';
          lastEnemySignature = '';
          lastSticksSignature = '';
          if (lastSyncedState) syncState(lastSyncedState);
        });
      }
      initialized = true;
      animFrameId = requestAnimationFrame(animate);
      document.body.classList.add('webgl-3d-active');
      return true;
    } catch (e) {
      webglSupported = false;
      return false;
    }
  }

  window.Mahjong3D = {
    init: init,
    resize: resize,
    syncState: syncState,
    playDiceRoll: playDiceRoll,
    playTsumoGesture: playTsumoGesture,
    playDiscardGesture: playDiscardGesture,
    isSupported: function () { return webglSupported; }
  };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
