/**
 * 麻雀牌定義 & レンダラー (Mahjong Tile Definitions & Visual Component)
 * 萬子(m), 筒子(p), 索子(s), 字牌(z)
 */

const root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);

const TILE_DEFS = {
  // 萬子 (Characters)
  '1m': { type: 'man', num: 1, name: '一萬', kanji: '一', label: '1萬', color: '#dc2626' },
  '2m': { type: 'man', num: 2, name: '二萬', kanji: '二', label: '2萬', color: '#dc2626' },
  '3m': { type: 'man', num: 3, name: '三萬', kanji: '三', label: '3萬', color: '#dc2626' },
  '4m': { type: 'man', num: 4, name: '四萬', kanji: '四', label: '4萬', color: '#dc2626' },
  '5m': { type: 'man', num: 5, name: '五萬', kanji: '五', label: '5萬', color: '#dc2626' },
  '5mr': { type: 'man', num: 5, name: '赤五萬', kanji: '五', label: '赤5萬', color: '#ef4444', isRed: true },
  '6m': { type: 'man', num: 6, name: '六萬', kanji: '六', label: '6萬', color: '#dc2626' },
  '7m': { type: 'man', num: 7, name: '七萬', kanji: '七', label: '7萬', color: '#dc2626' },
  '8m': { type: 'man', num: 8, name: '八萬', kanji: '八', label: '8萬', color: '#dc2626' },
  '9m': { type: 'man', num: 9, name: '九萬', kanji: '九', label: '9萬', color: '#dc2626' },

  // 筒子 (Dots)
  '1p': { type: 'pin', num: 1, name: '一筒', label: '1筒', color: '#2563eb' },
  '2p': { type: 'pin', num: 2, name: '二筒', label: '2筒', color: '#2563eb' },
  '3p': { type: 'pin', num: 3, name: '三筒', label: '3筒', color: '#2563eb' },
  '4p': { type: 'pin', num: 4, name: '四筒', label: '4筒', color: '#2563eb' },
  '5p': { type: 'pin', num: 5, name: '五筒', label: '5筒', color: '#2563eb' },
  '5pr': { type: 'pin', num: 5, name: '赤五筒', label: '赤5筒', color: '#ef4444', isRed: true },
  '6p': { type: 'pin', num: 6, name: '六筒', label: '6筒', color: '#2563eb' },
  '7p': { type: 'pin', num: 7, name: '七筒', label: '7筒', color: '#2563eb' },
  '8p': { type: 'pin', num: 8, name: '八筒', label: '8筒', color: '#2563eb' },
  '9p': { type: 'pin', num: 9, name: '九筒', label: '9筒', color: '#2563eb' },

  // 索子 (Bamboos)
  '1s': { type: 'sou', num: 1, name: '一索', label: '1索', color: '#16a34a' },
  '2s': { type: 'sou', num: 2, name: '二索', label: '2索', color: '#16a34a' },
  '3s': { type: 'sou', num: 3, name: '三索', label: '3索', color: '#16a34a' },
  '4s': { type: 'sou', num: 4, name: '四索', label: '4索', color: '#16a34a' },
  '5s': { type: 'sou', num: 5, name: '五索', label: '5索', color: '#16a34a' },
  '5sr': { type: 'sou', num: 5, name: '赤五索', label: '赤5索', color: '#ef4444', isRed: true },
  '6s': { type: 'sou', num: 6, name: '六索', label: '6索', color: '#16a34a' },
  '7s': { type: 'sou', num: 7, name: '七索', label: '7索', color: '#16a34a' },
  '8s': { type: 'sou', num: 8, name: '八索', label: '8索', color: '#16a34a' },
  '9s': { type: 'sou', num: 9, name: '九索', label: '9索', color: '#16a34a' },

  // 風牌 (Winds)
  '1z': { type: 'honor', num: 1, name: '東', kanji: '東', label: '東', color: '#0f172a' },
  '2z': { type: 'honor', num: 2, name: '南', kanji: '南', label: '南', color: '#0f172a' },
  '3z': { type: 'honor', num: 3, name: '西', kanji: '西', label: '西', color: '#0f172a' },
  '4z': { type: 'honor', num: 4, name: '北', kanji: '北', label: '北', color: '#0f172a' },

  // 三元牌 (Dragons)
  '5z': { type: 'honor', num: 5, name: '白', kanji: '白', label: '白', color: '#94a3b8' },
  '6z': { type: 'honor', num: 6, name: '發', kanji: '發', label: '發', color: '#15803d' },
  '7z': { type: 'honor', num: 7, name: '中', kanji: '中', label: '中', color: '#dc2626' }
};

