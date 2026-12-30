import { lazy, memo, Suspense, useMemo } from 'react';
import { splitStreamingMarkdownBlocks } from '../lib/chatStream';

const MarkdownBody = lazy(() => import('./MarkdownBody'));

const MarkdownBlock = memo(function MarkdownBlock({ text }: { text: string }) {
  return <MarkdownBody text={text} />;
});

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <Suspense fallback={<div className="prose keep">{text}</div>}>
      <MarkdownBlock text={text} />
    </Suspense>
  );
});

export const StreamingMarkdown = memo(function StreamingMarkdown({ text }: { text: string }) {
  const { blocks, tail } = useMemo(() => splitStreamingMarkdownBlocks(text), [text]);
  return (
    <Suspense fallback={<div className="prose keep">{text}</div>}>
      {blocks.map((block, i) => (
        <MarkdownBlock key={i} text={block} />
      ))}
      {tail ? <MarkdownBlock text={tail} /> : null}
    </Suspense>
  );
});
