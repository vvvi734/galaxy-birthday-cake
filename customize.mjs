// 把 blessing.json + photos/ 写进站点源码
// 用法：node customize.mjs <siteDir> <blessing.json>
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';

const SITE = process.argv[2] || 'site';
const CONFIG = process.argv[3] || 'blessing.json';
const config = JSON.parse(readFileSync(CONFIG, 'utf8'));

const q = (value) => JSON.stringify(String(value ?? ''));

const recipient = String(config.to ?? '').trim() || '亲爱的你';
const to = /^TO\s*[:：]/i.test(recipient) ? recipient : `TO: ${recipient}`;
const age = String(config.age ?? '').replace(/\D+/g, '').slice(0, 3) || '18';
const lines = (Array.isArray(config.lines) ? config.lines : [])
  .map((line) => String(line ?? '').trim())
  .filter(Boolean);
if (!lines.length) throw new Error('blessing.json 的 lines 不能为空');

const DEFAULT_BLESSING = [
  'const DEFAULT_BLESSING = {',
  `  to: ${q(to)},`,
  `  age: ${q(age)},`,
  '  lines: [',
  ...lines.map((line) => `    ${q(line)},`),
  '  ],',
  ...(config.sender ? [`  sender: ${q(config.sender)},`] : []),
  ...(config.fireworkText ? [`  fireworkText: ${q(config.fireworkText)},`] : []),
  '};',
].join('\n');

function patch(relativePath, replacer) {
  const path = join(SITE, relativePath);
  const source = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  writeFileSync(path, replacer(source));
  console.log('✓ ' + relativePath);
}

// ---------- 照片 ----------
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const LIVE_MIME = { '.gif': 'gif', '.mp4': 'video', '.webm': 'video' };
const photoDir = join(dirname(CONFIG), 'photos');
let presetPhotos = [];
if (existsSync(photoDir)) {
  const files = readdirSync(photoDir).sort();
  let index = 0;
  for (const name of files) {
    const ext = extname(name).toLowerCase();
    const full = join(photoDir, name);
    index += 1;
    if (MIME[ext]) {
      presetPhotos.push({
        id: 'gift-' + index,
        dataUrl: `data:${MIME[ext]};base64,${readFileSync(full).toString('base64')}`,
      });
    } else if (LIVE_MIME[ext]) {
      // 动图 / 视频走文件引用，避免把几 MB 的 base64 塞进 HTML（也绕开 iOS 对 data: 视频的限制）
      const mediaDir = join(SITE, 'public', 'media');
      mkdirSync(mediaDir, { recursive: true });
      copyFileSync(full, join(mediaDir, name));
      presetPhotos.push({
        id: 'gift-' + index,
        dataUrl: 'media/' + encodeURIComponent(name),
        live: LIVE_MIME[ext],
      });
    } else {
      index -= 1;
    }
  }
  const liveCount = presetPhotos.filter((item) => item.live).length;
  console.log(
    `✓ 内置照片 ${presetPhotos.length - liveCount} 张、动图/视频 ${liveCount} 个：${files.join(', ')}`
  );
}

// ---------- 源码 ----------
const holdMs = Math.max(1000, Number(config.holdMs ?? 12000) || 12000);

patch('src/ui/Controls.js', (source) => {
  const greetingPattern = /const DEFAULT_GREETING = '[^']*';/;
  const blessingPattern = /const DEFAULT_BLESSING = \{[\s\S]*?\n\};/;
  const holdPattern = /\n      \}, 3000\);\n    \}, lastCharacterAt\);/;
  if (!greetingPattern.test(source)) throw new Error('未找到 DEFAULT_GREETING');
  if (!blessingPattern.test(source)) throw new Error('未找到 DEFAULT_BLESSING');
  if (!holdPattern.test(source)) throw new Error('未找到祝福停留时间');
  return source
    .replace(greetingPattern, 'const DEFAULT_GREETING = ' + q(config.greeting || 'Happy Birthday') + ';')
    .replace(blessingPattern, DEFAULT_BLESSING)
    .replace(holdPattern, `\n      }, ${holdMs});\n    }, lastCharacterAt);`)
    .replace(
      "    document.addEventListener('keydown', (e) => {\n      if (\n        this.editingGreeting ||",
      "    document.addEventListener('keydown', (e) => {\n      if (document.body.classList.contains('gift-mode')) return;\n      if (\n        this.editingGreeting ||"
    );
});

