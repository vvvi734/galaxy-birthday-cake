// 把 blessing.json 的祝福写进站点源码
// 用法：node customize.mjs <siteDir> <blessing.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
  writeFileSync(path, replacer(readFileSync(path, 'utf8')));
  console.log('✓ ' + relativePath);
}

patch('src/ui/Controls.js', (source) => {
  const greetingPattern = /const DEFAULT_GREETING = '[^']*';/;
  const blessingPattern = /const DEFAULT_BLESSING = \{[\s\S]*?\n\};/;
  if (!greetingPattern.test(source)) throw new Error('未找到 DEFAULT_GREETING');
  if (!blessingPattern.test(source)) throw new Error('未找到 DEFAULT_BLESSING');
  return source
    .replace(greetingPattern, 'const DEFAULT_GREETING = ' + q(config.greeting || 'Happy Birthday') + ';')
    .replace(blessingPattern, DEFAULT_BLESSING);
});

if (config.theme) {
  patch('src/scene/Experience.js', (source) => {
    const pattern = /this\.themeId = '[^']*';/;
    if (!pattern.test(source)) throw new Error('未找到 themeId');
    return source.replace(pattern, 'this.themeId = ' + q(config.theme) + ';');
  });
}

patch('index.html', (source) => {
  const title = config.title || 'Happy Birthday';
  const titlePattern = /<title>[^<]*<\/title>/;
  const headingPattern = /(<h1\b[\s\S]*?>)([^<]*)(<\/h1>)/;
  if (!titlePattern.test(source)) throw new Error('未找到 title');
  if (!headingPattern.test(source)) throw new Error('未找到 h1');
  return source
    .replace(titlePattern, '<title>' + title + '</title>')
    .replace(headingPattern, (_match, head, text, tail) => head + title + tail);
});

console.log(`祝福已写入：${to} / ${age} 岁 / ${lines.length} 行祝福`);
