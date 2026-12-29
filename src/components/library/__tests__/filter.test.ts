import { expect, it } from 'vitest';
import { reuseUnchanged } from '../filter';

const doc = (id: string, extra: object = {}) => ({ id, title: `论文 ${id}`, tags: ['精读'], meta: { authors: [{ family: '王', given: '一' }], year: 2024 }, ...extra });

it('内容没变的论文沿用上一次的对象，变了的、新来的才换', () => {
  const reuse = reuseUnchanged<ReturnType<typeof doc>>();
  const first = reuse([doc('a'), doc('b'), doc('c')]);
  const next = reuse([doc('b'), doc('a', { lastPage: 3 }), doc('d')]);
  expect(next.map((d) => d.id)).toEqual(['b', 'a', 'd']);
  expect(next[0]).toBe(first[1]);
  expect(next[1]).not.toBe(first[0]);
  expect(next[1]).toMatchObject({ lastPage: 3 });
});

it('深处的一项变了也认得出', () => {
  const reuse = reuseUnchanged<ReturnType<typeof doc>>();
  const [a] = reuse([doc('a')]);
  const [b] = reuse([doc('a', { meta: { authors: [{ family: '王', given: '二' }], year: 2024 } })]);
  expect(b).not.toBe(a);
  const [c] = reuse([doc('a', { meta: { authors: [{ family: '王', given: '二' }], year: undefined } })]);
  expect(c).not.toBe(b);
});