if (config.theme) {
  patch('src/scene/Experience.js', (source) => {
    const pattern = /this\.themeId = '[^']*';/;
    if (!pattern.test(source)) throw new Error('未找到 themeId');
    return source.replace(pattern, 'this.themeId = ' + q(config.theme) + ';');
  });
}

// 内置照片：PhotoStore 先从 window.__CAKE_PRESET_PHOTOS__ 取，再合并 IndexedDB 里的
patch('src/storage/PhotoStore.js', (source) => {
  const marker = '  async getAll() {';
  if (!source.includes(marker)) throw new Error('未找到 PhotoStore.getAll');
  return source.replace(
    marker,
    [
      '  async getAll() {',
      '    const presets = Array.isArray(globalThis.__CAKE_PRESET_PHOTOS__) ? globalThis.__CAKE_PRESET_PHOTOS__ : [];',
      '    const stored = await this._getAllStored();',
      '    const presetIds = new Set(presets.map((item) => item.id));',
      '    return [...presets, ...stored.filter((item) => !presetIds.has(item.id))];',
      '  }',
      '',
      '  async _getAllStored() {',
    ].join('\n')
  );
});

// 礼物页不加载 40MB 的手势模型；单独的重播按钮（点画布不再重置）
patch('src/main.js', (source) => {
  const preload = '      handController.schedulePreload();';
  const bind = '  syncPlayback();\n  controls.updateStatus({';
  if (!source.includes(preload)) throw new Error('未找到 handController.schedulePreload');
  if (!source.includes(bind)) throw new Error('未找到 syncPlayback 初始化位置');
  return source
    .replace(preload, '      // 礼物模式：不预加载手势模型')
    .replace(
      bind,
      [
        "  document.getElementById('btn-gift-replay')?.addEventListener('click', () => {",
        '    if (!experience.photoFireworks.playing) experience.replayIntro();',
        '  });',
        '  syncPlayback();',
        '  controls.updateStatus({',
      ].join('\n')
    );
});

