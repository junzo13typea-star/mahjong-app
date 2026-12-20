/**
 * 雀聖AI - 本格麻雀CPU対戦ゲームエンジン
 * (東風戦 / 半荘戦, 4人麻雀 / 3人麻雀, 3D立体視点対応)
 */

(function(window) {
  'use strict';

  const PLAYER_NAMES = ['あなた', 'CPU 葵 (アオイ)', 'CPU 蓮 (レン)', 'CPU 龍馬 (リョウマ)'];
  const PLAYER_AVATARS = ['🧑', '👩‍💼', '🧑‍💻', '🧓'];
  const KAZE_TILES = ['1z', '2z', '3z', '4z'];

  // ゲーム状態
  const game = {
    isInitialized: false,
    isActive: false,
    roundOver: false,    // 局終了が確定済みか (終了処理の二重発火ガード)
    matchOver: false,    // 対局全体が終了(終局モーダル表示中)か

    // ルール設定
    playerCount: 4,      // 4: 四人麻雀, 3: 三人麻雀 (サンマ)
    matchLength: 'tonpuu', // 'tonpuu': 東風戦, 'hanchan': 半荘戦
    is3D: true,          // 3D立体視点 ON/OFF
    rules: {
      akadora: true,     // 赤ドラ (赤5萬・赤5筒・赤5索) あり
      kuitan: true,      // 食いタン (喰い断) あり
      kuikae: true,      // 喰い替え禁止 あり (true = 禁止する)
      clearMode: false   // 透明牌モード (各4枚中3枚が透明・1枚が不透明)
    },

    roundWind: '1z',     // '1z': 東場, '2z': 南場
    roundNum: 0,         // 通算局インデックス (0..)
    dealerIdx: 0,        // 親のプレイヤーインデックス
    honba: 0,            // 本場数
    riichiSticks: 0,     // 供託リーチ棒数
    discardSeq: 0,       // この局の通算打牌数 (天和・地和・ダブルリーチ判定用)
    kanCount: 0,         // この局のカン回数 (槓ドラ表示牌の参照用)
    wall: [],            // 牌山
    wallClear: [],       // 牌山の透明/不透明フラグ (true=透明, false=不透明黒牌)
    deadWall: [],        // 王牌 (14枚)
    deadWallClear: [],   // 王牌の透明フラグ
    doraIndicators: [],  // 表ドラ表示牌
    uraDoraIndicators: [], // 裏ドラ表示牌
    players: [],         // プレイヤーリスト
    currentTurn: 0,      // 手番インデックス
    lastDrawnTile: null, // 直前のツモ牌
    lastDiscardedTile: null, // 直前の打牌
    lastDiscarder: -1,   // 直前の打牌者
    pendingActions: null,// アクション待ち状態
    pendingCpuRons: [],  // 打牌に対してロンできるCPU一覧 (ダブロン解決用)
    isAssisting: false,  // 待ち牌アシスト表示（スッキリ画面のため既定OFF）
    tempo: 'normal',     // 対局テンポ: 'slow' | 'normal' | 'fast' (CPU思考時間の倍率)
    difficulty: 'normal', // CPUの強さ: 'easy' | 'normal' | 'hard' (判断ミス率と守備精度)
    autoRiichiDiscard: false, // M6: リーチ後の打牌を自動ツモ切りにする (ON/OFF・既定OFF)
    twoTapDiscard: true, // MOB2: スマホ誤打牌防止の2タップ選択打牌 (ON/OFF・既定ON)
    noCallMode: false,   // MOB2: 鳴き無しモード (ロン以外のポン・チー・カン確認をスキップ)
    autoWinMode: false,  // MOB2: 自動和了モード (ツモ・ロン可能時に即和了)
    selectedTile: null,  // MOB2: 2タップ打牌で選択中の牌 { source, index, tile }
    turnTimer: null,     // CPUターンタイマー

    // 演出用 (視覚・聴覚のみ。対局ロジックには影響しない)
    justDiscarded: null, // 直近の打牌 { playerIdx, seq, rendered } → 河の登場アニメ用
    kanDoraFlipPending: false, // 槓ドラが増えた直後の renderBoard でめくりアニメを付ける
    ryukyokuReveal: null, // M12: 流局時の卓上テンパイ公開 { tenpaiIdx, waitsByIdx } (次の局開始で消える)
    riichiSticksShown: 0 // 供託表示のポップアニメ判定用 (前回描画時の本数)
  };

  let DOM = {};

  // 効果音ヘルパー: sfx.js 未読込・非対応環境では無言で素通りする
  function sfx(name, arg) {
    try {
      if (window.MahjongSfx && typeof window.MahjongSfx.play === 'function') {
        window.MahjongSfx.play(name, arg);
      }
    } catch (e) { /* 効果音の失敗で対局を止めない */ }
  }

  // BGMヘルパー: bgm.js 未読込・非対応環境では無言で素通りする (sfx と同じ方式)
  function bgm(method, arg) {
    try {
      var api = window.MahjongBgm;
      if (api && typeof api[method] === 'function') api[method](arg);
    } catch (e) { /* BGMの失敗で対局を止めない */ }
  }

  // ボイスヘルパー: voices.js 未読込・非対応環境・音声ファイル無しでは
  // 無言で素通りする (sfx / bgm と同じ方式)。label は CPU の短名 (レン/葵/龍馬)。
  // showSpeech と同じ行番号を渡すため、吹き出しの文言と声が一致する。
  function voice(label, scene, variantIdx) {
    try {
      var api = window.MahjongVoices;
      if (api && typeof api.playByLabel === 'function') api.playByLabel(label, scene, variantIdx);
    } catch (e) { /* ボイスの失敗で対局を止めない */ }
  }

  // 点数カウントアップの世代トークン (閉じたら旧アニメを打ち切る)
  let scoreCountToken = 0;

  /**
   * 和了点数を 0 → 確定値まで約0.8秒でカウントアップ表示する。
   * requestAnimationFrame が無い環境・モーション軽減時は即座に最終値を表示。
   * 最終値は必ず正確な値で止まる。モーダルを閉じるとトークンで打ち切る。
   */
  function animateScoreCount(el, totalPoints) {
    if (!el) return;
    const finalText = `${(totalPoints || 0).toLocaleString()} 点`;
    const token = ++scoreCountToken;

    const reduceMotion = typeof window !== 'undefined' && window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof requestAnimationFrame !== 'function') {
      el.textContent = finalText;
      return;
    }

    const duration = 800;
    const target = totalPoints || 0;
    const start = (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
    const step = (now) => {
      if (token !== scoreCountToken) return; // 閉じられた/別の和了に切替
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
      el.textContent = `${Math.round(target * eased).toLocaleString()} 点`;
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        el.textContent = finalText; // 最終値は必ず正確な値
      }
    };
    requestAnimationFrame(step);
  }

  // ================= 和了の「間」演出 (v34) =================
  // 結果モーダルを開く直前、和了牌を画面中央で大きく見せて一拍溜める。
  // モーダル自体は即座に開き、本演出はその上に重なるだけ (進行はブロックしない)。
  // 戻り値: 演出の表示ミリ秒 (モーダル内の段階演出の開始オフセットに使う)。
  function playDramaOverlay(tile, labelText) {
    const ms = Math.min(tempoDelay(950), 1150);
    try {
      const overlay = document.getElementById('agariDramaOverlay');
      const tileBox = document.getElementById('agariDramaTile');
      const label = document.getElementById('agariDramaLabel');
      if (!overlay || !tileBox) return 0;
      tileBox.innerHTML = '';
      tileBox.appendChild(createTileDom(tile, false));
      if (label) label.textContent = labelText || '';
      overlay.classList.remove('agari-drama-show');
      void overlay.offsetWidth;
      overlay.classList.add('agari-drama-show');
      setTimeout(() => { try { overlay.classList.remove('agari-drama-show'); } catch (e) {} }, ms);
      return ms;
    } catch (e) { return 0; }
  }

  // ================= 対局コールアウト演出 (v32) =================
  // リーチ・鳴き・和了の瞬間、画面中央に大きな文字を弾けさせる市販ゲーム風の演出。
  // 対局ロジックのタイミングには一切干渉しない (fire-and-forget)。
  // 要素が無い環境 (テストハーネス等) では静かに何もしない。
  let calloutTimer = null;
  function showCallout(text, kind, sub) {
    try {
      const overlay = document.getElementById('calloutOverlay');
      const textEl = document.getElementById('calloutText');
      if (!overlay || !textEl) return;
      const subEl = document.getElementById('calloutSub');
      const avEl = document.getElementById('calloutAvatar');
      textEl.textContent = text;
      if (subEl) subEl.textContent = sub || '';
      if (avEl) {
        const pIdx = game.players.findIndex(p => p && (p.name === sub || sub && sub.includes(p.name)));
        if (pIdx >= 0) {
          avEl.style.display = 'flex';
          avEl.textContent = PLAYER_AVATARS[pIdx] || '';
          renderAvatar(avEl, pIdx);
        } else {
          avEl.style.display = 'none';
        }
      }
      overlay.className = 'callout-overlay callout-' + (kind || 'call');
      void overlay.offsetWidth; // リフローでアニメーションをリスタート
      overlay.classList.add('callout-show');
      if (calloutTimer) clearTimeout(calloutTimer);
      calloutTimer = setTimeout(() => { overlay.classList.remove('callout-show'); }, kind === 'agari' ? 950 : 520);
    } catch (e) { /* 演出の失敗で対局を止めない */ }
  }

  // ===== v33: CPUセリフ吹き出し =====
  const CPU_LINES = {
    'レン': {
      riichi: ['リーチ。逃がさないよ', 'ここからが本番だね'],
      pon: ['ポン。流れを変える'], chi: ['チー。進めるよ'], kan: ['カン。大きく行くよ'],
      agari: ['いただき。計算通り', 'ふっ、いい手でしょ'], dealIn: ['っ…やられた', '今のは効いたな…'],
    },
    '葵': {
      riichi: ['リーチです。覚悟してね', 'リーチ！逃げられないよ'],
      pon: ['ポン！もらいます'], chi: ['チー、いただきます'], kan: ['カン！勝負どころね'],
      agari: ['ありがとう、いただきました♪', 'やった！決まったよ'], dealIn: ['うっ…やられた…', 'そんな…痛いよ…'],
    },
    '龍馬': {
      riichi: ['リーチじゃ。わしは本気じゃぞ', 'リーチ。のう、震えとるか？'],
      pon: ['ポンじゃ。遠慮せん'], chi: ['チーじゃ、すまんの'], kan: ['カンじゃ！派手にいくぞ'],
      agari: ['ほっほっほ、わしの勝ちじゃ', 'うむ、見事な手じゃった'], dealIn: ['むむ…やりおるわい', 'いてて…効いたぞい'],
    },
  };
  const CPU_LINE_FALLBACK = {
    riichi: ['リーチ！'], pon: ['ポン！'], chi: ['チー！'], kan: ['カン！'],
    agari: ['あがり！'], dealIn: ['やられた…'],
  };
  const CPU_FACES = { riichi: '😤', pon: '😏', chi: '😏', kan: '😎', agari: '😆', dealIn: '😖' };
  const SEAT_IDS = { 1: 'seatShimocha', 2: 'seatToimen', 3: 'seatKamicha' };

  // ===== v35/M1: CPU個性パラメータ =====
  // 席順固定: 1=葵(バランス) / 2=レン(攻撃) / 3=龍馬(守備)。3人麻雀では龍馬が卓外。
  // 各値の使い道: riichiBonus / riichiBoundaryChance → リーチ率 (cpuRiichiDecision)、
  // callSkipChance → 門前1向聴での鳴き見送り率 (cpuWantsPon / cpuDecideChi)、
  // callSameShantenRelaxed / callKanRelaxed → 攻撃型の鳴きの幅、
  // foldShanten / foldDanger → リーチ者への押し引き (chooseCpuBestDiscard)。
  // プレイヤー(0番)は人間なので cpuPersona(0) は既定値(葵)を返す安全側の設計。
  const CPU_PERSONALITIES = {
    1: { label: '葵', style: 'バランス', riichiBonus: 0, riichiBoundaryChance: 0.35,
         callSkipChance: 0.5, callSameShantenRelaxed: false, callKanRelaxed: false,
         foldShanten: 2, foldDanger: 0.75 },
    2: { label: 'レン', style: '攻撃', riichiBonus: 1, riichiBoundaryChance: 0.6,
         callSkipChance: 0.15, callSameShantenRelaxed: true, callKanRelaxed: true,
         foldShanten: 3, foldDanger: 0.95 },
    3: { label: '龍馬', style: '守備', riichiBonus: -1, riichiBoundaryChance: 0.1,
         callSkipChance: 0.85, callSameShantenRelaxed: false, callKanRelaxed: false,
         foldShanten: 1, foldDanger: 0.45 },
  };
  const CPU_PERSONALITY_DEFAULT = CPU_PERSONALITIES[1];
  function cpuPersona(playerIdx) {
    if (typeof playerIdx !== 'number') return CPU_PERSONALITY_DEFAULT;
    return CPU_PERSONALITIES[playerIdx] || CPU_PERSONALITY_DEFAULT;
  }

  // ===== v36/M2: 難易度設定 =====
  // よわい: 判断ミス25%・守備ゆるめ (ベタオリが1向聴遅く、危険牌への許容+0.2)。
  // ふつう: 従来の打ち筋そのまま (ミス0・補正0。既存テストのベースライン維持)。
  // つよい: 判断ミス2%・守備きっちり (ベタオリが1向聴早く、危険牌への許容-0.15)。
  // 個性 (M1) の上に乗る全体補正で、席ごとの個性差は残したまま強さだけを変える。
  const DIFFICULTY_LEVELS = {
    easy: { label: 'よわい', mistakeRate: 0.25, foldShantenDelta: 1, foldDangerDelta: 0.2 },
    normal: { label: 'ふつう', mistakeRate: 0, foldShantenDelta: 0, foldDangerDelta: 0 },
    hard: { label: 'つよい', mistakeRate: 0.02, foldShantenDelta: -1, foldDangerDelta: -0.15 },
  };
  const DIFFICULTY_LABELS = { easy: 'よわい', normal: 'ふつう', hard: 'つよい' };
  function difficultyParams() {
    return DIFFICULTY_LEVELS[game.difficulty] || DIFFICULTY_LEVELS.normal;
  }
  // 実際の打牌でのみ使う判断ミス: 最善手以外から1枚をランダムに切る。
  // mistakeRate が 0 のときは Math.random を消費しない (シード付きテストの流れを変えない)。
  function applyDifficultyMistake(best, targetTiles, allowMistake) {
    if (!allowMistake) return best;
    const p = difficultyParams();
    if (!p || !p.mistakeRate) return best;
    if (Math.random() >= p.mistakeRate) return best;
    const others = targetTiles.filter(t => t !== best);
    if (!others.length) return best;
    return others[Math.floor(Math.random() * others.length)];
  }

  // ===== v41/M6: リーチ後オート打牌 =====
  // ON のとき、リーチ後にツモ時アクション (ツモ・カン・北抜き) が出てパスを選んだ
  // 場合、ツモ牌を自動でツモ切りする。アクションが無い場合は従来どおり自動ツモ切り
  // (checkPlayerTsumoActions の isRiichi && !hasActions 分岐)。
  // ツモ和了の見逃しを防ぐため、アクションバー表示中はタイマーで勝手に切らず、
  // プレイヤーがパスを選んだタイミングでのみ自動打牌する。
  // 宣言打牌 (ippatsuDeclarationPending の間) は対象外: 宣言する牌の選択は手動。
  function shouldAutoDiscardAfterRiichiPass(player, pending) {
    if (!game.autoRiichiDiscard) return false;
    if (!player || !player.isRiichi) return false;
    if (player.ippatsuDeclarationPending) return false;
    if (!pending || pending.type !== 'tsumo') return false;
    if (!pending.drawnTile || player.tsumoTile !== pending.drawnTile) return false;
    return true;
  }

  // ===== v47/M11: CPUアバター画像の枠組み =====
  // CPUの席カードは従来は絵文字 (PLAYER_AVATARS) だけだったが、画像ファイルが
  // あれば画像アバターに差し替える。画像は内蔵の画像生成でのみ作り、
  // assets/avatars/ に置く (外部素材のダウンロードはしない)。
  // 命名: 基本画像 <id>.png (例: ren.png)。表情差分は <id>_<kind>.png
  // (例: ren_riichi.png) で、置けばセリフ時に自動で使われる。無ければ基本画像
  // ＋ CSSの表情アニメ (avatar-face-<kind>) になり、絵文字へのフォールバックも
  // 残る。ファイルが無くても対局は従来どおり動く。
  const AVATAR_BASE_PATH = 'assets/avatars/';
  const AVATAR_IMAGES = {
    0: { id: 'player', file: 'assets/avatars/player.png', alt: 'あなた' },
    1: { id: 'aoi', file: 'assets/avatars/aoi.png', alt: '葵' },
    2: { id: 'ren', file: 'assets/avatars/ren.png', alt: '蓮' },
    3: { id: 'ryoma', file: 'assets/avatars/ryoma.png', alt: '龍馬' },
  };
  const AVATAR_FACE_KINDS = ['riichi', 'pon', 'chi', 'kan', 'agari', 'dealIn'];
  // probe済みの存在情報: file path → true/false (未probeはキー無し)。
  // renderAvatar は img の onerror でもフォールバックするため、probe前でも描画できる。
  const avatarAvailability = {};
  function avatarConfigFor(playerIdx) {
    if (typeof playerIdx !== 'number') return null;
    return AVATAR_IMAGES[playerIdx] || null;
  }
  // 基本画像のパス。プレイヤー (0番) や未定義の席は null (= 絵文字のまま)。
  function avatarFileFor(playerIdx) {
    const cfg = avatarConfigFor(playerIdx);
    return cfg ? cfg.file : null;
  }
  // 表情差分画像のパス (命名規則のみ。存在は avatarAvailability / onerror で判定)。
  function avatarFaceFileFor(playerIdx, kind) {
    const cfg = avatarConfigFor(playerIdx);
    if (!cfg || AVATAR_FACE_KINDS.indexOf(kind) < 0) return null;
    return AVATAR_BASE_PATH + cfg.id + '_' + kind + '.png';
  }
  function avatarEmojiFor(playerIdx) {
    return PLAYER_AVATARS[playerIdx] || '🧑';
  }
  // 画像の存在確認 (初回だけ。実在する基本アバターのみ確認して不要な404を防ぐ)。
  function probeAvatarImages() {
    try {
      if (typeof Image === 'undefined') return;
      Object.keys(AVATAR_IMAGES).forEach((key) => {
        const cfg = AVATAR_IMAGES[key];
        const file = cfg.file;
        if (!file || (file in avatarAvailability)) return;
        const img = new Image();
        img.onload = () => { avatarAvailability[file] = true; };
        img.onerror = () => { avatarAvailability[file] = false; };
        img.src = file;
      });
    } catch (e) { /* 演出の失敗で対局を止めない */ }
  }
  // 要素をアバター表示にする。画像が使えれば <img>、無ければ絵文字。
  // 戻り値: 'img' | 'emoji' | false (要素なし・描画失敗)。
  function renderAvatar(el, playerIdx) {
    try {
      if (!el) return false;
      const file = avatarFileFor(playerIdx);
      const emoji = avatarEmojiFor(playerIdx);
      el.dataset.avatarFor = String(playerIdx);
      if (!file || avatarAvailability[file] === false) {
        el.textContent = emoji;
        el.dataset.avatarMode = 'emoji';
        return 'emoji';
      }
      if (typeof document === 'undefined' || !document.createElement) {
        el.textContent = emoji;
        el.dataset.avatarMode = 'emoji';
        return 'emoji';
      }
      el.textContent = '';
      const img = document.createElement('img');
      img.className = 'avatar-img';
      img.src = file;
      img.alt = (avatarConfigFor(playerIdx) || {}).alt || '';
      img.draggable = false;
      img.addEventListener('error', () => {
        try {
          avatarAvailability[file] = false;
          el.textContent = emoji;
          el.dataset.avatarMode = 'emoji';
        } catch (e) {}
      });
      el.appendChild(img);
      el.dataset.avatarMode = 'img';
      return 'img';
    } catch (e) { return false; }
  }
  // [data-avatar-for] を持つ全要素 (席カード＋結果モーダルの順位行) を描画し直す。
  function setSeatAvatars() {
    try {
      if (typeof document === 'undefined' || !document.querySelectorAll) return 0;
      const els = document.querySelectorAll('[data-avatar-for]');
      let n = 0;
      els.forEach((el) => {
        if (renderAvatar(el, parseInt(el.dataset.avatarFor, 10))) n++;
      });
      return n;
    } catch (e) { return 0; }
  }
  // セリフ時の表情切替。戻り値: 'variant' | 'anim' | 'emoji' | false。
  function setAvatarFace(avatarEl, playerIdx, kind) {
    try {
      if (!avatarEl || !CPU_FACES[kind]) return false;
      const img = avatarEl.querySelector ? avatarEl.querySelector('img.avatar-img') : null;
      if (img) {
        const variant = avatarFaceFileFor(playerIdx, kind);
        if (variant && avatarAvailability[variant] === true) {
          if (!img.dataset.faceOrigSrc) img.dataset.faceOrigSrc = img.src;
          img.src = variant;
          avatarEl.dataset.avatarFace = kind;
          return 'variant';
        }
        avatarEl.dataset.avatarFace = kind;
        img.classList.add('avatar-face-' + kind);
        return 'anim';
      }
      if (!avatarEl.dataset.faceOrig) avatarEl.dataset.faceOrig = avatarEl.textContent;
      avatarEl.textContent = CPU_FACES[kind];
      avatarEl.dataset.avatarFace = kind;
      return 'emoji';
    } catch (e) { return false; }
  }
  function clearAvatarFace(avatarEl) {
    try {
      if (!avatarEl) return false;
      const kind = avatarEl.dataset.avatarFace;
      const img = avatarEl.querySelector ? avatarEl.querySelector('img.avatar-img') : null;
      if (img) {
        if (img.dataset.faceOrigSrc) { img.src = img.dataset.faceOrigSrc; delete img.dataset.faceOrigSrc; }
        if (kind) img.classList.remove('avatar-face-' + kind);
      } else if (avatarEl.dataset.faceOrig) {
        avatarEl.textContent = avatarEl.dataset.faceOrig;
      }
      delete avatarEl.dataset.avatarFace;
      return true;
    } catch (e) { return false; }
  }

  function showSpeech(playerIdx, kind) {
    // テンポ優先・視認性重視のため対局中の吹き出しポップアップは無効化
    return;
  }

  // ===== v33: スコア増減ポップ =====
  function showScoreDelta(playerIdx, delta) {
    try {
      if (!delta) return;
      const scoreEls = [DOM.scoreJibun, DOM.scoreShimocha, DOM.scoreToimen, DOM.scoreKamicha];
      const scoreEl = scoreEls[playerIdx];
      if (!scoreEl || !scoreEl.parentElement) return;
      const anchorEl = scoreEl.parentElement;
      anchorEl.classList.add('score-delta-anchor');
      const old = anchorEl.querySelector('.score-delta-pop');
      if (old) old.remove();
      const pop = document.createElement('span');
      pop.className = 'score-delta-pop ' + (delta > 0 ? 'plus' : 'minus');
      pop.textContent = (delta > 0 ? '+' : '−') + Math.abs(delta).toLocaleString();
      anchorEl.appendChild(pop);
      setTimeout(() => { try { pop.remove(); } catch (e) {} }, 1650);
    } catch (e) { /* 演出の失敗で対局を止めない */ }
  }

  // CPU のリーチ時に画面の縁を赤く脈動させ、緊張感を出す
  function pulseDanger() {
    try {
      const vp = document.querySelector('.mahjong-table-viewport');
      if (!vp) return;
      vp.classList.remove('danger-pulse');
      void vp.offsetWidth;
      vp.classList.add('danger-pulse');
      setTimeout(() => vp.classList.remove('danger-pulse'), 1350);
    } catch (e) { /* 演出のみ: 失敗しても無視 */ }
  }

  // M3: 他家リーチ中かどうか (0番=自分を除く。三人麻雀は1・2番が他家)
  function hasOpponentRiichi(players) {
    if (!Array.isArray(players)) return false;
    return players.some((p, i) => i !== 0 && p && p.isRiichi);
  }

  // M3: 他家リーチ中は卓の縁に薄い赤ビネットを持続表示する
  // (宣言時の danger-pulse とは別・静止表示。renderBoard から毎回呼ぶ)
  function updateRiichiVignette() {
    try {
      const vp = document.querySelector('.mahjong-table-viewport');
      if (!vp) return;
      vp.classList.toggle('riichi-vignette', hasOpponentRiichi(game.players));
    } catch (e) { /* 演出のみ: 失敗しても無視 */ }
  }

  // M9: 誰か (自分を含む) がリーチしているかどうか。BGMの緊張版への切替に使う
  // (M3の hasOpponentRiichi は自分を除くが、BGMは自分のリーチでも緊張版にする)
  function anyRiichi(players) {
    if (!Array.isArray(players)) return false;
    return players.some((p) => p && p.isRiichi);
  }

  // M9: リーチ中はBGMを緊張版に、解けたら対局用に戻す (renderBoard から毎回呼ぶ)
  function updateBgmMode() {
    try {
      bgm('setMode', anyRiichi(game.players) ? 'tense' : 'normal');
      // 再生中の表示 (BGMボタンに♪の脈動を付ける。表示のみ)
      if (DOM.btnBgmToggle && window.MahjongBgm &&
          typeof window.MahjongBgm.isPlaying === 'function') {
        DOM.btnBgmToggle.classList.toggle('bgm-playing', window.MahjongBgm.isPlaying());
      }
    } catch (e) { /* 演出のみ: 失敗しても無視 */ }
  }

  // M13: 最終局 (オーラス) の判定と順位・点差
  // 規定局数は advanceRound と同じ式 (東風戦: 場あたり3局/4局、半荘戦: その2倍)。
  // roundNum は 0始まりのため最終局は roundNum === maxRounds - 1。
  // 連荘で最終局が繰り返す場合も最終局のまま (true を返し続ける)。
  function maxRoundsFor(playerCount, matchLength) {
    const numPerWind = (playerCount === 3) ? 3 : 4;
    return (matchLength === 'hanchan') ? numPerWind * 2 : numPerWind;
  }
  function isFinalRound(g) {
    if (!g || typeof g.roundNum !== 'number' || !g.playerCount || !g.matchLength) return false;
    return g.roundNum >= maxRoundsFor(g.playerCount, g.matchLength) - 1;
  }
  // 順位とトップとの点差を席番号順に返す。[{ rank, gapToTop, isTop }, ...]
  // 同点は同順位 (自分より上の人数 + 1 が順位)。不正値でも落ちない。
  function calcRankings(players) {
    const scores = (Array.isArray(players) ? players : []).map((p) => (p && typeof p.score === 'number' && isFinite(p.score)) ? p.score : 0);
    const top = scores.length ? Math.max.apply(null, scores) : 0;
    return scores.map((s) => {
      const rank = 1 + scores.filter((o) => o > s).length;
      return { rank, gapToTop: top - s, isTop: s === top };
    });
  }
  // 自分の順位・点差を1行で表す (オーラス演出のサイコロ札に使う)
  function myStandingText(players) {
    const r = calcRankings(players);
    const me = r[0];
    if (!me) return '';
    if (me.isTop) return 'あなたは現在トップです';
    return `あなたは現在${me.rank}位・トップと${me.gapToTop.toLocaleString()}点差`;
  }
  // M13: 各席カードに順位とトップとの点差を表示する (renderBoard から毎回呼ぶ)
  function updateRankGapDisplay() {
    try {
      const rankings = calcRankings(game.players);
      const els = [DOM.rankGapJibun, DOM.rankGapShimocha, DOM.rankGapToimen, DOM.rankGapKamicha];
      rankings.forEach((r, i) => {
        const el = els[i];
        if (!el) return;
        el.textContent = r.isTop
          ? `${r.rank}位・トップ`
          : `${r.rank}位・トップと-${r.gapToTop.toLocaleString()}点`;
        el.classList.toggle('rank-gap-top', r.isTop);
      });
    } catch (e) { /* 表示のみ: 失敗しても無視 */ }
  }
  // M13: オーラスの持続表示 (局名の金色化＋「最終局」バッジ＋卓の金縁)。renderBoard から毎回呼ぶ
  function updateFinalRoundDisplay() {
    try {
      const fin = isFinalRound(game);
      if (DOM.centerRoundText) DOM.centerRoundText.classList.toggle('final-round', fin);
      if (DOM.gameRoundName) DOM.gameRoundName.classList.toggle('final-round', fin);
      if (DOM.finalRoundBadge) DOM.finalRoundBadge.style.display = fin ? '' : 'none';
      const vp = document.querySelector('.mahjong-table-viewport');
      if (vp) vp.classList.toggle('final-round', fin);
    } catch (e) { /* 演出のみ: 失敗しても無視 */ }
  }

  // M4: 和了モーダルに符の内訳を表示する
  // scoreRes.fuBreakdown は score.js の calculateFu が返す [{label, fu}, ...]。
  // 切り上げで表示符と内訳の合計が違う場合 (例: 22符 → 30符) はその旨を1行で示す。
  // 役満 (fu=0・内訳なし) は表示しない。七対子は内訳が無いため固定25符として1行出す。
  function buildFuBreakdownHtml(scoreRes, opts) {
    const o = opts || {};
    if (!scoreRes || typeof scoreRes !== 'object') return '';
    const fu = scoreRes.fu || 0;
    if (fu <= 0) return '';
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const breakdown = Array.isArray(scoreRes.fuBreakdown) ? scoreRes.fuBreakdown : [];
    let rows = breakdown.map((f) => ({ label: f.label || f.desc || '符', fu: f.fu || 0 }));
    if (rows.length === 0) {
      const isChiitoitsu = (scoreRes.yakuList || []).some((y) => y && y.name && y.name.indexOf('七対子') >= 0);
      rows = [{ label: isChiitoitsu ? '七対子 (固定)' : '固定符', fu }];
    }
    const rawSum = rows.reduce((s, r) => s + r.fu, 0);
    const delayBase = o.delayBase || 0;
    let html = '';
    if (o.title) html += `<div class="result-fu-winner">${esc(o.title)}</div>`;
    rows.forEach((r, i) => {
      const delay = delayBase > 0 ? ` style="animation-delay:${(delayBase + 0.15 + i * 0.08).toFixed(2)}s"` : '';
      html += `<div class="fu-row"${delay}><span class="fu-label">${esc(r.label)}</span><span class="fu-value">+${r.fu}符</span></div>`;
    });
    if (rawSum !== fu) {
      html += `<div class="fu-row fu-total"><span class="fu-label">切り上げ: ${rawSum}符 → ${fu}符</span><span class="fu-value">${fu}符</span></div>`;
    } else {
      html += `<div class="fu-row fu-total"><span class="fu-label">合計</span><span class="fu-value">${fu}符</span></div>`;
    }
    return html;
  }

  // M4: 符の内訳を和了モーダルへ描画する (表示するものが無ければ隠す)
  function renderFuBreakdown(sectionEl, listEl, scoreRes, opts) {
    if (!sectionEl || !listEl) return;
    const html = buildFuBreakdownHtml(scoreRes, opts);
    if (!html) { sectionEl.style.display = 'none'; listEl.innerHTML = ''; return; }
    listEl.innerHTML = html;
    sectionEl.style.display = '';
  }

  // M4: 流局・終局モーダルでは符の内訳を隠す
  function hideFuBreakdown(sectionEl, listEl) {
    if (sectionEl) sectionEl.style.display = 'none';
    if (listEl) listEl.innerHTML = '';
  }

  function cacheDom() {
    DOM = {
      mahjongTableMat: document.getElementById('mahjongTableMat'),
      segPlayerCount: document.getElementById('segPlayerCount'),
      segMatchLength: document.getElementById('segMatchLength'),
      btnToggle3D: document.getElementById('btnToggle3D'),
      btnRuleAkadora: document.getElementById('btnRuleAkadora'),
      btnRuleKuitan: document.getElementById('btnRuleKuitan'),
      btnRuleKuikae: document.getElementById('btnRuleKuikae'),
      btnRuleClearMode: document.getElementById('btnRuleClearMode'),
      clearModeHudBadge: document.getElementById('clearModeHudBadge'),
      btnTempo: document.getElementById('btnTempo'),
      btnDifficulty: document.getElementById('btnDifficulty'),
      btnAutoRiichiDiscard: document.getElementById('btnAutoRiichiDiscard'),
      btnTwoTapDiscard: document.getElementById('btnTwoTapDiscard'),
      btnFullscreen: document.getElementById('btnFullscreen'),
      btnExitGame: document.getElementById('btnExitGame'),
      btnToggleGameSettings: document.getElementById('btnToggleGameSettings'),
      gameSettingsDrawer: document.getElementById('gameSettingsDrawer'),
      tabGame: document.getElementById('tab-game'),
      btnSfxToggle: document.getElementById('btnSfxToggle'),
      btnBgmToggle: document.getElementById('btnBgmToggle'),
      btnBgmVolume: document.getElementById('btnBgmVolume'),
      btnVoiceToggle: document.getElementById('btnVoiceToggle'),

      gameRoundName: document.getElementById('gameRoundName'),
      gameHonbaBadge: document.getElementById('gameHonbaBadge'),
      gameRiichiSticks: document.getElementById('gameRiichiSticks'),
      gameRemainingWall: document.getElementById('gameRemainingWall'),
      centerRoundText: document.getElementById('centerRoundText'),
      gameDoraTile: document.getElementById('gameDoraTile'),
      tableSticks: document.getElementById('tableSticks'),
      turnIndicator: document.getElementById('turnIndicator'),
      centerLastDiscard: document.getElementById('centerLastDiscard'),
      btnNewGame: document.getElementById('btnNewGame'),
      btnToggleAssist: document.getElementById('btnToggleAssist'),
      btnResumeGame: document.getElementById('btnResumeGame'),
      btnShowStats: document.getElementById('btnShowStats'),

      // スコア・ステータス
      seatToimen: document.getElementById('seatToimen'),
      seatKamicha: document.getElementById('seatKamicha'),
      seatShimocha: document.getElementById('seatShimocha'),
      wallToimen: document.getElementById('wallToimen'),
      wallKamicha: document.getElementById('wallKamicha'),
      wallShimocha: document.getElementById('wallShimocha'),
      centerCompassBox: document.getElementById('centerCompassBox'),

      kazeJibun: document.getElementById('kazeJibun'),
      kazeShimocha: document.getElementById('kazeShimocha'),
      kazeToimen: document.getElementById('kazeToimen'),
      kazeKamicha: document.getElementById('kazeKamicha'),

      scoreJibun: document.getElementById('scoreJibun'),
      scoreShimocha: document.getElementById('scoreShimocha'),
      scoreToimen: document.getElementById('scoreToimen'),
      scoreKamicha: document.getElementById('scoreKamicha'),

      // M13: 順位・点差表示 (各席カードの点数の横) とオーラス表示
      rankGapJibun: document.getElementById('rankGapJibun'),
      rankGapShimocha: document.getElementById('rankGapShimocha'),
      rankGapToimen: document.getElementById('rankGapToimen'),
      rankGapKamicha: document.getElementById('rankGapKamicha'),
      finalRoundBadge: document.getElementById('finalRoundBadge'),

      riichiFlagJibun: document.getElementById('riichiFlagJibun'),
      riichiFlagShimocha: document.getElementById('riichiFlagShimocha'),
      riichiFlagToimen: document.getElementById('riichiFlagToimen'),
      riichiFlagKamicha: document.getElementById('riichiFlagKamicha'),

      // 河
      kawaJibun: document.getElementById('kawaJibun'),
      kawaShimocha: document.getElementById('kawaShimocha'),
      kawaToimen: document.getElementById('kawaToimen'),
      kawaKamicha: document.getElementById('kawaKamicha'),

      // 敵手牌
      handShimocha: document.getElementById('handShimocha'),
      meldsShimocha: document.getElementById('meldsShimocha'),
      handToimen: document.getElementById('handToimen'),
      meldsToimen: document.getElementById('meldsToimen'),
      handKamicha: document.getElementById('handKamicha'),
      meldsKamicha: document.getElementById('meldsKamicha'),

      // 自分手牌
      jibunHandTiles: document.getElementById('jibunHandTiles'),
      jibunTsumoTile: document.getElementById('jibunTsumoTile'),
      jibunMelds: document.getElementById('jibunMelds'),

      // アクションバー
      gameActionBar: document.getElementById('gameActionBar'),
      actionBarContext: document.getElementById('actionBarContext'),
      diceOverlay: document.getElementById('diceOverlay'),
      diceFace1: document.getElementById('diceFace1'),
      diceFace2: document.getElementById('diceFace2'),
      diceThrowerBadge: document.getElementById('diceThrowerBadge'),
      taapaiStage: document.getElementById('taapaiStage'),
      riichiStickFlyLayer: document.getElementById('riichiStickFlyLayer'),
      discardPop1: document.getElementById('discardPop1'),
      discardPop2: document.getElementById('discardPop2'),
      discardPop3: document.getElementById('discardPop3'),
      diceRoundLabel: document.getElementById('diceRoundLabel'),
      diceSumLabel: document.getElementById('diceSumLabel'),
      diceStandingsLabel: document.getElementById('diceStandingsLabel'), // M13: オーラス時の順位・点差
      btnActionRon: document.getElementById('btnActionRon'),
      btnActionTsumo: document.getElementById('btnActionTsumo'),
      btnActionRiichi: document.getElementById('btnActionRiichi'),
      btnActionPon: document.getElementById('btnActionPon'),
      btnActionChi: document.getElementById('btnActionChi'),
      btnActionKan: document.getElementById('btnActionKan'),
      btnActionKita: document.getElementById('btnActionKita'),
      btnActionRyukyoku: document.getElementById('btnActionRyukyoku'),
      btnActionPass: document.getElementById('btnActionPass'),

      // クイック操作バー・待ちプレビュー・アシストバー
      btnToggleNoCall: document.getElementById('btnToggleNoCall'),
      btnToggleAutoWin: document.getElementById('btnToggleAutoWin'),
      btnQuickTsumogiri: document.getElementById('btnQuickTsumogiri'),
      furitenBadge: document.getElementById('furitenBadge'),
      tileWaitPopover: document.getElementById('tileWaitPopover'),
      gameAssistBar: document.getElementById('gameAssistBar'),
      gameAssistShanten: document.getElementById('gameAssistShanten'),
      gameAssistWaits: document.getElementById('gameAssistWaits'),

      // リザルトモーダル
      gameResultModal: document.getElementById('gameResultModal'),
      resultModalTitle: document.getElementById('resultModalTitle'),
      resultWinnerAvatar: document.getElementById('resultWinnerAvatar'),
      resultWinnerName: document.getElementById('resultWinnerName'),
      resultAgariType: document.getElementById('resultAgariType'),
      resultHandTiles: document.getElementById('resultHandTiles'),
      resultHandLabel: document.getElementById('resultHandLabel'), // M12: 和了/テンパイで見出しを切替
      resultDoraTiles: document.getElementById('resultDoraTiles'),
      resultUraSection: document.getElementById('resultUraSection'),
      resultUraTiles: document.getElementById('resultUraTiles'),
      resultYakuList: document.getElementById('resultYakuList'),
      resultFuSection: document.getElementById('resultFuSection'),
      resultFuList: document.getElementById('resultFuList'),
      resultScorePoints: document.getElementById('resultScorePoints'),
      resultScoreRank: document.getElementById('resultScoreRank'),
      resultScoreDetails: document.getElementById('resultScoreDetails'),
      resultTitleLine: document.getElementById('resultTitleLine'),
      resultNewAch: document.getElementById('resultNewAch'),
      btnNextRound: document.getElementById('btnNextRound'),

      // 成績モーダル
      statsModal: document.getElementById('statsModal'),
      statsBody: document.getElementById('statsBody'),
      btnCloseStats: document.getElementById('btnCloseStats'),
      btnResetStats: document.getElementById('btnResetStats'),

      // カスタム確認ダイアログ
      confirmModal: document.getElementById('confirmModal'),
      confirmModalMessage: document.getElementById('confirmModalMessage'),
      btnConfirmOk: document.getElementById('btnConfirmOk'),
      btnConfirmCancel: document.getElementById('btnConfirmCancel')
    };
  }

  // ---------- 設定の保存 / 復元 (localStorage・sfx.js と同じ防御方式) ----------
  const SETTINGS_KEY = 'mahjong_game_settings_v1';
  const TEMPO_LABELS = { slow: 'ゆっくり', normal: 'ふつう', fast: '高速' };

  function readStoredSettings() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      }
    } catch (e) { /* 保存が無い/読めない環境では既定値を使う */ }
    return null;
  }

  function saveSettings() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({
          akadora: game.rules.akadora,
          kuitan: game.rules.kuitan,
          kuikae: game.rules.kuikae,
          clearMode: game.rules.clearMode,
          is3D: game.is3D,
          playerCount: game.playerCount,
          matchLength: game.matchLength,
          isAssisting: game.isAssisting,
          tempo: game.tempo,
          difficulty: game.difficulty,
          autoRiichiDiscard: game.autoRiichiDiscard,
          twoTapDiscard: game.twoTapDiscard
        }));
      }
    } catch (e) { /* 保存できなくても対局は継続する */ }
  }

  function applyStoredSettings() {
    const s = readStoredSettings();
    if (!s) return;
    if (typeof s.akadora === 'boolean') game.rules.akadora = s.akadora;
    if (typeof s.kuitan === 'boolean') game.rules.kuitan = s.kuitan;
    if (typeof s.kuikae === 'boolean') game.rules.kuikae = s.kuikae;
    if (typeof s.clearMode === 'boolean') game.rules.clearMode = s.clearMode;
    if (typeof s.is3D === 'boolean') game.is3D = s.is3D;
    if (s.playerCount === 3 || s.playerCount === 4) game.playerCount = s.playerCount;
    if (s.matchLength === 'tonpuu' || s.matchLength === 'hanchan') game.matchLength = s.matchLength;
    if (typeof s.isAssisting === 'boolean') game.isAssisting = s.isAssisting;
    if (s.tempo === 'slow' || s.tempo === 'normal' || s.tempo === 'fast') game.tempo = s.tempo;
    if (s.difficulty === 'easy' || s.difficulty === 'normal' || s.difficulty === 'hard') game.difficulty = s.difficulty;
    if (typeof s.autoRiichiDiscard === 'boolean') game.autoRiichiDiscard = s.autoRiichiDiscard;
    if (typeof s.twoTapDiscard === 'boolean') game.twoTapDiscard = s.twoTapDiscard;
  }

  // 復元した設定をコントロール類の表示に反映する
  function syncSettingsUi() {
    if (DOM.segPlayerCount) {
      DOM.segPlayerCount.querySelectorAll('.rule-seg-btn').forEach(b => {
        b.classList.toggle('active', parseInt(b.getAttribute('data-players'), 10) === game.playerCount);
      });
    }
    if (DOM.segMatchLength) {
      DOM.segMatchLength.querySelectorAll('.rule-seg-btn').forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-length') === game.matchLength);
      });
    }
    if (DOM.btnRuleAkadora) {
      DOM.btnRuleAkadora.textContent = `赤ドラ: ${game.rules.akadora ? 'ON' : 'OFF'}`;
      DOM.btnRuleAkadora.classList.toggle('active', game.rules.akadora);
    }
    if (DOM.btnRuleKuitan) {
      DOM.btnRuleKuitan.textContent = `食いタン: ${game.rules.kuitan ? 'ON' : 'OFF'}`;
      DOM.btnRuleKuitan.classList.toggle('active', game.rules.kuitan);
    }
    if (DOM.btnRuleKuikae) {
      DOM.btnRuleKuikae.textContent = `喰い替え禁止: ${game.rules.kuikae ? 'ON' : 'OFF'}`;
      DOM.btnRuleKuikae.classList.toggle('active', game.rules.kuikae);
    }
    if (DOM.btnRuleClearMode) {
      DOM.btnRuleClearMode.textContent = `💎 透明牌: ${game.rules.clearMode ? 'ON' : 'OFF'}`;
      DOM.btnRuleClearMode.classList.toggle('active', game.rules.clearMode);
    }
    if (DOM.clearModeHudBadge) {
      DOM.clearModeHudBadge.style.display = game.rules.clearMode ? 'inline-block' : 'none';
    }
    if (DOM.btnTempo) {
      DOM.btnTempo.textContent = `テンポ: ${TEMPO_LABELS[game.tempo] || 'ふつう'}`;
      DOM.btnTempo.classList.toggle('active', game.tempo === 'fast');
    }
    if (DOM.btnDifficulty) {
      DOM.btnDifficulty.textContent = `難易度: ${DIFFICULTY_LABELS[game.difficulty] || 'ふつう'}`;
      DOM.btnDifficulty.classList.toggle('active', game.difficulty === 'hard');
    }
    if (DOM.btnAutoRiichiDiscard) {
      DOM.btnAutoRiichiDiscard.textContent = `リーチ後オート打牌: ${game.autoRiichiDiscard ? 'ON' : 'OFF'}`;
      DOM.btnAutoRiichiDiscard.classList.toggle('active', game.autoRiichiDiscard);
    }
    if (DOM.btnTwoTapDiscard) {
      DOM.btnTwoTapDiscard.textContent = `2タップ打牌: ${game.twoTapDiscard ? 'ON' : 'OFF'}`;
      DOM.btnTwoTapDiscard.classList.toggle('active', game.twoTapDiscard);
    }
    if (DOM.btnToggleNoCall) DOM.btnToggleNoCall.classList.toggle('active', game.noCallMode);
    if (DOM.btnToggleAutoWin) DOM.btnToggleAutoWin.classList.toggle('active', game.autoWinMode);
    if (DOM.btnToggleAssist) {
      DOM.btnToggleAssist.textContent = `💡 アシスト: ${game.isAssisting ? 'ON' : 'OFF'}`;
    }
    if (DOM.gameAssistBar) {
      DOM.gameAssistBar.style.display = game.isAssisting ? 'flex' : 'none';
    }
    update3DView();
  }

  // ---------- 成績記録 (localStorage・プレイヤー本人の通算成績) ----------
  const STATS_KEY = 'mahjong_stats_v1';
  // 終局モーダルが再表示されても二重に数えないための対局単位ガード
  let statsMatchCounted = false;

  function defaultStats() {
    return {
      games: 0,          // 完了した対局数 (半荘/東風)
      rounds: 0,         // 総局数
      rankCounts: [0, 0, 0, 0], // 最終順位の回数 [1位, 2位, 3位, 4位] (3人は4位が常に0)
      wins: 0,           // 和了回数
      winsTsumo: 0,      // うちツモ
      winsRon: 0,        // うちロン (槍槓・ダブロンでの和了を含む)
      dealIns: 0,        // 放銃回数
      riichi: 0,         // リーチ回数
      ryukyoku: 0,       // 流局回数 (荒野流局・途中流局)
      playerDiscards: 0  // 総打牌数 (放銃率の分母)
    };
  }

  function readStats() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(STATS_KEY);
        if (raw) {
          const s = Object.assign(defaultStats(), JSON.parse(raw));
          if (!Array.isArray(s.rankCounts) || s.rankCounts.length !== 4) {
            s.rankCounts = [0, 0, 0, 0];
          }
          return s;
        }
      }
    } catch (e) { /* 読めない環境では空の成績として扱う */ }
    return defaultStats();
  }

  function writeStats(s) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(STATS_KEY, JSON.stringify(s));
      }
    } catch (e) { /* 保存できない環境では静かに諦める */ }
  }

  function bumpStats(mutator) {
    const s = readStats();
    mutator(s);
    writeStats(s);
  }

  // ---------- 段位表示 (M8: 成績から級・段を算出) ----------
  // 段位ポイント: 1位 +30 / 2位 +10 / 3位 -10 / 4位 -30 (3人打の3位も -10)
  const DAN_LADDER = [
    { label: '10級', min: 0 }, { label: '9級', min: 30 }, { label: '8級', min: 60 },
    { label: '7級', min: 100 }, { label: '6級', min: 140 }, { label: '5級', min: 180 },
    { label: '4級', min: 230 }, { label: '3級', min: 280 }, { label: '2級', min: 340 },
    { label: '1級', min: 400 },
    { label: '初段', min: 480 }, { label: '二段', min: 560 }, { label: '三段', min: 650 },
    { label: '四段', min: 750 }, { label: '五段', min: 860 }, { label: '六段', min: 980 },
    { label: '七段', min: 1100 }, { label: '八段', min: 1250 }, { label: '九段', min: 1400 },
    { label: '十段', min: 1600 }
  ];
  const DAN_POINT_TABLE = [30, 10, -10, -30]; // 順位別ポイント [1位, 2位, 3位, 4位]

  // 段位ポイントを算出する (純粋関数。不正な成績でも落ちない)
  function danPoints(stats) {
    try {
      const rc = (stats && Array.isArray(stats.rankCounts)) ? stats.rankCounts : [];
      return DAN_POINT_TABLE.reduce((sum, p, i) => sum + p * (Number(rc[i]) || 0), 0);
    } catch (e) { return 0; }
  }

  // 段位を算出する (純粋関数。label・ポイント・次の段位までの進捗を返す)
  function calcDanRank(stats) {
    const points = danPoints(stats);
    let level = 0;
    for (let i = 0; i < DAN_LADDER.length; i++) {
      if (points >= DAN_LADDER[i].min) level = i;
    }
    const cur = DAN_LADDER[level];
    const next = DAN_LADDER[level + 1] || null;
    const pointsToNext = next ? next.min - points : null;
    const progress = next
      ? Math.max(0, Math.min(1, (points - cur.min) / (next.min - cur.min)))
      : 1;
    return { label: cur.label, points, level, nextLabel: next ? next.label : null, pointsToNext, progress };
  }

  // 段位バナーのHTMLを組み立てる (成績モーダル用)
  function danRankHtml(stats) {
    const d = calcDanRank(stats);
    const nextText = d.nextLabel
      ? `あと ${d.pointsToNext}pt で ${d.nextLabel} に昇段`
      : '最高段位です';
    return `
      <div class="dan-banner">
        <div class="dan-label-row"><span class="dan-title">🏆 現在の段位</span><span class="dan-value">${d.label}</span></div>
        <div class="dan-points">段位ポイント ${d.points}pt（1位 +30 / 2位 +10 / 3位 −10 / 4位 −30）</div>
        <div class="dan-progress"><div class="dan-progress-fill" style="width: ${Math.round(d.progress * 100)}%"></div></div>
        <div class="dan-next">${nextText}</div>
      </div>`;
  }

  function renderStatsBody() {
    if (!DOM.statsBody) return;
    const s = readStats();
    if (s.games === 0 && s.rounds === 0) {
      DOM.statsBody.innerHTML = danRankHtml(s) + '<p class="stats-empty">まだ記録がありません。対局を最後まで終えると、ここに成績が貯まっていきます。</p>';
      return;
    }
    const pct = (num, den) => den > 0 ? `${(num / den * 100).toFixed(1)}%` : '—';
    const avgRank = s.games > 0
      ? (s.rankCounts.reduce((sum, c, i) => sum + c * (i + 1), 0) / s.games).toFixed(2)
      : '—';
    const rankText = s.rankCounts
      .map((c, i) => `${i + 1}位 ${c}回`)
      .filter((_, i) => s.games === 0 || i < game.playerCount || s.rankCounts[i] > 0)
      .join(' / ');
    const item = (label, value, sub) => `
      <div class="stats-item">
        <div class="stats-label">${label}</div>
        <div class="stats-value">${value}</div>
        ${sub ? `<div class="stats-sub">${sub}</div>` : ''}
      </div>`;
    // M7: 実績・称号の一覧（解除済みは色付き、未解除は鍵付きで表示する）
    const ach = readAchievements();
    const achItems = ACHIEVEMENT_DEFS.map(d => {
      const got = !!ach.unlocked[d.id];
      return `<div class="ach-item${got ? '' : ' ach-locked'}"><span class="ach-icon">${got ? d.icon : '🔒'}</span><span class="ach-title">${d.title}</span><span class="ach-desc">${d.desc}</span></div>`;
    }).join('');
    const achCount = ACHIEVEMENT_DEFS.filter(d => ach.unlocked[d.id]).length;
    DOM.statsBody.innerHTML = `
      ${danRankHtml(s)}
      <div class="stats-grid">
        ${item('対局数', `${s.games} 回`, `総局数 ${s.rounds} 局`)}
        ${item('平均順位', avgRank, rankText)}
        ${item('トップ率', pct(s.rankCounts[0], s.games), `1位 ${s.rankCounts[0]} 回`)}
        ${item('和了率', pct(s.wins, s.rounds), `${s.wins} 回 (ツモ ${s.winsTsumo} / ロン ${s.winsRon})`)}
        ${item('放銃率', pct(s.dealIns, s.playerDiscards), `${s.dealIns} 回 / 打牌 ${s.playerDiscards} 回`)}
        ${item('リーチ率', pct(s.riichi, s.rounds), `${s.riichi} 回`)}
        ${item('流局', `${s.ryukyoku} 回`, '')}
      </div>
      <div class="ach-section">
        <div class="ach-header">🏅 称号：${currentTitle()}（実績 ${achCount}/${ACHIEVEMENT_DEFS.length}）</div>
        <div class="ach-grid">${achItems}</div>
      </div>
      <p class="stats-note">和了率・リーチ率は総局数ベース、放銃率は総打牌数ベースです。</p>`;
  }

  function openStatsModal() {
    renderStatsBody();
    if (DOM.statsModal) DOM.statsModal.classList.remove('hidden');
  }

  function closeStatsModal() {
    if (DOM.statsModal) DOM.statsModal.classList.add('hidden');
  }

  // ---------- 実績・称号 (M7: localStorage・プレイヤー本人の通算実績) ----------
  // 称号は一覧の後ろほど上位。現在の称号は解除済みのうち最も後ろのもの。
  const ACHIEVEMENTS_KEY = 'mahjong_achievements_v1';
  const DEFAULT_TITLE = '見習い雀士';
  // 対局中の出来事（和了・放銃のたびに更新し、終局時にまとめて判定する）
  let matchAch = { yakuman: false, mangan: false, riichiWin: false, dealIns: 0, finished: false };

  const ACHIEVEMENT_DEFS = [
    { id: 'first-game', icon: '🎌', title: '初陣', desc: '対局を1回完了する', check: (s, m) => s.games >= 1 },
    { id: 'first-top', icon: '🥇', title: '初優勝', desc: '対局で1位を取る', check: (s, m) => s.rankCounts[0] >= 1 },
    { id: 'games-10', icon: '⚔️', title: '十戦錬磨', desc: '対局を10回完了する', check: (s, m) => s.games >= 10 },
    { id: 'riichi-win', icon: '🎯', title: 'リーチ成就', desc: 'リーチして和了する', check: (s, m) => !!m.riichiWin },
    { id: 'mangan', icon: '💥', title: '満貫突破', desc: '満貫以上で和了する', check: (s, m) => !!m.mangan },
    { id: 'yakuman', icon: '👑', title: '役満成就', desc: '役満で和了する', check: (s, m) => !!m.yakuman },
    { id: 'no-deal-in', icon: '🛡️', title: '鉄壁', desc: '放銃なしで1対局を終える', check: (s, m) => !!m.finished && m.dealIns === 0 },
    { id: 'top-streak-2', icon: '🔥', title: '連覇', desc: '2連続でトップを取る', check: (s, m) => (m.topStreak || 0) >= 2 },
    { id: 'top-streak-3', icon: '🏆', title: '三連覇', desc: '3連続でトップを取る', check: (s, m) => (m.topStreak || 0) >= 3 },
    { id: 'top-rate-50', icon: '🌟', title: '常勝', desc: '10対局以上でトップ率50%以上', check: (s, m) => s.games >= 10 && s.rankCounts[0] / s.games >= 0.5 }
  ];

  function defaultAchievements() {
    return { unlocked: {}, topStreak: 0 };
  }

  function readAchievements() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(ACHIEVEMENTS_KEY);
        if (raw) {
          const a = Object.assign(defaultAchievements(), JSON.parse(raw));
          if (!a.unlocked || typeof a.unlocked !== 'object') a.unlocked = {};
          if (typeof a.topStreak !== 'number' || a.topStreak < 0) a.topStreak = 0;
          return a;
        }
      }
    } catch (e) { /* 読めない環境では空の実績として扱う */ }
    return defaultAchievements();
  }

  function writeAchievements(a) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(ACHIEVEMENTS_KEY, JSON.stringify(a));
      }
    } catch (e) { /* 保存できない環境では静かに諦める */ }
  }

  // 解除条件を満たした実績のうち未解除のものを返す（純粋関数。stats=通算成績、match=対局中の出来事）
  function evaluateAchievements(stats, match, unlocked) {
    const newly = [];
    ACHIEVEMENT_DEFS.forEach(d => {
      if (unlocked && unlocked[d.id]) return;
      let ok = false;
      try { ok = !!d.check(stats, match || {}); } catch (e) { ok = false; }
      if (ok) newly.push(d);
    });
    return newly;
  }

  // 実績を判定して新規解除分を保存し、その一覧を返す
  function updateAchievements(match) {
    const a = readAchievements();
    const newly = evaluateAchievements(readStats(), match, a.unlocked);
    if (newly.length > 0) {
      newly.forEach(d => { a.unlocked[d.id] = new Date().toISOString(); });
      writeAchievements(a);
    }
    return newly;
  }

  // 現在の称号（解除済みのうち一覧で最も後ろのもの。未解除なら既定の称号）
  function currentTitle() {
    const a = readAchievements();
    let title = DEFAULT_TITLE;
    ACHIEVEMENT_DEFS.forEach(d => { if (a.unlocked[d.id]) title = d.title; });
    return title;
  }

  // 和了時の実績イベントを対局中の記録へ反映する（単独和了・ダブロン共通）
  function recordAgariAchievements(winnerIdx, loserIdx, isTsumo, scoreRes) {
    if (winnerIdx === 0) {
      if (scoreRes && scoreRes.isYakuman) matchAch.yakuman = true;
      const pts = (scoreRes && scoreRes.points && typeof scoreRes.points === 'object') ? scoreRes.points : {};
      const baseTotal = (typeof pts.total === 'number' ? pts.total : 0)
        - (typeof pts.honbaBonus === 'number' ? pts.honbaBonus : 0);
      if (baseTotal >= 8000) matchAch.mangan = true;
      if (game.players[0] && game.players[0].isRiichi) matchAch.riichiWin = true;
    }
    if (!isTsumo && loserIdx === 0) matchAch.dealIns += 1;
  }

  // 対局終了モーダル以外では称号・新規実績の行を出さない
  function hideAchievementsLines() {
    if (DOM.resultTitleLine) DOM.resultTitleLine.style.display = 'none';
    if (DOM.resultNewAch) DOM.resultNewAch.style.display = 'none';
  }

  // ---------- 対局の途中保存 / 再開 (localStorage) ----------
  // 保存は「復元可能な安定点」でのみ行う:
  //   turn        … ツモ直後 (自分の判断待ち / CPUの手番開始)。カン後の嶺上ツモも含む
  //   cpuDiscard  … CPUが鳴いた直後の打牌待ち
  //   playerCall  … プレイヤーがポン/チーした直後の打牌待ち
  //   discard     … プレイヤーの応答待ち (ロン/ポン/チー/パス判断中)
  // 槍槓の応答待ちの瞬間は保存せず、直前のチェックポイントから再開する。
  const SAVE_KEY = 'mahjong_game_save_v1';
  // ページ読み込み時に残っていたセーブを「つづきから」として提示するか
  let saveOfferPending = false;

  function readRawGameSave() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage.getItem(SAVE_KEY);
      }
    } catch (e) { /* 読めない環境ではセーブなしとして扱う */ }
    return null;
  }

  function writeRawGameSave(raw) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        if (raw) localStorage.setItem(SAVE_KEY, raw);
        else localStorage.removeItem(SAVE_KEY);
      }
    } catch (e) { /* 保存できない環境では静かに諦める */ }
  }

  function clearGameSave() {
    writeRawGameSave(null);
  }

  function readGameSave() {
    const raw = readRawGameSave();
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      if (!data || data.v !== 1 || !Array.isArray(data.players)) return null;
      if (data.players.length !== data.playerCount) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function hasGameSave() {
    return readGameSave() !== null;
  }

  function updateResumeButton() {
    if (DOM.btnResumeGame) {
      DOM.btnResumeGame.style.display = (saveOfferPending && hasGameSave()) ? '' : 'none';
    }
  }

  function serializePlayer(p) {
    return {
      idx: p.idx, name: p.name, avatar: p.avatar, score: p.score, seatWind: p.seatWind,
      hand: [...p.hand], tsumoTile: p.tsumoTile,
      kawa: p.kawa.map(k => ({ ...k })),
      melds: p.melds.map(m => ({ ...m, tiles: [...m.tiles] })),
      kitaCount: p.kitaCount || 0,
      isRiichi: p.isRiichi, isDoubleRiichi: p.isDoubleRiichi,
      ippatsu: p.ippatsu, ippatsuDeclarationPending: p.ippatsuDeclarationPending,
      isMenzen: p.isMenzen, furiten: p.furiten, tempFuriten: p.tempFuriten,
      riichiFuriten: p.riichiFuriten, discardCount: p.discardCount,
      kuikaeForbidden: p.kuikaeForbidden ? [...p.kuikaeForbidden] : null,
      lastDrawWasRinshan: p.lastDrawWasRinshan,
      lastDrawSeq: p.lastDrawSeq || 0, drawSeqRendered: p.drawSeqRendered || 0
    };
  }

  function saveGameCheckpoint(phase) {
    try {
      if (!game.players || game.players.length !== game.playerCount) return;
      const data = {
        v: 1,
        phase,
        savedAt: Date.now(),
        playerCount: game.playerCount,
        matchLength: game.matchLength,
        is3D: game.is3D,
        isAssisting: game.isAssisting,
        rules: { ...game.rules },
        roundWind: game.roundWind,
        roundNum: game.roundNum,
        dealerIdx: game.dealerIdx,
        honba: game.honba,
        riichiSticks: game.riichiSticks,
        discardSeq: game.discardSeq,
        kanCount: game.kanCount,
        drawSeq: game.drawSeq || 0,
        wall: [...game.wall],
        deadWall: [...game.deadWall],
        doraIndicators: [...game.doraIndicators],
        uraDoraIndicators: [...game.uraDoraIndicators],
        currentTurn: game.currentTurn,
        lastDrawnTile: game.lastDrawnTile,
        lastDiscardedTile: game.lastDiscardedTile,
        lastDiscarder: game.lastDiscarder,
        pendingCpuRons: (game.pendingCpuRons || []).map(r => ({ idx: r.idx, scoreRes: r.scoreRes })),
        pendingActions: (phase === 'discard' && game.pendingActions)
          ? { ...game.pendingActions } : null,
        players: game.players.map(serializePlayer)
      };
      writeRawGameSave(JSON.stringify(data));
    } catch (e) { /* チェックポイント保存の失敗で対局を止めない */ }
  }

  function restoreGameSave() {
    const data = readGameSave();
    if (!data) return false;

    clearTimeout(game.turnTimer);
    clearTileSelection();
    hideActionBar();
    closeResultModal();

    game.playerCount = data.playerCount;
    game.matchLength = data.matchLength;
    game.is3D = !!data.is3D;
    game.isAssisting = data.isAssisting !== false;
    game.rules = {
      akadora: !data.rules || data.rules.akadora !== false,
      kuitan: !data.rules || data.rules.kuitan !== false,
      kuikae: !data.rules || data.rules.kuikae !== false
    };
    game.roundWind = data.roundWind;
    game.roundNum = data.roundNum;
    game.dealerIdx = data.dealerIdx;
    game.honba = data.honba;
    game.riichiSticks = data.riichiSticks;
    game.discardSeq = data.discardSeq;
    game.kanCount = data.kanCount;
    game.drawSeq = data.drawSeq || 0;
    game.wall = [...data.wall];
    game.deadWall = [...data.deadWall];
    game.doraIndicators = [...data.doraIndicators];
    game.uraDoraIndicators = [...data.uraDoraIndicators];
    game.currentTurn = data.currentTurn;
    game.lastDrawnTile = data.lastDrawnTile;
    game.lastDiscardedTile = data.lastDiscardedTile;
    game.lastDiscarder = data.lastDiscarder;
    game.pendingCpuRons = (data.pendingCpuRons || []).map(r => ({ idx: r.idx, scoreRes: r.scoreRes }));
    game.pendingActions = null;
    game.justDiscarded = null;
    game.roundOver = false;
    game.kanDoraFlipPending = false;
    game.dealPending = false;
    game.players = data.players.map(p => Object.assign(createPlayer(p.idx, p.name, p.avatar, p.score), p));

    adjustSeatsForPlayerCount();
    syncSettingsUi();
    renderBoard();
    updatePlayerAssist();

    // 保存したフェーズに応じて、その判断ポイントから再開する
    if (data.phase === 'discard' && data.pendingActions) {
      const pa = data.pendingActions;
      const rebuilt = checkPlayerResponsesToDiscard(
        game.players[0], pa.discarderIdx, pa.tile, game.pendingCpuRons.length > 0);
      if (!rebuilt) {
        // 状態がずれている場合はCPU側の解決を進めて対局を止めない
        resolveCpuResponses(pa.discarderIdx, pa.tile);
      }
    } else if (data.phase === 'cpuDiscard') {
      game.turnTimer = setTimeout(() => cpuDiscardAfterCall(game.currentTurn), tempoDelay(450));
    } else if (game.currentTurn === 0) {
      // turn (自分のツモ直後) はツモ時アクションを再提示。playerCall は打牌待ちのまま
      if (data.phase === 'turn' && game.players[0].tsumoTile) {
        checkPlayerTsumoActions(game.players[0].tsumoTile);
      }
    } else {
      game.turnTimer = setTimeout(() => cpuExecuteTurn(game.currentTurn, game.lastDrawnTile), tempoDelay(450));
    }

    saveOfferPending = false;
    updateResumeButton();
    // 再開した状態をそのまま次のチェックポイントとして保存し直す
    saveGameCheckpoint(data.phase);
    showGameToast('対局を再開しました', 'gold');
    return true;
  }

  // ---------- カスタム確認ダイアログ (ネイティブ confirm の置換) ----------
  let pendingConfirmAction = null;

  function showConfirmDialog(message, onConfirm) {
    if (!DOM.confirmModal) {
      // モーダルが使えない環境向けフォールバック
      if (typeof confirm === 'function') {
        if (confirm(message)) onConfirm();
      } else {
        onConfirm();
      }
      return;
    }
    if (DOM.confirmModalMessage) DOM.confirmModalMessage.textContent = message;
    pendingConfirmAction = onConfirm;
    DOM.confirmModal.classList.remove('hidden');
  }

  function closeConfirmDialog() {
    if (DOM.confirmModal) DOM.confirmModal.classList.add('hidden');
    pendingConfirmAction = null;
  }

  function init() {
    cacheDom();
    if (window.Mahjong3D && typeof window.Mahjong3D.init === 'function') {
      if (window.Mahjong3D.init('table3dCanvas')) {
        document.body.classList.add('has-3d-table');
      }
    }
    setSeatAvatars(); // M11: 席カードのアバター画像を描画 (無ければ絵文字)
    probeAvatarImages(); // M11: 表情差分ファイルの存在確認
    applyStoredSettings();
    setupEvents();
    syncSettingsUi();
    game.isInitialized = true;
    // 前回の途中セーブがあれば、自動開始される新規対局に消されないよう退避して戻す
    const pendingSave = readRawGameSave();
    startNewGame();
    if (pendingSave && readGameSaveFromRaw(pendingSave)) {
      writeRawGameSave(pendingSave);
      saveOfferPending = true;
    }
    updateResumeButton();
  }

  function readGameSaveFromRaw(raw) {
    try {
      const data = JSON.parse(raw);
      return !!(data && data.v === 1 && Array.isArray(data.players) &&
        data.players.length === data.playerCount);
    } catch (e) {
      return false;
    }
  }

  function setupEvents() {
    // 1. 人数切替 (4人 / 3人)
    if (DOM.segPlayerCount) {
      DOM.segPlayerCount.querySelectorAll('.rule-seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const count = parseInt(btn.getAttribute('data-players'), 10);
          if (game.playerCount === count) return;
          DOM.segPlayerCount.querySelectorAll('.rule-seg-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          game.playerCount = count;
          saveSettings();
          startNewGame();
        });
      });
    }

    // 2. 局数切替 (東風戦 / 半荘戦)
    if (DOM.segMatchLength) {
      DOM.segMatchLength.querySelectorAll('.rule-seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const len = btn.getAttribute('data-length');
          if (game.matchLength === len) return;
          DOM.segMatchLength.querySelectorAll('.rule-seg-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          game.matchLength = len;
          saveSettings();
          startNewGame();
        });
      });
    }

    // 3. 3D立体視点 ON/OFF 切替
    if (DOM.btnToggle3D) {
      DOM.btnToggle3D.addEventListener('click', () => {
        game.is3D = !game.is3D;
        update3DView();
        saveSettings();
      });
    }

    // 4. ルール: 赤ドラ ON/OFF (牌山の構成が変わるため新規対局で反映)
    if (DOM.btnRuleAkadora) {
      DOM.btnRuleAkadora.addEventListener('click', () => {
        game.rules.akadora = !game.rules.akadora;
        DOM.btnRuleAkadora.textContent = `赤ドラ: ${game.rules.akadora ? 'ON' : 'OFF'}`;
        DOM.btnRuleAkadora.classList.toggle('active', game.rules.akadora);
        saveSettings();
        startNewGame();
        showGameToast(`赤ドラ ${game.rules.akadora ? 'ON' : 'OFF'} で新規対局を開始しました`);
      });
    }

    // 5. ルール: 食いタン ON/OFF (点数計算に即時反映)
    if (DOM.btnRuleKuitan) {
      DOM.btnRuleKuitan.addEventListener('click', () => {
        game.rules.kuitan = !game.rules.kuitan;
        DOM.btnRuleKuitan.textContent = `食いタン: ${game.rules.kuitan ? 'ON' : 'OFF'}`;
        DOM.btnRuleKuitan.classList.toggle('active', game.rules.kuitan);
        saveSettings();
        showGameToast(`食いタン ${game.rules.kuitan ? 'ON (喰い断あり)' : 'OFF (門前のみ断幺九)'}`);
      });
    }

    // 6. ルール: 喰い替え禁止 ON/OFF (鳴き直後の打牌制限に即時反映)
    if (DOM.btnRuleKuikae) {
      DOM.btnRuleKuikae.addEventListener('click', () => {
        game.rules.kuikae = !game.rules.kuikae;
        DOM.btnRuleKuikae.textContent = `喰い替え禁止: ${game.rules.kuikae ? 'ON' : 'OFF'}`;
        DOM.btnRuleKuikae.classList.toggle('active', game.rules.kuikae);
        saveSettings();
        showGameToast(`喰い替え禁止 ${game.rules.kuikae ? 'ON' : 'OFF (制限なし)'}`);
      });
    }

    // 6.1 透明牌モード ON/OFF (山を作り直すため新規対局で反映)
    if (DOM.btnRuleClearMode) {
      DOM.btnRuleClearMode.addEventListener('click', () => {
        game.rules.clearMode = !game.rules.clearMode;
        syncSettingsUi();
        saveSettings();
        if (typeof window.syncHomeScreenState === 'function') window.syncHomeScreenState();
        startNewGame();
        showGameToast(game.rules.clearMode
          ? '💎 透明牌モード ON（各3/4が透けて見える特殊対局）'
          : '透明牌モード OFF（通常麻雀）', 'gold');
      });
    }

    // 6.2 対局テンポ (ゆっくり→ふつう→高速 の循環。即時反映・新規対局は不要)
    if (DOM.btnTempo) {
      DOM.btnTempo.addEventListener('click', () => {
        game.tempo = game.tempo === 'slow' ? 'normal' : game.tempo === 'normal' ? 'fast' : 'slow';
        syncSettingsUi();
        saveSettings();
        showGameToast(`対局テンポ: ${TEMPO_LABELS[game.tempo]} (CPUの思考時間)`);
      });
    }

    // 6.2b CPUの強さ (難易度: よわい→ふつう→つよい の循環。即時反映・保存する)
    if (DOM.btnDifficulty) {
      DOM.btnDifficulty.addEventListener('click', () => {
        game.difficulty = game.difficulty === 'easy' ? 'normal' : game.difficulty === 'normal' ? 'hard' : 'easy';
        syncSettingsUi();
        saveSettings();
        showGameToast(`CPUの強さ: ${DIFFICULTY_LABELS[game.difficulty]} (判断ミス率と守備の精度が変わります)`);
      });
    }

    // 6.2c リーチ後オート打牌 (ON/OFF の切替。即時反映・保存する)
    if (DOM.btnAutoRiichiDiscard) {
      DOM.btnAutoRiichiDiscard.addEventListener('click', () => {
        game.autoRiichiDiscard = !game.autoRiichiDiscard;
        syncSettingsUi();
        saveSettings();
        showGameToast(game.autoRiichiDiscard
          ? 'リーチ後オート打牌: ON (リーチ後の打牌は自動ツモ切りになります)'
          : 'リーチ後オート打牌: OFF');
      });
    }

    // 6.2d 2タップ打牌 (ON/OFF の切替)
    if (DOM.btnTwoTapDiscard) {
      DOM.btnTwoTapDiscard.addEventListener('click', () => {
        game.twoTapDiscard = !game.twoTapDiscard;
        clearTileSelection();
        syncSettingsUi();
        saveSettings();
        showGameToast(game.twoTapDiscard
          ? '2タップ打牌: ON (1回目で選択・2回目で打牌)'
          : '2タップ打牌: OFF (1タップ即打牌)');
      });
    }

    // 6.2e クイック操作バー（鳴き無し・自動和了・ツモ切り）
    if (DOM.btnToggleNoCall) {
      DOM.btnToggleNoCall.addEventListener('click', () => {
        game.noCallMode = !game.noCallMode;
        syncSettingsUi();
        showGameToast(game.noCallMode ? '鳴き無し: ON (ポン・チー・カンをスキップ)' : '鳴き無し: OFF');
      });
    }
    if (DOM.btnToggleAutoWin) {
      DOM.btnToggleAutoWin.addEventListener('click', () => {
        game.autoWinMode = !game.autoWinMode;
        syncSettingsUi();
        showGameToast(game.autoWinMode ? '自動和了: ON (ツモ・ロン可能時に即和了)' : '自動和了: OFF');
      });
    }
    if (DOM.btnQuickTsumogiri) {
      DOM.btnQuickTsumogiri.addEventListener('click', () => {
        const p0 = game.players[0];
        if (game.currentTurn === 0 && p0 && p0.tsumoTile && !game.roundOver) {
          clearTileSelection();
          handleDiscardTile(0, p0.tsumoTile, true);
        }
      });
    }

    // 6.3 全画面表示 (スマホ向け。Fullscreen API 非対応環境では疑似全画面にフォールバック)
    if (DOM.btnFullscreen) {
      DOM.btnFullscreen.addEventListener('click', () => {
        toggleFullscreen();
      });
      syncFullscreenBtn();
    }
    // 6.3b CPU対局からホーム画面へ戻る
    if (DOM.btnExitGame) {
      DOM.btnExitGame.addEventListener('click', () => {
        if (fsCurrentElement()) {
          try {
            if (typeof document.exitFullscreen === 'function') document.exitFullscreen();
            else if (typeof document.webkitExitFullscreen === 'function') document.webkitExitFullscreen();
          } catch (e) { /* ignore */ }
        }
        if (typeof window.showHomeScreen === 'function') {
          window.showHomeScreen();
        } else if (typeof window.switchAppTab === 'function') {
          window.switchAppTab('score');
        }
      });
    }
    // 6.3c ルール・音声・表示設定モーダルの開閉
    const closeSettingsDrawer = () => {
      if (!DOM.gameSettingsDrawer) return;
      DOM.gameSettingsDrawer.classList.add('collapsed');
      if (DOM.btnToggleGameSettings) {
        DOM.btnToggleGameSettings.setAttribute('aria-expanded', 'false');
        DOM.btnToggleGameSettings.classList.remove('active');
      }
    };
    if (DOM.btnToggleGameSettings && DOM.gameSettingsDrawer) {
      DOM.btnToggleGameSettings.addEventListener('click', () => {
        const isCollapsed = DOM.gameSettingsDrawer.classList.toggle('collapsed');
        DOM.btnToggleGameSettings.setAttribute('aria-expanded', String(!isCollapsed));
        DOM.btnToggleGameSettings.classList.toggle('active', !isCollapsed);
      });
      const closeBtn = document.getElementById('btnCloseGameSettings');
      if (closeBtn) closeBtn.addEventListener('click', closeSettingsDrawer);
      DOM.gameSettingsDrawer.addEventListener('click', (ev) => {
        if (ev.target === DOM.gameSettingsDrawer) closeSettingsDrawer();
      });
    }
    // 6.3e 縦向きから横向きへ回転した瞬間に保留中の対局開始（サイコロ・配牌）を発火する
    const onOrientationCheck = () => {
      if (window.Mahjong3D && typeof window.Mahjong3D.resize === 'function') {
        window.Mahjong3D.resize();
      }
      if (game.waitingForLandscape && !isPortraitBlocked()) {
        game.waitingForLandscape = false;
        startRound();
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', onOrientationCheck, { passive: true });
      window.addEventListener('orientationchange', () => setTimeout(onOrientationCheck, 120), { passive: true });
    }
    // 6.3d モーダル表示中の背景スクロールをロックする
    setupModalScrollLock();
    // システムジェスチャ等で全画面が解除された場合もボタン表示を追随させる
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('fullscreenchange', syncFullscreenBtn);
      document.addEventListener('webkitfullscreenchange', syncFullscreenBtn);
    }

    // 6.5 効果音 ON/OFF (状態は sfx.js が localStorage に保存)
    if (DOM.btnSfxToggle) {
      const syncSfxBtn = () => {
        const isMuted = window.MahjongSfx && typeof window.MahjongSfx.isMuted === 'function'
          ? window.MahjongSfx.isMuted() : false;
        DOM.btnSfxToggle.textContent = isMuted ? '🔇 サウンド: OFF' : '🔊 サウンド: ON';
        DOM.btnSfxToggle.classList.toggle('active', !isMuted);
      };
      syncSfxBtn();
      DOM.btnSfxToggle.addEventListener('click', () => {
        if (window.MahjongSfx && typeof window.MahjongSfx.toggleMuted === 'function') {
          window.MahjongSfx.toggleMuted();
        }
        syncSfxBtn();
        const isMutedNow = window.MahjongSfx && window.MahjongSfx.isMuted();
        showGameToast(isMutedNow ? '効果音 OFF' : '効果音 ON');
        if (!isMutedNow) sfx('click');
      });
    }

    // 6.6 BGM ON/OFF・音量 (状態は bgm.js が localStorage に保存。M9)
    if (DOM.btnBgmToggle) {
      const syncBgmBtn = () => {
        const api = window.MahjongBgm;
        const enabled = api && typeof api.isEnabled === 'function' ? api.isEnabled() : true;
        const playing = api && typeof api.isPlaying === 'function' ? api.isPlaying() : false;
        DOM.btnBgmToggle.textContent = enabled ? '🎵 BGM: ON' : '🎵 BGM: OFF';
        DOM.btnBgmToggle.classList.toggle('active', enabled);
        DOM.btnBgmToggle.classList.toggle('bgm-playing', playing);
      };
      const syncBgmVolumeBtn = () => {
        const api = window.MahjongBgm;
        const label = api && typeof api.getVolumeLabel === 'function' ? api.getVolumeLabel() : '中';
        if (DOM.btnBgmVolume) DOM.btnBgmVolume.textContent = `BGM音量: ${label}`;
      };
      syncBgmBtn();
      syncBgmVolumeBtn();
      DOM.btnBgmToggle.addEventListener('click', () => {
        const api = window.MahjongBgm;
        if (api && typeof api.toggleEnabled === 'function') api.toggleEnabled();
        const enabledNow = api && typeof api.isEnabled === 'function' ? api.isEnabled() : false;
        if (enabledNow) bgm('start'); else bgm('stop');
        syncBgmBtn();
        showGameToast(enabledNow ? 'BGM ON' : 'BGM OFF');
        if (enabledNow) sfx('click');
      });
      if (DOM.btnBgmVolume) {
        DOM.btnBgmVolume.addEventListener('click', () => {
          const api = window.MahjongBgm;
          if (!api || typeof api.getVolumeLevel !== 'function' ||
              typeof api.setVolumeLevel !== 'function') return;
          const order = ['low', 'medium', 'high'];
          const cur = order.indexOf(api.getVolumeLevel());
          api.setVolumeLevel(order[(cur + 1) % order.length]);
          syncBgmVolumeBtn();
          showGameToast(`BGM音量: ${api.getVolumeLabel()}`);
        });
      }
    }

    // 6.7 ボイス ON/OFF (状態は voices.js が localStorage に保存。M10)
    // 音声ファイルが無くてもトグル自体は動き、ファイルが置かれれば鳴り始める。
    if (DOM.btnVoiceToggle) {
      const syncVoiceBtn = () => {
        const api = window.MahjongVoices;
        const enabled = api && typeof api.isEnabled === 'function' ? api.isEnabled() : true;
        DOM.btnVoiceToggle.textContent = enabled ? '🗣️ ボイス: ON' : '🗣️ ボイス: OFF';
        DOM.btnVoiceToggle.classList.toggle('active', enabled);
      };
      syncVoiceBtn();
      DOM.btnVoiceToggle.addEventListener('click', () => {
        const api = window.MahjongVoices;
        if (api && typeof api.toggleEnabled === 'function') api.toggleEnabled();
        const enabledNow = api && typeof api.isEnabled === 'function' ? api.isEnabled() : false;
        syncVoiceBtn();
        showGameToast(enabledNow ? 'ボイス ON' : 'ボイス OFF');
        if (enabledNow) sfx('click');
      });
    }

    // 新規対局ボタン (カスタム確認ダイアログで確認してからリセット)
    if (DOM.btnNewGame) {
      DOM.btnNewGame.addEventListener('click', () => {
        showConfirmDialog('現在の対局をリセットして新規対局を開始しますか？', startNewGame);
      });
    }

    // つづきから (途中セーブの復元)
    if (DOM.btnResumeGame) {
      DOM.btnResumeGame.addEventListener('click', () => {
        if (!restoreGameSave()) {
          saveOfferPending = false;
          updateResumeButton();
          showGameToast('再開できる対局データがありませんでした', 'orange');
        } else {
          bgm('start'); // M9: つづきからでもBGMを開始
        }
      });
    }

    // 成績モーダル
    if (DOM.btnShowStats) {
      DOM.btnShowStats.addEventListener('click', openStatsModal);
    }
    if (DOM.btnCloseStats) {
      DOM.btnCloseStats.addEventListener('click', closeStatsModal);
    }
    if (DOM.statsModal) {
      DOM.statsModal.addEventListener('click', (e) => {
        if (e && e.target === DOM.statsModal) closeStatsModal();
      });
    }
    if (DOM.btnResetStats) {
      DOM.btnResetStats.addEventListener('click', () => {
        showConfirmDialog('成績データをすべてリセットしますか？', () => {
          writeStats(defaultStats());
          writeAchievements(defaultAchievements()); // M7: 実績・称号も一緒にリセットする
          renderStatsBody();
          showGameToast('成績をリセットしました');
        });
      });
    }

    // 確認ダイアログのボタン配線 (キャンセルでは何も起きない)
    if (DOM.btnConfirmOk) {
      DOM.btnConfirmOk.addEventListener('click', () => {
        const action = pendingConfirmAction;
        closeConfirmDialog();
        if (action) action();
      });
    }
    if (DOM.btnConfirmCancel) {
      DOM.btnConfirmCancel.addEventListener('click', () => {
        closeConfirmDialog();
      });
    }
    if (DOM.confirmModal) {
      DOM.confirmModal.addEventListener('click', (e) => {
        if (e && e.target === DOM.confirmModal) closeConfirmDialog();
      });
    }

    // アシストバーON/OFF
    if (DOM.btnToggleAssist) {
      DOM.btnToggleAssist.addEventListener('click', () => {
        game.isAssisting = !game.isAssisting;
        DOM.btnToggleAssist.textContent = `💡 アシスト: ${game.isAssisting ? 'ON' : 'OFF'}`;
        DOM.gameAssistBar.style.display = game.isAssisting ? 'flex' : 'none';
        saveSettings();
        if (game.isAssisting) updatePlayerAssist();
      });
    }

    // アクションボタン
    if (DOM.btnActionPass) DOM.btnActionPass.addEventListener('click', () => handlePlayerAction('pass'));
    if (DOM.btnActionRon) DOM.btnActionRon.addEventListener('click', () => handlePlayerAction('ron'));
    if (DOM.btnActionTsumo) DOM.btnActionTsumo.addEventListener('click', () => handlePlayerAction('tsumo'));
    if (DOM.btnActionRiichi) DOM.btnActionRiichi.addEventListener('click', () => handlePlayerAction('riichi'));
    if (DOM.btnActionPon) DOM.btnActionPon.addEventListener('click', () => handlePlayerAction('pon'));
    if (DOM.btnActionChi) DOM.btnActionChi.addEventListener('click', () => handlePlayerAction('chi'));
    if (DOM.btnActionKan) DOM.btnActionKan.addEventListener('click', () => handlePlayerAction('kan'));
    if (DOM.btnActionKita) DOM.btnActionKita.addEventListener('click', () => handlePlayerAction('kita'));
    if (DOM.btnActionRyukyoku) DOM.btnActionRyukyoku.addEventListener('click', () => handlePlayerAction('ryukyoku'));

    // 次の局へ（終局モーダル表示中は新規対局を開始）
    if (DOM.btnNextRound) {
      DOM.btnNextRound.addEventListener('click', () => {
        const isMatchEnd = !!game.matchOver;
        closeResultModal();
        if (isMatchEnd) {
          startNewGame();
        } else {
          advanceRound(game.lastRoundRenchan);
        }
      });
    }
  }

  function update3DView() {
    if (!DOM.mahjongTableMat) return;
    if (game.is3D) {
      DOM.mahjongTableMat.classList.add('mode-3d');
      DOM.mahjongTableMat.classList.remove('mode-2d');
      DOM.btnToggle3D.classList.add('active');
      DOM.btnToggle3D.innerHTML = '<span class="icon-3d">🎮</span> 3D立体視: ON';
      if (window.Mahjong3D && window.Mahjong3D.isSupported()) {
        document.body.classList.add('webgl-3d-active');
        window.Mahjong3D.resize();
      }
    } else {
      DOM.mahjongTableMat.classList.remove('mode-3d');
      DOM.mahjongTableMat.classList.add('mode-2d');
      DOM.btnToggle3D.classList.remove('active');
      DOM.btnToggle3D.innerHTML = '<span class="icon-3d">📐</span> 2Dフラット: OFF';
      document.body.classList.remove('webgl-3d-active');
    }
  }

  /**
   * 新規対局開始
   */
  function startNewGame() {
    clearTimeout(game.turnTimer);
    game.matchOver = false;
    game._dispScores = {}; // v33: スコア増減ポップの基準をリセット
    // 新規対局では前対局の途中セーブと成績ガードをリセットする
    clearGameSave();
    saveOfferPending = false;
    statsMatchCounted = false;
    matchAch = { yakuman: false, mangan: false, riichiWin: false, dealIns: 0, finished: false }; // M7: 対局中の実績イベントをリセット
    updateResumeButton();
    game.roundWind = '1z'; // 東場から開始
    game.roundNum = 0;
    game.dealerIdx = 0;    // あなたが東1局の親
    game.honba = 0;
    game.riichiSticks = 0;

    const startPts = (game.playerCount === 3) ? 35000 : 25000;

    // プレイヤーの初期化 (3人または4人)
    game.players = [];
    for (let i = 0; i < game.playerCount; i++) {
      game.players.push(createPlayer(i, PLAYER_NAMES[i], PLAYER_AVATARS[i], startPts));
    }

    // 3人麻雀時の座席表示切替（上家/対面）
    adjustSeatsForPlayerCount();
    update3DView();

    const modeText = `${game.playerCount}人麻雀・${game.matchLength === 'tonpuu' ? '東風戦' : '半荘戦'}`;
    showGameToast(`新規対局開始: ${modeText}（段位：${calcDanRank(readStats()).label}）`, 'gold'); // M8: 対局開始時に段位を表示

    if (window.MahjongKifu) window.MahjongKifu.beginGame({ playerCount: game.playerCount, matchLength: game.matchLength, names: game.players.map(p => p.name) });
    startRound();
    bgm('start'); // M9: 対局開始時にBGMを開始 (ON設定の場合。未解放なら最初の操作時に開始)
  }

  function adjustSeatsForPlayerCount() {
    if (DOM.seatKamicha) {
      // 3人麻雀の場合、上家（龍馬）を卓から外し、あなた・葵・レンの3名でプレイ
      DOM.seatKamicha.style.display = (game.playerCount === 3) ? 'none' : 'flex';
    }
    if (DOM.mahjongTableMat) {
      DOM.mahjongTableMat.classList.toggle('sanma-mode', game.playerCount === 3);
    }
  }

  function createPlayer(idx, name, avatar, score) {
    return {
      idx,
      name,
      avatar,
      score,
      seatWind: '1z',
      hand: [],
      handClear: [],
      tsumoTile: null,
      tsumoClear: true,
      kawa: [],
      melds: [],
      kitaCount: 0,            // 北抜きした枚数 (サンマのみ。各1枚がドラ扱い)
      isRiichi: false,
      isDoubleRiichi: false,
      ippatsu: false,
      ippatsuDeclarationPending: false, // リーチ宣言直後で宣言打牌がまだ済んでいない
      isMenzen: true,
      furiten: false,
      tempFuriten: false,      // 同巡内見逃しフリテン (自分の次のツモまで)
      riichiFuriten: false,    // リーチ後見逃しフリテン (その局ずっと)
      discardCount: 0,         // この局の自分の打牌数 (ダブルリーチ判定用)
      kuikaeForbidden: null,   // 喰い替え禁止中の牌 (正規化済みコードの配列, 1打牌のみ有効)
      lastDrawWasRinshan: false // 直前のツモが嶺上牌かどうか
    };
  }

  /**
   * 1局の開始
   */
  const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

  // 局開始の卓上サイコロ投擲・開門・ター牌演出
  function showDiceRoll() {
    if (!DOM.diceOverlay || !DOM.diceFace1 || !DOM.diceFace2) return;
    const roll1 = 1 + Math.floor(Math.random() * 6);
    const roll2 = 1 + Math.floor(Math.random() * 6);
    const sum = roll1 + roll2;
    const dealerIdx = game.dealerIdx || 0;
    const shortNames = ['あなた', 'CPU 葵', 'CPU 蓮', 'CPU 龍馬'];
    const pip1 = DOM.diceFace1.querySelector('.dice-pip') || DOM.diceFace1;
    const pip2 = DOM.diceFace2.querySelector('.dice-pip') || DOM.diceFace2;
    const isFinal = isFinalRound(game);

    if (DOM.diceRoundLabel) DOM.diceRoundLabel.textContent = isFinal ? `🏆 オーラス（${getCurrentRoundLabel()}）` : getCurrentRoundLabel();
    if (DOM.diceThrowerBadge) DOM.diceThrowerBadge.textContent = `🎲 親: ${shortNames[dealerIdx] || PLAYER_NAMES[dealerIdx]} がサイコロを振ります`;
    if (DOM.diceSumLabel) DOM.diceSumLabel.textContent = '';
    if (DOM.diceStandingsLabel) DOM.diceStandingsLabel.textContent = isFinal ? myStandingText(game.players) : '';

    // 親席を金色ハイライト
    const seatEls = [
      document.querySelector('.seat-jibun'),
      DOM.seatShimocha,
      DOM.seatToimen,
      DOM.seatKamicha
    ];
    seatEls.forEach(el => { if (el) el.classList.remove('seat-rolling-dice'); });
    if (seatEls[dealerIdx]) seatEls[dealerIdx].classList.add('seat-rolling-dice');

    DOM.diceOverlay.classList.remove('dice-from-0', 'dice-from-1', 'dice-from-2', 'dice-from-3', 'dice-done');
    DOM.diceOverlay.classList.add(`dice-from-${dealerIdx}`);
    DOM.diceOverlay.classList.toggle('dice-final', isFinal);

    DOM.diceFace1.classList.remove('landed', 'throwing');
    DOM.diceFace2.classList.remove('landed', 'throwing');
    if (DOM.taapaiStage) DOM.taapaiStage.classList.remove('taapai-active');
    DOM.diceOverlay.style.display = 'flex';
    void DOM.diceOverlay.offsetWidth;
    DOM.diceFace1.classList.add('throwing');
    DOM.diceFace2.classList.add('throwing');

    // Three.js 3D空間でも親の手が3Dサイコロを振る
    if (window.Mahjong3D && typeof window.Mahjong3D.playDiceRoll === 'function') {
      window.Mahjong3D.playDiceRoll(dealerIdx, roll1, roll2);
    }

    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
      pip1.textContent = DICE_FACES[Math.floor(Math.random() * 6)];
      pip2.textContent = DICE_FACES[Math.floor(Math.random() * 6)];
      if (ticks >= 11) {
        clearInterval(timer);
        pip1.textContent = DICE_FACES[roll1 - 1];
        pip2.textContent = DICE_FACES[roll2 - 1];
        DOM.diceFace1.classList.remove('throwing');
        DOM.diceFace2.classList.remove('throwing');
        DOM.diceFace1.classList.add('landed');
        DOM.diceFace2.classList.add('landed');

        const gateOffset = (dealerIdx + sum - 1) % game.playerCount;
        game.gateOffset = gateOffset;
        game.diceSum = sum;
        const gateSeat = ['自山', '下家山', '対面山', '上家山'][gateOffset] || '山';
        if (DOM.diceSumLabel) {
          DOM.diceSumLabel.textContent = `出目 ${sum}（${gateSeat}から開門）`;
        }
        // 開門対象の山をフラッシュ
        const wallBySeat = [DOM.wallToimen, DOM.wallShimocha, DOM.wallToimen, DOM.wallKamicha];
        const gateWall = wallBySeat[gateOffset];
        if (gateWall) {
          gateWall.classList.remove('wall-gate-flash');
          void gateWall.offsetWidth;
          gateWall.classList.add('wall-gate-flash');
          setTimeout(() => { if (gateWall) gateWall.classList.remove('wall-gate-flash'); }, 900);
        }
        if (DOM.taapaiStage) DOM.taapaiStage.classList.add('taapai-active');

        setTimeout(() => {
          if (DOM.diceOverlay) DOM.diceOverlay.classList.add('dice-done');
          seatEls.forEach(el => { if (el) el.classList.remove('seat-rolling-dice'); });
          setTimeout(() => { if (DOM.diceOverlay) DOM.diceOverlay.style.display = 'none'; }, 500);
        }, 750);
      }
    }, 65);
  }

  function isPortraitBlocked() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (!document.body || !document.body.classList.contains('fs-mode')) return false;
    return window.innerWidth <= 900 && window.innerHeight > window.innerWidth;
  }

  function startRound() {
    clearTimeout(game.turnTimer);
    clearTileSelection();
    hideActionBar();
    closeResultModal();

    // スマホ縦向き中は横向きにするまでサイコロ・配牌を待機する
    if (isPortraitBlocked()) {
      game.waitingForLandscape = true;
      return;
    }
    game.waitingForLandscape = false;

    // 自風の設定
    for (let i = 0; i < game.playerCount; i++) {
      const windOffset = (i - game.dealerIdx + game.playerCount) % game.playerCount;
      game.players[i].seatWind = KAZE_TILES[windOffset];
      game.players[i].hand = [];
      game.players[i].handClear = [];
      game.players[i].tsumoTile = null;
      game.players[i].tsumoClear = true;
      game.players[i].kawa = [];
      game.players[i].melds = [];
      game.players[i].isRiichi = false;
      game.players[i].isDoubleRiichi = false;
      game.players[i].ippatsu = false;
      game.players[i].ippatsuDeclarationPending = false;
      game.players[i].isMenzen = true;
      game.players[i].furiten = false;
      game.players[i].tempFuriten = false;
      game.players[i].riichiFuriten = false;
      game.players[i].discardCount = 0;
      game.players[i].kuikaeForbidden = null;
      game.players[i].lastDrawWasRinshan = false;
      game.players[i].lastDrawSeq = 0;
      game.players[i].drawSeqRendered = 0;
    }

    game.discardSeq = 0;
    game.kanCount = 0;
    game.roundOver = false;
    game.ryukyokuReveal = null; // M12: 新しい局では前局のテンパイ公開を消す
    game.justDiscarded = null;
    game.dealPending = true;
    showDiceRoll();

    // 牌山生成（3人麻雀は萬子の2〜8を除外）
    buildWall();
    if (window.MahjongKifu) window.MahjongKifu.startRound({ roundWind: game.roundWind, roundNum: game.roundNum, honba: game.honba, dealerIdx: game.dealerIdx, playerCount: game.playerCount, matchLength: game.matchLength, wall: [...game.wall], startScores: game.players.map(p => p.score) });

    // 王牌 14枚
    game.deadWall = game.wall.splice(game.wall.length - 14, 14);
    game.deadWallClear = game.wallClear.splice(game.wallClear.length - 14, 14);
    game.doraIndicators = [game.deadWall[4]];
    game.uraDoraIndicators = [game.deadWall[9]];

    // 配牌 (各13枚)
    for (let i = 0; i < game.playerCount; i++) {
      game.players[i].hand = game.wall.splice(0, 13);
      game.players[i].handClear = game.wallClear.splice(0, 13);
      sortPlayerHand(game.players[i]);
    }

    // 親の第1ツモ（サイコロ演出がある環境では着地後に配牌＆第1ツモ開始）
    game.currentTurn = game.dealerIdx;
    const firstTsumo = game.wall.shift();
    const firstTsumoClear = game.wallClear.shift();

    renderBoard();
    updatePlayerAssist();

    const hasDiceStage = !!(DOM.diceOverlay && DOM.diceFace1 && DOM.diceFace2);
    if (hasDiceStage) {
      game.turnTimer = setTimeout(() => {
        if (!game.roundOver && !isPortraitBlocked()) {
          executeTurn(game.dealerIdx, firstTsumo, firstTsumoClear);
        }
      }, 950);
    } else {
      executeTurn(game.dealerIdx, firstTsumo, firstTsumoClear);
    }
  }

  /**
   * 牌山生成 (4人: 136枚, 3人: 108枚)
   */
  function buildWall() {
    const wall = [];
    const isSanma = (game.playerCount === 3);

    const baseTiles = [
      '1m', '9m',
      '1p','2p','3p','4p','5p','6p','7p','8p','9p',
      '1s','2s','3s','4s','5s','6s','7s','8s','9s',
      '1z','2z','3z','4z','5z','6z','7z'
    ];

    // 4人麻雀は 2萬〜8萬 を追加
    if (!isSanma) {
      baseTiles.push('2m','3m','4m','5m','6m','7m','8m');
    }

    const wallClear = [];
    baseTiles.forEach(tile => {
      for (let i = 0; i < 4; i++) {
        if (game.rules.akadora && !isSanma && tile === '5m' && i === 0) wall.push('5mr');
        else if (game.rules.akadora && tile === '5p' && i === 0) wall.push('5pr');
        else if (game.rules.akadora && tile === '5s' && i === 0) wall.push('5sr');
        else wall.push(tile);
        // 透明牌モード用: 4枚のうち3枚(i < 3)が透明、1枚(i === 3)が不透明黒牌
        wallClear.push(i < 3);
      }
    });

    // シャッフル（牌と透明フラグを同期して入れ替える）
    for (let i = wall.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [wall[i], wall[j]] = [wall[j], wall[i]];
      [wallClear[i], wallClear[j]] = [wallClear[j], wallClear[i]];
    }

    game.wall = wall;
    game.wallClear = wallClear;
  }

  function sortPlayerHand(player) {
    if (!player || !Array.isArray(player.hand)) return;
    if (!Array.isArray(player.handClear) || player.handClear.length !== player.hand.length) {
      sortHand(player.hand);
      return;
    }
    const suitOrder = { 'm': 0, 'p': 1, 's': 2, 'z': 3 };
    const paired = player.hand.map((t, i) => ({ t, c: player.handClear[i] }));
    paired.sort((a, b) => {
      const sa = a.t[1], sb = b.t[1];
      if (suitOrder[sa] !== suitOrder[sb]) return suitOrder[sa] - suitOrder[sb];
      return parseInt(a.t[0], 10) - parseInt(b.t[0], 10);
    });
    player.hand = paired.map(x => x.t);
    player.handClear = paired.map(x => x.c);
  }

  function splicePlayerHandAt(player, idx) {
    if (!player || idx < 0 || idx >= player.hand.length) return { tile: null, isClear: true };
    const tile = player.hand.splice(idx, 1)[0];
    const isClear = (Array.isArray(player.handClear) && player.handClear.length > idx)
      ? player.handClear.splice(idx, 1)[0]
      : true;
    return { tile, isClear };
  }

  function sortHand(hand) {
    const suitOrder = { 'm': 0, 'p': 1, 's': 2, 'z': 3 };
    hand.sort((a, b) => {
      const suitA = a[1];
      const suitB = b[1];
      if (suitOrder[suitA] !== suitOrder[suitB]) {
        return suitOrder[suitA] - suitOrder[suitB];
      }
      return parseInt(a[0], 10) - parseInt(b[0], 10);
    });
  }

  /**
   * 手番の実行
   */
  function executeTurn(playerIdx, drawnTile, drawnClear) {
    clearTimeout(game.turnTimer);
    game.currentTurn = playerIdx;
    game.lastDrawnTile = drawnTile;
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'draw', p: playerIdx, tile: drawnTile });
    game.drawSeq = (game.drawSeq || 0) + 1;
    const player = game.players[playerIdx];
    player.lastDrawSeq = game.drawSeq;
    player.tsumoTile = drawnTile;
    player.tsumoClear = (drawnClear !== undefined) ? drawnClear : true;
    player.lastDrawWasRinshan = false;
    player.tempFuriten = false; // 同巡内見逃しフリテンは自分のツモで解除

    // 3D手が山から牌を取ってくる仕草
    if (window.Mahjong3D && typeof window.Mahjong3D.playTsumoGesture === 'function') {
      window.Mahjong3D.playTsumoGesture(playerIdx);
    }

    renderBoard();

    if (playerIdx === 0) {
      sfx('select'); // 自分のツモ: 軽いクリック音
      updatePlayerAssist();
      checkPlayerTsumoActions(drawnTile);
      saveGameCheckpoint('turn');
      return;
    }

    game.turnTimer = setTimeout(() => {
      cpuExecuteTurn(playerIdx, drawnTile);
    }, tempoDelay(450));
    saveGameCheckpoint('turn');
  }

  function checkPlayerTsumoActions(drawnTile) {
    const player = game.players[0];
    const fullHand = [...player.hand, drawnTile];
    let hasActions = false;

    // ツモ和了判定
    const shanten = window.calculateShanten ? window.calculateShanten(fullHand, player.melds.length) : 99;
    if (shanten === -1) {
      const scoreRes = calcScoreSafe({
        hand: player.hand,
        winTile: drawnTile,
        isTsumo: true,
        isDealer: (player.seatWind === '1z'),
        melds: player.melds,
        options: {
          isRiichi: player.isRiichi,
          isIppatsu: player.ippatsu,
          roundWind: game.roundWind,
          seatWind: player.seatWind,
          doraCount: countPlayerDora(player, fullHand, game.doraIndicators) + (player.kitaCount || 0),
          uraDoraCount: player.isRiichi ? countPlayerDora(player, fullHand, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(player, true)
        }
      });

      if (scoreRes && scoreRes.han >= 1) {
        if (game.autoWinMode) {
          handleAgari(0, -1, drawnTile, true, scoreRes);
          return;
        }
        DOM.btnActionTsumo.style.display = 'inline-block';
        hasActions = true;
      }
    }

    // リーチ判定
    if (!player.isRiichi && player.isMenzen && player.score >= 1000) {
      if (canRiichi(player.hand, drawnTile)) {
        DOM.btnActionRiichi.style.display = 'inline-block';
        hasActions = true;
      }
    }

    // カン判定 (暗槓・加槓)。リーチ後は待ちが変わらない暗槓のみ可
    const kanOptions = getKanOptions(player, fullHand)
      .filter(o => !player.isRiichi || isRiichiAnkanValid(player, o.tile, fullHand));
    const kanAvailable = kanOptions.length > 0;
    if (kanAvailable) {
      DOM.btnActionKan.style.display = 'inline-block';
      hasActions = true;
    }

    // 北抜き判定 (三人麻雀のみ): 北 (4z) を持っていれば抜いて嶺上から補充できる
    if (game.playerCount === 3 && DOM.btnActionKita && fullHand.some(t => normTileCode(t) === '4z')) {
      DOM.btnActionKita.style.display = 'inline-block';
      hasActions = true;
    }

    // 九種九牌判定: 自分の最初のツモで、まだ誰も鳴いておらず、
    // 么九牌が9種類以上あれば途中流局を選べる
    const noCallsYet = game.players.every(p => p.melds.length === 0);
    if (player.discardCount === 0 && player.kawa.length === 0 && noCallsYet) {
      const yaochuKinds = new Set(
        fullHand.map(t => normTileCode(t)).filter(c =>
          c === '1m' || c === '9m' || c === '1p' || c === '9p' || c === '1s' || c === '9s' ||
          (c[1] === 'z' && c[0] >= '1' && c[0] <= '7'))
      );
      if (yaochuKinds.size >= 9 && DOM.btnActionRyukyoku) {
        DOM.btnActionRyukyoku.style.display = 'inline-block';
        hasActions = true;
      }
    }

    if (hasActions) {
      if (DOM.actionBarContext) DOM.actionBarContext.style.display = 'none';
      DOM.btnActionPass.style.display = 'inline-block';
      DOM.gameActionBar.style.display = 'flex';
      game.pendingActions = { type: 'tsumo', playerIdx: 0, drawnTile };
    } else {
      hideActionBar();
    }

    if (player.isRiichi && !hasActions) {
      game.turnTimer = setTimeout(() => {
        handleDiscardTile(0, drawnTile, true);
      }, tempoDelay(200));
    }
  }

  function canRiichi(hand, drawnTile) {
    const fullHand = [...hand, drawnTile];
    for (let i = 0; i < fullHand.length; i++) {
      const testHand = fullHand.filter((_, idx) => idx !== i);
      const s = window.calculateShanten ? window.calculateShanten(testHand, 0) : 99;
      if (s === 0) return true;
    }
    return false;
  }

  function canAnkan(fullHand) {
    const counts = {};
    fullHand.forEach(t => {
      const raw = window.normalizeTile ? window.normalizeTile(t) : t;
      counts[raw] = (counts[raw] || 0) + 1;
    });
    return Object.values(counts).some(c => c === 4);
  }

  // 可能なカン (暗槓・加槓) の一覧
  function getKanOptions(player, fullHand) {
    const options = [];
    const counts = {};
    fullHand.forEach(t => {
      const raw = normTileCode(t);
      counts[raw] = (counts[raw] || 0) + 1;
    });
    Object.keys(counts).forEach(raw => {
      if (counts[raw] === 4) options.push({ kind: 'ankan', tile: raw });
    });
    player.melds.forEach(m => {
      if (m.type === 'pon') {
        const raw = normTileCode(m.tiles[0]);
        if (counts[raw] >= 1) options.push({ kind: 'kakan', tile: raw });
      }
    });
    return options;
  }

  // リーチ中の暗槓が待ち牌を変えないかを判定する (待ちが変わる暗槓は不可)
  function isRiichiAnkanValid(player, tileRaw, fullHand) {
    if (!player || !player.isRiichi) return true;
    if (!window.analyzeWaits || !window.calculateShanten) return false;
    const handAfter = fullHand.filter(t => normTileCode(t) !== tileRaw);
    const meldsAfter = player.melds.length + 1;
    if (window.calculateShanten(handAfter, meldsAfter) !== 0) return false;
    const wBefore = (window.analyzeWaits(player.hand, player.melds.length)?.waits || []).map(w => w.tile).sort().join(',');
    const wAfter = (window.analyzeWaits(handAfter, meldsAfter)?.waits || []).map(w => w.tile).sort().join(',');
    return wBefore.length > 0 && wBefore === wAfter;
  }

  // 暗槓・加槓時に hand と handClear を同期更新する共通ヘルパー
  function applyKanToHandWithClear(player, opt, fullHand) {
    const baseClear = Array.isArray(player.handClear) ? player.handClear : player.hand.map(() => true);
    const tsumoClear = (player.tsumoClear !== undefined) ? player.tsumoClear : true;
    const fullClear = fullHand.length > player.hand.length
      ? [...baseClear, tsumoClear]
      : [...baseClear];

    if (opt.kind === 'ankan') {
      const kanTiles = [];
      const nextHand = [];
      const nextClear = [];
      fullHand.forEach((t, i) => {
        if (normTileCode(t) === opt.tile) {
          kanTiles.push(t);
        } else {
          nextHand.push(t);
          nextClear.push(fullClear[i] !== undefined ? fullClear[i] : true);
        }
      });
      player.hand = nextHand;
      player.handClear = nextClear;
      return { kanTiles };
    }

    const idx = fullHand.findIndex(t => normTileCode(t) === opt.tile);
    const added = fullHand[idx];
    const nextHand = [...fullHand];
    const nextClear = [...fullClear];
    nextHand.splice(idx, 1);
    nextClear.splice(idx, 1);
    player.hand = nextHand;
    player.handClear = nextClear;
    return { added };
  }

  // 槓ドラ表示牌を追加する (表・裏とも次の表示牌へ)
  function addKanDora() {
    game.kanCount += 1;
    const ind = game.deadWall[4 + game.kanCount];
    if (ind) {
      game.doraIndicators.push(ind);
      game.kanDoraFlipPending = true; // 次回 renderBoard で新規表示牌にめくりアニメ
    }
    const ura = game.deadWall[9 + game.kanCount];
    if (ura) game.uraDoraIndicators.push(ura);
  }

  // 嶺上牌を王牌から引く (王牌14枚を維持するため牌山の最後尾から補充)
  function drawRinshanTile() {
    if (game.deadWall.length === 0) return null;
    const tile = game.deadWall.pop();
    game.lastRinshanClear = (game.deadWallClear && game.deadWallClear.length) ? game.deadWallClear.pop() : true;
    if (game.wall.length > 0) {
      game.deadWall.push(game.wall.pop());
      if (game.wallClear && game.wallClear.length) game.deadWallClear.push(game.wallClear.pop());
    }
    return tile;
  }

  // カン成立後の共通処理: 槓ドラ → 嶺上ツモ → ツモフェーズへ戻る
  function afterPlayerKan(player) {
    // 自分のカンで一発は消滅する (嶺上開花とは複合しない)
    player.ippatsu = false;
    player.ippatsuDeclarationPending = false;

    addKanDora();

    const rinshan = drawRinshanTile();
    game.currentTurn = player.idx;
    if (!rinshan) {
      renderBoard();
      return;
    }
    player.tsumoTile = rinshan;
    player.lastDrawWasRinshan = true;
    game.lastDrawnTile = rinshan;
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'draw', p: player.idx, tile: rinshan, rinshan: true });

    renderBoard();
    updatePlayerAssist();
    checkPlayerTsumoActions(rinshan);
    saveGameCheckpoint('turn');
  }

  // プレイヤーの北抜き (三人麻雀のみ): 北を1枚抜いてドラ扱いにし、嶺上から補充する。
  // カンと違い槓ドラは増えず、補充ツモは嶺上開花にならない。門前は維持される。
  function executePlayerKita() {
    const player = game.players[0];
    const fullHand = [...player.hand, player.tsumoTile].filter(t => t !== null && t !== undefined);
    const idx = fullHand.findIndex(t => normTileCode(t) === '4z');
    if (idx < 0) return;
    const remain = [...fullHand];
    remain.splice(idx, 1);
    player.hand = remain;
    player.kitaCount = (player.kitaCount || 0) + 1;
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'kita', p: 0 });
    showGameToast('北抜き！', 'blue');

    const rinshan = drawRinshanTile();
    game.currentTurn = player.idx;
    if (!rinshan) {
      renderBoard();
      return;
    }
    player.tsumoTile = rinshan;
    player.lastDrawWasRinshan = false;
    game.lastDrawnTile = rinshan;
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'draw', p: 0, tile: rinshan, rinshan: true });

    renderBoard();
    updatePlayerAssist();
    checkPlayerTsumoActions(rinshan);
    saveGameCheckpoint('turn');
  }

  // プレイヤーの暗槓・加槓 (ツモフェーズ)
  function executePlayerKan() {
    const player = game.players[0];
    const fullHand = [...player.hand, player.tsumoTile].filter(t => t !== null && t !== undefined);
    const options = getKanOptions(player, fullHand)
      .filter(o => !player.isRiichi || isRiichiAnkanValid(player, o.tile, fullHand));
    if (options.length === 0) return;
    const opt = options.find(o => o.kind === 'ankan') || options[0];

    if (opt.kind === 'ankan') {
      const { kanTiles } = applyKanToHandWithClear(player, opt, fullHand);
      player.melds.push({ type: 'ankan', tiles: kanTiles });
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'ankan', p: 0, tile: opt.tile });
      showGameToast('暗槓（アンカン）！', 'blue');
      showCallout('カン！', 'call', 'あなた');
      sfx('call');
    } else {
      // 加槓: ポンの刻子に手牌 (またはツモ牌) の1枚を加える
      const meld = player.melds.find(m => m.type === 'pon' && normTileCode(m.tiles[0]) === opt.tile);
      const { added } = applyKanToHandWithClear(player, opt, fullHand);
      meld.type = 'kan';
      meld.tiles = [...meld.tiles, added];
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'kakan', p: 0, tile: opt.tile });
      showGameToast('加槓（カカン）！', 'blue');
      showCallout('カン！', 'call', 'あなた');
      sfx('call');

      // 槍槓チェック: CPUがこの追加牌でロンできる場合はロン解決が優先する
      const chankanWinners = [];
      game.players.forEach((p, i) => {
        if (i === 0) return;
        const sr = cpuRonScore(p, added, { isChankan: true });
        if (sr) chankanWinners.push({ idx: i, scoreRes: sr });
      });
      if (chankanWinners.length > 0) {
        player.tsumoTile = null;
        fireRonWinners(chankanWinners, 0, added, { fromKan: true });
        return;
      }
    }
    player.tsumoTile = null;

    afterPlayerKan(player);
  }

  // プレイヤーの明槓 (他家の打牌を鳴く)
  function executePlayerMinkan(tile) {
    const player = game.players[0];
    const raw = normTileCode(tile);
    const removed = [];

    for (let i = player.hand.length - 1; i >= 0 && removed.length < 3; i--) {
      if (normTileCode(player.hand[i]) === raw) {
        removed.push(splicePlayerHandAt(player, i).tile);
      }
    }
    if (removed.length < 3) return; // 安全策 (通常は到達しない)

    player.melds.push({ type: 'kan', tiles: [...removed, tile], from: game.lastDiscarder }); // M5: パオ判定用に捨て牌の主を記録
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'minkan', p: 0, tile, from: game.lastDiscarder });
    player.isMenzen = false;

    // 鳴きが入ると全員の一発は消滅する
    game.players.forEach(p => { p.ippatsu = false; p.ippatsuDeclarationPending = false; });

    showGameToast('カン（明槓）！', 'blue');
    showCallout('カン！', 'call', 'あなた');
    sfx('call');
    game.currentTurn = 0;

    afterPlayerKan(player);
  }

  // ============ 対局テンポ (CPU思考時間の倍率) ============
  function tempoDelay(base) {
    const scale = game.tempo === 'fast' ? 0.3 : game.tempo === 'slow' ? 1.8 : 1;
    return Math.round(base * scale);
  }

  // ============ CPUのリーチ判断 (打点・待ち・状況で判断) ============
  // テンパイしたら一律ランダムではなく、待ちの実残り枚数・ドラ・打点・
  // 残りツモ・順位・他家のリーチ有無を点数化して判断する。
  function cpuRiichiDecision(playerIdx, drawnTile) {
    const cpu = game.players[playerIdx];
    const fullHand = [...cpu.hand, drawnTile];

    // 実際に切る牌でテンパイするか (その切り方でテンパイしないならリーチしない)
    // 評価用の呼び出しなので判断ミスは入れない (allowMistake=false)。
    const discard = chooseCpuBestDiscard(fullHand, cpu.melds.length, cpu.kuikaeForbidden, playerIdx, false);
    const idx = fullHand.indexOf(discard);
    if (idx < 0) return false;
    const hand13 = fullHand.filter((_, i) => i !== idx);
    const shanten = window.calculateShanten ? window.calculateShanten(hand13, cpu.melds.length) : 99;
    if (shanten !== 0) return false;
    const waitsInfo = window.analyzeWaits ? window.analyzeWaits(hand13, cpu.melds.length) : null;
    if (!waitsInfo || !waitsInfo.isTenpai) return false;

    // 場に見えている牌 (自分の手牌・全員の河と副露・ドラ表示牌) を数え、待ちの実残り枚数を出す
    const visible = {};
    const addVisible = (t) => { const c = normTileCode(t); visible[c] = (visible[c] || 0) + 1; };
    hand13.forEach(addVisible);
    game.players.forEach(p => {
      p.kawa.forEach(k => addVisible(k.tile));
      p.melds.forEach(m => m.tiles.forEach(addVisible));
    });
    (game.doraIndicators || []).forEach(addVisible);
    let outs = 0;
    waitsInfo.waits.forEach(w => { outs += Math.max(0, 4 - (visible[normTileCode(w.tile)] || 0)); });

    // リーチなしで和了った場合の最大ハン数 (待ち牌ごとにロンで試算)
    let maxHanNoRiichi = 0;
    let anyWin = false;
    for (const w of waitsInfo.waits) {
      const res = calcScoreSafe({
        hand: hand13,
        winTile: w.tile,
        isTsumo: false,
        isDealer: (cpu.seatWind === '1z'),
        melds: cpu.melds,
        options: {
          isRiichi: false,
          roundWind: game.roundWind,
          seatWind: cpu.seatWind,
          doraCount: countDora([...hand13, w.tile], game.doraIndicators),
          uraDoraCount: 0,
          honba: game.honba
        }
      });
      if (res) { anyWin = true; if (res.han > maxHanNoRiichi) maxHanNoRiichi = res.han; }
    }
    // リーチなしで満貫以上あるならダマテン (リーチ棒と反撃リスクに見合わない)
    if (maxHanNoRiichi >= 5) return false;

    let score = 0;
    if (outs >= 6) score += 2; else if (outs >= 4) score += 1; else if (outs <= 2) score -= 2;
    const dora = countDora(hand13, game.doraIndicators);
    if (dora >= 2) score += 2; else if (dora === 1) score += 1;
    if (!anyWin) score += 1; // 役がなくリーチが必須の手は積極的に
    const remain = game.wall ? game.wall.length : 70;
    if (remain <= 8) score -= 2; else if (remain <= 16) score -= 1;
    const scores = game.players.map(p => p.score);
    const rank = 1 + scores.filter(s => s > cpu.score).length;
    if (rank === 4) score += 1; // ラス目は押す
    if (game.roundWind === '2z' && rank === 1 && remain <= 24) score -= 1; // 南場のトップ目は無理をしない
    const oppRiichi = game.players.some((p, i) => i !== playerIdx && p.isRiichi);
    if (oppRiichi) score -= 1; // 先行リーチがあると反撃されやすい

    // v35/M1: 個性でリーチ率を分離 (攻撃: +1・境界60% / バランス: ±0・35% / 守備: -1・境界10%)
    const persona = cpuPersona(playerIdx);
    score += persona.riichiBonus;
    if (score >= 2) return true;
    if (score === 1) return Math.random() < persona.riichiBoundaryChance; // 境界は少しだけ揺らして画一化を避ける
    return false;
  }

  function cpuExecuteTurn(playerIdx, drawnTile) {
    const cpu = game.players[playerIdx];

    // 北抜き (三人麻雀のみ): 北を抜くとドラが増え、嶺上から1枚補充できる。
    // 向聴が悪化しない場合だけ抜く (北が雀頭など要の牌のときは残す)。
    // 抜いたら補充牌でこのターンをやり直す (補充でツモ・再北抜きもあり得る)。
    if (game.playerCount === 3 && drawnTile && window.calculateShanten) {
      const fullNow = [...cpu.hand, drawnTile];
      const zi = fullNow.findIndex(t => normTileCode(t) === '4z');
      if (zi >= 0) {
        const sBefore = window.calculateShanten(fullNow, cpu.melds.length);
        const rest = fullNow.filter((_, i) => i !== zi);
        const sAfter = window.calculateShanten(rest, cpu.melds.length);
        if (sAfter <= sBefore) {
          const baseClear = Array.isArray(cpu.handClear) ? cpu.handClear : cpu.hand.map(() => true);
          const fullClear = [...baseClear, (cpu.tsumoClear !== undefined ? cpu.tsumoClear : true)];
          cpu.hand = rest;
          cpu.handClear = fullClear.filter((_, i) => i !== zi);
          cpu.kitaCount = (cpu.kitaCount || 0) + 1;
          if (window.MahjongKifu) window.MahjongKifu.event({ t: 'kita', p: playerIdx });
          const rinshan = drawRinshanTile();
          if (!rinshan) { renderBoard(); return; }
          cpu.tsumoTile = rinshan;
          cpu.lastDrawWasRinshan = false;
          game.lastDrawnTile = rinshan;
          if (window.MahjongKifu) window.MahjongKifu.event({ t: 'draw', p: playerIdx, tile: rinshan, rinshan: true });
          renderBoard();
          cpuExecuteTurn(playerIdx, rinshan);
          return;
        }
      }
    }

    const fullHand = [...cpu.hand, drawnTile];

    const shanten = window.calculateShanten ? window.calculateShanten(fullHand, cpu.melds.length) : 99;
    if (shanten === -1) {
      const scoreRes = calcScoreSafe({
        hand: cpu.hand,
        winTile: drawnTile,
        isTsumo: true,
        isDealer: (cpu.seatWind === '1z'),
        melds: cpu.melds,
        options: {
          isRiichi: cpu.isRiichi,
          isIppatsu: cpu.ippatsu,
          roundWind: game.roundWind,
          seatWind: cpu.seatWind,
          doraCount: countPlayerDora(cpu, fullHand, game.doraIndicators) + (cpu.kitaCount || 0),
          uraDoraCount: cpu.isRiichi ? countPlayerDora(cpu, fullHand, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(cpu, true)
        }
      });

      if (scoreRes && scoreRes.han >= 1) {
        handleAgari(playerIdx, -1, drawnTile, true, scoreRes);
        return;
      }
    }

    // カン (暗槓・加槓): 向聴を崩さない場合のみ行う
    if (tryCpuKanInTurn(playerIdx, fullHand, shanten)) {
      return;
    }

    if (!cpu.isRiichi && cpu.isMenzen && cpu.score >= 1000) {
      if (canRiichi(cpu.hand, drawnTile) && cpuRiichiDecision(playerIdx, drawnTile)) {
        declareRiichi(playerIdx);
      }
    }

    let discardTile = drawnTile;
    let isTsumogiri = true;

    if (cpu.isRiichi) {
      discardTile = drawnTile;
      isTsumogiri = true;
    } else {
      discardTile = chooseCpuBestDiscard(fullHand, cpu.melds.length, cpu.kuikaeForbidden, playerIdx, true);
      isTsumogiri = (discardTile === drawnTile);
    }

    handleDiscardTile(playerIdx, discardTile, isTsumogiri);
  }

  // ============ CPUの押し引き (リーチへの守備) ============
  // 指定した相手に対する牌の危険度 (0=絶対安全 〜 1=最も危険)。
  // 現物=0、スジで両面を消す、字牌は場の見え枚数で判定する簡易モデル。
  function countVisibleInGame(tileCode, myHand) {
    let visible = 0;
    game.players.forEach(p => {
      p.kawa.forEach(k => { if (normTileCode(k.tile) === tileCode) visible++; });
      p.melds.forEach(m => m.tiles.forEach(t => { if (normTileCode(t) === tileCode) visible++; }));
    });
    (game.doraIndicators || []).forEach(d => { if (normTileCode(d) === tileCode) visible++; });
    (myHand || []).forEach(t => { if (normTileCode(t) === tileCode) visible++; });
    return visible;
  }

  function tileDangerVs(tile, opp, myHand) {
    const code = normTileCode(tile);
    const river = opp.kawa.map(k => normTileCode(k.tile));
    if (river.includes(code)) return 0; // 現物
    const suit = code[1];
    const num = parseInt(code[0], 10);
    if (suit === 'z') {
      const visible = countVisibleInGame(code, myHand);
      if (visible >= 3) return 0.05; // 残りは単騎のみ
      if (visible === 2) return 0.35;
      return 0.8;
    }
    let danger = (num === 1 || num === 9) ? 0.45
      : (num === 2 || num === 8) ? 0.6
      : (num === 3 || num === 7) ? 0.85 : 1.0;

    // スジ判定 (両スジなら大幅に安全、片スジは中程度)
    const sujiMates = [num - 3, num + 3].filter(n => n >= 1 && n <= 9);
    const sujiHits = sujiMates.filter(n => river.includes(`${n}${suit}`)).length;
    if (sujiHits === sujiMates.length && sujiMates.length > 0) danger *= 0.25;
    else if (sujiHits > 0) danger *= 0.55;

    // 壁（ノーチャンス）判定: 隣接内側の牌が4枚見えなら外側リャンメンは否定される
    if (num <= 3 && countVisibleInGame(`${num + 1}${suit}`, myHand) >= 4) danger *= 0.35;
    if (num >= 7 && countVisibleInGame(`${num - 1}${suit}`, myHand) >= 4) danger *= 0.35;

    return danger;
  }

  function evaluateCpuRemainValue(remain, cutTile, meldCount, shantenNow, playerIdx) {
    let score = 0;
    // 1. 聴牌なら実際の待ち牌の残り枚数を最重視
    if (shantenNow === 0 && window.analyzeWaits) {
      const res = window.analyzeWaits(remain, meldCount);
      const waits = (res && Array.isArray(res.waits)) ? res.waits : [];
      const remTotal = waits.reduce((sum, w) => sum + countVisibleTile(normTileCode(w.tile)), 0);
      score += remTotal * 16;
    } else {
      // 1向聴以上: 隣牌接続（リャンメン等の受け入れ）と対子・面子種を評価
      const counts = {};
      remain.forEach(t => {
        const c = normTileCode(t);
        counts[c] = (counts[c] || 0) + 1;
      });
      for (const [c, cnt] of Object.entries(counts)) {
        if (cnt >= 2) score += 6;
        if (c[1] !== 'z') {
          const n = parseInt(c[0], 10);
          if (counts[`${n + 1}${c[1]}`]) score += 8; // 隣接（リャンメン/ペンチャン種）
          if (counts[`${n + 2}${c[1]}`]) score += 3; // カンチャン種
        }
      }
    }
    // 2. ドラ・赤ドラ温存
    const doraSet = new Set((game.doraIndicators || []).map(ind => getNextDoraTile(ind)));
    const cutNorm = normTileCode(cutTile);
    if (doraSet.has(cutNorm)) score -= 24;
    if (cutTile.endsWith('r')) score -= 18;
    // 3. 役牌の孤立より数牌中張牌を残す／役牌対子を崩さない
    const cpu = (typeof playerIdx === 'number') ? game.players[playerIdx] : null;
    const yakuhaiSet = new Set(['5z', '6z', '7z', game.roundWind, cpu ? cpu.seatWind : '1z']);
    if (yakuhaiSet.has(cutNorm)) {
      const remSame = remain.filter(t => normTileCode(t) === cutNorm).length;
      if (remSame >= 1) score -= 16; // 対子・暗刻崩しを強く抑止
    }
    // 4. 副露警戒（2副露以上またはドラ鳴き相手への危険牌を抑える）
    if (cpu) {
      const heavyMeldOpps = game.players.filter((p, i) =>
        i !== playerIdx && !p.isRiichi && (p.melds.length >= 2 || p.melds.some(m => countDora(m.tiles, game.doraIndicators) > 0))
      );
      if (heavyMeldOpps.length > 0) {
        const meldDanger = Math.max(...heavyMeldOpps.map(o => tileDangerVs(cutTile, o, remain)));
        score -= meldDanger * 14;
      }
    }
    // 5. 安全度微調整
    score += getDiscardSafetyScore(cutTile) * 0.8;
    return score;
  }

  // allowMistake: true のときだけ難易度の判断ミスを入れる (実際の打牌)。
  // リーチ可否の評価 (cpuRiichiDecision) では false を渡し、ミスで見逃さない。
  function chooseCpuBestDiscard(hand14, meldCount, forbiddenTiles, playerIdx, allowMistake) {
    let minShanten = 99;
    const candidates = [];
    const shantenByTile = new Map();
    const remainByTile = new Map();
    const uniqueTiles = [...new Set(hand14)];
    // 喰い替え禁止の牌は候補から外す (全て禁止の場合のみ例外的に許可)
    const forbidden = (game.rules.kuikae && Array.isArray(forbiddenTiles)) ? forbiddenTiles : [];
    const allowedTiles = uniqueTiles.filter(t => !forbidden.includes(normTileCode(t)));
    const targetTiles = allowedTiles.length > 0 ? allowedTiles : uniqueTiles;

    targetTiles.forEach(t => {
      const remain = [...hand14];
      remain.splice(remain.indexOf(t), 1);
      const s = window.calculateShanten ? window.calculateShanten(remain, meldCount) : 99;
      shantenByTile.set(t, s);
      remainByTile.set(t, remain);
      if (s < minShanten) {
        minShanten = s;
        candidates.length = 0;
        candidates.push(t);
      } else if (s === minShanten) {
        candidates.push(t);
      }
    });

    const riichiOpps = (typeof playerIdx === 'number' && game.players[playerIdx])
      ? game.players.filter((p, i) => i !== playerIdx && p.isRiichi)
      : [];
    let best;
    if (riichiOpps.length > 0 && minShanten >= 1) {
      const persona = cpuPersona(playerIdx);
      const dp = difficultyParams();
      const foldShanten = Math.max(1, persona.foldShanten + (dp.foldShantenDelta || 0));
      const foldDanger = Math.min(0.99, Math.max(0.05, persona.foldDanger + (dp.foldDangerDelta || 0)));
      const dangerOf = t => Math.max(...riichiOpps.map(o => tileDangerVs(t, o, hand14)));
      if (minShanten >= foldShanten) {
        const ranked = [...targetTiles].sort((a, b) => {
          const dd = dangerOf(a) - dangerOf(b);
          if (Math.abs(dd) > 0.001) return dd;
          return (shantenByTile.get(a) ?? 99) - (shantenByTile.get(b) ?? 99);
        });
        best = ranked[0];
      } else {
        const safeCandidates = [...candidates].sort((a, b) => dangerOf(a) - dangerOf(b));
        if (dangerOf(safeCandidates[0]) >= foldDanger) {
          const genbutsu = targetTiles.find(t => dangerOf(t) === 0);
          best = genbutsu || safeCandidates[0];
        } else {
          best = safeCandidates[0];
        }
      }
    } else {
      candidates.sort((a, b) => {
        const va = evaluateCpuRemainValue(remainByTile.get(a), a, meldCount, minShanten, playerIdx);
        const vb = evaluateCpuRemainValue(remainByTile.get(b), b, meldCount, minShanten, playerIdx);
        return vb - va;
      });
      best = candidates[0] || hand14[hand14.length - 1];
    }

    return applyDifficultyMistake(best, targetTiles, allowMistake);
  }

  function getDiscardSafetyScore(tile) {
    const raw = window.normalizeTile ? window.normalizeTile(tile) : tile;
    const suit = raw[1];
    const num = parseInt(raw[0], 10);
    if (suit === 'z') return 100;
    if (num === 1 || num === 9) return 50;
    if (num === 2 || num === 8) return 30;
    return 10;
  }

  function declareRiichi(playerIdx) {
    const player = game.players[playerIdx];
    player.isRiichi = true;
    player.ippatsu = true;
    player.ippatsuDeclarationPending = true; // 宣言打牌で消費する (P1-6)
    if (player.discardCount === 0) {
      player.isDoubleRiichi = true; // 自分の最初の打牌でのリーチ宣言
    }
    player.score -= 1000;
    game.riichiSticks += 1;
    if (playerIdx === 0) bumpStats(s => { s.riichi += 1; });

    sfx('riichi');
    playRiichiStickFly(playerIdx);
    showGameToast(`${player.name} が立直（リーチ）！`, 'gold');
    showCommercialCutin({
      playerIdx,
      title: player.isDoubleRiichi ? 'DOUBLE RIICHI' : 'RIICHI!',
      subtitle: `${player.name} ${player.isDoubleRiichi ? 'ダブルリーチ' : '立直'}`,
      kind: 'riichi',
      duration: 900
    });
    if (playerIdx !== 0) showSpeech(playerIdx, 'riichi');
    if (playerIdx !== 0) pulseDanger();
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'riichi', p: playerIdx });
    renderBoard();
  }

  function handleDiscardTile(playerIdx, tile, isTsumogiri) {
    const player = game.players[playerIdx];

    // 喰い替え禁止: 鳴き直後の1打牌だけ、指定牌は切れない (プレイヤーのみブロック)
    if (playerIdx === 0 && game.rules.kuikae && player.kuikaeForbidden &&
        player.kuikaeForbidden.includes(normTileCode(tile))) {
      showGameToast('喰い替え禁止の牌です（鳴いた形と同じになる牌は切れません）', 'orange');
      return;
    }

    clearTimeout(game.turnTimer);
    clearTileSelection();
    hideActionBar();
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'discard', p: playerIdx, tile, tsumogiri: !!isTsumogiri });

    let discardClear = true;
    if (isTsumogiri && player.tsumoTile === tile) {
      discardClear = (player.tsumoClear !== undefined) ? player.tsumoClear : true;
      player.tsumoTile = null;
      player.tsumoClear = true;
    } else {
      const idx = player.hand.indexOf(tile);
      if (idx !== -1) {
        discardClear = splicePlayerHandAt(player, idx).isClear;
        if (player.tsumoTile) {
          player.hand.push(player.tsumoTile);
          if (Array.isArray(player.handClear)) {
            player.handClear.push(player.tsumoClear !== undefined ? player.tsumoClear : true);
          }
          player.tsumoTile = null;
          player.tsumoClear = true;
        }
      }
    }
    sortPlayerHand(player);

    const isRiichiDeclTile = !!(player.ippatsuDeclarationPending || (player.isRiichi && !player.kawa.some(k => k.isRiichi && !k.isCalled)));
    player.kawa.push({
      tile,
      isRiichi: isRiichiDeclTile,
      isTsumogiri,
      isClear: discardClear
    });

    player.discardCount += 1;
    game.discardSeq += 1;
    if (playerIdx === 0) bumpStats(s => { s.playerDiscards += 1; });

    // 喰い替え制限はこの1打牌で解除される
    player.kuikaeForbidden = null;

    // 一発の寿命 (P1-6): 宣言打牌では消えず、宣言者の「次の打牌」で消える。
    // 他家の打牌やターンの進行では消えない (鳴きが入った場合は鳴き側で消す)。
    if (player.ippatsu) {
      if (player.ippatsuDeclarationPending) {
        player.ippatsuDeclarationPending = false;
      } else {
        player.ippatsu = false;
      }
    }

    game.lastDiscardedTile = tile;
    game.lastDiscarder = playerIdx;

    // 演出: 河の最新牌に登場アニメを付けるための印 + 打牌音 + CPU打牌ポップ + 3D手打牌仕草
    const isRiichiDecl = isRiichiDeclTile;
    if (window.Mahjong3D && typeof window.Mahjong3D.playDiscardGesture === 'function') {
      window.Mahjong3D.playDiscardGesture(playerIdx, isRiichiDecl, tile);
    }
    game.justDiscarded = { playerIdx, seq: game.discardSeq, rendered: false, tile, isTsumogiri: !!isTsumogiri };
    sfx('discard');
    if (playerIdx > 0) showSeatDiscardPop(playerIdx, tile, isTsumogiri);

    renderBoard();
    // 切ったプレイヤーの河エリアを一瞬ハイライト
    const kawaEls = [DOM.kawaJibun, DOM.kawaShimocha, DOM.kawaToimen, DOM.kawaKamicha];
    const activeKawa = kawaEls[playerIdx];
    if (activeKawa) {
      activeKawa.classList.remove('kawa-just-active');
      void activeKawa.offsetWidth;
      activeKawa.classList.add('kawa-just-active');
      setTimeout(() => { if (activeKawa) activeKawa.classList.remove('kawa-just-active'); }, 650);
    }
    if (playerIdx === 0) updatePlayerAssist();

    checkOtherPlayersResponses(playerIdx, tile);
  }

  function checkOtherPlayersResponses(discarderIdx, tile) {
    // CPUのロンは全員分を先に集める (ダブロン/トリロン対応。
    // 以前はプレイヤーがパスするとCPUのロン自体が見送られていた)
    game.pendingCpuRons = [];
    for (let i = 1; i < game.playerCount; i++) {
      if (i === discarderIdx) continue;
      const cpu = game.players[i];
      const scoreRes = cpuRonScore(cpu, tile);
      if (scoreRes) game.pendingCpuRons.push({ idx: i, scoreRes });
    }

    // プレイヤーの反応チェック (CPUのロンがある場合は、ロンが鳴きに優先するため鳴きは提示しない)
    if (discarderIdx !== 0) {
      const player = game.players[0];
      if (checkPlayerResponsesToDiscard(player, discarderIdx, tile, game.pendingCpuRons.length > 0)) {
        return;
      }
    }

    resolveCpuResponses(discarderIdx, tile);
  }

  // プレイヤーの応答が無い/パスされた後に、CPUのロン→鳴きの順で解決する
  // 鳴き・ロンで消費された捨て牌に河で印を付ける (描画で分かるようにする)。
  // 応答は常に対象の打牌直後に解決されるため、対象は河の最新エントリ。
  function markKawaCalled(discarderIdx, tile) {
    const p = game.players[discarderIdx];
    if (!p || p.kawa.length === 0) return;
    const last = p.kawa[p.kawa.length - 1];
    if (normTileCode(last.tile) === normTileCode(tile)) last.called = true;
  }

  function resolveCpuResponses(discarderIdx, tile) {
    // 四風連打: 全員の最初の打牌が同じ風牌で鳴きがなければ途中流局 (ロンは上の段で優先済み)
    if (game.playerCount === 4 &&
        game.players.every(p => p.kawa.length === 1 && p.melds.length === 0)) {
      const winds = game.players.map(p => normTileCode(p.kawa[0].tile));
      if (winds.every(w => w === winds[0]) && ['1z', '2z', '3z', '4z'].includes(winds[0])) {
        handleInterruptedRyukyoku('四風連打');
        return;
      }
    }

    if (game.pendingCpuRons && game.pendingCpuRons.length > 0) {
      const winners = game.pendingCpuRons.map(r => ({ idx: r.idx, scoreRes: r.scoreRes }));
      game.pendingCpuRons = [];
      fireRonWinners(winners, discarderIdx, tile);
      return;
    }

    // ポン/カン (全員) がチー (下家のみ) に優先する
    const n = game.playerCount;
    for (let step = 1; step < n; step++) {
      const idx = (discarderIdx + step) % n;
      if (idx === 0) continue;
      const cpu = game.players[idx];
      if (cpu.isRiichi) continue;
      if (cpuWantsMinkan(cpu, tile)) { markKawaCalled(discarderIdx, tile); executeCpuCall(idx, 'kan', tile); return; }
      if (cpuWantsPon(cpu, tile)) { markKawaCalled(discarderIdx, tile); executeCpuCall(idx, 'pon', tile); return; }
    }
    if (n === 4) {
      const shimochaIdx = (discarderIdx + 1) % n;
      if (shimochaIdx !== 0) {
        const cpu = game.players[shimochaIdx];
        if (!cpu.isRiichi) {
          const chiChoice = cpuDecideChi(cpu, tile);
          if (chiChoice) { markKawaCalled(discarderIdx, tile); executeCpuCall(shimochaIdx, 'chi', tile, chiChoice); return; }
        }
      }
    }

    proceedToNextTurn();
  }

  // ロン和了の解決 (1人なら通常処理、複数ならダブロン/トリロン)
  // opts.fromKan: 槍槓ロン (対象は捨て牌ではないので河への印は付けない)
  function fireRonWinners(winners, loserIdx, tile, opts) {
    if (!(opts && opts.fromKan)) markKawaCalled(loserIdx, tile);
    if (winners.length === 1) {
      handleAgari(winners[0].idx, loserIdx, tile, false, winners[0].scoreRes);
      return;
    }
    if (game.roundOver) return; // 局終了処理は1回だけ
    game.roundOver = true;
    // ダブロン/トリロン: 各和了者が放銃者から満額を受け取る。
    // 供託リーチ棒は放銃者から時計回りに最も近い和了者 (頭) が全て得る。
    const n = game.playerCount;
    winners.sort((a, b) => ((a.idx - loserIdx + n) % n) - ((b.idx - loserIdx + n) % n));
    // ダブロン/トリロンも1局として成績を記録する (単独ロンは handleAgari 側)
    clearGameSave();
    bumpStats(s => {
      s.rounds += 1;
      if (winners.some(w => w.idx === 0)) { s.wins += 1; s.winsRon += 1; }
      if (loserIdx === 0) s.dealIns += 1;
    });
    // M7: ダブロン/トリプルロンでも対局中の実績イベントを記録する
    winners.forEach(w => recordAgariAchievements(w.idx, loserIdx, false, w.scoreRes));
    updateAchievements(matchAch);
    const loser = game.players[loserIdx];
    const sticksBonus = game.riichiSticks * 1000;
    winners.forEach((w, i) => {
      const pts = (w.scoreRes && w.scoreRes.points && typeof w.scoreRes.points === 'object')
        ? w.scoreRes.points : { ron: 0 };
      // M5: パオ（責任払い）が成立している和了者は責任者から満額を受け取る
      const paoPayments = computePaoPayments({ winnerIdx: w.idx, loserIdx, isTsumo: false, scoreRes: w.scoreRes, playerCount: n });
      if (paoPayments) {
        paoPayments.forEach(({ idx, delta }) => { game.players[idx].score += delta; });
        game.players[w.idx].score += (i === 0 ? sticksBonus : 0);
      } else {
        loser.score -= pts.ron;
        game.players[w.idx].score += pts.ron + (i === 0 ? sticksBonus : 0);
      }
    });
    game.riichiSticks = 0;
    if (window.MahjongKifu) window.MahjongKifu.endRound({ type: 'ron', winners: winners.map(w => w.idx), loser: loserIdx, tile, scoresAfter: game.players.map(p => p.score) });
    game.lastRoundRenchan = winners.some(w => game.players[w.idx].seatWind === '1z');
    playDramaOverlay(tile, winners.length > 1 ? 'ダブルロン！' : 'ロン！');
    showMultiAgariModal(winners, loserIdx, tile);
  }

  function showMultiAgariModal(winners, loserIdx, tile) {
    if (!DOM.gameResultModal) return;
    hideAchievementsLines(); // M7: ダブロンモーダルに称号行は出さない
    const label = winners.length >= 3 ? 'トリプルロン' : 'ダブロン';
    DOM.resultModalTitle.textContent = `🀄️ ${label}！`;
    DOM.resultWinnerAvatar.textContent = '🎉';
    if (DOM.resultWinnerAvatar.removeAttribute) DOM.resultWinnerAvatar.removeAttribute('data-avatar-for'); // M11: 記号表示なので画像描画の対象外にする
    DOM.resultWinnerName.textContent = winners.map(w => game.players[w.idx].name).join(' ＆ ');
    DOM.resultAgariType.textContent = `放銃: ${PLAYER_NAMES[loserIdx]}`;

    if (DOM.resultHandLabel) DOM.resultHandLabel.textContent = '和了手牌'; // M12
    DOM.resultHandTiles.innerHTML = '';
    winners.forEach(w => {
      const winner = game.players[w.idx];
      const fullHand = [...winner.hand];
      sortHand(fullHand);
      fullHand.forEach(t => DOM.resultHandTiles.appendChild(createTileDom(t, false)));
      const winEl = createTileDom(tile, false);
      winEl.classList.add('agari-tile');
      DOM.resultHandTiles.appendChild(winEl);
    });

    // v33: ドラ・裏ドラは1枚ずつめくって見せる (裏ドラは先頭の和了者の分を表示)
    const firstWinner = winners[0] ? game.players[winners[0].idx] : null;
    DOM.resultDoraTiles.innerHTML = '';
    game.doraIndicators.forEach((t, i) => {
      const el = createTileDom(t, true);
      el.classList.add('dora-flip');
      el.style.animationDelay = `${0.15 + i * 0.3}s`;
      DOM.resultDoraTiles.appendChild(el);
    });
    if (DOM.resultUraSection && DOM.resultUraTiles) {
      if (firstWinner && firstWinner.isRiichi && game.uraDoraIndicators && game.uraDoraIndicators.length) {
        DOM.resultUraSection.style.display = '';
        DOM.resultUraTiles.innerHTML = '';
        const base = 0.15 + game.doraIndicators.length * 0.3;
        game.uraDoraIndicators.forEach((t, i) => {
          const el = createTileDom(t, true);
          el.classList.add('dora-flip');
          el.style.animationDelay = `${base + i * 0.3}s`;
          DOM.resultUraTiles.appendChild(el);
        });
      } else {
        DOM.resultUraSection.style.display = 'none';
      }
    }

    DOM.resultYakuList.innerHTML = '';
    winners.forEach(w => {
      const names = (w.scoreRes.yakuList || []).map(y => y.name).join('・') || '役あり';
      const li = document.createElement('li');
      li.className = 'yaku-badge-item';
      li.innerHTML = `<span class="yaku-name">${game.players[w.idx].name}: ${names}</span><span class="yaku-han">${w.scoreRes.han || 0}翻</span>`;
      DOM.resultYakuList.appendChild(li);
    });

    const total = winners.reduce((s, w) => s + (w.scoreRes.totalPoints || 0), 0);
    animateScoreCount(DOM.resultScorePoints, total);
    DOM.resultScoreRank.textContent = label;
    DOM.resultScoreDetails.textContent = `合計 ${total}点 (供託は先頭の和了者へ)`;

    // M5: パオ（責任払い）の注記
    const paoNotes = winners
      .filter(w => w.scoreRes.pao && typeof w.scoreRes.pao.payer === 'number'
        && game.players[w.scoreRes.pao.payer] && w.scoreRes.pao.payer !== w.idx)
      .map(w => `${game.players[w.idx].name}：パオ（${w.scoreRes.pao.yaku}）${game.players[w.scoreRes.pao.payer].name}の責任払い`);
    if (paoNotes.length > 0) DOM.resultScoreDetails.textContent += `（${paoNotes.join('・')}）`;

    // M4: ダブロン/トリプルロンは和了者ごとに符の内訳を出す (役満の和了者は内訳なし)
    if (DOM.resultFuSection && DOM.resultFuList) {
      DOM.resultFuList.innerHTML = winners.map((w) =>
        buildFuBreakdownHtml(w.scoreRes, { title: game.players[w.idx].name })).join('');
      DOM.resultFuSection.style.display = DOM.resultFuList.innerHTML ? '' : 'none';
    }

    sfx('agari', winners.some(w => w.scoreRes.isYakuman));
    DOM.gameResultModal.classList.remove('hidden');
  }

  function checkPlayerResponsesToDiscard(player, discarderIdx, tile, suppressCalls) {
    let canRon = false;
    let canPon = false;
    let canChi = false;
    let canKan = false;

    // ロン判定 (フリテンの場合は不可)
    const testHand = [...player.hand, tile];
    const s = window.calculateShanten ? window.calculateShanten(testHand, player.melds.length) : 99;
    if (s === -1 && !isFuritenNow(player)) {
      const scoreRes = calcScoreSafe({
        hand: player.hand,
        winTile: tile,
        isTsumo: false,
        isDealer: (player.seatWind === '1z'),
        melds: player.melds,
        options: {
          isRiichi: player.isRiichi,
          isIppatsu: player.ippatsu,
          roundWind: game.roundWind,
          seatWind: player.seatWind,
          doraCount: countPlayerDora(player, testHand, game.doraIndicators) + (player.kitaCount || 0),
          uraDoraCount: player.isRiichi ? countPlayerDora(player, testHand, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(player, false)
        }
      });
      if (scoreRes && scoreRes.han >= 1) canRon = true;
    }

    // 自動和了モード: ロン可能なら即和了
    if (canRon && game.autoWinMode) {
      const fullHandRon = [...player.hand, tile];
      const autoScoreRes = calcScoreSafe({
        hand: player.hand,
        winTile: tile,
        isTsumo: false,
        isDealer: (player.seatWind === '1z'),
        melds: player.melds,
        options: {
          isRiichi: player.isRiichi,
          isIppatsu: player.ippatsu,
          roundWind: game.roundWind,
          seatWind: player.seatWind,
          doraCount: countPlayerDora(player, fullHandRon, game.doraIndicators) + (player.kitaCount || 0),
          uraDoraCount: player.isRiichi ? countPlayerDora(player, fullHandRon, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(player, false)
        }
      });
      const winners = [{ idx: 0, scoreRes: autoScoreRes }];
      if (game.pendingCpuRons) winners.push(...game.pendingCpuRons);
      game.pendingCpuRons = [];
      fireRonWinners(winners, discarderIdx, tile);
      return true;
    }

    // 鳴き判定 (リーチ中・鳴き無しモード・CPUロン優先時は提示しない)
    if (!player.isRiichi && !suppressCalls && !game.noCallMode) {
      const raw = window.normalizeTile ? window.normalizeTile(tile) : tile;
      const sameCount = player.hand.filter(t => (window.normalizeTile ? window.normalizeTile(t) : t) === raw).length;
      if (sameCount >= 2) canPon = true;
      if (sameCount >= 3) canKan = true; // 明槓

      // 4人麻雀の上家からのみチー可能 (3人麻雀はチー禁止)
      if (game.playerCount === 4 && discarderIdx === 3 && raw[1] !== 'z') {
        canChi = checkCanChi(player.hand, raw);
      }
    }

    if (canRon || canPon || canChi || canKan) {
      if (canRon) DOM.btnActionRon.style.display = 'inline-block';
      if (canPon) DOM.btnActionPon.style.display = 'inline-block';
      if (canChi) DOM.btnActionChi.style.display = 'inline-block';
      if (canKan) DOM.btnActionKan.style.display = 'inline-block';
      DOM.btnActionPass.style.display = 'inline-block';
      DOM.gameActionBar.style.display = 'flex';


      game.pendingActions = {
        type: 'discard',
        discarderIdx,
        tile,
        canRon,
        canPon,
        canChi,
        canKan
      };

      // どの牌への反応か分かるように、対象の捨て牌を光らせて名前と牌をバーに表示する
      const kawaContainers = [DOM.kawaJibun, DOM.kawaShimocha, DOM.kawaToimen, DOM.kawaKamicha];
      const kc = kawaContainers[discarderIdx];
      if (kc && kc.lastElementChild) {
        // 左右の河はチャンク (列) の中が最新牌
        let targetEl = kc.lastElementChild;
        if (targetEl.classList.contains('kawa-chunk') && targetEl.lastElementChild) {
          targetEl = targetEl.lastElementChild;
        }
        const innerTile = targetEl.querySelector ? targetEl.querySelector('.mj-tile') : null;
        (innerTile || targetEl).classList.add('kawa-call-target');
      }
      if (DOM.actionBarContext) {
        DOM.actionBarContext.innerHTML = '';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = `${PLAYER_NAMES[discarderIdx]} の捨て牌`;
        DOM.actionBarContext.appendChild(nameSpan);
        DOM.actionBarContext.appendChild(createTileDom(tile, true));
        DOM.actionBarContext.style.display = 'inline-flex';
      }
      saveGameCheckpoint('discard');
      return true;
    }
    return false;
  }

  function checkCanChi(hand, rawTile) {
    const suit = rawTile[1];
    const num = parseInt(rawTile[0], 10);
    const nums = hand
      .map(t => window.normalizeTile ? window.normalizeTile(t) : t)
      .filter(t => t[1] === suit)
      .map(t => parseInt(t[0], 10));

    const has = n => nums.includes(n);
    return (has(num - 2) && has(num - 1)) || (has(num - 1) && has(num + 1)) || (has(num + 1) && has(num + 2));
  }

  // CPUがその牌でロンできるなら scoreRes を、できなければ null を返す (発火は呼び出し側)
  function cpuRonScore(cpu, tile, extraOpts) {
    const testHand = [...cpu.hand, tile];
    const s = window.calculateShanten ? window.calculateShanten(testHand, cpu.melds.length) : 99;
    if (s === -1 && !isFuritenNow(cpu)) {
      const scoreRes = calcScoreSafe({
        hand: cpu.hand,
        winTile: tile,
        isTsumo: false,
        isDealer: (cpu.seatWind === '1z'),
        melds: cpu.melds,
        options: {
          isRiichi: cpu.isRiichi,
          isIppatsu: cpu.ippatsu,
          roundWind: game.roundWind,
          seatWind: cpu.seatWind,
          doraCount: countPlayerDora(cpu, testHand, game.doraIndicators) + (cpu.kitaCount || 0),
          uraDoraCount: cpu.isRiichi ? countPlayerDora(cpu, testHand, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(cpu, false),
          ...(extraOpts || {})
        }
      });
      if (scoreRes && scoreRes.han >= 1) return scoreRes;
    }
    return null;
  }

  function proceedToNextTurn() {
    // ※ 一発はここでは消さない (宣言者の打牌ライフサイクルで管理する: P1-6)

    // 四家立直: 全員のリーチ宣言打牌が通ったら途中流局
    if (game.playerCount === 4 && game.players.every(p => p.isRiichi)) {
      handleInterruptedRyukyoku('四家立直');
      return;
    }

    // 四槓散了: 合計4回のカンが複数のプレイヤーに分散していたら途中流局
    if (game.kanCount >= 4) {
      const kanMakers = game.players.filter(p =>
        p.melds.some(m => m.type === 'kan' || m.type === 'ankan'));
      if (kanMakers.length >= 2) {
        handleInterruptedRyukyoku('四槓散了');
        return;
      }
    }

    if (game.wall.length === 0) {
      handleRyukyoku();
      return;
    }

    const nextPlayer = (game.lastDiscarder + 1) % game.playerCount;
    const nextTile = game.wall.shift();
    const nextClear = game.wallClear.shift();
    executeTurn(nextPlayer, nextTile, nextClear);
  }

  function handlePlayerAction(action) {
    const pending = game.pendingActions;
    hideActionBar();
    game.pendingActions = null;
    // 鳴き・ロンで対象牌が河から離れたら最新マーカーを消す
    if (action === 'pon' || action === 'chi' || action === 'kan' || action === 'ron') {
      game.justDiscarded = null;
    }

    if (!pending) return;

    // プレイヤーの鳴きで消費される捨て牌にも印を付ける (ロンは fireRonWinners 側)
    if (pending.type === 'discard' && (action === 'pon' || action === 'chi' || action === 'kan')) {
      markKawaCalled(pending.discarderIdx, pending.tile);
    }

    if (action === 'pass') {
      if (pending.type === 'chankan') {
        // 槍槓の見逃しはフリテンになる (打牌の見逃しと同じ扱い)
        if (pending.canRon) {
          const p0 = game.players[0];
          if (p0.isRiichi) p0.riichiFuriten = true;
          else p0.tempFuriten = true;
          p0.furiten = true;
        }
        // 保留中のCPUロンがあればそれを確定し、なければ加槓を続行する
        if (game.pendingCpuRons && game.pendingCpuRons.length > 0) {
          const winners = game.pendingCpuRons;
          game.pendingCpuRons = [];
          fireRonWinners(winners, pending.kanPlayerIdx, pending.tile, { fromKan: true });
          return;
        }
        resumeCpuKan(pending.kanPlayerIdx);
        return;
      }
      if (pending.type === 'discard') {
        // ロンを見逃した場合はフリテンになる
        if (pending.canRon) {
          const player = game.players[0];
          if (player.isRiichi) player.riichiFuriten = true; // その局ずっと
          else player.tempFuriten = true;                    // 自分の次のツモまで
          player.furiten = true;
        }
        // パス後はCPU側のロン・鳴きを解決する
        resolveCpuResponses(pending.discarderIdx, pending.tile);
      }
      // M6: リーチ後のオート打牌。ツモ時アクションを見送った場合、ツモ牌を自動ツモ切りする
      if (shouldAutoDiscardAfterRiichiPass(game.players[0], pending)) {
        const drawn = pending.drawnTile;
        game.turnTimer = setTimeout(() => {
          handleDiscardTile(0, drawn, true);
        }, tempoDelay(350));
      }
      return;
    }

    if (action === 'tsumo') {
      const player = game.players[0];
      const fullHand = [...player.hand, player.tsumoTile];
      const scoreRes = calcScoreSafe({
        hand: player.hand,
        winTile: player.tsumoTile,
        isTsumo: true,
        isDealer: (player.seatWind === '1z'),
        melds: player.melds,
        options: {
          isRiichi: player.isRiichi,
          isIppatsu: player.ippatsu,
          roundWind: game.roundWind,
          seatWind: player.seatWind,
          doraCount: countPlayerDora(player, fullHand, game.doraIndicators) + (player.kitaCount || 0),
          uraDoraCount: player.isRiichi ? countPlayerDora(player, fullHand, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(player, true)
        }
      });
      handleAgari(0, -1, player.tsumoTile, true, scoreRes);
      return;
    }

    if (action === 'ron') {
      if (pending.type === 'chankan') {
        // 槍槓ロン: 保留中のCPUロンと合わせて解決 (ダブロンあり)
        const winners = [{ idx: 0, scoreRes: pending.scoreRes }];
        if (game.pendingCpuRons && game.pendingCpuRons.length > 0) {
          winners.push(...game.pendingCpuRons);
        }
        game.pendingCpuRons = [];
        fireRonWinners(winners, pending.kanPlayerIdx, pending.tile, { fromKan: true });
        return;
      }
      const player = game.players[0];
      const fullHand = [...player.hand, pending.tile];
      const scoreRes = calcScoreSafe({
        hand: player.hand,
        winTile: pending.tile,
        isTsumo: false,
        isDealer: (player.seatWind === '1z'),
        melds: player.melds,
        options: {
          isRiichi: player.isRiichi,
          isIppatsu: player.ippatsu,
          roundWind: game.roundWind,
          seatWind: player.seatWind,
          doraCount: countPlayerDora(player, fullHand, game.doraIndicators) + (player.kitaCount || 0),
          uraDoraCount: player.isRiichi ? countPlayerDora(player, fullHand, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(player, false)
        }
      });
      // CPUにもロンがある場合はダブロンとしてまとめて解決する
      const winners = [{ idx: 0, scoreRes }];
      if (game.pendingCpuRons) winners.push(...game.pendingCpuRons);
      game.pendingCpuRons = [];
      fireRonWinners(winners, pending.discarderIdx, pending.tile);
      return;
    }

    if (action === 'riichi') {
      declareRiichi(0);
      return;
    }

    if (action === 'ryukyoku') {
      if (pending.type === 'tsumo') {
        handleInterruptedRyukyoku('九種九牌');
      }
      return;
    }

    if (action === 'pon') {
      executePlayerPon(pending.tile);
      return;
    }

    if (action === 'chi') {
      const choices = getChiChoicesForPlayer(game.players[0].hand, pending.tile);
      if (choices.length <= 1) {
        executePlayerChi(pending.tile, choices[0]);
      } else {
        showChiChoiceButtons(pending, choices);
      }
      return;
    }

    if (action === 'kan') {
      if (pending.type === 'tsumo') {
        executePlayerKan();
      } else if (pending.type === 'discard' && pending.canKan) {
        executePlayerMinkan(pending.tile);
      }
      return;
    }

    if (action === 'kita') {
      if (pending.type === 'tsumo') {
        executePlayerKita();
      }
      return;
    }
  }

  function markLastDiscardCalled() {
    const dp = game.players[game.lastDiscarder];
    if (dp && dp.kawa && dp.kawa.length > 0) {
      dp.kawa[dp.kawa.length - 1].isCalled = true;
    }
  }

  function executePlayerPon(tile) {
    const player = game.players[0];
    markLastDiscardCalled();
    const raw = window.normalizeTile ? window.normalizeTile(tile) : tile;
    const removed = [];

    for (let i = player.hand.length - 1; i >= 0 && removed.length < 2; i--) {
      const hRaw = window.normalizeTile ? window.normalizeTile(player.hand[i]) : player.hand[i];
      if (hRaw === raw) {
        removed.push(player.hand.splice(i, 1)[0]);
      }
    }

    player.melds.push({ type: 'pon', tiles: [...removed, tile], from: game.lastDiscarder }); // M5: パオ判定用に捨て牌の主を記録
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'pon', p: 0, tile, from: game.lastDiscarder });
    player.isMenzen = false;

    // 鳴きが入ると全員の一発は消滅する
    game.players.forEach(p => { p.ippatsu = false; p.ippatsuDeclarationPending = false; });

    // 喰い替え禁止: 鳴いた牌と同種の牌は次の打牌で切れない
    if (game.rules.kuikae) player.kuikaeForbidden = [raw];

    showGameToast('ポン！', 'blue');
    showCallout('ポン！', 'call', 'あなた');
    sfx('call');
    renderBoard();
    game.currentTurn = 0;
    updatePlayerAssist();
    saveGameCheckpoint('playerCall');
  }

  function getChiChoicesForPlayer(hand, tile) {
    const raw = normTileCode(tile);
    const suit = raw[1];
    const num = parseInt(raw[0], 10);
    if (suit === 'z' || isNaN(num)) return [];

    const byCode = {};
    hand.forEach(t => {
      const c = normTileCode(t);
      if (!byCode[c]) byCode[c] = [];
      if (!byCode[c].includes(t)) byCode[c].push(t);
    });

    const combos = [
      [num - 1, num + 1],
      [num - 2, num - 1],
      [num + 1, num + 2]
    ];
    const results = [];
    const seen = new Set();
    combos.forEach(([n1, n2]) => {
      if (n1 < 1 || n2 > 9) return;
      const list1 = byCode[`${n1}${suit}`] || [];
      const list2 = byCode[`${n2}${suit}`] || [];
      list1.forEach(t1 => {
        list2.forEach(t2 => {
          const key = `${t1}+${t2}`;
          if (!seen.has(key)) {
            seen.add(key);
            results.push([t1, t2]);
          }
        });
      });
    });
    return results;
  }

  function showChiChoiceButtons(pending, choices) {
    if (!DOM.gameActionBar) return;
    hideActionBar();
    game.pendingActions = pending;
    if (DOM.actionBarContext) {
      DOM.actionBarContext.innerHTML = '<span>チーする組を選択:</span>';
      DOM.actionBarContext.style.display = 'inline-flex';
    }
    choices.forEach(pair => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-game-act btn-act-chi btn-chi-choice';
      pair.forEach(t => btn.appendChild(createTileDom(t, true)));
      btn.addEventListener('click', () => {
        hideActionBar();
        game.pendingActions = null;
        markKawaCalled(pending.discarderIdx, pending.tile);
        executePlayerChi(pending.tile, pair);
      });
      DOM.gameActionBar.appendChild(btn);
    });
    if (DOM.btnActionPass) DOM.btnActionPass.style.display = 'inline-block';
    DOM.gameActionBar.style.display = 'flex';
  }

  function executePlayerChi(tile, chosenPair) {
    const player = game.players[0];
    const raw = window.normalizeTile ? window.normalizeTile(tile) : tile;
    const suit = raw[1];
    const num = parseInt(raw[0], 10);

    let pair = chosenPair || null;
    if (!pair) {
      const findTile = n => player.hand.find(t => (window.normalizeTile ? window.normalizeTile(t) : t) === `${n}${suit}`);
      if (findTile(num - 1) && findTile(num + 1)) pair = [findTile(num - 1), findTile(num + 1)];
      else if (findTile(num - 2) && findTile(num - 1)) pair = [findTile(num - 2), findTile(num - 1)];
      else if (findTile(num + 1) && findTile(num + 2)) pair = [findTile(num + 1), findTile(num + 2)];
    }

    if (pair) {
      const i0 = player.hand.indexOf(pair[0]);
      if (i0 !== -1) splicePlayerHandAt(player, i0);
      const i1 = player.hand.indexOf(pair[1]);
      if (i1 !== -1) splicePlayerHandAt(player, i1);

      markLastDiscardCalled();
      player.melds.push({ type: 'chi', tiles: [tile, pair[0], pair[1]], from: game.lastDiscarder });
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'chi', p: 0, tile, from: game.lastDiscarder, handTiles: [pair[0], pair[1]] });
      player.isMenzen = false;

      // 鳴きが入ると全員の一発は消滅する
      game.players.forEach(p => { p.ippatsu = false; p.ippatsuDeclarationPending = false; });

      // 喰い替え禁止: 鳴いた牌そのものと、反対側で同じ順子になる牌は次の打牌で切れない
      // 例: 3・4 で 2 をチー → 2 と 5 が禁止 / 4・5 で 6 をチー → 6 と 3 が禁止
      if (game.rules.kuikae) {
        const handNums = pair.map(t => parseInt(normTileCode(t)[0], 10));
        const low = Math.min(...handNums, num);
        const forbidden = [raw];
        if (num === low && low + 3 <= 9) forbidden.push(`${low + 3}${suit}`);
        else if (num === low + 2 && low - 1 >= 1) forbidden.push(`${low - 1}${suit}`);
        player.kuikaeForbidden = forbidden;
      }

      showGameToast('チー！', 'blue');
      showCallout('チー！', 'call', 'あなた');
      sfx('call');
      renderBoard();
      game.currentTurn = 0;
      updatePlayerAssist();
      saveGameCheckpoint('playerCall');
    }
  }

  // ---------- CPUの鳴き (ポン・チー・カン) ----------
  function cpuShanten(hand, meldCount) {
    return window.calculateShanten ? window.calculateShanten(hand, meldCount) : 99;
  }

  // 門前から鳴く場合の最低条件: 鳴いた後に役の見込みがあるか
  function cpuHasYakuPotential(cpu, handAfter, calledTiles) {
    const counts = {};
    handAfter.forEach(t => { const r = normTileCode(t); counts[r] = (counts[r] || 0) + 1; });
    calledTiles.forEach(t => { const r = normTileCode(t); counts[r] = (counts[r] || 0) + 1; });
    const yakuhaiTiles = ['5z', '6z', '7z', game.roundWind, cpu.seatWind];
    if (yakuhaiTiles.some(y => (counts[y] || 0) >= 2)) return true;
    // タンヤオ見込み: 么九牌が合計2枚以下 (頭に1組まで許容する簡易判定)
    let yaochu = 0;
    Object.entries(counts).forEach(([code, c]) => {
      if (code[1] === 'z' || code[0] === '1' || code[0] === '9') yaochu += c;
    });
    if (yaochu <= 2) return true;
    // ドラ3枚以上なら押し切る
    if (countDora([...handAfter, ...calledTiles], game.doraIndicators) >= 3) return true;
    return false;
  }

  function cpuWantsPon(cpu, tile) {
    const raw = normTileCode(tile);
    const persona = cpuPersona(cpu.idx);
    const sameIdx = [];
    cpu.hand.forEach((t, i) => { if (normTileCode(t) === raw) sameIdx.push(i); });
    if (sameIdx.length < 2) return false;
    const handAfter = cpu.hand.filter((_, i) => i !== sameIdx[0] && i !== sameIdx[1]);
    const sBefore = cpuShanten(cpu.hand, cpu.melds.length);
    const sAfter = cpuShanten(handAfter, cpu.melds.length + 1);
    if (sAfter > sBefore) return false;
    const hasOppRiichi = game.players.some((p, i) => i !== cpu.idx && p.isRiichi);
    if (hasOppRiichi && sBefore >= 2 && persona.id !== 'attack') return false;
    const tripTiles = [cpu.hand[sameIdx[0]], cpu.hand[sameIdx[1]], tile];
    const isYakuhaiSet = ['5z', '6z', '7z', game.roundWind, cpu.seatWind].includes(raw);
    const doraSet = countDora(tripTiles, game.doraIndicators) > 0;
    if (sAfter < sBefore) {
      // v35/M1: 門前1向聴のリーチ狙いは個性に応じた確率で見送る (攻撃15% / バランス50% / 守備85%)
      if (cpu.isMenzen && sBefore === 1 && !isYakuhaiSet && Math.random() < persona.callSkipChance) return false;
      if (cpu.isMenzen && !cpuHasYakuPotential(cpu, handAfter, tripTiles)) return false;
      return true;
    }
    // 同向聴では役牌・ドラ刻子のみ (副露済みかテンパイ近傍に限る)。
    // v35/M1: 攻撃型は役の見込みがあれば役牌・ドラ以外でも鳴く。
    if (persona.callSameShantenRelaxed && cpuHasYakuPotential(cpu, handAfter, tripTiles)) {
      return (!cpu.isMenzen || sBefore <= 1);
    }
    return (isYakuhaiSet || doraSet) && (!cpu.isMenzen || sBefore <= 1);
  }

  function cpuDecideChi(cpu, tile) {
    const raw = normTileCode(tile);
    if (raw[1] === 'z') return null;
    const persona = cpuPersona(cpu.idx);
    const suit = raw[1];
    const num = parseInt(raw[0], 10);
    const findIdx = (n) => cpu.hand.findIndex(t => normTileCode(t) === `${n}${suit}`);
    const patterns = [[num - 2, num - 1], [num - 1, num + 1], [num + 1, num + 2]];
    const sBefore = cpuShanten(cpu.hand, cpu.melds.length);
    const hasOppRiichi = game.players.some((p, i) => i !== cpu.idx && p.isRiichi);
    if (hasOppRiichi && sBefore >= 2 && persona.id !== 'attack') return null;
    let best = null;
    for (const [a, b] of patterns) {
      if (a < 1 || b > 9) continue;
      const ia = findIdx(a);
      const ib = findIdx(b);
      if (ia === -1 || ib === -1) continue;
      const handAfter = cpu.hand.filter((_, i) => i !== ia && i !== ib);
      const sAfter = cpuShanten(handAfter, cpu.melds.length + 1);
      if (!best || sAfter < best.sAfter) best = { ia, ib, sAfter, handAfter };
    }
    if (!best || best.sAfter >= sBefore) return null;
    // v35/M1: 門前1向聴のリーチ狙いは個性に応じた確率で見送る (攻撃15% / バランス50% / 守備85%)
    if (cpu.isMenzen && sBefore === 1 && Math.random() < persona.callSkipChance) return null;
    if (cpu.isMenzen && !cpuHasYakuPotential(cpu, best.handAfter, [cpu.hand[best.ia], cpu.hand[best.ib], tile])) return null;
    return best;
  }

  function cpuWantsMinkan(cpu, tile) {
    const raw = normTileCode(tile);
    const persona = cpuPersona(cpu.idx);
    const count = cpu.hand.filter(t => normTileCode(t) === raw).length;
    if (count !== 3) return false;
    const handAfter = cpu.hand.filter(t => normTileCode(t) !== raw);
    const sBefore = cpuShanten(cpu.hand, cpu.melds.length);
    const sAfter = cpuShanten(handAfter, cpu.melds.length + 1);
    if (sAfter > sBefore) return false;
    const isYakuhaiSet = ['5z', '6z', '7z', game.roundWind, cpu.seatWind].includes(raw);
    const hasDora = countDora([tile, tile, tile, tile], game.doraIndicators) > 0;
    // v101: 攻撃型でも手牌がバラバラ (2向聴以上) かつ役牌・ドラ無しでの無謀な明槓は控える
    if (persona.callKanRelaxed && (sBefore <= 1 || !cpu.isMenzen || isYakuhaiSet || hasDora)) return true;
    return isYakuhaiSet || !cpu.isMenzen || hasDora;
  }

  function executeCpuCall(playerIdx, type, tile, chiChoice) {
    const cpu = game.players[playerIdx];
    const raw = normTileCode(tile);

    // 鳴きが入ると全員の一発は消滅する
    game.players.forEach(p => { p.ippatsu = false; p.ippatsuDeclarationPending = false; });
    game.justDiscarded = null;

    if (type === 'pon') {
      markLastDiscardCalled();
      const removed = [];
      for (let i = cpu.hand.length - 1; i >= 0 && removed.length < 2; i--) {
        if (normTileCode(cpu.hand[i]) === raw) removed.push(splicePlayerHandAt(cpu, i).tile);
      }
      if (removed.length < 2) { proceedToNextTurn(); return; }
      cpu.melds.push({ type: 'pon', tiles: [...removed, tile], from: game.lastDiscarder }); // M5: パオ判定用に捨て牌の主を記録
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'pon', p: playerIdx, tile, from: game.lastDiscarder });
      if (game.rules.kuikae) cpu.kuikaeForbidden = [raw];
      showGameToast(`${cpu.name} ポン！`, 'blue');
      showCallout('ポン！', 'call', cpu.name);
      showSpeech(playerIdx, 'pon');
      sfx('call');
    } else if (type === 'chi') {
      markLastDiscardCalled();
      const choice = chiChoice || cpuDecideChi(cpu, tile);
      if (!choice) { proceedToNextTurn(); return; }
      const t1 = cpu.hand[choice.ia];
      const t2 = cpu.hand[choice.ib];
      const indices = [choice.ia, choice.ib].sort((a, b) => b - a);
      indices.forEach(idx => splicePlayerHandAt(cpu, idx));
      cpu.melds.push({ type: 'chi', tiles: [tile, t1, t2], from: game.lastDiscarder });
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'chi', p: playerIdx, tile, from: game.lastDiscarder, handTiles: [t1, t2] });
      if (game.rules.kuikae) {
        const num = parseInt(raw[0], 10);
        const nums = [parseInt(normTileCode(t1)[0], 10), parseInt(normTileCode(t2)[0], 10), num];
        const low = Math.min(...nums);
        const forbidden = [raw];
        if (num === low && low + 3 <= 9) forbidden.push(`${low + 3}${raw[1]}`);
        else if (num === low + 2 && low - 1 >= 1) forbidden.push(`${low - 1}${raw[1]}`);
        cpu.kuikaeForbidden = forbidden;
      }
      showGameToast(`${cpu.name} チー！`, 'blue');
      showCallout('チー！', 'call', cpu.name);
      showSpeech(playerIdx, 'chi');
      sfx('call');
    } else if (type === 'kan') {
      markLastDiscardCalled();
      const removed = [];
      for (let i = cpu.hand.length - 1; i >= 0 && removed.length < 3; i--) {
        if (normTileCode(cpu.hand[i]) === raw) removed.push(splicePlayerHandAt(cpu, i).tile);
      }
      if (removed.length < 3) { proceedToNextTurn(); return; }
      cpu.melds.push({ type: 'kan', tiles: [...removed, tile], from: game.lastDiscarder }); // M5: パオ判定用に捨て牌の主を記録
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'minkan', p: playerIdx, tile, from: game.lastDiscarder });
      showGameToast(`${cpu.name} カン（明槓）！`, 'blue');
      showCallout('カン！', 'call', cpu.name);
      showSpeech(playerIdx, 'kan');
      sfx('call');
    }
    cpu.isMenzen = false;
    game.currentTurn = playerIdx;
    renderBoard();

    if (type === 'kan') {
      // 明槓: 槓ドラをめくり、嶺上からツモって続行する
      addKanDora();
      const rinshan = drawRinshanTile();
      if (!rinshan) { renderBoard(); return; }
      cpu.tsumoTile = rinshan;
      cpu.lastDrawWasRinshan = true;
      game.lastDrawnTile = rinshan;
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'draw', p: playerIdx, tile: rinshan, rinshan: true });
      game.turnTimer = setTimeout(() => cpuExecuteTurn(playerIdx, rinshan), tempoDelay(240));
      saveGameCheckpoint('turn');
      return;
    }

    // ポン・チー後はそのCPUが打牌する
    game.turnTimer = setTimeout(() => cpuDiscardAfterCall(playerIdx), tempoDelay(240));
    saveGameCheckpoint('cpuDiscard');
  }

  function cpuDiscardAfterCall(playerIdx) {
    const cpu = game.players[playerIdx];
    cpu.tsumoTile = null; // 鳴き後はツモ牌なしで手牌から切る
    const discardTile = chooseCpuBestDiscard(cpu.hand, cpu.melds.length, cpu.kuikaeForbidden, playerIdx, true);
    handleDiscardTile(playerIdx, discardTile, false);
  }

  // CPUのツモ時のカン (暗槓・加槓): 向聴を崩さない場合のみ
  function tryCpuKanInTurn(playerIdx, fullHand, shantenNow) {
    const cpu = game.players[playerIdx];
    const kanOptions = getKanOptions(cpu, fullHand);
    if (kanOptions.length === 0) return false;
    const opt = kanOptions.find(o => o.kind === 'ankan') || kanOptions[0];
    let handAfterKan;
    if (opt.kind === 'ankan') {
      handAfterKan = fullHand.filter(t => normTileCode(t) !== opt.tile);
    } else {
      const idx = fullHand.findIndex(t => normTileCode(t) === opt.tile);
      handAfterKan = fullHand.filter((_, i) => i !== idx);
    }
    const meldsAfter = cpu.melds.length + (opt.kind === 'ankan' ? 1 : 0);
    const sAfterKan = cpuShanten(handAfterKan, meldsAfter);
    const kanOk = cpu.isRiichi
      ? (opt.kind === 'ankan' && isRiichiAnkanValid(cpu, opt.tile, fullHand))
      : (sAfterKan <= shantenNow);
    if (!kanOk) return false;

    cpu.ippatsu = false;
    cpu.ippatsuDeclarationPending = false;
    if (opt.kind === 'ankan') {
      const { kanTiles } = applyKanToHandWithClear(cpu, opt, fullHand);
      cpu.melds.push({ type: 'ankan', tiles: kanTiles });
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'ankan', p: playerIdx, tile: opt.tile });
      showGameToast(`${cpu.name} 暗槓（アンカン）！`, 'blue');
      showCallout('カン！', 'call', cpu.name);
      showSpeech(playerIdx, 'kan');
      sfx('call');
    } else {
      const meld = cpu.melds.find(m => m.type === 'pon' && normTileCode(m.tiles[0]) === opt.tile);
      if (!meld) return false;
      const { added } = applyKanToHandWithClear(cpu, opt, fullHand);
      meld.type = 'kan';
      meld.tiles = [...meld.tiles, added];
      if (window.MahjongKifu) window.MahjongKifu.event({ t: 'kakan', p: playerIdx, tile: opt.tile });
      showGameToast(`${cpu.name} 加槓（カカン）！`, 'blue');
      showCallout('カン！', 'call', cpu.name);
      showSpeech(playerIdx, 'kan');
      sfx('call');
    }
    cpu.tsumoTile = null;

    // 加槓は槍槓ロンの応答を先に解決する (止まった場合はここで終了)
    if (opt.kind === 'kakan') {
      const addedTile = cpu.melds.find(m => m.type === 'kan' && normTileCode(m.tiles[0]) === opt.tile).tiles[3];
      if (resolveChankan(playerIdx, addedTile)) return true;
    }

    resumeCpuKan(playerIdx);
    return true;
  }

  // カン確定後の続行: カンドラ追加 → 嶺上ツモ → そのCPUのツモフェーズへ
  function resumeCpuKan(playerIdx) {
    const cpu = game.players[playerIdx];
    cpu.tsumoTile = null;
    addKanDora();
    const rinshan = drawRinshanTile();
    game.currentTurn = playerIdx;
    if (!rinshan) { renderBoard(); return; }
    cpu.tsumoTile = rinshan;
    cpu.lastDrawWasRinshan = true;
    game.lastDrawnTile = rinshan;
    if (window.MahjongKifu) window.MahjongKifu.event({ t: 'draw', p: playerIdx, tile: rinshan, rinshan: true });
    renderBoard();
    game.turnTimer = setTimeout(() => cpuExecuteTurn(playerIdx, rinshan), tempoDelay(450));
    saveGameCheckpoint('turn');
  }

  // 加槓の追加牌に対する槍槓 (チャンカン) 応答を解決する。
  // true: 加槓の続行が止まった (ロン確定 or プレイヤーの判断待ち)。
  // false: 誰もロンできないので加槓を続行してよい。
  function resolveChankan(kanPlayerIdx, tile) {
    // CPU側の槍槓ロン (宣言者とプレイヤー以外)
    const cpuRons = [];
    game.players.forEach((p, i) => {
      if (i === kanPlayerIdx || i === 0) return;
      const sr = cpuRonScore(p, tile, { isChankan: true });
      if (sr) cpuRons.push({ idx: i, scoreRes: sr });
    });

    // プレイヤーの槍槓ロン可否
    const player = game.players[0];
    let playerScoreRes = null;
    const testHand = [...player.hand, tile];
    const s = window.calculateShanten ? window.calculateShanten(testHand, player.melds.length) : 99;
    if (s === -1 && !isFuritenNow(player)) {
      playerScoreRes = calcScoreSafe({
        hand: player.hand,
        winTile: tile,
        isTsumo: false,
        isDealer: (player.seatWind === '1z'),
        melds: player.melds,
        options: {
          isRiichi: player.isRiichi,
          isIppatsu: player.ippatsu,
          roundWind: game.roundWind,
          seatWind: player.seatWind,
          doraCount: countPlayerDora(player, testHand, game.doraIndicators) + (player.kitaCount || 0),
          uraDoraCount: player.isRiichi ? countPlayerDora(player, testHand, game.uraDoraIndicators) : 0,
          honba: game.honba,
          ...buildSituationalOptions(player, false),
          isChankan: true
        }
      });
      if (!(playerScoreRes && playerScoreRes.han >= 1)) playerScoreRes = null;
    }

    if (!playerScoreRes) {
      if (cpuRons.length > 0) {
        fireRonWinners(cpuRons, kanPlayerIdx, tile, { fromKan: true });
        return true;
      }
      return false;
    }

    // プレイヤーに判断を委ねる (CPUロンは保留し、プレイヤーがロンすればダブロン)
    game.pendingCpuRons = cpuRons;
    game.pendingActions = {
      type: 'chankan',
      kanPlayerIdx,
      tile,
      canRon: true,
      scoreRes: playerScoreRes
    };
    renderBoard();
    DOM.btnActionRon.style.display = 'inline-block';
    DOM.btnActionPass.style.display = 'inline-block';
    DOM.gameActionBar.style.display = 'flex';
    if (DOM.actionBarContext) {
      DOM.actionBarContext.innerHTML = '';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = `${PLAYER_NAMES[kanPlayerIdx]} の加槓`;
      DOM.actionBarContext.appendChild(nameSpan);
      DOM.actionBarContext.appendChild(createTileDom(tile, true));
      DOM.actionBarContext.style.display = 'inline-flex';
    }
    return true;
  }

  /**
   * M5 (SW v39): パオ（責任払い）の点数配分を純粋計算する。
   * scoreRes.pao（score.js の detectPao が付与）から、供託を除く点数移動
   * [{ idx, delta }] を返す。パオでない・情報が無効なら null。
   * - ロン: 責任者が放銃額の全額を支払う（放銃者は支払わない）。
   * - ツモ: 責任者が総額の半分を支払い、残りの半分を和了者・責任者以外の
   *   全員で均等に分ける（4人: 各1/4、3人: 残りの1人が半分）。
   * 役満の総額は常に 16,000 の倍数のため割り切れる。
   */
  function computePaoPayments({ winnerIdx, loserIdx, isTsumo, scoreRes, playerCount }) {
    const pao = scoreRes && scoreRes.pao;
    if (!pao || typeof pao.payer !== 'number' || !Number.isFinite(pao.payer)) return null;
    const payer = pao.payer;
    if (payer < 0 || payer >= playerCount || payer === winnerIdx) return null;
    const pts = (scoreRes.points && typeof scoreRes.points === 'object') ? scoreRes.points : null;
    if (!pts) return null;
    if (isTsumo) {
      const total = scoreRes.totalPoints;
      if (typeof total !== 'number' || total <= 0) return null;
      const others = [];
      for (let i = 0; i < playerCount; i++) {
        if (i !== winnerIdx && i !== payer) others.push(i);
      }
      if (others.length === 0) return null;
      const payments = [{ idx: payer, delta: -(total / 2) }];
      others.forEach(i => payments.push({ idx: i, delta: -(total / 2) / others.length }));
      payments.push({ idx: winnerIdx, delta: total });
      return payments;
    }
    const ron = pts.ron;
    if (typeof ron !== 'number' || ron <= 0) return null;
    return [{ idx: payer, delta: -ron }, { idx: winnerIdx, delta: ron }];
  }

  function handleAgari(winnerIdx, loserIdx, winTile, isTsumo, scoreRes) {
    if (game.roundOver) return; // 局終了処理は1回だけ
    game.roundOver = true;
    // 局が確定したので途中セーブは破棄し、成績を記録する
    clearGameSave();
    bumpStats(s => {
      s.rounds += 1;
      if (winnerIdx === 0) {
        s.wins += 1;
        if (isTsumo) s.winsTsumo += 1;
        else s.winsRon += 1;
      }
      if (!isTsumo && loserIdx === 0) s.dealIns += 1;
    });
    // M7: 和了のたびに実績を判定し、終局を待たずに保存する
    recordAgariAchievements(winnerIdx, loserIdx, isTsumo, scoreRes);
    updateAchievements(matchAch);
    const winner = game.players[winnerIdx];
    // calculateScore の返却形式: points = { total, ron, oyaTsumo, koTsumo, honbaBonus }
    // oyaTsumo / koTsumo は「1人あたりの支払額」(本場分込み)、ron は本場込み総額
    const pts = (scoreRes && scoreRes.points && typeof scoreRes.points === 'object')
      ? scoreRes.points
      : { total: 0, ron: 0, oyaTsumo: 0, koTsumo: 0, honbaBonus: 0 };
    const sticksBonus = game.riichiSticks * 1000;

    // M5: パオ（責任払い）が成立している場合は責任者が支払う
    const paoPayments = computePaoPayments({ winnerIdx, loserIdx, isTsumo, scoreRes, playerCount: game.playerCount });
    if (paoPayments) {
      paoPayments.forEach(({ idx, delta }) => { game.players[idx].score += delta; });
      winner.score += sticksBonus;
    } else if (isTsumo) {
      let received = 0;
      game.players.forEach(p => {
        if (p.idx === winnerIdx) return;
        // 親ツモは全員 oyaTsumo、子ツモは親が oyaTsumo・子が koTsumo を支払う
        const pay = (winner.seatWind === '1z' || p.seatWind === '1z')
          ? pts.oyaTsumo : pts.koTsumo;
        p.score -= pay;
        received += pay;
      });
      winner.score += received + sticksBonus;
    } else {
      const loser = game.players[loserIdx];
      loser.score -= pts.ron;
      winner.score += pts.ron + sticksBonus;
    }
    game.riichiSticks = 0;
    if (window.MahjongKifu) window.MahjongKifu.endRound({ type: isTsumo ? 'tsumo' : 'ron', winner: winnerIdx, loser: isTsumo ? null : loserIdx, tile: winTile, scoresAfter: game.players.map(p => p.score) });

    game.lastRoundRenchan = (winner.seatWind === '1z');
    const isBigHand = !!(scoreRes && (scoreRes.isYakuman || (scoreRes.han >= 5) || (scoreRes.totalPoints || 0) >= 8000));
    if (isBigHand) {
      const cutinKind = scoreRes.isYakuman ? 'yakuman' : 'mangan';
      showCommercialCutin({
        playerIdx: winnerIdx,
        title: scoreRes.rankTitle || (scoreRes.isYakuman ? '役満' : '満貫'),
        subtitle: `${winner.name} ${isTsumo ? 'ツモ和了' : 'ロン和了'}`,
        kind: cutinKind,
        duration: 1200
      });
      setTimeout(() => {
        showAgariModal(winner, loserIdx, winTile, isTsumo, scoreRes, 0.25);
      }, 1150);
    } else {
      const dramaMs = playDramaOverlay(winTile, `${winner.name} ${isTsumo ? 'ツモ！' : 'ロン！'}`);
      showAgariModal(winner, loserIdx, winTile, isTsumo, scoreRes, dramaMs / 1000);
    }
  }

  let cutinTimerId = null;
  function showCommercialCutin(opts) {
    const overlay = document.getElementById('commercialCutinOverlay');
    if (!overlay || !opts) return;
    const imgEl = document.getElementById('cutinAvatarImg');
    const titleEl = document.getElementById('cutinTitle');
    const subEl = document.getElementById('cutinSub');
    const avBase = avatarFileFor(opts.playerIdx);
    const faceKind = (opts.kind === 'mangan' || opts.kind === 'yakuman') ? 'agari' : 'riichi';
    const avFace = avatarFaceFileFor(opts.playerIdx, faceKind);
    const avFile = avFace || avBase;
    if (imgEl) {
      if (avFile) {
        imgEl.onerror = function () {
          if (avBase && imgEl.src !== avBase) imgEl.src = avBase;
          else imgEl.style.display = 'none';
        };
        imgEl.src = avFile;
        imgEl.style.display = 'block';
      } else {
        imgEl.style.display = 'none';
      }
    }
    if (titleEl) titleEl.textContent = opts.title || '';
    if (subEl) subEl.textContent = opts.subtitle || '';

    overlay.classList.remove('hidden', 'cutin-riichi', 'cutin-mangan', 'cutin-yakuman');
    void overlay.offsetWidth;
    overlay.classList.add(`cutin-${opts.kind || 'riichi'}`);

    if (cutinTimerId) clearTimeout(cutinTimerId);
    const dur = opts.duration || 1000;
    cutinTimerId = setTimeout(() => {
      overlay.classList.add('hidden');
      cutinTimerId = null;
    }, dur);
  }

  // 途中流局 (九種九牌・四風連打・四家立直・四槓散了): 点数移動なし、親は連荘
  function handleInterruptedRyukyoku(reason) {
    if (game.roundOver) return; // 局終了処理は1回だけ
    game.roundOver = true;
    clearTimeout(game.turnTimer);
    clearTileSelection();
    hideActionBar();
    clearGameSave();
    bumpStats(s => { s.rounds += 1; s.ryukyoku += 1; });
    game.pendingActions = null;
    game.lastRoundRenchan = true;
    game.ryukyokuReveal = null; // M12: 途中流局ではテンパイ公開はしない
    if (window.MahjongKifu) window.MahjongKifu.endRound({ type: 'interrupted', reason, scoresAfter: game.players.map(p => p.score) });
    showGameToast(`流局（${reason}）`, 'orange');

    if (!DOM.gameResultModal) return;
    hideAchievementsLines(); // M7: 途中流局モーダルに称号行は出さない
    DOM.resultModalTitle.textContent = `💨 途中流局（${reason}）`;
    DOM.resultWinnerAvatar.textContent = '⚖️';
    if (DOM.resultWinnerAvatar.removeAttribute) DOM.resultWinnerAvatar.removeAttribute('data-avatar-for'); // M11: 記号表示なので画像描画の対象外にする
    DOM.resultWinnerName.textContent = reason;
    DOM.resultAgariType.textContent = '点数移動なし • 親は連荘します';
    if (DOM.resultHandLabel) DOM.resultHandLabel.textContent = '和了手牌'; // M12
    DOM.resultHandTiles.innerHTML = '';
    DOM.resultDoraTiles.innerHTML = '';
    if (DOM.resultUraSection) DOM.resultUraSection.style.display = 'none'; // v33: 裏ドラ欄は和了モーダル専用
    DOM.resultYakuList.innerHTML = '<li class="yaku-badge-item">途中流局のためノーテン罰符はありません</li>';
    DOM.resultScorePoints.textContent = '流局';
    DOM.resultScoreRank.textContent = '親連荘';
    DOM.resultScoreDetails.textContent = `次局は ${game.honba + 1} 本場 • 供託 ${game.riichiSticks * 1000}点は次局へ持ち越し`;

    DOM.gameResultModal.classList.remove('hidden');
  }

  function handleRyukyoku() {
    if (game.roundOver) return; // 局終了処理は1回だけ
    game.roundOver = true;
    clearGameSave();
    bumpStats(s => { s.rounds += 1; s.ryukyoku += 1; });
    showGameToast('流局（荒野流局）', 'orange');

    const tenpais = [];
    const notens = [];

    game.players.forEach(p => {
      const s = window.calculateShanten ? window.calculateShanten(p.hand, p.melds.length) : 99;
      if (s === 0) tenpais.push(p);
      else notens.push(p);
    });

    if (tenpais.length > 0 && tenpais.length < game.playerCount) {
      const receive = 3000 / tenpais.length;
      const pay = 3000 / notens.length;
      notens.forEach(p => { p.score -= pay; });
      tenpais.forEach(p => { p.score += receive; });
    }

    const oya = game.players[game.dealerIdx];
    game.lastRoundRenchan = tenpais.includes(oya);
    if (window.MahjongKifu) window.MahjongKifu.endRound({ type: 'ryukyoku', tenpai: tenpais.map(p => p.idx), scoresAfter: game.players.map(p => p.score) });

    // M12: テンパイ手牌を卓上で開いて見せる (モーダルの裏で盤面に表示)
    game.ryukyokuReveal = buildRyukyokuReveal(tenpais);
    renderBoard();

    showRyukyokuModal(tenpais, notens);
  }

  /**
   * 局の進行（東風戦・半荘戦・人数に応じた局数判定）
   */
  function advanceRound(isRenchan) {
    const numPerWind = (game.playerCount === 3) ? 3 : 4;
    const baseMaxRounds = (game.matchLength === 'hanchan') ? numPerWind * 2 : numPerWind;
    const returnScore = (game.playerCount === 3) ? 40000 : 30000;

    // 1. 飛び（ハコ割れ：0点未満）判定
    if (game.players.some(p => p.score < 0)) {
      showFinalGameSetModal('トビ終了（ハコ割れ）');
      return;
    }

    // 2. オーラス以降：親のあがりやめ（親が和了して連荘権を得て単独トップ＆返し点以上）
    const isOorasuOrLater = (game.roundNum >= baseMaxRounds - 1);
    const wasRyukyoku = !!game.ryukyokuReveal;
    if (isOorasuOrLater && isRenchan && !wasRyukyoku) {
      const oya = game.players[game.dealerIdx];
      const isOyaTop = game.players.every((p, idx) => idx === game.dealerIdx || oya.score > p.score);
      if (isOyaTop && oya.score >= returnScore) {
        showFinalGameSetModal('オーラス 親のあがりやめ');
        return;
      }
    }

    if (isRenchan) {
      game.honba += 1;
    } else {
      game.roundNum += 1;
      game.honba = 0;
      game.dealerIdx = (game.dealerIdx + 1) % game.playerCount;

      // 半荘戦で東場が終了した場合、南場へ移行
      if (game.matchLength === 'hanchan' && game.roundNum === numPerWind && game.roundWind === '1z') {
        game.roundWind = '2z';
        showGameToast('南入（ナンニュウ）！南場スタート', 'gold');
      }
    }

    // 3. 規定局数到達時の終了判定 / 西入（サドンデス）判定
    if (game.roundNum >= baseMaxRounds) {
      const topScore = Math.max(...game.players.map(p => p.score));
      const maxSuddenDeath = baseMaxRounds + numPerWind;
      if (topScore < returnScore && game.roundNum < maxSuddenDeath) {
        if (game.roundWind !== '3z') {
          game.roundWind = '3z';
          showGameToast(`西入（サドンデス）！${returnScore.toLocaleString()}点到達で終了`, 'gold');
        }
      } else {
        showFinalGameSetModal();
        return;
      }
    }

    startRound();
  }

  function getCurrentRoundLabel() {
    const windChar = game.roundWind === '3z' ? '西' : (game.roundWind === '2z' ? '南' : '東');
    const numPerWind = (game.playerCount === 3) ? 3 : 4;
    const localNum = (game.roundNum % numPerWind) + 1;
    return `${windChar}${localNum}局`;
  }

  function showAgariModal(winner, loserIdx, winTile, isTsumo, scoreRes, fxDelaySec) {
    const fx = fxDelaySec || 0; // v34: 「間」演出の間、モーダル内の段階演出を遅らせる
    if (!DOM.gameResultModal) return;
    hideAchievementsLines(); // M7: 和了モーダルに称号行は出さない

    DOM.resultModalTitle.textContent = isTsumo ? '🀄️ ツモ和了（ツモアガリ）！' : '🀄️ ロン和了（栄和）！';
    if (!fx) showCallout(isTsumo ? 'ツモ！' : 'ロン！', 'agari', winner.name); // v34: 「間」演出中はラベルが兼ねる
    if (winner.idx !== 0) showSpeech(winner.idx, 'agari');
    if (!isTsumo && loserIdx != null && loserIdx !== 0) showSpeech(loserIdx, 'dealIn');
    DOM.resultWinnerAvatar.textContent = winner.avatar;
    renderAvatar(DOM.resultWinnerAvatar, winner.idx); // M11: 和了者は画像アバターで表示
    DOM.resultWinnerName.textContent = winner.name;
    DOM.resultAgariType.textContent = isTsumo ? '門前清自摸和' : `放銃: ${PLAYER_NAMES[loserIdx]}`;

    if (DOM.resultHandLabel) DOM.resultHandLabel.textContent = '和了手牌'; // M12
    DOM.resultHandTiles.innerHTML = '';
    const fullHand = [...winner.hand];
    sortHand(fullHand);
    fullHand.forEach((t, i) => {
      const el = createTileDom(t, false);
      el.classList.add('toupai-reveal');
      el.style.animationDelay = `${fx + i * 0.025}s`;
      DOM.resultHandTiles.appendChild(el);
    });

    const winEl = createTileDom(winTile, false);
    winEl.classList.add('agari-tile', 'toupai-reveal');
    winEl.style.animationDelay = `${fx + fullHand.length * 0.025 + 0.08}s`;
    DOM.resultHandTiles.appendChild(winEl);

    // v33: ドラ・裏ドラは1枚ずつめくって見せる
    DOM.resultDoraTiles.innerHTML = '';
    game.doraIndicators.forEach((t, i) => {
      const el = createTileDom(t, true);
      el.classList.add('dora-flip');
      el.style.animationDelay = `${fx + 0.15 + i * 0.3}s`;
      DOM.resultDoraTiles.appendChild(el);
    });
    if (DOM.resultUraSection && DOM.resultUraTiles) {
      if (winner.isRiichi && game.uraDoraIndicators && game.uraDoraIndicators.length) {
        DOM.resultUraSection.style.display = '';
        DOM.resultUraTiles.innerHTML = '';
        const base = fx + 0.15 + game.doraIndicators.length * 0.3;
        game.uraDoraIndicators.forEach((t, i) => {
          const el = createTileDom(t, true);
          el.classList.add('dora-flip');
          el.style.animationDelay = `${base + i * 0.3}s`;
          DOM.resultUraTiles.appendChild(el);
        });
      } else {
        DOM.resultUraSection.style.display = 'none';
      }
    }

    DOM.resultYakuList.innerHTML = '';
    (scoreRes.yakuList || []).forEach((y, i) => {
      const li = document.createElement('li');
      li.className = 'yaku-badge-item yaku-stamp';
      li.style.animationDelay = `${fx + i * 0.14}s`;
      li.innerHTML = `<span class="yaku-name">${y.name}</span><span class="yaku-han">${y.isYakuman ? '役満' : `${y.han}翻`}</span>`;
      DOM.resultYakuList.appendChild(li);
    });

    // M4: 符の内訳を表示 (役満は符がないため非表示。ドラめくり・役スタンプと同じ fx 遅延で追従)
    renderFuBreakdown(DOM.resultFuSection, DOM.resultFuList, scoreRes, { delayBase: fx });

    // 点数は 0 → 確定値へカウントアップ表示 (最終値は必ず正確な値で止まる)
    if (fx > 0) {
      DOM.resultScorePoints.textContent = '0 点';
      setTimeout(() => animateScoreCount(DOM.resultScorePoints, scoreRes.totalPoints || 0), fx * 1000);
    } else {
      animateScoreCount(DOM.resultScorePoints, scoreRes.totalPoints || 0);
    }
    DOM.resultScoreRank.textContent = scoreRes.rankTitle || '和了';
    DOM.resultScoreDetails.textContent = scoreRes.isYakuman
      ? `${scoreRes.rankTitle || '役満'} (本場加算含む)`
      : `${scoreRes.han || 0}翻 ${scoreRes.fu || 0}符 (本場加算含む)`;

    // M5: パオ（責任払い）の注記
    if (scoreRes.pao && typeof scoreRes.pao.payer === 'number'
        && game.players[scoreRes.pao.payer] && scoreRes.pao.payer !== winner.idx) {
      DOM.resultScoreDetails.textContent += ` • パオ（${scoreRes.pao.yaku}）：${game.players[scoreRes.pao.payer].name}の責任払い`;
    }

    // 演出: ランクバッジをスケールインさせる (クラス付け直しで毎回再生)
    if (DOM.resultScoreRank) {
      DOM.resultScoreRank.classList.remove('rank-pop');
      void DOM.resultScoreRank.offsetWidth; // リフローでアニメをリスタート
      DOM.resultScoreRank.classList.add('rank-pop');
    }

    // 演出: 画面フラッシュ + 役満時は金色の強い演出 (光線)
    DOM.gameResultModal.classList.remove('agari-flash', 'yakuman-mode');
    void DOM.gameResultModal.offsetWidth;
    DOM.gameResultModal.classList.add('agari-flash');
    if (scoreRes.isYakuman) DOM.gameResultModal.classList.add('yakuman-mode');
    const modalEl = DOM.gameResultModal;
    setTimeout(() => { if (modalEl) modalEl.classList.remove('agari-flash'); }, 900);

    sfx('agari', !!scoreRes.isYakuman);

    DOM.gameResultModal.classList.remove('hidden');
  }

  function showRyukyokuModal(tenpais, notens) {
    if (!DOM.gameResultModal) return;
    hideAchievementsLines(); // M7: 流局モーダルに称号行は出さない

    DOM.resultModalTitle.textContent = '💨 流局（荒野流局）';
    DOM.resultWinnerAvatar.textContent = '⚖️';
    if (DOM.resultWinnerAvatar.removeAttribute) DOM.resultWinnerAvatar.removeAttribute('data-avatar-for'); // M11: 記号表示なので画像描画の対象外にする
    DOM.resultWinnerName.textContent = '牌山終了';
    DOM.resultAgariType.textContent = `テンパイ: ${tenpais.map(p => p.name).join(', ') || 'なし'}`;

    // M12: テンパイ者の手牌と待ちをモーダルにも並べる (ノーテン者は名前だけ)
    if (DOM.resultHandLabel) DOM.resultHandLabel.textContent = 'テンパイ手牌';
    DOM.resultHandTiles.innerHTML = '';
    game.players.forEach(p => {
      const row = document.createElement('div');
      row.className = 'result-tenpai-row';
      const isTenpai = tenpais.indexOf(p) !== -1;
      const nameEl = document.createElement('span');
      nameEl.className = 'result-tenpai-name';
      nameEl.textContent = `${p.name}：${isTenpai ? 'テンパイ' : 'ノーテン'}`;
      row.appendChild(nameEl);
      if (isTenpai) {
        const tiles = [...p.hand];
        sortHand(tiles);
        if (p.tsumoTile) tiles.push(p.tsumoTile);
        tiles.forEach(t => {
          const el = createTileDom(t, true);
          el.classList.add('reveal-tile');
          row.appendChild(el);
        });
        const w = document.createElement('span');
        w.className = 'result-waits-chip';
        w.textContent = revealWaitsText(p.idx);
        row.appendChild(w);
      }
      DOM.resultHandTiles.appendChild(row);
    });
    DOM.resultDoraTiles.innerHTML = '';
    if (DOM.resultUraSection) DOM.resultUraSection.style.display = 'none'; // v33: 裏ドラ欄は和了モーダル専用
    hideFuBreakdown(DOM.resultFuSection, DOM.resultFuList); // M4: 流局に符の内訳はない
    DOM.resultYakuList.innerHTML = '<li class="yaku-badge-item">ノーテン罰符授受（計3,000点）</li>';
    DOM.resultScorePoints.textContent = '流局';
    DOM.resultScoreRank.textContent = game.lastRoundRenchan ? '親連荘' : '親流れ';
    DOM.resultScoreDetails.textContent = `本場: ${game.honba} / 供託: ${game.riichiSticks * 1000}点`;

    DOM.gameResultModal.classList.remove('hidden');
  }

  function calcUmaOkaPoints(ranking, playerCount) {
    const returnPts = playerCount === 3 ? 40000 : 30000;
    const startPts = playerCount === 3 ? 35000 : 25000;
    const okaTotal = ((returnPts - startPts) * playerCount) / 1000; // 4人:+20, 3人:+15
    const umaTable = playerCount === 3 ? [20, 0, -20] : [30, 10, -10, -30];
    return ranking.map((p, rank) => {
      const base = (p.score - returnPts) / 1000;
      const uma = umaTable[rank] || 0;
      const oka = rank === 0 ? okaTotal : 0;
      const total = Math.round((base + uma + oka) * 10) / 10;
      return total;
    });
  }

  function showFinalGameSetModal(endReason) {
    bgm('stop'); // M9: 終局でBGMを止める
    const ranking = [...game.players].sort((a, b) => b.score - a.score);
    const umaOka = calcUmaOkaPoints(ranking, game.playerCount);

    // 対局成績を記録する (モーダル再表示で二重に数えない)
    let newlyUnlocked = [];
    if (!statsMatchCounted) {
      statsMatchCounted = true;
      const myRank = ranking.findIndex(p => p.idx === 0);
      bumpStats(s => {
        s.games += 1;
        if (myRank >= 0 && myRank < 4) s.rankCounts[myRank] += 1;
      });
      // M7: 連続トップを更新し、対局終了時の実績を判定する
      const ach = readAchievements();
      ach.topStreak = (myRank === 0) ? (ach.topStreak || 0) + 1 : 0;
      writeAchievements(ach);
      newlyUnlocked = updateAchievements(Object.assign({}, matchAch, { finished: true, topStreak: ach.topStreak }));
    }

    if (window.MahjongKifu) window.MahjongKifu.finishGame(game.players.map(p => p.score), ranking.findIndex(p => p.idx === 0) + 1);
    DOM.resultModalTitle.textContent = endReason ? `🏆 対局終了（${endReason}）` : '🏆 対局終了（終局）';
    DOM.resultWinnerAvatar.textContent = ranking[0].avatar;
    renderAvatar(DOM.resultWinnerAvatar, ranking[0].idx); // M11: 優勝者は画像アバターで表示
    DOM.resultWinnerName.textContent = `優勝: ${ranking[0].name}`;
    DOM.resultAgariType.textContent = `${game.playerCount}人打・${game.matchLength === 'tonpuu' ? '東風戦' : '半荘戦'} 完了（ウマ・オカ精算）`;

    if (DOM.resultHandLabel) DOM.resultHandLabel.textContent = '最終順位・精算'; // M12
    DOM.resultHandTiles.innerHTML = '';
    hideFuBreakdown(DOM.resultFuSection, DOM.resultFuList); // M4: 終局モーダルに符の内訳はない
    DOM.resultYakuList.innerHTML = ranking.map((p, rank) => {
      const pt = umaOka[rank];
      const ptStr = (pt >= 0 ? `+${pt.toFixed(1)}` : pt.toFixed(1));
      const ptClass = pt >= 0 ? 'pt-plus' : 'pt-minus';
      return `
      <li class="yaku-badge-item" style="justify-content: space-between;">
        <span>第${rank + 1}位: <span class="avatar-inline" data-avatar-for="${p.idx}">${p.avatar}</span> ${p.name}</span>
        <span><strong>${p.score.toLocaleString()}点</strong> <span class="final-pt ${ptClass}">(${ptStr})</span></span>
      </li>`;
    }).join('');
    setSeatAvatars(); // M11: 順位行のアバターも画像で表示

    DOM.resultScorePoints.textContent = `${ranking[0].score.toLocaleString()} 点`;
    DOM.resultScoreRank.textContent = 'ゲームセット';
    DOM.resultScoreDetails.textContent = ranking[0].idx === 0 ? 'お見事！勝利おめでとうございます！' : '惜しい！次回リベンジを果たしましょう！';

    // M7: 称号と今対局で新たに解除した実績を表示する
    if (DOM.resultTitleLine) {
      DOM.resultTitleLine.style.display = '';
      DOM.resultTitleLine.textContent = `🏅 称号：${currentTitle()}`;
    }
    if (DOM.resultNewAch) {
      if (newlyUnlocked.length > 0) {
        DOM.resultNewAch.style.display = '';
        DOM.resultNewAch.textContent = newlyUnlocked.map(d => `🎖 新たな実績「${d.title}」を獲得！`).join('　');
      } else {
        DOM.resultNewAch.style.display = 'none';
      }
    }

    game.matchOver = true;
    DOM.btnNextRound.textContent = '新規対局を開始する';
    DOM.gameResultModal.classList.remove('hidden');
  }

  function closeResultModal() {
    scoreCountToken++; // 進行中のカウントアップを打ち切る (閉じた後に書き換えない)
    if (DOM.gameResultModal) {
      DOM.gameResultModal.classList.add('hidden');
      DOM.gameResultModal.classList.remove('agari-flash', 'yakuman-mode');
    }
    if (DOM.btnNextRound) DOM.btnNextRound.textContent = '次の局へ進む';
  }

  function renderBoard() {
    const currentRoundLabel = getCurrentRoundLabel();

    if (DOM.gameRoundName) DOM.gameRoundName.textContent = currentRoundLabel;
    if (DOM.centerRoundText) DOM.centerRoundText.textContent = currentRoundLabel;
    if (DOM.gameHonbaBadge) DOM.gameHonbaBadge.textContent = `${game.honba}本場`;
    if (DOM.gameRiichiSticks) {
      DOM.gameRiichiSticks.textContent = `供託: ${game.riichiSticks * 1000}点`;
      // 演出: リーチ棒 (供託) が増えた瞬間だけバッジを弾ませる
      if (game.riichiSticks > game.riichiSticksShown) {
        DOM.gameRiichiSticks.classList.add('stick-pop');
        const sticksEl = DOM.gameRiichiSticks;
        setTimeout(() => { if (sticksEl) sticksEl.classList.remove('stick-pop'); }, 700);
      }
      game.riichiSticksShown = game.riichiSticks;
    }
    if (DOM.gameRemainingWall) DOM.gameRemainingWall.textContent = game.wall.length;

    // v34: 供託・本場を卓中央に点棒グラフィックで表示 (増減した時だけ再描画)
    if (DOM.tableSticks) {
      const key = `${game.riichiSticks}/${game.honba}`;
      if (game._sticksKey !== key) {
        game._sticksKey = key;
        DOM.tableSticks.innerHTML = '';
        for (let i = 0; i < game.riichiSticks && i < 6; i++) {
          const s = document.createElement('div');
          s.className = 'point-stick s1000';
          DOM.tableSticks.appendChild(s);
        }
        for (let i = 0; i < game.honba && i < 8; i++) {
          const s = document.createElement('div');
          s.className = 'point-stick s100';
          DOM.tableSticks.appendChild(s);
        }
      }
    }

    // ドラ表示牌 (最大5枠：開いたドラ＋未開放オレンジ背面)
    if (DOM.gameDoraTile) {
      DOM.gameDoraTile.innerHTML = '';
      for (let i = 0; i < 5; i++) {
        if (i < game.doraIndicators.length) {
          const indEl = createTileDom(game.doraIndicators[i], true);
          if (game.kanDoraFlipPending && i === game.doraIndicators.length - 1) {
            indEl.classList.add('dora-flip-in');
          }
          DOM.gameDoraTile.appendChild(indEl);
        } else {
          const backEl = document.createElement('div');
          backEl.className = 'dora-slot-back';
          DOM.gameDoraTile.appendChild(backEl);
        }
      }
      game.kanDoraFlipPending = false;
    }

    // 卓上の牌山（壁牌）残数に応じて描画
    renderTableWalls();

    // ターン表示 & 中央コンパスユニットのアクティブ辺
    if (DOM.turnIndicator) {
      DOM.turnIndicator.textContent = `${PLAYER_NAMES[game.currentTurn]} の手番`;
      DOM.turnIndicator.className = `turn-indicator ${game.currentTurn === 0 ? 'turn-jibun' : ''}`;
    }
    if (DOM.centerCompassBox) {
      DOM.centerCompassBox.classList.remove('compass-turn-0', 'compass-turn-1', 'compass-turn-2', 'compass-turn-3');
      DOM.centerCompassBox.classList.add(`compass-turn-${game.currentTurn}`);
    }
    renderLastDiscardBadge();

    // 自風バッジ表示（親は赤バッジ .is-oya）
    const kazeMap = { '1z': '東', '2z': '南', '3z': '西', '4z': '北' };
    const setKaze = (el, p) => {
      if (!el || !p) return;
      el.textContent = kazeMap[p.seatWind] || '東';
      el.classList.toggle('is-oya', p.seatWind === '1z');
    };
    setKaze(DOM.kazeJibun, game.players[0]);
    setKaze(DOM.kazeShimocha, game.players[1]);
    setKaze(DOM.kazeToimen, game.players[2]);
    setKaze(DOM.kazeKamicha, game.players[3]);

    const hudKazeIds = ['hudKazeJibun', 'hudKazeShimocha', 'hudKazeToimen', 'hudKazeKamicha'];
    const hudScoreIds = ['hudScoreJibun', 'hudScoreShimocha', 'hudScoreToimen', 'hudScoreKamicha'];
    game.players.forEach((p, idx) => {
      if (!p) return;
      const hk = document.getElementById(hudKazeIds[idx]);
      if (hk) {
        hk.textContent = kazeMap[p.seatWind] || '東';
        hk.classList.toggle('is-oya', p.seatWind === '1z');
      }
      const hs = document.getElementById(hudScoreIds[idx]);
      if (hs) hs.textContent = p.score.toLocaleString();
    });

    // スコア
    if (DOM.scoreJibun && game.players[0]) DOM.scoreJibun.textContent = game.players[0].score.toLocaleString();
    if (DOM.scoreShimocha && game.players[1]) DOM.scoreShimocha.textContent = game.players[1].score.toLocaleString();
    if (DOM.scoreToimen && game.players[2]) DOM.scoreToimen.textContent = game.players[2].score.toLocaleString();
    if (DOM.scoreKamicha && game.players[3]) DOM.scoreKamicha.textContent = game.players[3].score.toLocaleString();

    // v33: スコアが前回描画から変わっていたら増減ポップを出す
    try {
      if (!game._dispScores) game._dispScores = {};
      game.players.forEach((p, i) => {
        const prev = game._dispScores[i];
        if (typeof prev === 'number' && prev !== p.score) showScoreDelta(i, p.score - prev);
        game._dispScores[i] = p.score;
      });
    } catch (e) { /* ignore */ }

    // M13: 順位・点差表示とオーラスの持続表示
    updateRankGapDisplay();
    updateFinalRoundDisplay();

    // リーチフラグ
    if (DOM.riichiFlagJibun && game.players[0]) DOM.riichiFlagJibun.style.display = game.players[0].isRiichi ? 'inline-block' : 'none';
    if (DOM.riichiFlagShimocha && game.players[1]) DOM.riichiFlagShimocha.style.display = game.players[1].isRiichi ? 'inline-block' : 'none';
    if (DOM.riichiFlagToimen && game.players[2]) DOM.riichiFlagToimen.style.display = game.players[2].isRiichi ? 'inline-block' : 'none';
    if (DOM.riichiFlagKamicha && game.players[3]) DOM.riichiFlagKamicha.style.display = game.players[3].isRiichi ? 'inline-block' : 'none';

    // M3: 他家リーチ中は卓の縁に薄い赤ビネットを持続表示
    updateRiichiVignette();

    // M9: リーチ中はBGMを緊張版に、解けたら対局用に戻す
    updateBgmMode();

    // 透明牌モードの卓クラス反映
    if (DOM.mahjongTableMat) {
      DOM.mahjongTableMat.classList.toggle('clear-mode-active', !!game.rules.clearMode);
    }

    // 河の描画
    renderKawa(0, DOM.kawaJibun);
    if (game.playerCount > 1) renderKawa(1, DOM.kawaShimocha);
    if (game.playerCount > 2) renderKawa(2, DOM.kawaToimen);
    if (game.playerCount > 3) renderKawa(3, DOM.kawaKamicha);

    // 敵手牌
    if (game.playerCount > 1) renderEnemyHand(1, DOM.handShimocha);
    if (game.playerCount > 2) renderEnemyHand(2, DOM.handToimen);
    if (game.playerCount > 3) renderEnemyHand(3, DOM.handKamicha);
    if (game.playerCount > 1) renderEnemyMelds(1, DOM.meldsShimocha);
    if (game.playerCount > 2) renderEnemyMelds(2, DOM.meldsToimen);
    if (game.playerCount > 3) renderEnemyMelds(3, DOM.meldsKamicha);

    // 自分手牌
    renderPlayerHand();

    // 手番の座席プレートを光らせる
    const seatOrder = ['seat-jibun', 'seat-shimocha', 'seat-toimen', 'seat-kamicha'];
    document.querySelectorAll('.table-seat').forEach(el => {
      if (el.classList.contains(seatOrder[game.currentTurn])) el.classList.add('seat-active');
      else el.classList.remove('seat-active');
    });

    // 配牌モーションは最初の描画だけ
    game.dealPending = false;

    // Three.js 3D卓の状態同期
    if (window.Mahjong3D && typeof window.Mahjong3D.syncState === 'function') {
      window.Mahjong3D.syncState({
        playerCount: game.playerCount,
        currentTurn: game.currentTurn,
        roundLabel: getCurrentRoundLabel(),
        honba: game.honba || 0,
        wallCount: game.wall ? game.wall.length : 0,
        gateSeat: typeof game.gateOffset === 'number' ? game.gateOffset : 0,
        diceSum: game.diceSum || 7,
        doraIndicators: game.doraIndicators || [],
        riichiSticks: game.riichiSticks,
        clearMode: !!(game.rules && game.rules.clearMode),
        ryukyokuReveal: game.ryukyokuReveal,
        justDiscarded: game.justDiscarded,
        players: game.players
      });
    }
  }

  function renderPlayerHand() {
    const player = game.players[0];
    if (!DOM.jibunHandTiles || !player) return;

    DOM.jibunHandTiles.innerHTML = '';
    DOM.jibunTsumoTile.innerHTML = '';

    player.hand.forEach((tile, idx) => {
      const tileEl = createTileDom(tile, false);
      if (game.rules.clearMode) {
        const isClr = (Array.isArray(player.handClear) && player.handClear.length > idx) ? player.handClear[idx] : true;
        tileEl.classList.add(isClr ? 'tile-clear' : 'tile-opaque');
      }
      // 配牌モーション: 局の最初だけ1枚ずつ順に配られる
      if (game.dealPending) {
        tileEl.classList.add('deal-in');
        tileEl.style.animationDelay = `${idx * 45}ms`;
      }
      if (game.selectedTile && game.selectedTile.source === 'hand' && game.selectedTile.index === idx) {
        tileEl.classList.add('tile-selected');
      }
      tileEl.addEventListener('click', () => {
        // リーチ中はツモ切りのみ。ただし宣言直後 (宣言打牌前) は手牌からも切れる
        if (game.currentTurn === 0 && (!player.isRiichi || player.ippatsuDeclarationPending)) {
          handlePlayerTileClick('hand', idx, tile);
        }
      });
      DOM.jibunHandTiles.appendChild(tileEl);
    });

    if (player.tsumoTile) {
      const tsumoEl = createTileDom(player.tsumoTile, false);
      if (game.rules.clearMode) {
        tsumoEl.classList.add(player.tsumoClear !== false ? 'tile-clear' : 'tile-opaque');
      }
      tsumoEl.classList.add('tsumo-highlight');
      if (game.selectedTile && game.selectedTile.source === 'tsumo') {
        tsumoEl.classList.add('tile-selected');
      }
      // ツモモーション: 新しく引いた牌だけ山側から滑り込む
      if (player.lastDrawSeq && player.lastDrawSeq !== player.drawSeqRendered) {
        tsumoEl.classList.add('tsumo-slide-in');
        player.drawSeqRendered = player.lastDrawSeq;
      }
      tsumoEl.addEventListener('click', () => {
        if (game.currentTurn === 0) {
          handlePlayerTileClick('tsumo', 0, player.tsumoTile);
        }
      });
      DOM.jibunTsumoTile.appendChild(tsumoEl);
    }

    if (DOM.btnQuickTsumogiri) {
      DOM.btnQuickTsumogiri.disabled = !(game.currentTurn === 0 && player.tsumoTile && !game.roundOver);
    }
    if (DOM.furitenBadge) {
      DOM.furitenBadge.style.display = isFuritenNow(player) ? 'inline-flex' : 'none';
    }

    if (DOM.jibunMelds) {
      DOM.jibunMelds.innerHTML = '';
      player.melds.forEach(m => {
        const meldWrap = document.createElement('div');
        meldWrap.className = 'meld-group';
        if (m.type === 'ankan' && m.tiles.length === 4) {
          const back1 = document.createElement('div');
          back1.className = 'mj-tile tile-sm tile-back';
          meldWrap.appendChild(back1);
          meldWrap.appendChild(createTileDom(m.tiles[1], true));
          meldWrap.appendChild(createTileDom(m.tiles[2], true));
          const back2 = document.createElement('div');
          back2.className = 'mj-tile tile-sm tile-back';
          meldWrap.appendChild(back2);
        } else {
          let sideIdx = 0;
          if (m.type !== 'chi' && typeof m.from === 'number') {
            const diff = (m.from - 0 + game.playerCount) % game.playerCount;
            if (game.playerCount === 3) {
              sideIdx = diff === 2 ? 0 : m.tiles.length - 1;
            } else {
              sideIdx = diff === 3 ? 0 : (diff === 2 ? 1 : m.tiles.length - 1);
            }
          }
          m.tiles.forEach((t, mIdx) => {
            const tileEl = createTileDom(t, true);
            if (mIdx === sideIdx) tileEl.classList.add('meld-sideways');
            meldWrap.appendChild(tileEl);
          });
        }
        DOM.jibunMelds.appendChild(meldWrap);
      });
      appendKitaTiles(player, DOM.jibunMelds);
    }

    // M12: 流局時は自分のテンパイ/ノーテンも手牌に札を付ける (手牌自体は元から表向き)
    if (game.ryukyokuReveal) {
      const badge = document.createElement('div');
      const isTenpai = isRyukyokuTenpaiRevealed(0);
      badge.className = 'reveal-badge ' + (isTenpai ? 'reveal-badge-tenpai' : 'reveal-badge-noten');
      badge.textContent = isTenpai ? `🎯 テンパイ ${revealWaitsText(0)}` : 'ノーテン';
      DOM.jibunHandTiles.appendChild(badge);
    }
  }

  // 北抜きした牌 (サンマ) を副露の横に並べて見せる
  function appendKitaTiles(player, container) {
    const n = (player && player.kitaCount) || 0;
    if (!container || n <= 0) return;
    const wrap = document.createElement('div');
    wrap.className = 'meld-group kita-group';
    for (let i = 0; i < n; i++) wrap.appendChild(createTileDom('4z', true));
    container.appendChild(wrap);
  }

  function renderEnemyHand(playerIdx, container) {
    if (!container) return;
    const player = game.players[playerIdx];
    if (!player) return;
    container.innerHTML = '';
    if (container.classList) {
      container.classList.remove('reveal-tenpai');
      container.classList.remove('reveal-noten');
    }
    const totalCount = player.hand.length + (player.tsumoTile ? 1 : 0);

    // M12: 流局時はテンパイ者の手牌を表向きに開く (待ち牌つき)
    if (isRyukyokuTenpaiRevealed(playerIdx)) {
      if (container.classList) container.classList.add('reveal-tenpai');
      const tiles = [...player.hand];
      sortHand(tiles);
      if (player.tsumoTile) tiles.push(player.tsumoTile);
      tiles.forEach((t, i) => {
        const el = createTileDom(t, true);
        el.classList.add('reveal-tile');
        el.style.animationDelay = `${i * 0.04}s`;
        container.appendChild(el);
      });
      const waitsEl = document.createElement('div');
      waitsEl.className = 'reveal-waits';
      waitsEl.textContent = `🎯 テンパイ ${revealWaitsText(playerIdx)}`;
      container.appendChild(waitsEl);
      return;
    }

    const isClearMode = !!game.rules.clearMode;
    for (let i = 0; i < totalCount; i++) {
      let el;
      const isTsumoSlot = (player.tsumoTile && i === totalCount - 1);
      const tileCode = isTsumoSlot ? player.tsumoTile : player.hand[i];
      const isClr = isTsumoSlot
        ? (player.tsumoClear !== false)
        : ((Array.isArray(player.handClear) && player.handClear.length > i) ? player.handClear[i] : true);

      if (isClearMode && isClr && tileCode) {
        // 透明牌モード: 透明な牌は相手からも表向きに透けて見える
        el = createTileDom(tileCode, true);
        el.classList.add('tile-clear', 'enemy-clear-tile');
      } else {
        el = document.createElement('div');
        el.className = 'mj-tile tile-back' + (isClearMode ? ' tile-opaque-back' : '');
      }
      // 左右の家の牌は本人の方を向く (右の家=+90° / 左の家=-90°)
      if (playerIdx === 1 || playerIdx === 3) el.classList.add(`back-seat-${playerIdx}`);
      // 配牌モーション
      if (game.dealPending) {
        el.classList.add('deal-in');
        el.style.animationDelay = `${i * 45}ms`;
      }
      // ツモモーション: その家が引いた直後だけ最後の1枚が滑り込む
      if (i === totalCount - 1 && player.lastDrawSeq && player.lastDrawSeq !== player.drawSeqRendered) {
        el.classList.add('back-slide-in');
        player.drawSeqRendered = player.lastDrawSeq;
      }
      container.appendChild(el);
    }

    // M12: 流局時のノーテン者は伏せたまま「ノーテン」札だけ付ける
    if (game.ryukyokuReveal) {
      if (container.classList) container.classList.add('reveal-noten');
      const notenEl = document.createElement('div');
      notenEl.className = 'reveal-noten-label';
      notenEl.textContent = 'ノーテン';
      container.appendChild(notenEl);
    }
  }

  // 敵の副露 (鳴き) を専用枠に描画する。暗槓は両端を伏せる
  function renderEnemyMelds(playerIdx, container) {
    if (!container) return;
    if (document.body.classList.contains('webgl-3d-active')) {
      container.innerHTML = '';
      return;
    }
    const player = game.players[playerIdx];
    if (!player) return;
    container.innerHTML = '';
    player.melds.forEach(m => {
      const meldWrap = document.createElement('div');
      meldWrap.className = 'meld-group';
      if (m.type === 'ankan' && m.tiles.length === 4) {
        const back1 = document.createElement('div');
        back1.className = 'mj-tile tile-sm tile-back';
        meldWrap.appendChild(back1);
        meldWrap.appendChild(createTileDom(m.tiles[1], true));
        meldWrap.appendChild(createTileDom(m.tiles[2], true));
        const back2 = document.createElement('div');
        back2.className = 'mj-tile tile-sm tile-back';
        meldWrap.appendChild(back2);
      } else {
        let sideIdx = 0;
        if (m.type !== 'chi' && typeof m.from === 'number') {
          const diff = (m.from - playerIdx + game.playerCount) % game.playerCount;
          if (game.playerCount === 3) {
            sideIdx = diff === 2 ? 0 : m.tiles.length - 1;
          } else {
            sideIdx = diff === 3 ? 0 : (diff === 2 ? 1 : m.tiles.length - 1);
          }
        }
        m.tiles.forEach((t, mIdx) => {
          const el = createTileDom(t, true);
          if (mIdx === sideIdx) el.classList.add('meld-sideways');
          meldWrap.appendChild(el);
        });
      }
      container.appendChild(meldWrap);
    });
    appendKitaTiles(player, container);
  }

  function renderKawa(playerIdx, container) {
    if (!container) return;
    const player = game.players[playerIdx];
    if (!player) return;
    container.innerHTML = '';

    // 左右の河は6枚ごとのチャンク (列) に分けて描く (6枚折り返しレイアウト)
    const sideSeat = (playerIdx === 1 || playerIdx === 3);
    let chunkEl = null;
    let inChunk = 0;

    player.kawa.forEach((item, i) => {
      const tileEl = createTileDom(item.tile, true);
      if (game.rules.clearMode) {
        tileEl.classList.add(item.isClear !== false ? 'tile-clear' : 'tile-opaque');
      }
      // 捨て牌は打った本人の方を向く (下家=右向き90° / 対面=180° / 上家=-90°)
      if (playerIdx > 0) tileEl.classList.add(`kawa-seat-${playerIdx}`);
      if (item.isRiichi) tileEl.classList.add('is-riichi-tile');
      if (item.isCalled) tileEl.classList.add('tile-called');
      if (item.called) tileEl.classList.add('kawa-called');
      if (item.isTsumogiri) tileEl.classList.add('kawa-tsumogiri');
      tileEl.setAttribute('data-tile-code', normTileCode(item.tile));
      // 鳴き・ロン応答待ちの対象牌は光らせ続ける (再描画されても維持)
      const pa = game.pendingActions;
      if (pa && pa.type === 'discard' && pa.discarderIdx === playerIdx && i === player.kawa.length - 1) {
        tileEl.classList.add('kawa-call-target');
      }
      // 演出: 打たれた直後の最新牌だけ、打牌者の方向から滑り込む登場アニメを付ける
      // (renderBoard の再構築方式に合わせたクラス方式。初回描画時のみ・再生は1回だけ)
      const jd = game.justDiscarded;
      if (jd && !jd.rendered && jd.playerIdx === playerIdx && i === player.kawa.length - 1) {
        tileEl.classList.add('kawa-just-placed', `kawa-drop-${playerIdx}`);
        if (item.isRiichi) tileEl.classList.add('riichi-declare-drop');
        jd.rendered = true;
      }
      // 最新の捨て牌マーカー (次の打牌まで残る)
      if (jd && jd.playerIdx === playerIdx && i === player.kawa.length - 1) {
        tileEl.classList.add('kawa-latest');
      }
      if (sideSeat) {
        if (!chunkEl || inChunk >= 6) {
          chunkEl = document.createElement('div');
          chunkEl.classList.add('kawa-chunk');
          container.appendChild(chunkEl);
          inChunk = 0;
        }
        const slot = document.createElement('div');
        slot.className = 'kawa-tile-slot side-slot' + (item.isRiichi ? ' is-riichi-slot' : '');
        slot.appendChild(tileEl);
        chunkEl.appendChild(slot);
        inChunk++;
      } else {
        const slot = document.createElement('div');
        slot.className = 'kawa-tile-slot flat-slot' + (item.isRiichi ? ' is-riichi-slot' : '');
        slot.appendChild(tileEl);
        container.appendChild(slot);
      }
    });
  }

  function updatePlayerAssist() {
    if (!game.isAssisting || !DOM.gameAssistBar) return;
    const player = game.players[0];
    if (!player) return;
    const fullHand = player.tsumoTile ? [...player.hand, player.tsumoTile] : [...player.hand];

    const shanten = window.calculateShanten ? window.calculateShanten(fullHand, player.melds.length) : 99;

    if (shanten === -1) {
      DOM.gameAssistShanten.textContent = '和了（アガリ）形完成！';
      DOM.gameAssistShanten.style.background = '#dc2626';
      DOM.gameAssistWaits.innerHTML = 'ツモまたはロンボタンを押してください';
    } else if (shanten === 0) {
      DOM.gameAssistShanten.textContent = '🎯 テンパイ中！';
      DOM.gameAssistShanten.style.background = '#10b981';

      if (window.analyzeWaits) {
        const waitRes = window.analyzeWaits(player.hand, player.melds.length);
        const waits = (waitRes && Array.isArray(waitRes.waits)) ? waitRes.waits : [];
        if (waits.length > 0) {
          DOM.gameAssistWaits.innerHTML = '待ち牌: ' + waits.map(w => {
            const def = window.TILE_DEFS ? window.TILE_DEFS[w.tile] : null;
            const label = def ? def.label : w.tile;
            return `<span class="assist-wait-chip">${label} (${w.remaining}枚)</span>`;
          }).join(' ');
        } else {
          DOM.gameAssistWaits.textContent = '待ち牌: なし';
        }
      }
    } else {
      DOM.gameAssistShanten.textContent = `${shanten} 向聴（シャンテン）`;
      DOM.gameAssistShanten.style.background = '#047857';
      DOM.gameAssistWaits.textContent = '手牌をタップして打牌してください';
    }
  }

  function clearTileSelection() {
    game.selectedTile = null;
    document.querySelectorAll('.tile-selected').forEach(el => el.classList.remove('tile-selected'));
    document.querySelectorAll('.tile-same-highlight').forEach(el => el.classList.remove('tile-same-highlight'));
    if (DOM.tileWaitPopover) {
      DOM.tileWaitPopover.style.display = 'none';
      DOM.tileWaitPopover.innerHTML = '';
    }
  }

  function countVisibleTile(normCode) {
    let used = 0;
    const p0 = game.players[0];
    if (p0) {
      p0.hand.forEach(t => { if (normTileCode(t) === normCode) used++; });
      if (p0.tsumoTile && normTileCode(p0.tsumoTile) === normCode) used++;
    }
    game.players.forEach((p, idx) => {
      if (game.rules.clearMode && idx !== 0) {
        p.hand.forEach((t, hi) => {
          const isClr = (Array.isArray(p.handClear) && p.handClear.length > hi) ? p.handClear[hi] : true;
          if (isClr && normTileCode(t) === normCode) used++;
        });
        if (p.tsumoTile && p.tsumoClear !== false && normTileCode(p.tsumoTile) === normCode) used++;
      }
      p.kawa.forEach(item => { if (normTileCode(item.tile) === normCode) used++; });
      p.melds.forEach(m => m.tiles.forEach(t => { if (normTileCode(t) === normCode) used++; }));
      if (p.kitaCount && normCode === '4z') used += p.kitaCount;
    });
    (game.doraIndicators || []).forEach(t => { if (normTileCode(t) === normCode) used++; });
    return Math.max(0, 4 - used);
  }

  function highlightSameTiles(tile) {
    document.querySelectorAll('.tile-same-highlight').forEach(el => el.classList.remove('tile-same-highlight'));
    const code = normTileCode(tile);
    document.querySelectorAll(`.kawa-board [data-tile-code="${code}"]`).forEach(el => {
      el.classList.add('tile-same-highlight');
    });
  }

  function updateTileWaitPopover(selectedTile) {
    if (!DOM.tileWaitPopover) return;
    const player = game.players[0];
    if (!player) return;
    const fullHand = player.tsumoTile ? [...player.hand, player.tsumoTile] : [...player.hand];
    const idx = fullHand.indexOf(selectedTile);
    if (idx === -1) { DOM.tileWaitPopover.style.display = 'none'; return; }
    const remain = [...fullHand];
    remain.splice(idx, 1);

    const s = window.calculateShanten ? window.calculateShanten(remain, player.melds.length) : 99;
    if (s === 0 && window.analyzeWaits) {
      const res = window.analyzeWaits(remain, player.melds.length);
      const waits = (res && Array.isArray(res.waits)) ? res.waits : [];
      if (waits.length > 0) {
        DOM.tileWaitPopover.innerHTML = '<span class="wait-pop-label">切ると待ち:</span>';
        waits.forEach(w => {
          const item = document.createElement('span');
          item.className = 'wait-pop-item';
          item.appendChild(createTileDom(w.tile, true));
          const rem = countVisibleTile(normTileCode(w.tile));
          const cnt = document.createElement('span');
          cnt.className = 'wait-pop-count';
          cnt.textContent = `残${rem}`;
          item.appendChild(cnt);
          DOM.tileWaitPopover.appendChild(item);
        });
        DOM.tileWaitPopover.style.display = 'flex';
        return;
      }
    }
    if (player.ippatsuDeclarationPending) {
      DOM.tileWaitPopover.innerHTML = '<span class="wait-pop-warn">⚠️ この牌を切るとノーテン（リーチ不可）</span>';
      DOM.tileWaitPopover.style.display = 'flex';
      return;
    }
    DOM.tileWaitPopover.style.display = 'none';
  }

  function handlePlayerTileClick(source, index, tile) {
    if (game.roundOver || game.currentTurn !== 0) return;
    const isTsumogiri = (source === 'tsumo');
    if (!game.twoTapDiscard) {
      clearTileSelection();
      handleDiscardTile(0, tile, isTsumogiri);
      return;
    }
    if (game.selectedTile && game.selectedTile.source === source && game.selectedTile.index === index) {
      clearTileSelection();
      handleDiscardTile(0, tile, isTsumogiri);
      return;
    }
    game.selectedTile = { source, index, tile };
    sfx('select');
    document.querySelectorAll('#jibunHandTiles .mj-tile, #jibunTsumoTile .mj-tile').forEach(el => {
      el.classList.remove('tile-selected');
    });
    if (source === 'tsumo') {
      const el = DOM.jibunTsumoTile && DOM.jibunTsumoTile.firstElementChild;
      if (el) el.classList.add('tile-selected');
    } else {
      const el = DOM.jibunHandTiles && DOM.jibunHandTiles.children[index];
      if (el) el.classList.add('tile-selected');
    }
    highlightSameTiles(tile);
    updateTileWaitPopover(tile);
  }

  function hideActionBar() {
    if (DOM.actionBarContext) {
      DOM.actionBarContext.style.display = 'none';
      DOM.actionBarContext.innerHTML = '';
    }
    document.querySelectorAll('.kawa-call-target').forEach(el => el.classList.remove('kawa-call-target'));
    document.querySelectorAll('.btn-chi-choice').forEach(el => el.remove());
    if (DOM.gameActionBar) {
      DOM.gameActionBar.style.display = 'none';
      DOM.btnActionRon.style.display = 'none';
      DOM.btnActionTsumo.style.display = 'none';
      DOM.btnActionRiichi.style.display = 'none';
      DOM.btnActionPon.style.display = 'none';
      DOM.btnActionChi.style.display = 'none';
      DOM.btnActionKan.style.display = 'none';
      if (DOM.btnActionKita) DOM.btnActionKita.style.display = 'none';
      if (DOM.btnActionRyukyoku) DOM.btnActionRyukyoku.style.display = 'none';
    }
  }

  function createTileDom(tileKey, isSmall) {
    const wrap = document.createElement('div');
    wrap.innerHTML = window.renderTileHtml ? window.renderTileHtml(tileKey, { isSmall }) : `<div class="mj-tile">${tileKey}</div>`;
    return wrap.firstElementChild;
  }

  function calcScoreSafe(input) {
    if (window.calculateScore) {
      try {
        const merged = {
          ...input,
          options: { kuitan: game.rules.kuitan, ...(input.options || {}) }
        };
        return window.calculateScore(merged);
      } catch (err) {
        console.error('Score calculation error:', err);
      }
    }
    // フォールバックも calculateScore と同じ返却形式にそろえる
    return {
      isAgari: true,
      isYakuman: false,
      rankTitle: '満貫',
      yakuList: [{ name: '満貫', han: 4 }],
      han: 4,
      fu: 40,
      totalPoints: 8000,
      points: { total: 8000, ron: 8000, oyaTsumo: 4000, koTsumo: 2000, honbaBonus: 0 },
      honbaBonus: 0
    };
  }

  function countPlayerDora(player, handTiles, indicators) {
    const meldTiles = (player && Array.isArray(player.melds))
      ? player.melds.flatMap(m => (m && Array.isArray(m.tiles)) ? m.tiles : [])
      : [];
    return countDora([...(handTiles || []), ...meldTiles], indicators);
  }

  function countDora(tiles, indicators) {
    let count = 0;
    indicators.forEach(ind => {
      const target = getNextDoraTile(ind);
      tiles.forEach(t => {
        const raw = window.normalizeTile ? window.normalizeTile(t) : t;
        if (raw === target) count++;
      });
    });
    // 赤ドラは表示牌の枚数に関わらず1枚につき1つ
    tiles.forEach(t => {
      if (t.endsWith('r')) count++;
    });
    return count;
  }

  function getNextDoraTile(ind) {
    const raw = window.normalizeTile ? window.normalizeTile(ind) : ind;
    const suit = raw[1];
    const num = parseInt(raw[0], 10);
    if (suit === 'z') {
      if (num <= 4) return `${(num % 4) + 1}z`;
      return `${((num - 5 + 1) % 3) + 5}z`;
    }
    // 3人麻雀で1mの次は9m
    if (game.playerCount === 3 && suit === 'm') {
      return (num === 1) ? '9m' : '1m';
    }
    return `${(num % 9) + 1}${suit}`;
  }

  function normTileCode(t) {
    return window.normalizeTile ? window.normalizeTile(t) : t;
  }

  /**
   * 状況役の options を組み立てる (ダブルリーチ / 海底 / 河底 / 嶺上 / 天和・地和)
   * 一発は player.ippatsu がそのまま options.isIppatsu として各呼び出し側で渡される
   */
  function buildSituationalOptions(player, isTsumo) {
    const opts = { isDoubleRiichi: !!player.isDoubleRiichi };
    if (isTsumo) {
      opts.isRinshan = !!player.lastDrawWasRinshan;
      opts.isHaitei = !player.lastDrawWasRinshan && game.wall.length === 0;
      if (game.discardSeq === 0) {
        // 誰も打牌していない最初のツモ和了
        if (player.seatWind === '1z') opts.isTenhou = true;
        else opts.isChiihou = true;
      }
    } else {
      opts.isHoutei = game.wall.length === 0;
    }
    return opts;
  }

  /**
   * テンパイ時の待ち牌一覧 (正規化済みコード)。テンパイでなければ空配列
   */
  function getWaitTiles(player) {
    if (!window.analyzeWaits) return [];
    const res = window.analyzeWaits(player.hand, player.melds.length);
    if (!res || !res.isTenpai || !Array.isArray(res.waits)) return [];
    return res.waits.map(w => w.tile);
  }

  /**
   * M12: 流局時のテンパイ公開情報 (テンパイ者の席番号と待ち牌・残り枚数)
   * analyzeWaits が無ければ待ちは空のまま席番号だけを返す。不正値でも落ちない。
   */
  function buildRyukyokuReveal(tenpaiPlayers) {
    const reveal = { tenpaiIdx: [], waitsByIdx: {} };
    if (!Array.isArray(tenpaiPlayers)) return reveal;
    tenpaiPlayers.forEach(p => {
      if (!p || typeof p.idx !== 'number') return;
      reveal.tenpaiIdx.push(p.idx);
      let waits = [];
      try {
        const res = window.analyzeWaits ? window.analyzeWaits(p.hand, (p.melds || []).length) : null;
        if (res && res.isTenpai && Array.isArray(res.waits)) waits = res.waits;
      } catch (e) { waits = []; }
      reveal.waitsByIdx[p.idx] = waits.map(w => ({ tile: w.tile, remaining: w.remaining || 0 }));
    });
    return reveal;
  }

  function isRyukyokuTenpaiRevealed(playerIdx) {
    return !!(game.ryukyokuReveal && Array.isArray(game.ryukyokuReveal.tenpaiIdx) &&
      game.ryukyokuReveal.tenpaiIdx.indexOf(playerIdx) !== -1);
  }

  // M12: 待ち牌の表示文 (例: 待ち: 5萬(2枚) 8筒(1枚)。待ちが無ければ「待ち: —」)
  function revealWaitsText(playerIdx) {
    const waits = (game.ryukyokuReveal && game.ryukyokuReveal.waitsByIdx)
      ? game.ryukyokuReveal.waitsByIdx[playerIdx] : null;
    if (!waits || waits.length === 0) return '待ち: —';
    const chips = waits.map(w => {
      const def = window.TILE_DEFS ? window.TILE_DEFS[w.tile] : null;
      const label = def ? def.label : w.tile;
      return `${label}(${w.remaining}枚)`;
    }).join(' ');
    return `待ち: ${chips}`;
  }

  /**
   * 現在フリテンかどうか
   * (a) 捨て牌フリテン: 自分の河に自分の待ち牌がある
   * (b) 同巡内見逃しフリテン: tempFuriten (自分の次のツモで解除)
   * (c) リーチ後見逃しフリテン: riichiFuriten (その局ずっと)
   */
  function isFuritenNow(player) {
    let result = !!(player.tempFuriten || player.riichiFuriten);
    if (!result) {
      const waits = getWaitTiles(player);
      if (waits.length > 0) {
        const kawaSet = new Set(player.kawa.map(k => normTileCode(k.tile)));
        result = waits.some(w => kawaSet.has(w));
      }
    }
    player.furiten = result; // 旧フラグも同期しておく
    return result;
  }

  function showGameToast(msg, color = 'green') {
    // 対局中のポップアップ通知がテンポの妨げになるため、3D対局中は表示しない
    if (document.body.classList.contains('fs-mode')) return;
    const toast = document.createElement('div');
    toast.className = `game-toast toast-${color}`;
    toast.textContent = msg;
    // 読み上げ対応 (疑似DOM等の setAttribute が無い環境では素通り)
    if (typeof toast.setAttribute === 'function') {
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
    }
    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 1800);
  }

  // ================= 全画面表示 (スマホ向け) =================
  // Fullscreen API の対象は #tab-game ではなく documentElement:
  // 結果・副露などのモーダルは #tab-game の外 (body 直下) にあるため、
  // #tab-game を全画面化すると対局中のモーダルが表示できなくなる。
  // iPhone Safari は要素の Fullscreen API に非対応なので、その場合は
  // body.fs-mode による疑似全画面 (CSS) にフォールバックする。
  // API が存在しない環境 (テストハーネス等) でも例外を出さないよう全てガードする。
  function fsApiElement() {
    const el = document.documentElement;
    if (!el) return null;
    if (typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function') return el;
    return null;
  }

  function fsCurrentElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function isFsMode() {
    return !!(document.body && document.body.classList && document.body.classList.contains('fs-mode'));
  }

  function isFullscreenActive() {
    return !!fsCurrentElement() || isFsMode();
  }

  function syncFullscreenBtn() {
    if (!DOM.btnFullscreen) return;
    const on = !!fsCurrentElement();
    DOM.btnFullscreen.textContent = on ? '⛶ OS全画面: ON' : '⛶ OS全画面';
    DOM.btnFullscreen.classList.toggle('active', on);
  }

  const discardPopTimers = {};
  function showSeatDiscardPop(playerIdx, tile, isTsumogiri) {
    const map = { 1: DOM.discardPop1, 2: DOM.discardPop2, 3: DOM.discardPop3 };
    const el = map[playerIdx];
    if (!el) return;
    const shortNames = ['あなた', '葵', '蓮', '龍馬'];
    el.innerHTML = '';
    const tileEl = createTileDom(tile, false);
    tileEl.classList.add('pop-tile-lg');
    const meta = document.createElement('div');
    meta.className = 'pop-tile-meta';
    meta.innerHTML = `<span class="pop-who">${shortNames[playerIdx] || ''}</span><span class="pop-kind ${isTsumogiri ? 'is-tsumogiri' : 'is-tedashi'}">${isTsumogiri ? 'ツモ切' : '手出'}</span>`;
    el.appendChild(tileEl);
    el.appendChild(meta);
    el.classList.remove('pop-show');
    void el.offsetWidth;
    el.classList.add('pop-show');
    if (discardPopTimers[playerIdx]) clearTimeout(discardPopTimers[playerIdx]);
    discardPopTimers[playerIdx] = setTimeout(() => {
      el.classList.remove('pop-show');
    }, 950);
  }

  function playRiichiStickFly(playerIdx) {
    const layer = DOM.riichiStickFlyLayer;
    if (!layer) return;
    const stick = document.createElement('div');
    stick.className = `flying-riichi-stick fly-from-${playerIdx}`;
    layer.appendChild(stick);
    setTimeout(() => { try { stick.remove(); } catch (e) {} }, 850);
  }

  function renderTableWalls() {
    const walls = [
      { el: DOM.wallToimen, maxStacks: 14 },
      { el: DOM.wallShimocha, maxStacks: 14 },
      { el: DOM.wallKamicha, maxStacks: 14 }
    ];
    const totalMax = game.playerCount === 3 ? 55 : 70;
    const rem = Math.max(0, game.wall ? game.wall.length : 0);
    const ratio = totalMax > 0 ? rem / totalMax : 0;
    const totalStacks = 42;
    const activeStacks = Math.max(0, Math.min(totalStacks, Math.ceil(totalStacks * ratio)));

    let remaining = activeStacks;
    walls.forEach(w => {
      if (!w.el) return;
      const show = Math.min(w.maxStacks, remaining);
      remaining -= show;
      if (w.el.dataset.count === String(show)) return;
      w.el.dataset.count = String(show);
      w.el.innerHTML = '';
      for (let i = 0; i < w.maxStacks; i++) {
        const stack = document.createElement('span');
        stack.className = i < show ? 'wall-stack' : 'wall-stack is-empty';
        w.el.appendChild(stack);
      }
    });
  }

  function renderLastDiscardBadge() {
    if (!DOM.centerLastDiscard) return;
    const jd = game.justDiscarded;
    if (!jd || !jd.tile || typeof jd.playerIdx !== 'number') {
      DOM.centerLastDiscard.innerHTML = '';
      DOM.centerLastDiscard.classList.remove('has-discard');
      return;
    }
    DOM.centerLastDiscard.innerHTML = '';
    DOM.centerLastDiscard.classList.add('has-discard');

    const who = document.createElement('span');
    who.className = 'last-discard-who';
    const SHORT_NAMES = ['あなた', '葵', '蓮', '龍馬'];
    who.textContent = SHORT_NAMES[jd.playerIdx] || PLAYER_NAMES[jd.playerIdx] || '';

    const tileEl = createTileDom(jd.tile, true);
    tileEl.classList.add('last-discard-tile');

    const kind = document.createElement('span');
    kind.className = `last-discard-kind ${jd.isTsumogiri ? 'is-tsumogiri' : 'is-tedashi'}`;
    kind.textContent = jd.isTsumogiri ? 'ツモ切' : '手出';

    DOM.centerLastDiscard.appendChild(who);
    DOM.centerLastDiscard.appendChild(tileEl);
    DOM.centerLastDiscard.appendChild(kind);
  }

  function setupModalScrollLock() {
    if (typeof document === 'undefined') return;
    const sync = () => {
      const overlays = document.querySelectorAll('.modal-overlay');
      let anyOpen = false;
      overlays.forEach(el => {
        if (!el.classList.contains('hidden')) anyOpen = true;
      });
      document.body.classList.toggle('modal-open', anyOpen);
    };
    sync();
    if (typeof MutationObserver === 'function') {
      const observer = new MutationObserver(sync);
      document.querySelectorAll('.modal-overlay').forEach(el => {
        observer.observe(el, { attributes: true, attributeFilter: ['class'] });
      });
    }
  }

  function enterFsMode() {
    if (document.body && document.body.classList) document.body.classList.add('fs-mode');
    syncFullscreenBtn();
  }

  function exitFsMode() {
    if (document.body && document.body.classList) document.body.classList.remove('fs-mode');
    syncFullscreenBtn();
  }

  function enterFullscreen() {
    const el = fsApiElement();
    if (!el) { enterFsMode(); return; }
    try {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      const result = req.call(el);
      // 権限等で拒否された場合は疑似全画面にフォールバック
      if (result && typeof result.catch === 'function') {
        result.catch(() => enterFsMode());
      }
    } catch (e) {
      enterFsMode();
    }
    // 成功時は fullscreenchange イベントでボタン表示を同期する
  }

  function exitFullscreen() {
    if (fsCurrentElement()) {
      try {
        if (typeof document.exitFullscreen === 'function') document.exitFullscreen();
        else if (typeof document.webkitExitFullscreen === 'function') document.webkitExitFullscreen();
      } catch (e) { /* 終了に失敗しても表示同期だけは行う */ }
      // API 側の終了は fullscreenchange で同期される
    }
    if (isFsMode()) exitFsMode();
  }

  function toggleFullscreen() {
    if (isFullscreenActive()) exitFullscreen();
    else enterFullscreen();
  }

  window.MahjongGame = {
    init,
    startNewGame,
    toggleFullscreen,
    isFullscreenActive,
    syncFullscreenBtn,
    openStatsModal,
    isInitialized: false
  };

})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
