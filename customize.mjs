// 把 blessing.json + photos/ 写进站点源码
// 用法：node customize.mjs <siteDir> <blessing.json>
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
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
const photoDir = join(dirname(CONFIG), 'photos');
let presetPhotos = [];
if (existsSync(photoDir)) {
  const files = readdirSync(photoDir)
    .filter((name) => MIME[extname(name).toLowerCase()])
    .sort();
  presetPhotos = files.map((name, index) => ({
    id: 'gift-' + (index + 1),
    dataUrl: `data:${MIME[extname(name).toLowerCase()]};base64,${readFileSync(
      join(photoDir, name)
    ).toString('base64')}`,
  }));
  console.log(`✓ 内置照片 ${presetPhotos.length} 张：${files.join(', ')}`);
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

// 礼物页不加载 40MB 的手势模型；点画布重播整段（蛋糕 → 祝福 → 321 → 照片烟花）
patch('src/main.js', (source) => {
  const preload = '      handController.schedulePreload();';
  const tap = '    onCanvasTap: () => landscape?.toggleControls(),';
  if (!source.includes(preload)) throw new Error('未找到 handController.schedulePreload');
  if (!source.includes(tap)) throw new Error('未找到 onCanvasTap');
  return source
    .replace(preload, '      // 礼物模式：不预加载手势模型')
    .replace(
      tap,
      [
        '    onCanvasTap: () => {',
        "      if (document.body.classList.contains('gift-mode')) {",
        '        if (!experience.photoFireworks.playing) experience.replayIntro();',
        '        return;',
        '      }',
        '      landscape?.toggleControls();',
        '    },',
      ].join('\n')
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
      '  <script type="module" src="/src/main.js"></script>',
      PRESET_SCRIPT + '  <script type="module" src="/src/main.js"></script>'
    );
  }
  return html;
});

console.log(`祝福已写入：${to} / ${age} 岁 / ${lines.length} 行祝福 / ${presetPhotos.length} 张照片`);