// 全34種の基本牌キーリスト（赤ドラ除く）
const ALL_BASE_TILES = [
  '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m',
  '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p',
  '1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s',
  '1z', '2z', '3z', '4z', '5z', '6z', '7z'
];

/**
 * 牌をノーマライズ（赤ドラを通常の5に正規化）
 */
function normalizeTile(tile) {
  if (tile === '5mr') return '5m';
  if (tile === '5pr') return '5p';
  if (tile === '5sr') return '5s';
  return tile;
}

/**
 * 美しい立体麻雀牌のHTMLを生成
 */
function renderTileHtml(tileCode, options = {}) {
  const def = TILE_DEFS[tileCode] || { name: '?', label: '?', type: 'unknown', color: '#666' };
  const size = options.size || (options.isSmall ? 'sm' : 'md'); // sm, md, lg
  const isSelected = options.isSelected ? 'selected' : '';
  const isAgari = options.isAgari ? 'agari-tile' : '';
  const extraClass = options.extraClass || '';
  const customAttrs = options.attrs || '';

  // 牌の中央グラフィック生成
  let innerGraphic = '';

  if (def.type === 'man') {
    const isRed = def.isRed;
    const manKanji = def.num === 5 ? '伍' : def.kanji;
    innerGraphic = `
      <div class="man-text tile-man-graphic ${isRed ? 'is-red' : ''}">
        <span class="man-num">${manKanji}</span>
        <span class="man-kanji">萬</span>
      </div>
    `;
  } else if (def.type === 'pin') {
    innerGraphic = renderPinGraphic(def.num, def.isRed);
  } else if (def.type === 'sou') {
    innerGraphic = renderSouGraphic(def.num, def.isRed);
  } else if (def.type === 'honor') {
    if (def.num === 5) {
      // 白は無地（古典標準セットの図柄どおり。2026-11-11 ユーザー指定）
      innerGraphic = '';
    } else {
      const honorColor = def.num === 6 ? '#1e4631' : (def.num === 7 ? '#c41e1e' : '#111827');
      innerGraphic = `
        <div class="ji-text tile-honor-graphic" style="color: ${honorColor};">
          <span class="honor-char">${def.kanji}</span>
        </div>
      `;
    }
  }

  return `
    <div class="mj-tile mahjong-tile ${size === 'sm' ? 'tile-sm' : ''} ${isSelected} ${isAgari} ${extraClass} ${def.isRed ? 'tile-red-dora' : ''}" data-tile="${tileCode}" title="${def.name}" ${customAttrs}>
      <div class="mj-tile-face tile-front">
        ${innerGraphic}
        ${def.isRed ? '<span class="red-dot-badge" title="赤ドラ"></span>' : ''}
      </div>
    </div>
  `;
}

/**
 * 筒子 (Pin) のドットパターンSVG（高コントラスト二重輪刻印デザイン）
 */