// 动图 / 视频：把静态贴图换成每帧重绘的方形画布
patch('src/scene/PhotoWall.js', (source) => {
  const signature = '  addPhoto({ id, dataUrl }) {';
  const block = `    // 居中裁剪为正方形画布，确保各种宽高比照片都能完美填满圆形徽章
    const img = new Image();
    if (/^https?:\\/\\//i.test(dataUrl)) img.crossOrigin = 'anonymous';
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) * 0.5;
      const sy = (img.height - side) * 0.5;
      const outSize = Math.min(768, Math.max(256, side));
      const sq = document.createElement('canvas');
      sq.width = outSize;
      sq.height = outSize;
      const sctx = sq.getContext('2d', { colorSpace: 'srgb' }) || sq.getContext('2d');
      if (sctx) {
        sctx.drawImage(img, sx, sy, side, side, 0, 0, outSize, outSize);
        tex.image = sq;
      } else {
        tex.image = img;
      }
      tex.needsUpdate = true;
    };
    img.src = dataUrl;`;

  const replacement = `    // 居中裁剪为正方形画布；动图与视频每帧重绘同一块画布
    const crop = (source2, width, height) => {
      const side = Math.min(width, height);
      const sx = (width - side) * 0.5;
      const sy = (height - side) * 0.5;
      const outSize = Math.min(768, Math.max(256, side));
      const sq = document.createElement('canvas');
      sq.width = outSize;
      sq.height = outSize;
      const sctx = sq.getContext('2d', { colorSpace: 'srgb' }) || sq.getContext('2d');
      const paint = () => {
        if (!sctx) return;
        try {
          sctx.drawImage(source2, sx, sy, side, side, 0, 0, outSize, outSize);
          tex.needsUpdate = true;
        } catch {
          /* 帧还没准备好 */
        }
      };
      if (sctx) {
        sctx.drawImage(source2, sx, sy, side, side, 0, 0, outSize, outSize);
        tex.image = sq;
      } else {
        tex.image = source2;
      }
      tex.needsUpdate = true;
      if (live) {
        this._liveTimers = this._liveTimers || [];
        this._liveTimers.push(setInterval(paint, 1000 / 12));
      }
    };

    if (live === 'video') {
      const video = document.createElement('video');
      video.src = dataUrl;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.preload = 'auto';
      video.addEventListener(
        'loadeddata',
        () => {
          crop(video, video.videoWidth || 640, video.videoHeight || 360);
          const playing = video.play();
          if (playing && playing.catch) playing.catch(() => {});
        },
        { once: true }
      );
      video.load();
    } else {
      const img = new Image();
      if (/^https?:\\/\\//i.test(dataUrl)) img.crossOrigin = 'anonymous';
      img.onload = () => crop(img, img.width, img.height);
      img.src = dataUrl;
    }`;

  if (!source.includes(signature)) throw new Error('未找到 PhotoWall.addPhoto 签名');
  if (!source.includes(block)) throw new Error('未找到 PhotoWall 裁剪区块');
  return source.replace(signature, '  addPhoto({ id, dataUrl, live }) {').replace(block, replacement);
});

// 动图 / 视频不参与粒子烟花（烟花只取静态帧）
patch('src/ui/Controls.js', (source) => {
  const marker = '      list.map((item) => item.dataUrl).filter(Boolean),';
  if (!source.includes(marker)) throw new Error('未找到照片预加载列表');
  return source.replace(
    marker,
    '      list.filter((item) => item.dataUrl && !item.live).map((item) => item.dataUrl),'
  );
});

patch('src/scene/Experience.js', (source) => {
  const marker = '    const photos = this.photoWall.items.map((item) => item.dataUrl).filter(Boolean);';
  if (!source.includes(marker)) throw new Error('未找到 startPhotoFireworks 照片列表');
  return source.replace(
    marker,
    '    const photos = this.photoWall.items.filter((item) => item.dataUrl && !item.live).map((item) => item.dataUrl);'
  );
});

