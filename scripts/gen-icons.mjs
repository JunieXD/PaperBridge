// 生成 src/ui/icons.line.ts（Lucide，ISC 许可）和 src/ui/icons.material.ts（Material Symbols，Apache-2.0 许可）。
// 加图标：在下面的表里加一行，再运行 node scripts/gen-icons.mjs。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LUCIDE = 'https://cdn.jsdelivr.net/npm/lucide-static@1.96.0/icons';
const MATERIAL = 'https://cdn.jsdelivr.net/npm/@material-symbols/svg-400@0.51.0/rounded';

// 名字: [Lucide, Material, Material 选中时要不要实心]
const ICONS = {
  back: ['chevron-left', 'arrow_back'],
  next: ['chevron-right', 'chevron_right'],
  up: ['chevron-up', 'keyboard_arrow_up'],
  down: ['chevron-down', 'keyboard_arrow_down'],
  plus: ['plus', 'add'],
  minus: ['minus', 'remove'],
  search: ['search', 'search'],
  library: ['library', 'library_books', true],
  notes: ['notebook-text', 'sticky_note_2', true],
  book: ['book-open', 'menu_book', true],
  clock: ['clock', 'schedule'],
  star: ['star', 'star', true],
  file: ['file-text', 'description'],
  nofile: ['file-x', 'scan_delete'],
  folder: ['folder', 'folder'],
  inbox: ['inbox', 'inbox'],
  tag: ['tag', 'label'],
  table: ['table-2', 'table_rows'],
  list: ['list', 'list'],
  outline: ['table-of-contents', 'toc'],
  more: ['ellipsis', 'more_vert'],
  cloud: ['cloud', 'cloud'],
  user: ['user-round', 'person'],
  close: ['x', 'close'],
  settings: ['settings-2', 'tune', true],
  palette: ['palette', 'palette', true],
  sidebar: ['panel-right', 'dock_to_left'],
  translate: ['languages', 'translate'],
  chat: ['message-square-text', 'chat', true],
  upload: ['upload', 'upload'],
  download: ['download', 'download'],
  trash: ['trash-2', 'delete'],
  restore: ['archive-restore', 'restore_from_trash'],
  copy: ['copy', 'content_copy'],
  play: ['play', 'play_arrow'],
  pause: ['pause', 'pause'],
  stop: ['square', 'stop'],
  square: ['square', 'crop_square'],
  refresh: ['refresh-cw', 'refresh'],
  send: ['arrow-up', 'arrow_upward'],
  edit: ['pencil', 'edit'],
  pen: ['pen-line', 'stylus_note'],
  highlight: ['highlighter', 'ink_highlighter'],
  eraser: ['eraser', 'ink_eraser'],
  crop: ['square-dashed-mouse-pointer', 'ink_selection'],
  undo: ['undo-2', 'undo'],
  check: ['check', 'check'],
  explain: ['lightbulb', 'lightbulb'],
  memory: ['brain', 'neurology'],
  quote: ['text-quote', 'format_quote'],
  fit: ['move-horizontal', 'fit_width'],
  maximize: ['maximize', 'fullscreen'],
  minimize: ['minimize', 'fullscreen_exit'],
  sun: ['sun', 'light_mode'],
  moon: ['moon', 'dark_mode'],
  monitor: ['monitor', 'desktop_windows'],
  info: ['info', 'info'],
  warn: ['triangle-alert', 'warning'],
  ok: ['circle-check', 'check_circle'],
  err: ['circle-x', 'error'],
  sort: ['arrow-down-wide-narrow', 'sort'],
  lock: ['lock', 'lock'],
  key: ['key-round', 'key'],
  eye: ['eye', 'visibility'],
  eyeOff: ['eye-off', 'visibility_off'],
  prompt: ['square-pen', 'edit_note'],
  globe: ['globe', 'public'],
  data: ['database', 'database'],
  wifi: ['wifi', 'wifi'],
};

const get = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
};
const inner = (svg) =>
  svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>[\s\S]*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

const line = {};
const symbols = {};
await Promise.all(
  Object.entries(ICONS).map(async ([name, [lucide, material, fill]]) => {
    const [l, m, f] = await Promise.all([
      get(`${LUCIDE}/${lucide}.svg`),
      get(`${MATERIAL}/${material}.svg`),
      fill ? get(`${MATERIAL}/${material}-fill.svg`) : null,
    ]);
    line[name] = inner(l);
    symbols[name] = f ? [inner(m), inner(f)] : [inner(m)];
  }),
);

const names = Object.keys(ICONS);
const table = (rows) => names.map((n) => `  ${n}: ${JSON.stringify(rows[n])},`).join('\n');
const out = join(import.meta.dirname, '..', 'src', 'ui');
const note = '// 由 scripts/gen-icons.mjs 生成，不要手改。';
writeFileSync(join(out, 'icons.line.ts'), `${note}\n// Lucide，https://lucide.dev/license（ISC）\nexport const LINE = {\n${table(line)}\n};\n\nexport type IconName = keyof typeof LINE;\n`);
writeFileSync(
  join(out, 'icons.material.ts'),
  `${note}\n// Material Symbols Rounded，https://github.com/google/material-design-icons（Apache-2.0）\nimport type { IconName } from './icons.line';\n\n/** [平时, 选中时的实心版] */\nexport const MATERIAL: Record<IconName, [string, string?]> = {\n${table(symbols)}\n};\n`,
);
console.log(`${names.length} 个图标`);