function renderPinGraphic(num, isRed) {
  const redColor = '#c41e1e';
  const blueColor = isRed ? '#c41e1e' : '#16386b';
  const greenColor = isRed ? '#c41e1e' : '#1e4631';

  if (num === 1) {
    // 一筒（濃紺外輪＋24鋸歯玉縁＋花弁紋＋中心紅玉）
    const petals = Array.from({ length: 16 }, (_, i) => {
      const a = (Math.PI * 2 * i) / 16;
      const px = (50 + 40.5 * Math.cos(a)).toFixed(1);
      const py = (50 + 40.5 * Math.sin(a)).toFixed(1);
      return `<circle cx="${px}" cy="${py}" r="1.9" fill="${i % 2 === 0 ? '#f8fafc' : '#fbbf24'}" />`;
    }).join('');
    const innerPetals = Array.from({ length: 8 }, (_, i) =>
      `<ellipse cx="50" cy="30" rx="2.6" ry="5.5" fill="#f8fafc" transform="rotate(${i * 45} 50 50)" />`
    ).join('');
    return `
      <div class="pin-grid pin-1">
        <svg viewBox="0 0 100 100" class="pin-svg-big">
          <circle cx="50" cy="50" r="46" fill="#0f172a" />
          <circle cx="50" cy="50" r="43" fill="#16386b" />
          ${petals}
          <circle cx="50" cy="50" r="35" fill="#f8fafc" />
          <circle cx="50" cy="50" r="31" fill="${greenColor}" />
          ${innerPetals}
          <circle cx="50" cy="50" r="16" fill="#f8fafc" />
          <circle cx="50" cy="50" r="12.5" fill="${redColor}" />
          <circle cx="50" cy="50" r="3.5" fill="#fde047" />
        </svg>
      </div>
    `;
  }

  // 2〜9筒のドット配置（理想画像準拠: 二筒は上下とも濃紺）
  const coords = {
    2: [{ x: 50, y: 28, c: blueColor }, { x: 50, y: 72, c: blueColor }],
    // 古典セットの配色: 三筒=両端青+中央赤 / 四筒=全青 / 五筒=四隅青+中央赤 / 六筒=上2青・下4赤 / 七筒=斜め3青・下4赤
    3: [{ x: 26, y: 26, c: blueColor }, { x: 50, y: 50, c: redColor }, { x: 74, y: 74, c: blueColor }],
    4: [{ x: 30, y: 30, c: blueColor }, { x: 70, y: 30, c: blueColor }, { x: 30, y: 70, c: blueColor }, { x: 70, y: 70, c: blueColor }],
    5: [{ x: 28, y: 28, c: blueColor }, { x: 72, y: 28, c: blueColor }, { x: 50, y: 50, c: redColor }, { x: 28, y: 72, c: blueColor }, { x: 72, y: 72, c: blueColor }],
    6: [{ x: 32, y: 25, c: blueColor }, { x: 68, y: 25, c: blueColor }, { x: 32, y: 50, c: redColor }, { x: 68, y: 50, c: redColor }, { x: 32, y: 75, c: redColor }, { x: 68, y: 75, c: redColor }],
    7: [{ x: 25, y: 20, c: blueColor }, { x: 50, y: 30, c: blueColor }, { x: 75, y: 40, c: blueColor }, { x: 32, y: 64, c: redColor }, { x: 68, y: 64, c: redColor }, { x: 32, y: 84, c: redColor }, { x: 68, y: 84, c: redColor }],
    8: [{ x: 32, y: 20, c: blueColor }, { x: 68, y: 20, c: blueColor }, { x: 32, y: 40, c: blueColor }, { x: 68, y: 40, c: blueColor }, { x: 32, y: 60, c: blueColor }, { x: 68, y: 60, c: blueColor }, { x: 32, y: 80, c: blueColor }, { x: 68, y: 80, c: blueColor }],
    // 九筒は伝統的に行ごとに色が分かれる図柄: 上段=青・中段=赤・下段=緑の横縞として即読できるようにする
    9: [{ x: 28, y: 24, c: blueColor }, { x: 50, y: 24, c: blueColor }, { x: 72, y: 24, c: blueColor }, { x: 28, y: 50, c: redColor }, { x: 50, y: 50, c: redColor }, { x: 72, y: 50, c: redColor }, { x: 28, y: 76, c: greenColor }, { x: 50, y: 76, c: greenColor }, { x: 72, y: 76, c: greenColor }]
  };

  const currentCoords = coords[num] || [];
  const petalAngles = [0, 60, 120, 180, 240, 300];
  const svgCircles = currentCoords.map(d => {
    const petals = petalAngles.map(ang =>
      `<ellipse cx="0" cy="-4.6" rx="1.25" ry="2.6" fill="#f8fafc" transform="rotate(${ang})" />`
    ).join('');
    return `
    <g transform="translate(${d.x}, ${d.y})">
      <circle cx="0" cy="0" r="13.2" fill="#0f172a" />
      <circle cx="0" cy="0" r="11.4" fill="${d.c}" />
      <circle cx="0" cy="0" r="8.6" fill="none" stroke="#f8fafc" stroke-width="1.3" />
      ${petals}
      <circle cx="0" cy="0" r="2.1" fill="#0f172a" />
      <circle cx="0" cy="0" r="1.0" fill="#f8fafc" />
    </g>
  `;
  }).join('');

  return `
    <div class="pin-grid pin-${num}">
      <svg viewBox="0 0 100 100" class="pin-svg">
        ${svgCircles}
      </svg>
    </div>
  `;
}

