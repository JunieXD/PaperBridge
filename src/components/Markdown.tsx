import { lazy, memo, Suspense, useMemo } from 'react';
import { splitStreamingMarkdownBlocks } from '../lib/chatStream';

const MarkdownBody = lazy(() => import('./MarkdownBody'));

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <Suspense fallback={<div className="result" style={{ whiteSpace: 'pre-wrap' }}>{text}</div>}>
      <MarkdownBody text={text} />
    </Suspense>
  );
});

export const StreamingMarkdown = memo(function StreamingMarkdown({ text }: { text: string }) {
  const { blocks, tail } = useMemo(() => splitStreamingMarkdownBlocks(text), [text]);
  return (
    <>
      {blocks.map((block, i) => (
        <Markdown key={i} text={block} />
      ))}
      {tail ? <Markdown text={tail} /> : null}
    </>
  );
});
