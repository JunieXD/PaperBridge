import katex from 'katex';

const MAX_KATEX_CACHE = 512;
const katexCache = new Map<string, string>();

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render TeX to KaTeX HTML with a bounded LRU cache so streaming re-parses and
 * repeated formulas across turns never re-run KaTeX unnecessarily.
 */
export function renderKatexHtml(tex: string, displayMode: boolean): string {
  const key = `${displayMode ? 'D' : 'I'}\0${tex}`;
  const cached = katexCache.get(key);
  if (cached !== undefined) {
    // Refresh LRU recency.
    katexCache.delete(key);
    katexCache.set(key, cached);
    return cached;
  }

  let html: string;
  try {
    html = katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    html = `<span class="katex-error" style="color:#cc0000">${escapeHtml(tex)}</span>`;
  }

  if (katexCache.size >= MAX_KATEX_CACHE) {
    const oldest = katexCache.keys().next().value;
    if (oldest !== undefined) katexCache.delete(oldest);
  }
  katexCache.set(key, html);
  return html;
}

export function clearKatexCache(): void {
  katexCache.clear();
}

export function getKatexCacheSize(): number {
  return katexCache.size;
}

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function getClasses(node: HastNode): string[] {
  const cls = node.properties?.className;
  if (Array.isArray(cls)) return cls.filter((c): c is string => typeof c === 'string');
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function extractHastText(node: HastNode): string {
  if (node.type === 'text') return node.value ?? '';
  if (!Array.isArray(node.children)) return '';
  let out = '';
  for (const child of node.children) out += extractHastText(child);
  return out;
}

function visitChildren(parent: HastNode): void {
  const children = parent.children;
  if (!Array.isArray(children)) return;

  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node.type !== 'element') continue;

    if (node.tagName === 'pre' && Array.isArray(node.children)) {
      let codeEl: HastNode | null = null;
      let onlySingleCode = true;
      for (const child of node.children) {
        if (child.type === 'text' && (child.value ?? '').trim() === '') continue;
        if (child.type === 'element' && child.tagName === 'code' && !codeEl) {
          codeEl = child;
        } else {
          onlySingleCode = false;
          break;
        }
      }
      if (onlySingleCode && codeEl) {
        const classes = getClasses(codeEl);
        if (classes.includes('language-math') || classes.includes('math-display')) {
          children[i] = {
            type: 'element',
            tagName: 'div',
            properties: {
              'data-katex-tex': extractHastText(codeEl),
              'data-katex-display': '1',
            },
            children: [],
          };
          continue;
        }
      }
    }

    if (node.tagName === 'code') {
      const classes = getClasses(node);
      const isMath =
        classes.includes('language-math') ||
        classes.includes('math-inline') ||
        classes.includes('math-display');
      if (isMath) {
        children[i] = {
          type: 'element',
          tagName: 'span',
          properties: {
            'data-katex-tex': extractHastText(node),
            'data-katex-display': classes.includes('math-display') ? '1' : '0',
          },
          children: [],
        };
        continue;
      }
    }

    if (Array.isArray(node.children)) {
      visitChildren(node);
    }
  }
}

/**
 * Lightweight zero-dependency rehype plugin that replaces remark-math code nodes
 * with lightweight marker elements so React can render memoized LRU-cached KaTeX leaves.
 */
export function rehypeMathMarker() {
  return (tree: HastNode) => {
    visitChildren(tree);
  };
}
