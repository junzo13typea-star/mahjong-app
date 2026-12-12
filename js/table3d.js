/**
 * 雀聖AI - Three.js 本格3D麻雀卓エンジン (WebGL) v2
 *
 * - 角丸ベベル付き3D牌ジオメトリ＋高精細256x352象牙彫り込みテクスチャ
 * - 正しい物理配置: 外側(木枠沿い)=4家の手牌 → その内側=4辺の2段牌山 → 中央=河＆コンパス
 * - 有機的な関節付き3D「手・腕」モデル（白手袋・指の開閉・手首スナップ）による
 *   サイフリ／山からのツモ／河への打牌の臨場感ある仕草アニメーション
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

  // 有機的3D手モデル＆アニメーション
  var handRig = null;
  var activeHandAnim = null;
  var diceMeshes = [];
  var activeDiceAnim = null;
  var cameraKick = 0;

  var faceTexCache = {};
  var diceTexCache = {};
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

  function checkWebGL() {
    try {
      if (!window.THREE) return false;
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) {
      return false;
    }
  }

  // ---------- 高精細フェルト＆牌テクスチャ ----------
  function createFeltTexture() {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    var ctx = c.getContext('2d');
    var grad = ctx.createRadialGradient(256, 256, 20, 256, 256, 360);
    grad.addColorStop(0, '#09815f');
    grad.addColorStop(0.65, '#05513c');
    grad.addColorStop(1, '#022c20');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (var y = 0; y < 512; y += 4) {
      for (var x = (y % 8 === 0 ? 0 : 2); x < 512; x += 4) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    ctx.strokeRect(128, 128, 256, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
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

  function getFaceTexture(tileCode, isClear) {
    var key = tileCode + (isClear ? '_c2' : '_n2');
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
      // 象牙・ユリア樹脂風の温かいグラデーション
      var gn = ctx.createLinearGradient(0, 0, W, H);
      gn.addColorStop(0, '#ffffff');
      gn.addColorStop(0.55, '#faf8f3');
      gn.addColorStop(1, '#e8e4da');
      ctx.fillStyle = gn;
      ctx.fillRect(0, 0, W, H);
      // 内側彫り込みリム
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 4;
      roundRectPath(ctx, 14, 14, W - 28, H - 28, 14);
      ctx.stroke();
    }

    // 外枠
    ctx.strokeStyle = isClear ? 'rgba(56, 189, 248, 0.9)' : 'rgba(203, 213, 225, 0.8)';
    ctx.lineWidth = 6;
    roundRectPath(ctx, 6, 6, W - 12, H - 12, 20);
    ctx.stroke();

    var defs = window.TILE_DEFS || {};
    var def = defs[tileCode] || { type: 'unknown', num: 0, kanji: '?', color: '#0f172a' };

    // 彫り込みシャドウ付きで図柄を描画
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 2;

    if (def.type === 'man') {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = def.isRed ? '#dc2626' : '#b91c1c';
      ctx.font = '900 116px "Zen Old Mincho", serif';
      ctx.fillText(def.kanji || String(def.num), 128, 110);
      ctx.font = '900 104px "Zen Old Mincho", serif';
      ctx.fillText('萬', 128, 244);
    } else if (def.type === 'honor') {
      if (def.num !== 5) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = def.color || '#0f172a';
        ctx.font = '900 166px "Zen Old Mincho", serif';
        ctx.fillText(def.kanji, 128, 180);
      } else {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 6;
        roundRectPath(ctx, 38, 46, W - 76, H - 92, 12);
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
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(5, r * 0.28);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    var g = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, 2, x, y, r * 0.65);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, color);
    g.addColorStop(1, color);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.56, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPinCanvas(ctx, num, isRed) {
    var blue = isRed ? '#dc2626' : '#1d4ed8';
    var red = '#dc2626';
    var green = isRed ? '#dc2626' : '#15803d';
    if (num === 1) {
      ctx.fillStyle = '#1e3a5f';
      ctx.beginPath(); ctx.arc(128, 176, 88, 0, Math.PI * 2); ctx.fill();
      for (var i = 0; i < 12; i++) {
        var a = (Math.PI * 2 * i) / 12;
        ctx.fillStyle = i % 2 === 0 ? '#fde047' : '#ffffff';
        ctx.beginPath();
        ctx.arc(128 + 76 * Math.cos(a), 176 + 76 * Math.sin(a), 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(128, 176, 68, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = green;
      ctx.beginPath(); ctx.arc(128, 176, 56, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(128, 176, 36, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = red;
      ctx.beginPath(); ctx.arc(128, 176, 24, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.arc(120, 168, 7, 0, Math.PI * 2); ctx.fill();
      return;
    }
    var map = {
      2: [[128, 96, blue], [128, 256, green]],
      3: [[68, 88, blue], [128, 176, red], [188, 264, blue]],
      4: [[76, 100, blue], [180, 100, blue], [76, 252, blue], [180, 252, blue]],
      5: [[72, 92, blue], [184, 92, blue], [128, 176, red], [72, 260, blue], [184, 260, blue]],
      6: [[80, 80, blue], [176, 80, blue], [80, 176, red], [176, 176, red], [80, 272, red], [176, 272, red]],
      7: [[64, 68, blue], [128, 100, blue], [192, 132, blue], [80, 216, red], [176, 216, red], [80, 288, red], [176, 288, red]],
      8: [[80, 68, blue], [176, 68, blue], [80, 140, blue], [176, 140, blue], [80, 212, blue], [176, 212, blue], [80, 284, blue], [176, 284, blue]],
      9: [[68, 76, blue], [128, 76, blue], [188, 76, blue], [68, 176, red], [128, 176, red], [188, 176, red], [68, 276, green], [128, 276, green], [188, 276, green]]
    };
    var r = num >= 6 ? 25 : 31;
    (map[num] || []).forEach(function(d) { drawPinDot(ctx, d[0], d[1], r, d[2]); });
  }

  function drawSouStick(ctx, x, y, w, h, color, rot) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    // 丸みのある竹節
    ctx.fillStyle = color;
    roundRectPath(ctx, -w / 2, -h / 2, w, h, w * 0.35);
    ctx.fill();
    // 縦ハイライト
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    roundRectPath(ctx, -w * 0.28, -h * 0.42, w * 0.24, h * 0.84, w * 0.12);
    ctx.fill();
    // 白い竹節
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, -w / 2 - 2, -6, w + 4, 12, 4);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2 + 2, -2, w - 4, 4);
    ctx.restore();
  }

  function drawSouCanvas(ctx, num, isRed) {
    var g = isRed ? '#dc2626' : '#16a34a';
    var b = isRed ? '#dc2626' : '#1d4ed8';
    var r = '#dc2626';
    if (num === 1) {
      // 華やかな孔雀一索
      [[-42, -70], [-14, -84], [14, -84], [42, -70]].forEach(function(pt) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(128, 200);
        ctx.quadraticCurveTo(128 + pt[0] * 1.4, 176 + pt[1] * 0.6, 128 + pt[0], 176 + pt[1]);
        ctx.quadraticCurveTo(128 + pt[0] * 0.3, 176 + pt[1] * 0.5, 128, 200);
        ctx.fill();
        ctx.fillStyle = r;
        ctx.beginPath(); ctx.arc(128 + pt[0], 176 + pt[1], 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath(); ctx.arc(128 + pt[0], 176 + pt[1], 4, 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(128, 210, 34, 42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(128, 146, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#eab308';
      ctx.beginPath(); ctx.moveTo(106, 146); ctx.lineTo(82, 152); ctx.lineTo(106, 158); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(118, 142, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(117, 142, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ca8a04';
      roundRectPath(ctx, 64, 276, 128, 14, 7);
      ctx.fill();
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
    var sw = num >= 6 ? 24 : 30;
    var sh = num >= 7 ? 76 : 96;
    (map[num] || []).forEach(function(s) {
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

    // 象牙本体（上側約68%）
    sharedTileBodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: TILE_D * 0.64,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.02,
      bevelThickness: 0.02
    });
    sharedTileBodyGeo.rotateX(-Math.PI / 2);

    // 竹/琥珀背面層（下側約32%）
    sharedTileBackGeo = new THREE.ExtrudeGeometry(shape, {
      depth: TILE_D * 0.30,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.018,
      bevelThickness: 0.018
    });
    sharedTileBackGeo.rotateX(-Math.PI / 2);

    sharedFacePlaneGeo = new THREE.PlaneGeometry(TILE_W * 0.94, TILE_H * 0.94);
    sharedFacePlaneGeo.rotateX(-Math.PI / 2);
  }

  function initSharedMaterials() {
    if (sideMatNormal) return;
    createRoundedTileGeos();
    sideMatNormal = new THREE.MeshStandardMaterial({ color: 0xf5f2eb, roughness: 0.3, metalness: 0.04 });
    backMatNormal = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.28, metalness: 0.05 });
    backMatOpaque = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.22, metalness: 0.35 });
    clearSideMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe, transparent: true, opacity: 0.55, roughness: 0.12
    });
    clearBackMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.35, roughness: 0.12
    });
  }

  // 2層丸角ベベル＋高精細表面プレートによる本物の3D麻雀牌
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
    backMesh.castShadow = true;
    backMesh.receiveShadow = true;
    group.add(backMesh);

    // 象牙本体層（上）
    var bodyMesh = new THREE.Mesh(sharedTileBodyGeo, bodyMat);
    bodyMesh.position.y = -TILE_D / 2 + TILE_D * 0.34;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    group.add(bodyMesh);

    if (!isBackOnly) {
      var tex = getFaceTexture(tileCode || '1m', isClear);
      var faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: isClear ? 0.94 : 1.0,
        roughness: isClear ? 0.14 : 0.24
      });
      var faceMesh = new THREE.Mesh(sharedFacePlaneGeo, faceMat);
      faceMesh.position.y = TILE_D / 2 + 0.025;
      group.add(faceMesh);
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
    (pips[num] || []).forEach(function(p) {
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2); ctx.fill();
    });
    var tex = new THREE.CanvasTexture(c);
    diceTexCache[num] = tex;
    return tex;
  }

  function createDieMesh() {
    var geo = new THREE.BoxGeometry(0.40, 0.40, 0.40);
    var mats = [
      new THREE.MeshStandardMaterial({ map: getDiceTexture(3), roughness: 0.22 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(4), roughness: 0.22 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(1), roughness: 0.22 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(6), roughness: 0.22 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(2), roughness: 0.22 }),
      new THREE.MeshStandardMaterial({ map: getDiceTexture(5), roughness: 0.22 })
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

  // ---------- 有機的関節付き 3D「手・腕」モデル (白手袋＋丸みのある指節) ----------
  function createFinger(len, rad, mat) {
    var fg = new THREE.Group();
    var seg1 = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.9, rad, len * 0.55, 10), mat);
    seg1.rotation.x = Math.PI / 2;
    seg1.position.z = -len * 0.27;
    seg1.castShadow = true;
    fg.add(seg1);

    var joint = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.92, 10, 8), mat);
    joint.position.z = -len * 0.55;
    fg.add(joint);

    var tipGroup = new THREE.Group();
    tipGroup.position.z = -len * 0.55;
    var seg2 = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.72, rad * 0.9, len * 0.45, 10), mat);
    seg2.rotation.x = Math.PI / 2;
    seg2.position.z = -len * 0.22;
    seg2.castShadow = true;
    tipGroup.add(seg2);

    var tipCap = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.72, 10, 8), mat);
    tipCap.position.z = -len * 0.45;
    tipGroup.add(tipCap);

    tipGroup.rotation.x = 0.45;
    fg.add(tipGroup);
    return { root: fg, tip: tipGroup };
  }

  function createHandRig() {
    var root = new THREE.Group();
    // 上品な白手袋（プロ雀士/高級カジノディーラー風）＋ダークスーツ袖
    var gloveMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.42, metalness: 0.05 });
    var cuffMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });
    var goldBtnMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.8 });

    // 前腕・袖
    var arm = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 1.35, 14), cuffMat);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(0, 0.08, 0.95);
    arm.castShadow = true;
    root.add(arm);

    // カフスボタン
    var cuff = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), goldBtnMat);
    cuff.position.set(0.24, 0.08, 0.45);
    root.add(cuff);

    // 手首ジョイントグループ
    var wrist = new THREE.Group();
    wrist.position.set(0, 0.05, 0.28);
    root.add(wrist);

    // 丸みのある手のひら
    var palm = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12), gloveMat);
    palm.scale.set(1.05, 0.46, 1.25);
    palm.position.set(0, 0, -0.18);
    palm.castShadow = true;
    wrist.add(palm);

    // 4本の指 + 親指
    var fIndex = createFinger(0.46, 0.055, gloveMat);
    fIndex.root.position.set(-0.15, 0.02, -0.42);
    wrist.add(fIndex.root);

    var fMiddle = createFinger(0.50, 0.058, gloveMat);
    fMiddle.root.position.set(-0.04, 0.03, -0.44);
    wrist.add(fMiddle.root);

    var fRing = createFinger(0.46, 0.054, gloveMat);
    fRing.root.position.set(0.07, 0.02, -0.42);
    wrist.add(fRing.root);

    var fPinky = createFinger(0.38, 0.046, gloveMat);
    fPinky.root.position.set(0.17, 0.0, -0.38);
    wrist.add(fPinky.root);

    var fThumb = createFinger(0.38, 0.06, gloveMat);
    fThumb.root.position.set(-0.22, -0.02, -0.16);
    fThumb.root.rotation.y = 0.55;
    wrist.add(fThumb.root);

    root.visible = false;
    return {
      root: root,
      wrist: wrist,
      fingers: [fIndex, fMiddle, fRing, fPinky],
      thumb: fThumb
    };
  }

  function setHandPose(rig, curl, spread) {
    if (!rig) return;
    rig.fingers.forEach(function(f, i) {
      f.root.rotation.x = curl * 0.7;
      f.tip.rotation.x = 0.35 + curl * 0.75;
      f.root.rotation.y = (i - 1.5) * spread;
    });
    rig.thumb.root.rotation.x = curl * 0.5;
    rig.thumb.tip.rotation.x = 0.25 + curl * 0.5;
  }

  // ---------- 卓の構築 ----------
  function buildTable() {
    tableGroup = new THREE.Group();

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

    // マホガニー木枠
    var woodMat = new THREE.MeshStandardMaterial({ color: 0x3b1f09, roughness: 0.38, metalness: 0.12 });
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

    // 中央控えめ台座
    var centerBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.04, 2.2),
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

    handRig = createHandRig();
    scene.add(handRig.root);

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
    var isClearMode = !!state.clearMode;

    // 1. 3D牌山（手牌の内側: ±4.05 に4辺配置。自分の手牌の奥に山がある自然な配置！）
    clearGroup(wallsGroup);
    var totalStacks = 48; // 4辺 × 12幢
    var maxWall = state.playerCount === 3 ? 55 : 70;
    var ratio = maxWall > 0 ? Math.max(0, Math.min(1, state.wallCount / maxWall)) : 0;
    var activeTiles = Math.ceil(totalStacks * 2 * ratio);
    var sides = [
      { x: 0, z: -4.05, dx: -0.52, dz: 0, rotY: 0, count: 12 },           // 対面山
      { x: -4.05, z: 0, dx: 0, dz: 0.52, rotY: Math.PI / 2, count: 12 },   // 上家山
      { x: 0, z: 4.05, dx: 0.52, dz: 0, rotY: Math.PI, count: 12 },        // 自山（手前・自分手牌の奥）
      { x: 4.05, z: 0, dx: 0, dz: -0.52, rotY: -Math.PI / 2, count: 12 }   // 下家山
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

    // 2. 3D河（牌山のさらに内側: ±1.95）
    clearGroup(kawaGroup);
    if (latestRingMesh) latestRingMesh.visible = false;
    if (latestArrowMesh) latestArrowMesh.visible = false;

    var kawaBases = [
      { x: -1.35, z: 1.95, dx: 0.54, dz: 0, rx: 0, rz: 0.74, rotY: 0 },
      { x: 1.95, z: 1.35, dx: 0, dz: -0.54, rx: 0.74, rz: 0, rotY: Math.PI / 2 },
      { x: 1.35, z: -1.95, dx: -0.54, dz: 0, rx: 0, rz: -0.74, rotY: Math.PI },
      { x: -1.95, z: -1.35, dx: 0, dz: 0.54, rx: -0.74, rz: 0, rotY: -Math.PI / 2 }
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
            latestArrowMesh.position.set(px, 0.68, pz);
            latestArrowMesh.visible = true;
          }
        }
      });
    });

    // 3. 3D相手手牌（一番外側・木枠寄り: ±5.65 に配置 → 山の奥になる！）
    clearGroup(enemyGroup);
    var enemyBases = {
      1: { x: 5.65, z: 0, dx: 0, dz: -0.54, rotY: -Math.PI / 2 },
      2: { x: 0, z: -5.55, dx: -0.54, dz: 0, rotY: 0 },
      3: { x: -5.65, z: 0, dx: 0, dz: 0.54, rotY: Math.PI / 2 }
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

  // ---------- 臨場感ある3D手仕草アニメーション ----------
  var SEAT_ORIGINS = [
    { x: 0, z: 6.2, rotY: 0 },
    { x: 6.2, z: 0, rotY: Math.PI / 2 },
    { x: 0, z: -6.2, rotY: Math.PI },
    { x: -6.2, z: 0, rotY: -Math.PI / 2 }
  ];

  function playDiceRoll(dealerIdx, r1, r2) {
    if (!initialized || !webglSupported) return;
    var o = SEAT_ORIGINS[dealerIdx] || SEAT_ORIGINS[0];
    cameraKick = 0.55;

    activeHandAnim = {
      kind: 'dice',
      startTime: performance.now(),
      duration: 720,
      fromX: o.x * 1.0, fromY: 1.8, fromZ: o.z * 1.0,
      toX: o.x * 0.32, toY: 1.25, toZ: o.z * 0.32,
      rotY: o.rotY
    };

    activeDiceAnim = {
      startTime: performance.now() + 200,
      duration: 850,
      fromX: o.x * 0.35, fromZ: o.z * 0.35,
      targets: [
        { x: -0.45, z: 0.15, endRot: rotationForDieTop(r1) },
        { x: 0.45, z: -0.15, endRot: rotationForDieTop(r2) }
      ]
    };
  }

  // 牌山から牌をつまんで手元へ持ってくる仕草
  function playTsumoGesture(playerIdx) {
    if (!initialized || !webglSupported) return;
    var o = SEAT_ORIGINS[playerIdx] || SEAT_ORIGINS[0];
    activeHandAnim = {
      kind: 'tsumo',
      startTime: performance.now(),
      duration: 420,
      fromX: o.x * 0.92, fromY: 1.25, fromZ: o.z * 0.92,
      toX: o.x * 0.64, toY: 0.85, toZ: o.z * 0.64,
      rotY: o.rotY
    };
  }

  // 手元から河へ牌を運んで手首スナップで切る仕草
  function playDiscardGesture(playerIdx, isRiichi) {
    if (!initialized || !webglSupported) return;
    var o = SEAT_ORIGINS[playerIdx] || SEAT_ORIGINS[0];
    activeHandAnim = {
      kind: isRiichi ? 'riichi' : 'discard',
      startTime: performance.now(),
      duration: isRiichi ? 520 : 340,
      fromX: o.x * 0.92, fromY: 1.15, fromZ: o.z * 0.92,
      toX: o.x * 0.36, toY: 0.55, toZ: o.z * 0.36,
      rotY: o.rotY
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

    if (cameraKick > 0.001) {
      cameraKick *= 0.92;
      camera.position.set(0, 12.6 - cameraKick * 0.7, 11.2 - cameraKick * 0.7);
      camera.lookAt(0, 0, 0.3);
    }

    // 有機的3D手・指関節・手首スナップアニメーション
    if (handRig && activeHandAnim) {
      var t = (now - activeHandAnim.startTime) / activeHandAnim.duration;
      if (t >= 1) {
        handRig.root.visible = false;
        activeHandAnim = null;
      } else if (t >= 0) {
        handRig.root.visible = true;
        var go = t < 0.55 ? Math.sin((t / 0.55) * (Math.PI / 2)) : Math.cos(((t - 0.55) / 0.45) * (Math.PI / 2));
        var arc = Math.sin(t * Math.PI) * 0.42;
        handRig.root.position.set(
          activeHandAnim.fromX + (activeHandAnim.toX - activeHandAnim.fromX) * go,
          activeHandAnim.fromY + (activeHandAnim.toY - activeHandAnim.fromY) * go + arc,
          activeHandAnim.fromZ + (activeHandAnim.toZ - activeHandAnim.fromZ) * go
        );
        handRig.root.rotation.y = activeHandAnim.rotY;

        if (activeHandAnim.kind === 'dice') {
          // 握って振り放す（前半握り → 中盤で指をパッと開く）
          var open = t > 0.38 ? Math.min(1, (t - 0.38) * 4) : 0;
          setHandPose(handRig, 0.9 * (1 - open), 0.04 + open * 0.14);
          handRig.wrist.rotation.x = Math.sin(t * Math.PI * 2) * 0.45;
        } else if (activeHandAnim.kind === 'tsumo') {
          // 山の位置で指を閉じてつまみ、戻ってくる
          var pinch = t > 0.3 && t < 0.85 ? 0.65 : 0.2;
          setHandPose(handRig, pinch, 0.04);
          handRig.wrist.rotation.x = -0.25 * go;
        } else {
          // 打牌・リーチ: つまんで運び、着地で手首を下にスナップ＆指を開く
          var snap = t > 0.45 && t < 0.7 ? (activeHandAnim.kind === 'riichi' ? -0.65 : -0.4) : -0.1;
          var release = t > 0.55 ? 0.15 : 0.7;
          setHandPose(handRig, release, t > 0.55 ? 0.1 : 0.02);
          handRig.wrist.rotation.x = snap;
        }
      }
    }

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
      renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(39, 16 / 9, 0.1, 100);
      camera.position.set(0, 12.6, 11.2);
      camera.lookAt(0, 0, 0.3);

      var amb = new THREE.AmbientLight(0xd1fae5, 0.66);
      scene.add(amb);

      var spot = new THREE.SpotLight(0xfffbeb, 1.35);
      spot.position.set(0, 15, 3);
      spot.angle = Math.PI / 3.1;
      spot.penumbra = 0.45;
      spot.castShadow = true;
      spot.shadow.mapSize.width = 1024;
      spot.shadow.mapSize.height = 1024;
      scene.add(spot);

      var rim = new THREE.DirectionalLight(0xa7f3d0, 0.45);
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
