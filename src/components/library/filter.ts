import type { DocRecord } from '../../db/db';
import { authorName } from '../../library/format';
import type { SortKey } from '../../store/library';

const RECENT_MS = 14 * 86_400_000;

export const isRecentDoc = (d: DocRecord) => Date.now() - Math.max(d.lastOpenedAt || 0, d.addedAt) < RECENT_MS;

/** 每个词都要在题录、标签或文件名里出现 */
export function matchesQuery(d: DocRecord, q: string): boolean {
  if (!q) return true;
  const m = d.meta;
  const hay = [m.title, m.authors.map(authorName).join(' '), m.venue, m.year, m.doi, m.arxivId, m.abstract, d.tags.join(' '), d.fileName].filter(Boolean).join('\n').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}

export const SORTS: Record<SortKey, { label: string; compare: (a: DocRecord, b: DocRecord) => number }> = {
  lastOpened: { label: '最近打开', compare: (a, b) => (a.lastOpenedAt || 0) - (b.lastOpenedAt || 0) || a.addedAt - b.addedAt },
  added: { label: '添加时间', compare: (a, b) => a.addedAt - b.addedAt },
  title: { label: '标题', compare: (a, b) => a.title.localeCompare(b.title, 'zh') },
  year: { label: '年份', compare: (a, b) => (a.meta.year ?? 0) - (b.meta.year ?? 0) },
  author: { label: '第一作者', compare: (a, b) => (a.meta.authors[0]?.family ?? '').localeCompare(b.meta.authors[0]?.family ?? '', 'zh') },
};

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => same(x[k], y[k]));
};

/** 数据库每次给回来的都是全新的对象。内容没变的换回上一次那个，列表就只重画变了的那几行。 */
export function reuseUnchanged<T extends { id: string }>() {
  let last = new Map<string, T>();
  return (rows: T[]): T[] => {
    const next = rows.map((r) => {
      const old = last.get(r.id);
      return old && same(old, r) ? old : r;
    });
    last = new Map(next.map((r) => [r.id, r]));
    return next;
  };
}
