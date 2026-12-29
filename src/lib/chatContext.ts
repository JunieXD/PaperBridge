/**
 * Context engineering & lightweight compaction for Q&A sessions on APIs without prefix caching.
 *
 * Strategy:
 *  - Keep only the latest 1 prior Q&A turn (`RECENT_HISTORY_MESSAGES = 2`) in verbatim form.
 *  - Strip old base64 screenshots from prior turns into compact `[此前已发送 p.X 截图]` placeholders
 *    while preserving current-turn images untouched.
 *  - Collapse overly long prior assistant replies (head + tail) only in the API payload.
 *  - Compact older slid-out turns into a short rolling `memorySummary` stored on `ChatRecord`
 *    (with local BM25 fallback recall for any not-yet-compacted older turns).
 */
import type { ChatImage, ChatMessage } from '../providers/types';
import { tokenize } from './bm25';

export const RECENT_HISTORY_MESSAGES = 2;
export const COMPACT_TRIGGER_MESSAGES = 4;
export const COMPACT_MANUAL_MIN_MESSAGES = 2;
export const MAX_PRIOR_ASSISTANT_CHARS = 1200;
export const MAX_MEMORY_SUMMARY_CHARS = 1000;
export const SMART_CONTEXT_BUDGET_CHARS = 18_000;

export function formatPriorImageStub(images: readonly ChatImage[]): string {
  const pages = [...new Set(images.map((im) => im.pageIndex).filter((p): p is number => typeof p === 'number' && p >= 0))]
    .sort((a, b) => a - b)
    .map((p) => `p.${p + 1}`);
  if (pages.length === 1 && images.length === 1) return `[此前已发送 ${pages[0]} 截图]`;
  if (pages.length > 0) return `[此前已发送 ${pages.join('、')} 共 ${images.length} 张截图]`;
  return `[此前已发送 ${images.length} 张截图]`;
}

/** Denoise a prior history message for API requests without mutating stored messages. */
export function prunePriorMessage(msg: ChatMessage): ChatMessage {
  const hasImages = Boolean(msg.images?.length);
  let content = msg.content;
  if (msg.role === 'user' && hasImages) {
    const stub = formatPriorImageStub(msg.images!);
    content = content.trim() ? `${stub}\n${content}` : stub;
  } else if (msg.role === 'assistant' && content.length > MAX_PRIOR_ASSISTANT_CHARS) {
    const head = content.slice(0, 720).trimEnd();
    const tail = content.slice(-360).trimStart();
    content = `${head}\n\n…[较早回答的中间细节已折叠]…\n\n${tail}`;
  }
  return { role: msg.role, content };
}

