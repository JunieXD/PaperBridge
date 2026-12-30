import { beforeEach, describe, expect, it } from 'vitest';
import { clearKatexCache, getKatexCacheSize, renderKatexHtml } from '../katexRender';

describe('katexRender LRU cache', () => {
  beforeEach(() => {
    clearKatexCache();
  });

  it('renders inline and display math and caches by (tex, displayMode)', () => {
    const inline1 = renderKatexHtml('E = mc^2', false);
    expect(inline1).toContain('katex');
    expect(inline1).not.toContain('katex-display');
    expect(inline1).toContain('<annotation encoding="application/x-tex">E = mc^2</annotation>');
    expect(getKatexCacheSize()).toBe(1);

    const inline2 = renderKatexHtml('E = mc^2', false);
    expect(inline2).toBe(inline1);
    expect(getKatexCacheSize()).toBe(1);

    const display1 = renderKatexHtml('E = mc^2', true);
    expect(display1).toContain('katex-display');
    expect(getKatexCacheSize()).toBe(2);
  });

  it('handles invalid TeX safely without throwing', () => {
    const html = renderKatexHtml('\\frac{1}{', false);
    expect(html).toContain('katex');
    expect(getKatexCacheSize()).toBe(1);
  });

  it('evicts oldest entries above the 512-entry LRU bound', () => {
    for (let i = 0; i < 520; i++) {
      renderKatexHtml(`x_{${i}}`, false);
    }
    expect(getKatexCacheSize()).toBe(512);
  });
});
