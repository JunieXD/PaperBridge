import '../styles/math.css';
import { memo, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { rehypeMathMarker, renderKatexHtml } from '../lib/katexRender';
import { normaliseMath, remarkKeepPunctuation, remarkSafeInlineTags } from '../lib/markdownPlugins';

const REMARK_PLUGINS = [remarkGfm, remarkMath, remarkSafeInlineTags, remarkKeepPunctuation];
const REHYPE_PLUGINS: Parameters<typeof ReactMarkdown>[0]['rehypePlugins'] = [rehypeMathMarker];

const KatexFormula = memo(function KatexFormula({
  tex,
  display,
  block,
}: {
  tex: string;
  display: boolean;
  block: boolean;
}) {
  const html = renderKatexHtml(tex, display);
  return block ? (
    <div className="katex-slot-block" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span className="katex-slot" dangerouslySetInnerHTML={{ __html: html }} />
  );
});

const MD_COMPONENTS: Components = {
  table: ({ children, node: _node, ...props }) => (
    <div className="md-table-wrap">
      <table {...props}>{children}</table>
    </div>
  ),
  a: ({ children, node: _node, ...props }) => (
    <a {...props} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  div: ({ children, node: _node, ...props }) => {
    const attrs = props as Record<string, unknown>;
    const tex = attrs['data-katex-tex'];
    if (typeof tex === 'string') {
      return <KatexFormula tex={tex} display={attrs['data-katex-display'] === '1'} block />;
    }
    return <div {...props}>{children}</div>;
  },
  span: ({ children, node: _node, ...props }) => {
    const attrs = props as Record<string, unknown>;
    const tex = attrs['data-katex-tex'];
    if (typeof tex === 'string') {
      return <KatexFormula tex={tex} display={attrs['data-katex-display'] === '1'} block={false} />;
    }
    return <span {...props}>{children}</span>;
  },
};

function MarkdownBodyImpl({ text }: { text: string }) {
  const normalized = useMemo(() => normaliseMath(text), [text]);
  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={MD_COMPONENTS}>
        {normalized}
      </ReactMarkdown>
    </div>
  );
}

export default memo(MarkdownBodyImpl);
