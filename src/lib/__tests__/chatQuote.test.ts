import { describe, expect, it } from 'vitest';
import {
  MAX_CHAT_QUOTE_CHARS,
  extractSelectionTextFromRange,
  formatQuotedFollowUp,
  normalizeQuotedText,
} from '../chatQuote';

describe('chatQuote helper', () => {
  it('wraps selected text in quotation marks when input is empty', () => {
    expect(formatQuotedFollowUp('残差连接缓解梯度消失', '')).toBe('“残差连接缓解梯度消失”\n');
  });

  it('appends quoted selection below existing draft input without overwriting', () => {
    expect(formatQuotedFollowUp('第二段结论', '请对比这两句话：   ')).toBe('请对比这两句话：\n“第二段结论”\n');
  });

  it('returns existing input unchanged when selection is blank or whitespace', () => {
    expect(formatQuotedFollowUp('   \n\t  ', '草稿')).toBe('草稿');
    expect(normalizeQuotedText('  \r\n ')).toBe('');
  });

  it('normalizes CRLF and excessive blank lines and truncates long selections', () => {
    expect(normalizeQuotedText('a\r\n\r\n\r\n\r\nb')).toBe('a\n\nb');
    const long = 'x'.repeat(MAX_CHAT_QUOTE_CHARS + 50);
    const out = normalizeQuotedText(long);
    expect(out.length).toBe(MAX_CHAT_QUOTE_CHARS);
    expect(out.endsWith('…')).toBe(true);
  });

  it('collapses KaTeX elements to TeX source and strips orphaned MathML nodes', () => {
    const katexNode = {
      querySelector(selector: string) {
        if (selector === 'annotation[encoding="application/x-tex"]') return { textContent: 'E=mc^2' };
        return null;
      },
      textContent: 'Emc2Emc2',
      replaceWith(replacement: { textContent: string }) {
        fragText = fragText.replace('KATEX', replacement.textContent);
      },
    };
    const orphanMathml = {
      remove() {
        fragText = fragText.replace('ORPHAN', '');
      },
    };
    let fragText = '公式 KATEX 结束ORPHAN';
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createTextNode: (s: string) => ({ textContent: s }),
    };
    try {
      const range = {
        cloneContents() {
          return {
            querySelectorAll(sel: string) {
              if (sel === '.katex') return [katexNode];
              if (sel === '.katex-mathml') return [orphanMathml];
              return [];
            },
            get textContent() {
              return fragText;
            },
          };
        },
      } as unknown as Range;
      expect(extractSelectionTextFromRange(range, 'fallback')).toBe('公式 $E=mc^2$ 结束');
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });
});
