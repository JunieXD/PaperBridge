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

  it('splits top-level unordered and incrementing ordered list items while preserving nested/auto-numbered lists', () => {
    const looseUl = '- first item\n\n- second item\n  continuation\n\n- third item';
    const ru = splitStreamingMarkdownBlocks(looseUl);
    expect(ru.blocks.join('') + ru.tail).toBe(looseUl);
    expect(ru.blocks.length).toBe(2);
    expect(ru.blocks[1]).toContain('continuation');
    expect(ru.tail).toBe('- third item');

    const tightUl = '- alpha\n- beta\n  - nested\n- gamma';
    const rtu = splitStreamingMarkdownBlocks(tightUl);
    expect(rtu.blocks.join('') + rtu.tail).toBe(tightUl);
    expect(rtu.blocks.length).toBe(2);
    expect(rtu.blocks[1]).toContain('- nested');
    expect(rtu.tail).toBe('- gamma');

    const ol = '1. step one\n2. step two\n3. step three';
    const rol = splitStreamingMarkdownBlocks(ol);
    expect(rol.blocks.join('') + rol.tail).toBe(ol);
    expect(rol.blocks).toEqual(['1. step one\n', '2. step two\n']);
    expect(rol.tail).toBe('3. step three');

    const autoOl = '1. first\n1. second\n1. third';
    const rao = splitStreamingMarkdownBlocks(autoOl);
    expect(rao.blocks).toEqual([]);
    expect(rao.tail).toBe(autoOl);
  });

  it('is strictly monotonic across realistic academic Markdown with math, nested lists, tables, and fences', () => {
    const full = [
      '## 核心推导',
      '',
      '由定义可得如下结论：',
      '',
      '1. 先证必要性：',
      '   - 对任意 $\\varepsilon > 0$，存在 $N$',
      '   - 当 $n > N$ 时 $|x_n - x| < \\varepsilon$',
      '2. 再证充分性：',
      '   $$',
      '   \\sum_{i=1}^n a_i = S_n',
      '   2. not a list item',
      '   $$',
      '3. 最后汇总：',
      '',
      '| 方法 | 误差 |',
      '| --- | --- |',
      '| 本文 | 0.01 |',
      '',
      '```python',
      'for i in range(3):',
      '    print(i)',
      '```',
      '',
      '- 要点一',
      '- - -',
      '- 要点二',
      '',
      '结束。',
    ].join('\n');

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
    expect(prevBlocks.length).toBeGreaterThanOrEqual(6);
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
    expect(computeSmoothRate(2)).toBe(28);
    expect(computeSmoothRate(100)).toBe(320);
    expect(computeSmoothRate(300)).toBeGreaterThan(computeSmoothRate(100));
  });

  it('caps 120Hz ticks to ~60Hz cadence while staying frame-rate independent', () => {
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

    expect(out120.length).toBeLessThanOrEqual(6);
    const len60 = out60[out60.length - 1]?.length ?? 0;
    const len120 = out120[out120.length - 1]?.length ?? 0;
    expect(Math.abs(len60 - len120)).toBeLessThanOrEqual(3);

    for (let i = 0; i < 120; i++) c60.step(16.67);
    expect(out60[out60.length - 1]).toBe(burst);
    expect(c60.pending()).toBe(0);
  });

  it('backs off emit cadence when onUpdate renders slowly', () => {
    let now = 0;
    let nextId = 1;
    const queue = new Map<number, (ts: number) => void>();
    const emitted: string[] = [];
    const smoother = createStreamSmoother(
      (s) => {
        emitted.push(s);
        now += 12;
      },
      {
        now: () => now,
        schedule: (cb) => {
          const id = nextId++;
          queue.set(id, cb);
          return id;
        },
        cancel: (id) => {
          queue.delete(id);
        },
      },
    );
    smoother.push('这是一段用来测试慢渲染退避机制的较长流式文本内容，确保不会连续抢占主线程。');
    const step = (dt: number) => {
      now += dt;
      const cbs = [...queue.values()];
      queue.clear();
      for (const cb of cbs) cb(now);
    };
    step(16); // emits once (renderMs = 12 => adaptiveIntervalMs = 28.8)
    expect(emitted.length).toBe(1);
    const afterFirst = now;
    step(16); // delta since lastEmitTime = 16 < 28.8 => skipped
    expect(emitted.length).toBe(1);
    step(Math.max(16, afterFirst + 35 - now));
    expect(emitted.length).toBe(2);
  });

  it('supports setTarget, flush, finish, and stop cleanly', async () => {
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

    smoother.push(' Final tail text that should drain smoothly.');
    const done = smoother.finish(180);
    for (let i = 0; i < 20 && clock.pending() > 0; i++) clock.step(16.67);
    await done;
    expect(emitted[emitted.length - 1]).toBe(smoother.getTarget());

    smoother.push(' Interrupted text');
    const abortedFinish = smoother.finish(180);
    const countBeforeStop = emitted.length;
    smoother.stop();
    await abortedFinish;
    clock.step(16.67);
    expect(emitted.length).toBe(countBeforeStop);
  });
});
