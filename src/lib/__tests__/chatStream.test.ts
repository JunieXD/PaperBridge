import { describe, expect, it } from 'vitest';
import {
  computeSmoothRate,
  createStreamSmoother,
  snapSafeSliceEnd,
  splitStreamingMarkdown,
  splitStreamingMarkdownBlocks,
} from '../chatStream';

describe('splitStreamingMarkdown', () => {
  it('keeps short streams intact without splitting', () => {
    const text = 'Short reply.\n\nSecond paragraph.';
    const res = splitStreamingMarkdown(text, 320);
    expect(res).toEqual({ stable: '', tail: text });
    expect(res.stable + res.tail).toBe(text);
  });

  it('splits multi-paragraph prose losslessly at quantized safe boundaries', () => {
    const p1 = 'Paragraph one. '.repeat(25).trim();
    const p2 = 'Paragraph two. '.repeat(25).trim();
    const p3 = 'Paragraph three streaming';
    const text = `${p1}\n\n${p2}\n\n${p3}`;
    const res = splitStreamingMarkdown(text, 320);
    expect(res.stable.length).toBeGreaterThan(0);
    expect(res.stable).toContain('Paragraph one.');
    expect(res.tail).toContain('Paragraph three streaming');
    expect(res.stable + res.tail).toBe(text);
  });

  it('does not split inside unclosed fenced code blocks', () => {
    const intro = 'Intro paragraph before code. '.repeat(14).trim();
    const code = '```python\ndef foo():\n\n    return 1\n\n# still inside fence\n' + 'x = 1\n'.repeat(30);
    const text = `${intro}\n\n${code}`;
    const res = splitStreamingMarkdown(text, 200);
    expect(res.stable + res.tail).toBe(text);
    // Must not cut inside the unclosed code fence.
    expect(res.stable).not.toContain('def foo()');
    expect(res.tail).toContain('```python');
  });

  it('does not split inside unclosed $$ or \\[ display math blocks', () => {
    const intro = 'Overview text. '.repeat(16).trim();
    const dollarMath = '$$\na = 1\n\nb = 2\n' + 'c = 3\n'.repeat(40);
    const resDollar = splitStreamingMarkdown(`${intro}\n\n${dollarMath}`, 150);
    expect(resDollar.stable + resDollar.tail).toBe(`${intro}\n\n${dollarMath}`);
    expect(resDollar.stable).not.toContain('a = 1');

    const bracketMath = '\\[\nx = 1\n\ny = 2\n' + 'z = 3\n'.repeat(40);
    const resBracket = splitStreamingMarkdown(`${intro}\n\n${bracketMath}`, 150);
    expect(resBracket.stable + resBracket.tail).toBe(`${intro}\n\n${bracketMath}`);
    expect(resBracket.stable).not.toContain('x = 1');
  });

  it('does not split between Markdown table rows or list continuations', () => {
    const intro = 'Heading summary. '.repeat(15).trim();
    const table = '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| 3 | 4 |\n' + '| 5 | 6 |\n'.repeat(30);
    const resTable = splitStreamingMarkdown(`${intro}\n\n${table}`, 180);
    expect(resTable.stable + resTable.tail).toBe(`${intro}\n\n${table}`);
    expect(resTable.stable).not.toContain('| 1 | 2 |');

    const list = '- item 1\n\n- item 2\n\n  nested detail\n\n- item 3 ' + 'word '.repeat(50);
    const resList = splitStreamingMarkdown(`${intro}\n\n${list}`, 180);
    expect(resList.stable + resList.tail).toBe(`${intro}\n\n${list}`);
    expect(resList.stable).not.toContain('- item 1');
  });

  it('advances stable prefix cleanly once closed code/math blocks end', () => {
    const block = '```ts\nconst x = 1;\n```\n\n' + 'After block. '.repeat(35).trim();
    const res = splitStreamingMarkdown(block, 200);
    expect(res.stable + res.tail).toBe(block);
    expect(res.stable).toContain('```ts');
    expect(res.stable).toContain('```');
  });
});