// ---------- 页面外壳 ----------
const GIFT_CSS = `
    <style id="gift-mode-style">
      /* 礼物模式：只留蛋糕与祝福，其余控件全部隐藏 */
      body.gift-mode .toolbar,
      body.gift-mode #btn-toolbar-show,
      body.gift-mode #btn-landscape,
      body.gift-mode #hint,
      body.gift-mode .brand-mark,
      body.gift-mode #cam-hud,
      body.gift-mode #hand-reticle,
      body.gift-mode #photo-modal,
      body.gift-mode #blessing-modal,
      body.gift-mode #tree-share-dialog,
      body.gift-mode #upload-notice-dialog,
      body.gift-mode #btn-music-next {
        display: none !important;
      }
      body.gift-mode #greeting,
      body.gift-mode #poetry-letter {
        pointer-events: none;
        user-select: none;
      }
      /* 祝福卡片加一层暗底，压在蛋糕上也看得清 */
      body.gift-mode .poetry-letter {
        background: linear-gradient(180deg, rgba(10, 7, 18, 0.72), rgba(10, 7, 18, 0.52));
        border: 1px solid rgba(255, 232, 204, 0.16);
        border-radius: 18px;
        padding: 22px 24px;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
        backdrop-filter: blur(9px);
        -webkit-backdrop-filter: blur(9px);
      }
      body.gift-mode .poetry-to,
      body.gift-mode .poetry-age,
      body.gift-mode .poetry-lines,
      body.gift-mode .poetry-line {
        text-shadow: 0 1px 10px rgba(0, 0, 0, 0.95), 0 0 26px rgba(0, 0, 0, 0.6);
      }
      /* 重播按钮：和静音按钮同一套小圆钮，放在它左边 */
      body.gift-mode #btn-gift-replay {
        position: fixed;
        top: max(14px, var(--view-safe-top));
        right: calc(clamp(10px, calc(2 * var(--view-w)), 24px) + 42px);
        z-index: 7;
        width: 32px;
        height: 32px;
        padding: 0;
        border-radius: 50%;
        border: 1px solid rgba(255, 232, 204, 0.22);
        background: rgba(14, 10, 20, 0.52);
        color: rgba(246, 235, 224, 0.72);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease, transform 0.15s ease;
      }
      body.gift-mode #btn-gift-replay:hover {
        background: rgba(255, 235, 214, 0.16);
        border-color: var(--accent);
        color: #fff;
      }
      body.gift-mode #btn-gift-replay:active {
        transform: scale(0.94);
      }
      @media (max-width: 820px) {
        body.gift-mode #btn-gift-replay {
          width: 44px;
          height: 44px;
          top: calc(var(--view-safe-top) + 64px);
          right: calc(12px + var(--view-safe-right) + 52px);
        }
        body.gift-mode.intro-pending #btn-gift-replay {
          opacity: 0;
          pointer-events: none;
        }
      }
      @media (max-width: 820px) {
        body.gift-mode .poetry-letter {
          top: auto;
          bottom: calc(5 * var(--view-h));
          padding: 18px 18px;
        }
      }
    </style>
`;

const PRESET_SCRIPT = `  <script id="gift-preset-photos">window.__CAKE_PRESET_PHOTOS__ = ${JSON.stringify(
  presetPhotos
)};</script>
`;

const REPLAY_BUTTON = `  <button id="btn-gift-replay" type="button" title="重播" aria-label="重播整段祝福">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/>
      <path d="M3 4.5V10h5.5"/>
    </svg>
  </button>`;

patch('index.html', (source) => {
  const title = config.title || 'Happy Birthday';
  const titlePattern = /<title>[^<]*<\/title>/;
  const headingPattern = /(<h1\b[\s\S]*?>)([^<]*)(<\/h1>)/;
  const bodyPattern = /<body class="([^"]*)">/;
  if (!titlePattern.test(source)) throw new Error('未找到 title');
  if (!headingPattern.test(source)) throw new Error('未找到 h1');
  if (!bodyPattern.test(source)) throw new Error('未找到 body class');
  if (!source.includes('</head>')) throw new Error('未找到 </head>');
  if (!source.includes('<script type="module" src="/src/main.js"></script>'))
    throw new Error('未找到 main.js script 标签');

  const giftMode = config.giftMode !== false;
  let html = source
    .replace(titlePattern, '<title>' + title + '</title>')
    .replace(headingPattern, (_match, head, text, tail) => head + title + tail)
    .replace(bodyPattern, (_match, classes) =>
      '<body class="' + (giftMode ? `${classes} gift-mode` : classes) + '">'
    )
    .replace(/<h1([^>]*?)\s+title="[^"]*"/, '<h1$1')
    .replace(/<h1([^>]*?)\s+aria-label="[^"]*"/, '<h1$1')
    .replace(/(<div id="poetry-letter"[^>]*?)\s+title="[^"]*"/, '$1');

  if (giftMode) {
    html = html.replace('</head>', GIFT_CSS + '  </head>');
    html = html.replace(
      '  <button id="btn-sound"',
      REPLAY_BUTTON + '\n\n  <button id="btn-sound"'
    );
    html = html.replace(
      '  <script type="module" src="/src/main.js"></script>',
      PRESET_SCRIPT + '  <script type="module" src="/src/main.js"></script>'
    );
  }
  return html;
});

console.log(`祝福已写入：${to} / ${age} 岁 / ${lines.length} 行祝福 / ${presetPhotos.length} 张照片`);
