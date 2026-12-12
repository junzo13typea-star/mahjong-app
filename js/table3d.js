/**
 * 雀聖AI - Three.js 本格3D麻雀卓エンジン (WebGL)
 *
 * - 立体3D麻雀卓（グリーンフェルト＋マホガニー木枠＋スポットライト＆リアル影）
 * - 6面高解像度テクスチャ3D牌（通常牌／ガラス透明牌／黒曜石不透明牌）
 * - 2段積みの3D牌山（残牌に応じてリアルタイム減少＋王牌ドラ表示）
 * - 3D河（捨て牌＋リーチ横向き＋緑3D発光リング＆矢印）
 * - 3D相手手牌（直立＋透明牌モード3/4透視＋流局倒牌アニメ）
 * - 3Dサイコロ投擲（親の席から飛んでバウンド）＆ 3D「手」のツモ/打牌/サイフリ仕草
 */
(function(window) {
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

  // 3D「手」メッシュ（サイフリ・ツモ・打牌用）
  var handModel = null;
  var activeHandAnim = null;
  var diceMeshes = [];
  var activeDiceAnim = null;
  var activeStickAnims = [];
  var cameraKick = 0;

  var faceTexCache = {};
  var diceTexCache = {};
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
  var lastStateSnapshot = null;

  function checkWebGL() {
    try {
      if (!window.THREE) return false;
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) {
      return false;
    }
  }

  // ---------- 牌テクスチャ生成（高解像度 CanvasTexture） ----------
  function createFeltTexture() {
    var c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    var ctx = c.getContext('2d');
    var grad = ctx.createRadialGradient(256, 256, 20, 256, 256, 360);
    grad.addColorStop(0, '#09815f');
    grad.addColorStop(0.65, '#05513c');
    grad.addColorStop(1, '#022c20');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // 細密なフェルト織目ノイズ
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (var y = 0; y < 512; y += 4) {
      for (var x = (y % 8 === 0 ? 0 : 2); x < 512; x += 4) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // 河エリアの薄いガイド枠
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    ctx.strokeRect(110, 110, 292, 292);
    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function getFaceTexture(tileCode, isClear) {
    var key = tileCode + (isClear ? '_c' : '_n');
    if (faceTexCache[key]) return faceTexCache[key];

    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 176;
    var ctx = c.getContext('2d');

    // 背景
    if (isClear) {
      var gc = ctx.createLinearGradient(0, 0, 128, 176);
      gc.addColorStop(0, 'rgba(235, 248, 255, 0.88)');
      gc.addColorStop(1, 'rgba(186, 230, 253, 0.72)');
      ctx.fillStyle = gc;
      ctx.fillRect(0, 0, 128, 176);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, 122, 170);
    } else {
      var gn = ctx.createLinearGradient(0, 0, 128, 176);
      gn.addColorStop(0, '#ffffff');
      gn.addColorStop(0.75, '#f1f5f9');
      gn.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = gn;
      ctx.fillRect(0, 0, 128, 176);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, 124, 172);
    }

    var defs = window.TILE_DEFS || {};
    var def = defs[tileCode] || { type: 'unknown', num: 0, kanji: '?', color: '#0f172a' };

    if (def.type === 'man') {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = def.isRed ? '#ef4444' : '#b91c1c';
      ctx.font = '900 58px "Zen Old Mincho", serif';
      ctx.fillText(def.kanji || String(def.num), 64, 56);
      ctx.font = '900 52px "Zen Old Mincho", serif';
      ctx.fillText('萬', 64, 122);
    } else if (def.type === 'honor') {
      if (def.num !== 5) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = def.color || '#0f172a';
        ctx.font = '900 84px "Zen Old Mincho", serif';
        ctx.fillText(def.kanji, 64, 90);
      } else {
        // 白: 上品な薄枠
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 4;
        ctx.strokeRect(18, 22, 92, 132);
      }
    } else if (def.type === 'pin') {
      drawPinCanvas(ctx, def.num, def.isRed);
    } else if (def.type === 'sou') {
      drawSouCanvas(ctx, def.num, def.isRed);
    }

    if (def.isRed) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(106, 22, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    faceTexCache[key] = tex;
    return tex;
  }

  function drawPinDot(ctx, x, y, r, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2.5, r * 0.28);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.56, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(x - r * 0.2, y - r * 0.2, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPinCanvas(ctx, num, isRed) {
    var blue = isRed ? '#dc2626' : '#1d4ed8';
    var red = '#dc2626';
    var green = isRed ? '#dc2626' : '#15803d';
    if (num === 1) {
      ctx.fillStyle = '#1e3a5f';
      ctx.beginPath(); ctx.arc(64, 88, 44, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(64, 88, 36, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = green;
      ctx.beginPath(); ctx.arc(64, 88, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(64, 88, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = red;
      ctx.beginPath(); ctx.arc(64, 88, 13, 0, Math.PI * 2); ctx.fill();
      return;
    }
    var map = {
      2: [[64, 48, blue], [64, 128, green]],
      3: [[34, 44, blue], [64, 88, red], [94, 132, blue]],
      4: [[38, 50, blue], [90, 50, blue], [38, 126, blue], [90, 126, blue]],
      5: [[36, 46, blue], [92, 46, blue], [64, 88, red], [36, 130, blue], [92, 130, blue]],
      6: [[40, 40, blue], [88, 40, blue], [40, 88, red], [88, 88, red], [40, 136, red], [88, 136, red]],
      7: [[32, 34, blue], [64, 50, blue], [96, 66, blue], [40, 108, red], [88, 108, red], [40, 144, red], [88, 144, red]],
      8: [[40, 34, blue], [88, 34, blue], [40, 70, blue], [88, 70, blue], [40, 106, blue], [88, 106, blue], [40, 142, blue], [88, 142, blue]],
      9: [[34, 38, blue], [64, 38, blue], [94, 38, blue], [34, 88, red], [64, 88, red], [94, 88, red], [34, 138, green], [64, 138, green], [94, 138, green]]
    };
    var r = num >= 6 ? 13 : 16;
    (map[num] || []).forEach(function(d) { drawPinDot(ctx, d[0], d[1], r, d[2]); });
  }

  function drawSouStick(ctx, x, y, w, h, color, rot) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-w / 2 - 1, -3, w + 2, 6);
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2 + 1, -1, w - 2, 2);
    ctx.restore();
  }

  function drawSouCanvas(ctx, num, isRed) {
    var g = isRed ? '#dc2626' : '#16a34a';
    var b = isRed ? '#dc2626' : '#1d4ed8';
    var r = '#dc2626';
    if (num === 1) {
      // 孔雀風一索
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(64, 104, 22, 28, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(64, 62, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = r;
      ctx.beginPath(); ctx.arc(40, 34, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(64, 26, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(88, 34, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#eab308';
      ctx.fillRect(30, 140, 68, 8);
      return;
    }
    var map = {
      2: [[64, 48, b], [64, 128, g]],
      3: [[64, 44, g], [38, 124, g], [90, 124, g]],
      4: [[38, 50, g], [90, 50, g], [38, 126, g], [90, 126, g]],
      5: [[34, 46, g], [94, 46, g], [64, 88, r], [34, 130, g], [94, 130, g]],
      6: [[36, 50, g], [64, 50, g], [92, 50, g], [36, 126, g], [64, 126, g], [92, 126, g]],
      7: [[64, 34, r], [36, 84, g], [64, 84, g], [92, 84, g], [36, 138, g], [64, 138, g], [92, 138, g]],
      8: [[28, 44, g], [100, 44, g], [52, 46, g, 0.48], [76, 46, g, -0.48], [28, 132, g], [100, 132, g], [52, 130, g, -0.48], [76, 130, g, 0.48]],
      9: [[36, 38, g], [64, 38, r], [92, 38, g], [36, 88, g], [64, 88, r], [92, 88, g], [36, 138, g], [64, 138, r], [92, 138, g]]
    };
    var sw = num >= 6 ? 12 : 15;
    var sh = num >= 7 ? 38 : 48;
    (map[num] || []).forEach(function(s) {
      drawSouStick(ctx, s[0], s[1], sw, sh, s[2], s[3] || 0);
    });
  }

  function initSharedMaterials() {
    if (sideMatNormal) return;
    sideMatNormal = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35 });
    backMatNormal = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3 });
    backMatOpaque = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.25 });
    clearSideMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd, transparent: true, opacity: 0.48, roughness: 0.15
    });
    clearBackMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.35, roughness: 0.12
    });
  }

  // 牌3Dメッシュ生成（表=+Y向きに横たわる基準、立ち上げは親側の rotation.x で制御）
  function createTileMesh(tileCode, opts) {
    initSharedMaterials();
    opts = opts || {};
    var isClear = !!opts.isClear;
    var isBackOnly = !!opts.isBackOnly;
    var isOpaqueBack = !!opts.isOpaqueBack;

    var geo = new THREE.BoxGeometry(TILE_W, TILE_D, TILE_H);
    var backMat = isOpaqueBack ? backMatOpaque : (isClear ? clearBackMat : backMatNormal);
    var sideMat = isClear ? clearSideMat : sideMatNormal;

    var topMat;
    if (isBackOnly) {
      topMat = sideMatNormal;
    } else {
      var tex = getFaceTexture(tileCode || '1m', isClear);
      topMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: isClear,
        opacity: isClear ? 0.92 : 1.0,
        roughness: isClear ? 0.15 : 0.28
      });
    }
    // BoxGeometry faces: +x, -x, +y(top), -y(bottom), +z, -z
    var mats = [sideMat, sideMat, topMat, backMat, sideMat, sideMat];
    var mesh = new THREE.Mesh(geo, mats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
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
    (pips[num] || []).forEach(function(p) {
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2); ctx.fill();
    });
    var tex = new THREE.CanvasTexture(c);
    diceTexCache[num] = tex;
    return tex;
  }

  function createDieMesh() {
    var geo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    // +x:3, -x:4, +y:1, -y:6, +z:2, -z:5
    var mats = [
      new THREE.MeshStandardMaterial({ map: getDiceTexture(3), roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(4), roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(1), roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(6), roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(2), roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(5), roughness: 0.25 })
    ];
    var m = new THREE.Mesh(geo, mats);
    m.castShadow = true;
    return m;
  }

  function rotationForDieTop(num) {
    // Box faces: +y=1, -y=6, +x=3, -x=4, +z=2, -z=5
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

  // ---------- 3D「手・腕」モデル（サイフリ・ツモ・打牌の仕草用） ----------
  function createHandModel() {
    var g = new THREE.Group();
    var skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.55 });
    var sleeveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });

    // 袖（手首）
    var sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.28, 0.9), sleeveMat);
    sleeve.position.set(0, 0.14, 0.72);
    sleeve.castShadow = true;
    g.add(sleeve);

    // 手の甲
    var palm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.56), skinMat);
    palm.position.set(0, 0.12, 0.12);
    palm.castShadow = true;
    g.add(palm);

    // 親指・人差し指・中指（つまむ仕草）
    var fingerGeo = new THREE.BoxGeometry(0.13, 0.14, 0.42);
    var f1 = new THREE.Mesh(fingerGeo, skinMat);
    f1.position.set(-0.14, 0.06, -0.26);
    f1.rotation.x = 0.25;
    g.add(f1);

    var f2 = new THREE.Mesh(fingerGeo, skinMat);
    f2.position.set(0.06, 0.06, -0.28);
    f2.rotation.x = 0.25;
    g.add(f2);

    var thumb = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.14, 0.34), skinMat);
    thumb.position.set(0.22, 0.04, -0.14);
    thumb.rotation.y = 0.35;
    thumb.rotation.x = 0.2;
    g.add(thumb);

    g.visible = false;
    return g;
  }

  // ---------- 卓の構築 ----------
  function buildTable() {
    tableGroup = new THREE.Group();

    // フェルト盤面
    var feltGeo = new THREE.PlaneGeometry(13.6, 13.6);
    var feltMat = new THREE.MeshStandardMaterial({
      map: createFeltTexture(),
      roughness: 0.85,
      metalness: 0.04
    });
    var felt = new THREE.Mesh(feltGeo, feltMat);
    felt.rotation.x = -Math.PI / 2;
    felt.receiveShadow = true;
    tableGroup.add(felt);

    // 高級マホガニー木枠
    var woodMat = new THREE.MeshStandardMaterial({ color: 0x3b1f09, roughness: 0.38, metalness: 0.12 });
    var goldMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.75 });
    var frameBars = [
      [0, 0.22, -7.05, 14.6, 0.44, 0.55],
      [0, 0.22, 7.05, 14.6, 0.44, 0.55],
      [-7.05, 0.22, 0, 0.55, 0.44, 13.6],
      [7.05, 0.22, 0, 0.55, 0.44, 13.6]
    ];
    frameBars.forEach(function(b) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(b[3], b[4], b[5]), woodMat);
      m.position.set(b[0], b[1], b[2]);
      m.receiveShadow = true;
      tableGroup.add(m);
    });

    // 中央コンパス3D台座はHTMLコンパスと重なりズレを防ぐため控えめな薄い台座にする
    var centerBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.04, 2.3),
      new THREE.MeshStandardMaterial({ color: 0x064e3b, roughness: 0.7, metalness: 0.1 })
    );
    centerBase.position.set(0, 0.02, 0);
    centerBase.receiveShadow = true;
    tableGroup.add(centerBase);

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

    handModel = createHandModel();
    scene.add(handModel);

    // 3Dサイコロ2個
    for (var i = 0; i < 2; i++) {
      var d = createDieMesh();
      d.visible = false;
      fxGroup.add(d);
      diceMeshes.push(d);
    }

    // 最新捨て牌の3D緑リング＆上下矢印
    var ringGeo = new THREE.RingGeometry(0.32, 0.42, 24);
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
    while (g.children.length > 0) {
      g.remove(g.children[0]);
    }
  }

  // ---------- 状態同期 (game.js の renderBoard から呼ばれる) ----------
  function syncState(state) {
    if (!initialized || !webglSupported || !state) return;
    lastStateSnapshot = state;
    var isClearMode = !!state.clearMode;

    // 1. 3D牌山（2段積み・残牌に応じて減る）
    clearGroup(wallsGroup);
    var totalStacks = 39; // 上13 + 左13 + 右13 幢
    var maxWall = state.playerCount === 3 ? 55 : 70;
    var ratio = maxWall > 0 ? Math.max(0, Math.min(1, state.wallCount / maxWall)) : 0;
    var activeTiles = Math.ceil(totalStacks * 2 * ratio);
    var sides = [
      { x: 0, z: -5.3, dx: -0.44, dz: 0, rotY: 0, count: 13 },
      { x: -5.3, z: 0, dx: 0, dz: 0.44, rotY: Math.PI / 2, count: 13 },
      { x: 5.3, z: 0, dx: 0, dz: -0.44, rotY: -Math.PI / 2, count: 13 }
    ];
    var drawnIdx = 0;
    sides.forEach(function(s) {
      for (var i = 0; i < s.count; i++) {
        for (var layer = 1; layer >= 0; layer--) {
          if (drawnIdx >= activeTiles) continue;
          drawnIdx++;
          var m = createTileMesh(null, {
            isBackOnly: true,
            isClear: isClearMode,
            isOpaqueBack: isClearMode
          });
          var offset = (i - (s.count - 1) / 2);
          m.position.set(
            s.x + offset * s.dx,
            TILE_D / 2 + layer * (TILE_D + 0.02),
            s.z + offset * s.dz
          );
          m.rotation.set(Math.PI, s.rotY, 0);
          wallsGroup.add(m);
        }
      }
    });

    // 2. 3D河（4家分）
    clearGroup(kawaGroup);
    if (latestRingMesh) latestRingMesh.visible = false;
    if (latestArrowMesh) latestArrowMesh.visible = false;

    var kawaBases = [
      { x: -1.35, z: 2.15, dx: 0.54, dz: 0, rx: 0, rz: 0.74, rotY: 0 },           // 0: 自分
      { x: 2.15, z: 1.35, dx: 0, dz: -0.54, rx: 0.74, rz: 0, rotY: Math.PI / 2 },  // 1: 下家
      { x: 1.35, z: -2.15, dx: -0.54, dz: 0, rx: 0, rz: -0.74, rotY: Math.PI },    // 2: 対面
      { x: -2.15, z: -1.35, dx: 0, dz: 0.54, rx: -0.74, rz: 0, rotY: -Math.PI / 2 } // 3: 上家
    ];
    (state.players || []).forEach(function(p, pIdx) {
      var b = kawaBases[pIdx];
      if (!b || !p.kawa) return;
      p.kawa.forEach(function(item, kIdx) {
        var col = kIdx % 6;
        var row = Math.floor(kIdx / 6);
        var m = createTileMesh(item.tile, {
          isClear: isClearMode && item.isClear !== false,
          isOpaqueBack: isClearMode && item.isClear === false
        });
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
            latestArrowMesh.position.set(px, 0.65, pz);
            latestArrowMesh.visible = true;
          }
        }
      });
    });

    // 3. 3D相手手牌（直立＋透明牌モード3/4透視＋流局倒牌）
    // rotY は「卓の中心を向く角度」に統一し、表向き(showFace)は rotation.x = +PI/2、裏向きは -PI/2
    clearGroup(enemyGroup);
    var enemyBases = {
      1: { x: 4.35, z: 0, dx: 0, dz: -0.52, rotY: -Math.PI / 2 }, // 下家(右): -x(卓中央)向き
      2: { x: 0, z: -4.2, dx: -0.52, dz: 0, rotY: 0 },           // 対面(上): +z(卓中央)向き
      3: { x: -4.35, z: 0, dx: 0, dz: 0.52, rotY: Math.PI / 2 }  // 上家(左): +x(卓中央)向き
    };
    (state.players || []).forEach(function(p, pIdx) {
      if (pIdx === 0) return;
      var eb = enemyBases[pIdx];
      if (!eb) return;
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
          isOpaqueBack: isClearMode && !isClr
        });
        var off = i - (total - 1) / 2 + (isTsumoSlot ? 0.35 : 0);
        tileMesh.position.set(
          eb.x + off * eb.dx,
          revealed ? TILE_D / 2 : TILE_H / 2,
          eb.z + off * eb.dz
        );
        tileMesh.rotation.order = 'YXZ';
        tileMesh.rotation.y = eb.rotY;
        tileMesh.rotation.x = revealed ? 0 : (showFace ? Math.PI / 2 : -Math.PI / 2);
        enemyGroup.add(tileMesh);
      }
    });

    // 4. 3Dリーチ棒
    clearGroup(sticksGroup);
    for (var rs = 0; rs < Math.min(4, state.riichiSticks || 0); rs++) {
      var stick = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.08, 0.16),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 })
      );
      stick.position.set((rs - 1.5) * 0.25, 0.14, 1.48);
      stick.castShadow = true;
      sticksGroup.add(stick);
    }
  }

  // ---------- 3Dアニメーション API ----------
  var SEAT_ORIGINS = [
    { x: 0, z: 5.5, rotY: 0 },             // 0: 自分
    { x: 5.5, z: 0, rotY: Math.PI / 2 },   // 1: 下家
    { x: 0, z: -5.5, rotY: Math.PI },      // 2: 対面
    { x: -5.5, z: 0, rotY: -Math.PI / 2 }  // 3: 上家
  ];

  // 親の席から3Dの手が伸びてサイコロを2個振る仕草
  function playDiceRoll(dealerIdx, r1, r2) {
    if (!initialized || !webglSupported) return;
    var o = SEAT_ORIGINS[dealerIdx] || SEAT_ORIGINS[0];
    cameraKick = 0.6;

    // 手がサイコロを振って引く仕草
    activeHandAnim = {
      startTime: performance.now(),
      duration: 650,
      fromX: o.x * 1.05, fromY: 1.5, fromZ: o.z * 1.05,
      toX: o.x * 0.35, toY: 1.2, toZ: o.z * 0.35,
      rotY: o.rotY,
      flick: true
    };

    activeDiceAnim = {
      startTime: performance.now() + 180,
      duration: 850,
      fromX: o.x * 0.45, fromZ: o.z * 0.45,
      targets: [
        { x: -0.45, z: 0.15, endRot: rotationForDieTop(r1) },
        { x: 0.45, z: -0.15, endRot: rotationForDieTop(r2) }
      ]
    };
  }

  // 牌山から牌を取ってくる仕草（ツモ）
  function playTsumoGesture(playerIdx) {
    if (!initialized || !webglSupported) return;
    var o = SEAT_ORIGINS[playerIdx] || SEAT_ORIGINS[0];
    activeHandAnim = {
      startTime: performance.now(),
      duration: 380,
      fromX: o.x * 0.72, fromY: 1.35, fromZ: o.z * 0.72,
      toX: o.x * 0.92, toY: 0.95, toZ: o.z * 0.92,
      rotY: o.rotY,
      flick: false
    };
  }

  // 手元から河へ牌を切る仕草（打牌）
  function playDiscardGesture(playerIdx, isRiichi) {
    if (!initialized || !webglSupported) return;
    var o = SEAT_ORIGINS[playerIdx] || SEAT_ORIGINS[0];
    activeHandAnim = {
      startTime: performance.now(),
      duration: isRiichi ? 480 : 320,
      fromX: o.x * 0.9, fromY: 1.15, fromZ: o.z * 0.9,
      toX: o.x * 0.38, toY: 0.65, toZ: o.z * 0.38,
      rotY: o.rotY,
      flick: !!isRiichi
    };
  }

  function resize() {
    if (!renderer || !camera || !canvasEl) return;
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

    // カメラの微妙な演出キック復帰
    if (cameraKick > 0.001) {
      cameraKick *= 0.92;
      camera.position.set(0, 12.2 - cameraKick * 0.8, 10.6 - cameraKick * 0.8);
      camera.lookAt(0, 0, 0.4);
    }

    // 3D「手」仕草アニメーション
    if (handModel && activeHandAnim) {
      var t = (now - activeHandAnim.startTime) / activeHandAnim.duration;
      if (t >= 1) {
        handModel.visible = false;
        activeHandAnim = null;
      } else if (t >= 0) {
        handModel.visible = true;
        var ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        var back = t < 0.6 ? (t / 0.6) : (1 - (t - 0.6) / 0.4);
        handModel.position.set(
          activeHandAnim.fromX + (activeHandAnim.toX - activeHandAnim.fromX) * back,
          activeHandAnim.fromY + (activeHandAnim.toY - activeHandAnim.fromY) * back + Math.sin(t * Math.PI) * 0.35,
          activeHandAnim.fromZ + (activeHandAnim.toZ - activeHandAnim.fromZ) * back
        );
        handModel.rotation.y = activeHandAnim.rotY;
        handModel.rotation.x = activeHandAnim.flick ? Math.sin(ease * Math.PI * 2) * 0.45 : -0.15;
      }
    }

    // 3Dサイコロ投擲・バウンド
    if (activeDiceAnim) {
      var dt = (now - activeDiceAnim.startTime) / activeDiceAnim.duration;
      if (dt >= 0 && dt < 1.8) {
        var prog = Math.min(1, dt);
        diceMeshes.forEach(function(dm, idx) {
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
          }
        });
      } else if (dt >= 1.8) {
        diceMeshes.forEach(function(dm) { dm.visible = false; });
        activeDiceAnim = null;
      }
    }

    // 最新捨て牌の矢印上下揺れ
    if (latestArrowMesh && latestArrowMesh.visible) {
      latestArrowMesh.position.y = 0.65 + Math.sin(now * 0.008) * 0.1;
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
      renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100);
      camera.position.set(0, 12.2, 10.6);
      camera.lookAt(0, 0, 0.4);

      var amb = new THREE.AmbientLight(0xd1fae5, 0.62);
      scene.add(amb);

      var spot = new THREE.SpotLight(0xfffbeb, 1.3);
      spot.position.set(0, 15, 3);
      spot.angle = Math.PI / 3.2;
      spot.penumbra = 0.45;
      spot.castShadow = true;
      spot.shadow.mapSize.width = 1024;
      spot.shadow.mapSize.height = 1024;
      scene.add(spot);

      var rim = new THREE.DirectionalLight(0xa7f3d0, 0.42);
      rim.position.set(-7, 8, -6);
      scene.add(rim);

      buildTable();
      resize();

      if (typeof window.addEventListener === 'function') {
        window.addEventListener('resize', resize, { passive: true });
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
    isSupported: function() { return webglSupported; }
  };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