function truncateText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars).trimEnd()}…`;
}

/**
 * Lightweight local BM25-style overlap recall over older turns not yet covered by `memorySummary`.
 * Returns the single best-matching snippet (or `''` when no term overlaps).
 */
export function recallUncoveredSnippet(uncovered: readonly ChatMessage[], query: string, maxChars = 600): string {
  if (!uncovered.length) return '';
  const qTerms = [...new Set(tokenize(query))];
  if (!qTerms.length) return '';

  const pairs: Array<{ user?: ChatMessage; assistant?: ChatMessage }> = [];
  for (let i = 0; i < uncovered.length; i++) {
    const m = uncovered[i];
    if (m.role === 'user') {
      const next = uncovered[i + 1];
      if (next?.role === 'assistant') {
        pairs.push({ user: m, assistant: next });
        i++;
      } else {
        pairs.push({ user: m });
      }
    } else if (m.role === 'assistant') {
      pairs.push({ assistant: m });
    }
  }

  let bestScore = 0;
  let bestPair: { user?: ChatMessage; assistant?: ChatMessage } | null = null;
  for (const p of pairs) {
    const text = `${p.user?.content ?? ''}\n${p.assistant?.content ?? ''}`;
    const docSet = new Set(tokenize(text));
    if (!docSet.size) continue;
    let hits = 0;
    for (const qt of qTerms) {
      if (docSet.has(qt)) hits++;
    }
    if (hits === 0) continue;
    const score = hits / Math.sqrt(qTerms.length) + hits * 0.1;
    if (score > bestScore) {
      bestScore = score;
      bestPair = p;
    }
  }

  if (!bestPair) return '';
  const parts: string[] = [];
  if (bestPair.user) {
    const u = prunePriorMessage(bestPair.user).content;
    if (u.trim()) parts.push(`问：${truncateText(u, 220)}`);
  }
  if (bestPair.assistant) {
    const remain = Math.max(120, maxChars - parts.join('\n').length - 8);
    parts.push(`答：${truncateText(bestPair.assistant.content, remain)}`);
  }
  return truncateText(parts.join('\n'), maxChars);
}

/**
 * Assemble the minimal API chat history + `<conversation_memory>` block for the current request.
 */
export function buildCompactedChatHistory(
  history: readonly ChatMessage[],
  opts?: { memorySummary?: string; memoryCoveredCount?: number; recentPrior?: number },
): { apiMessages: ChatMessage[]; memoryBlock: string; recentStartIndex: number; uncoveredCount: number } {
  if (history.length === 0) {
    return { apiMessages: [], memoryBlock: '', recentStartIndex: 0, uncoveredCount: 0 };
  }
  if (history.length === 1) {
    return { apiMessages: [history[0]], memoryBlock: '', recentStartIndex: 0, uncoveredCount: 0 };
  }

  const recentPrior = Math.max(0, opts?.recentPrior ?? RECENT_HISTORY_MESSAGES);
  const prior = history.slice(0, -1);
  const current = history[history.length - 1];

  let recentStartIndex = Math.max(0, prior.length - recentPrior);
  // Never start the API history slice with an orphaned assistant turn.
  while (recentStartIndex < prior.length && prior[recentStartIndex].role === 'assistant') {
    recentStartIndex++;
  }

  const prunedRecent = prior.slice(recentStartIndex).map(prunePriorMessage);
  const safeCovered = Math.max(0, Math.min(opts?.memoryCoveredCount ?? 0, recentStartIndex));
  const uncovered = prior.slice(safeCovered, recentStartIndex);
  const recalled = uncovered.length > 0 ? recallUncoveredSnippet(uncovered, current.content) : '';
  const summary = opts?.memorySummary?.trim() ?? '';

  const sections: string[] = [];
  if (summary) sections.push(`Earlier conversation summary:\n${summary}`);
  if (recalled) sections.push(`Relevant earlier exchange:\n${recalled}`);
  const memoryBlock = sections.length > 0 ? `\n\n<conversation_memory>\n${sections.join('\n\n')}\n</conversation_memory>` : '';

  return {
    apiMessages: [...prunedRecent, current],
    memoryBlock,
    recentStartIndex,
    uncoveredCount: uncovered.length,
  };
}

/** Determine whether enough older messages have slid past the active window to run compaction. */
export function shouldTriggerCompaction(
  totalMessages: number,
  coveredCount = 0,
  minPending = COMPACT_TRIGGER_MESSAGES,
): { shouldCompact: boolean; targetCoveredCount: number; pendingCount: number } {
  const recentStart = Math.max(0, totalMessages - RECENT_HISTORY_MESSAGES);
  const safeCovered = Math.max(0, Math.min(coveredCount, recentStart));
  const pendingCount = recentStart - safeCovered;
  return {
    shouldCompact: pendingCount >= Math.max(1, minPending),
    targetCoveredCount: recentStart,
    pendingCount,
  };
}

/** Build a tiny pure-text compaction prompt that merges previous memory + newly slid-out turns. */
export function buildCompactionMessages(opts: {
  title: string;
  to: string;
  prevSummary?: string;
  slice: readonly ChatMessage[];
}): ChatMessage[] {
  const system = `You maintain a compact, factual memory card for an academic Q&A session about the paper "${opts.title}". Output in ${opts.to} as concise bullet points ONLY (under 450 characters total, no preamble or markdown code fences). Preserve:
- Agreed notation, symbols, and concept definitions
- Key conclusions, formulas, and cited page numbers like (p.3)
- User preferences, focus areas, or corrections
Drop greetings, filler, and verbose derivations.`;

  const transcript = opts.slice
    .map((m) => {
      const text = prunePriorMessage(m).content;
      const roleLabel = m.role === 'user' ? 'User' : 'Assistant';
      return `${roleLabel}: ${truncateText(text, 900)}`;
    })
    .join('\n\n');

  const userParts: string[] = [];
  if (opts.prevSummary?.trim()) {
    userParts.push(`Existing memory:\n${opts.prevSummary.trim()}`);
  }
  userParts.push(`New turns to fold in:\n${transcript}`);
  userParts.push('Return the updated merged memory card.');

  return [
    { role: 'system', content: system },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

/** Clean fences/whitespace and cap compacted memory length. */
export function normalizeMemorySummary(raw: string): string {
  const stripped = raw
    .trim()
    .replace(/^```[\w-]*\s*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .trim();
  if (stripped.length <= MAX_MEMORY_SUMMARY_CHARS) return stripped;
  return `${stripped.slice(0, MAX_MEMORY_SUMMARY_CHARS).trimEnd()}…`;
}
