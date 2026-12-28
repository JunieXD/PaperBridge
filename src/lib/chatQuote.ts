export const MAX_CHAT_QUOTE_CHARS = 1200;

/** Normalize selected Q&A text for quoting in the follow-up composer. */
export function normalizeQuotedText(raw: string): string {
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= MAX_CHAT_QUOTE_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_CHAT_QUOTE_CHARS - 1).trimEnd()}…`;
}

/** Wrap selected text in Chinese quotation marks and insert into the composer without auto-sending. */
export function formatQuotedFollowUp(selected: string, existingInput: string): string {
  const cleaned = normalizeQuotedText(selected);
  if (!cleaned) return existingInput;
  const quoted = `“${cleaned}”\n`;
  if (!existingInput.trim()) return quoted;
  return `${existingInput.trimEnd()}\n${quoted}`;
}

/**
 * Extract clean text from a DOM Range inside a Markdown/KaTeX answer bubble,
 * collapsing `.katex` elements to their TeX source instead of duplicating MathML + HTML glyphs.
 */
export function extractSelectionTextFromRange(range: Range, fallbackText: string): string {
  try {
    const frag = range.cloneContents();
    frag.querySelectorAll('.katex').forEach((node) => {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
      const replacement = tex ? `$${tex}$` : (node.querySelector('.katex-mathml')?.textContent?.trim() ?? node.textContent ?? '');
      node.replaceWith(document.createTextNode(replacement));
    });
    frag.querySelectorAll('.katex-mathml').forEach((node) => node.remove());
    const text = frag.textContent ?? '';
    return normalizeQuotedText(text || fallbackText);
  } catch {
    return normalizeQuotedText(fallbackText);
  }
}