describe('splitStreamingMarkdownBlocks', () => {
  it('splits finalized prose, headings, code fences, and math blocks losslessly', () => {
    const text =
      '## Heading\n\nFirst paragraph.\n\n```ts\nconst a = 1;\n```\n\n$$\nx^2 + y^2 = 1\n$$\n\nActive tail';
    const res = splitStreamingMarkdownBlocks(text);
    expect(res.blocks.join('') + res.tail).toBe(text);
    expect(res.blocks.length).toBeGreaterThanOrEqual(4);
    expect(res.blocks[0]).toContain('## Heading');
    expect(res.blocks.join('')).toContain('const a = 1;');
    expect(res.blocks.join('')).toContain('x^2 + y^2 = 1');
    expect(res.tail).toBe('Active tail');
  });

  it('does not split inside unclosed fences, display math, tables, or list continuations', () => {
    const fence = 'Intro\n\n```py\ndef f():\n\n    return 1\n';
    const rf = splitStreamingMarkdownBlocks(fence);
    expect(rf.blocks.join('') + rf.tail).toBe(fence);
    expect(rf.tail).toContain('def f():');

    const math = 'Intro\n\n$$\na = 1\n\nb = 2\n';
    const rm = splitStreamingMarkdownBlocks(math);
    expect(rm.blocks.join('') + rm.tail).toBe(math);
    expect(rm.tail).toContain('a = 1');

    const table = 'Intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| 3 | 4 |\n';
    const rt = splitStreamingMarkdownBlocks(table);
    expect(rt.blocks.join('') + rt.tail).toBe(table);
    expect(rt.tail).toContain('| 1 | 2 |');
  });

  it('is strictly monotonic when fed incrementally character by character', () => {
    const full =
      'Intro paragraph.\n\n- item a\n\n- item b\n\n1. first\n\n2. second\n\nParagraph after lists.\n\n```js\nconsole.log(1);\n```\n\nFinal conclusion.';
    let prevBlocks: string[] = [];
    for (let i = 1; i <= full.length; i++) {
      const slice = full.slice(0, i);
      const { blocks, tail } = splitStreamingMarkdownBlocks(slice);
      expect(blocks.join('') + tail).toBe(slice);
      expect(blocks.length).toBeGreaterThanOrEqual(prevBlocks.length);
      for (let j = 0; j < prevBlocks.length; j++) {
        expect(blocks[j]).toBe(prevBlocks[j]);
      }
      prevBlocks = blocks;
    }
    expect(prevBlocks.length).toBeGreaterThanOrEqual(3);
  });
});

describe('stream smoother helpers', () => {
  function createFakeClock() {
    let now = 0;
    let nextId = 1;
    const queue = new Map<number, (ts: number) => void>();
    return {
      now: () => now,
      schedule: (cb: (ts: number) => void) => {
        const id = nextId++;
        queue.set(id, cb);
        return id;
      },
      cancel: (id: number) => {
        queue.delete(id);
      },
      step(dtMs: number) {
        now += dtMs;
        const cbs = [...queue.values()];
        queue.clear();
        for (const cb of cbs) cb(now);
      },
      pending: () => queue.size,
    };
  }

  it('preserves UTF-16 surrogate pairs and avoids pausing on a dangling backslash', () => {
    const emoji = 'Hi🚀!';
    expect(snapSafeSliceEnd(emoji, 3)).toBe(4);
    expect(emoji.slice(0, snapSafeSliceEnd(emoji, 3))).toBe('Hi🚀');

    const tex = '公式 \\alpha';
    expect(snapSafeSliceEnd(tex, 4)).toBe(5);
    expect(tex.slice(0, snapSafeSliceEnd(tex, 4))).toBe('公式 \\a');
  });

  it('computes adaptive smooth rate that grows smoothly with backlog', () => {
    expect(computeSmoothRate(0)).toBe(0);
    expect(computeSmoothRate(2)).toBe(36);
    expect(computeSmoothRate(100)).toBe(750);
    expect(computeSmoothRate(200)).toBeGreaterThan(computeSmoothRate(100));
  });

  it('spreads bursty chunks over multiple frames and is frame-rate independent', () => {
    const burst = '这是一段一次性到达的二十四个字符模拟流式输出文本！';
    const c60 = createFakeClock();
    const out60: string[] = [];
    const s60 = createStreamSmoother((s) => out60.push(s), c60);
    s60.push(burst);
    c60.step(16.67);
    expect(out60.length).toBe(1);
    expect(out60[0].length).toBeLessThan(burst.length);
    for (let i = 0; i < 5; i++) c60.step(16.67);

    const c120 = createFakeClock();
    const out120: string[] = [];
    const s120 = createStreamSmoother((s) => out120.push(s), c120);
    s120.push(burst);
    for (let i = 0; i < 12; i++) c120.step(8.33);

    const len60 = out60[out60.length - 1]?.length ?? 0;
    const len120 = out120[out120.length - 1]?.length ?? 0;
    expect(Math.abs(len60 - len120)).toBeLessThanOrEqual(3);

    for (let i = 0; i < 80; i++) c60.step(16.67);
    expect(out60[out60.length - 1]).toBe(burst);
    expect(c60.pending()).toBe(0);
  });

  it('supports setTarget, flush, and stop cleanly', () => {
    const clock = createFakeClock();
    const emitted: string[] = [];
    const smoother = createStreamSmoother((s) => emitted.push(s), clock);
    smoother.setTarget('Hello world from streaming smoother!');
    clock.step(16.67);
    expect(emitted.length).toBe(1);
    expect(emitted[0].length).toBeLessThan(smoother.getTarget().length);

    smoother.flush();
    expect(emitted[emitted.length - 1]).toBe('Hello world from streaming smoother!');
    expect(clock.pending()).toBe(0);

    const countBeforeStop = emitted.length;
    smoother.push(' more text');
    smoother.stop();
    clock.step(16.67);
    expect(emitted.length).toBe(countBeforeStop);
  });
});