/**
 * 索子 (Sou) のバンブーパターンSVG（鮮明な竹節・極太ハイコントラスト）
 */
function renderSouGraphic(num, isRed) {
  const gColor = isRed ? '#c41e1e' : '#1e4631';
  const bColor = isRed ? '#c41e1e' : '#1e4631';
  const rColor = '#c41e1e';

  if (num === 1) {
    // 一索（古典牌準拠: 上部の円形斑点尾羽＋白い優雅な胴体＋羽模様＋赤い嘴と脚の孔雀）
    const tailEyes = [
      [50, 17], [38, 22], [62, 22], [32, 32], [44, 30], [56, 30], [68, 32], [38, 41], [50, 39], [62, 41]
    ].map(([ex, ey]) => `
      <circle cx="${ex}" cy="${ey}" r="4.2" fill="#f8fafc" />
      <circle cx="${ex}" cy="${ey}" r="2.1" fill="#111827" />
    `).join('');
    return `
      <div class="sou-grid sou-1-box">
        <svg viewBox="0 0 100 100" class="sou-bird-svg">
          <!-- 丸い深緑の尾羽扇と斑点模様 -->
          <circle cx="50" cy="30" r="24" fill="${gColor}" stroke="#111827" stroke-width="1.5" />
          ${tailEyes}
          <!-- 孔雀の白い優雅な首・胴体・尾 -->
          <path d="M 30,45 C 24,45 20,51 24,57 C 28,63 32,69 36,75 C 46,81 66,81 80,76 C 72,66 64,58 52,58 C 40,58 36,52 34,47 Z"
                fill="#f8fafc" stroke="#111827" stroke-width="1.8" stroke-linejoin="round" />
          <!-- 翼の黒・緑鱗模様 -->
          <path d="M 38,63 C 48,60 60,63 72,72 C 62,74 48,74 38,70 Z" fill="${gColor}" stroke="#111827" stroke-width="1.2" />
          <path d="M 43,66 Q 50,62 57,67 M 51,68 Q 58,64 65,70" fill="none" stroke="#f8fafc" stroke-width="1.4" />
          <!-- 冠羽・赤い嘴・目 -->
          <path d="M 27,44 L 22,36 M 29,43 L 28,34" stroke="${rColor}" stroke-width="1.8" stroke-linecap="round" />
          <polygon points="22,48 12,51 22,53" fill="${rColor}" stroke="#111827" stroke-width="0.9" />
          <circle cx="27" cy="48" r="1.6" fill="#111827" />
          <!-- 赤い脚と爪 -->
          <path d="M 44,77 L 41,89 M 41,89 L 36,92 M 41,89 L 44,92" stroke="${rColor}" stroke-width="2.1" stroke-linecap="round" />
          <path d="M 55,78 L 57,89 M 57,89 L 53,92 M 57,89 L 62,92" stroke="${rColor}" stroke-width="2.1" stroke-linecap="round" />
        </svg>
      </div>
    `;
  }

  // 2〜9索の竹スティック
  const stickMap = {
    // 二索は古典配色で上段=青・下段=緑
    2: [{ x: 50, y: 26, c: bColor }, { x: 50, y: 74, c: gColor }],
    3: [{ x: 50, y: 24, c: gColor }, { x: 30, y: 72, c: gColor }, { x: 70, y: 72, c: gColor }],
    4: [{ x: 30, y: 30, c: gColor }, { x: 70, y: 30, c: gColor }, { x: 30, y: 70, c: gColor }, { x: 70, y: 70, c: gColor }],
    5: [{ x: 26, y: 26, c: gColor }, { x: 74, y: 26, c: gColor }, { x: 50, y: 50, c: rColor }, { x: 26, y: 74, c: gColor }, { x: 74, y: 74, c: gColor }],
    6: [{ x: 28, y: 30, c: gColor }, { x: 50, y: 30, c: gColor }, { x: 72, y: 30, c: gColor }, { x: 28, y: 70, c: gColor }, { x: 50, y: 70, c: gColor }, { x: 72, y: 70, c: gColor }],
    7: [{ x: 50, y: 18, c: rColor }, { x: 28, y: 47, c: gColor }, { x: 50, y: 47, c: gColor }, { x: 72, y: 47, c: gColor }, { x: 28, y: 77, c: gColor }, { x: 50, y: 77, c: gColor }, { x: 72, y: 77, c: gColor }],
    // 八索は伝統図柄（2026-11-11 ユーザー提示の図柄どおり）:
    // 四隅に縦スティック4本、中央上部に∧型ペア、中央下部に∨型ペア（上下対称）。
    // 中央に菱形の余白ができ、6索・9索のグリッドとシルエットで明確に区別できる
    8: [
      { x: 22, y: 25, c: gColor }, { x: 78, y: 25, c: gColor },
      { x: 42, y: 25, c: gColor, r: 29 }, { x: 58, y: 25, c: gColor, r: -29 },
      { x: 22, y: 75, c: gColor }, { x: 78, y: 75, c: gColor },
      { x: 42, y: 75, c: gColor, r: -29 }, { x: 58, y: 75, c: gColor, r: 29 }
    ],
    9: [{ x: 28, y: 22, c: gColor }, { x: 50, y: 22, c: rColor }, { x: 72, y: 22, c: gColor }, { x: 28, y: 50, c: gColor }, { x: 50, y: 50, c: rColor }, { x: 72, y: 50, c: gColor }, { x: 28, y: 78, c: gColor }, { x: 50, y: 78, c: rColor }, { x: 72, y: 78, c: gColor }]
  };

  const list = stickMap[num] || [];
  const stickElements = list.map(s => `
    <g transform="translate(${s.x}, ${s.y})${s.r ? ` rotate(${s.r})` : ''}">
      <!-- 伝統彫刻竹節シルエット（張り出し・くびれ・白抜き縦溝） -->
      <path d="M -6.2,-13.5 L 6.2,-13.5 Q 6.2,-10.5 4.4,-9.5 L 4.4,-2.5 Q 6.4,0 4.4,2.5 L 4.4,9.5 Q 6.2,10.5 6.2,13.5 L -6.2,13.5 Q -6.2,10.5 -4.4,9.5 L -4.4,2.5 Q -6.4,0 -4.4,-2.5 L -4.4,-9.5 Q -6.2,-10.5 -6.2,-13.5 Z"
            fill="${s.c}" stroke="#0f172a" stroke-width="1.0" stroke-linejoin="round"/>
      <rect x="-0.9" y="-11" width="1.8" height="8.5" fill="#f8fafc" />
      <rect x="-0.9" y="2.5" width="1.8" height="8.5" fill="#f8fafc" />
      <rect x="-5.2" y="-1.3" width="10.4" height="2.6" fill="#f8fafc" />
      <line x1="-3.8" y1="0" x2="3.8" y2="0" stroke="${s.c}" stroke-width="1.0"/>
    </g>
  `).join('');

  return `
    <div class="sou-grid sou-${num}">
      <svg viewBox="0 0 100 100" class="sou-svg">
        ${stickElements}
      </svg>
    </div>
  `;
}

// Global expose
root.TILE_DEFS = TILE_DEFS;
root.ALL_BASE_TILES = ALL_BASE_TILES;
root.normalizeTile = normalizeTile;
root.renderTileHtml = renderTileHtml;
