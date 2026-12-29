import { useLiveQuery } from 'dexie-react-hooks';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { db, uid, type ChatRecord } from '../../db/db';
import { openSettings, pushAndroidBackHandler } from '../../lib/nav';
import { buildPaperContext, type PageText } from '../../lib/bm25';
import {
  MAX_SUB_SESSION_DEPTH,
  OVERFLOW_RECOVERY_BUDGET_CHARS,
  RECENT_HISTORY_MESSAGES,
  SMART_CONTEXT_BUDGET_CHARS,
  buildCompactedChatHistory,
  buildCompactionMessages,
  buildNestedParentSummary,
  buildSubSessionChatHistory,
  compileInstantMemory,
  estimatePayloadTokens,
  estimateTextTokens,
  evaluateCompactionPlan,
  formatContextTraceSummary,
  isContextOverflowError,
  isImagePayloadOverflowError,
  normalizeMemorySummary,
  type ChatContextTrace,
  type SubSessionSeed,
} from '../../lib/chatContext';
import {
  FIGURE_QUICK_PROMPTS,
  MAX_PENDING_IMAGES,
  computeThumbBox,
  encodeImageFile,
  formatChatErrorWithVisionHint,
  getChatThumbUrl,
  imageDataUrl,
  peekChatThumbUrl,
  prepareMultimodalHistory,
} from '../../lib/chatImage';
import { buildChatSystemPrompt, CHAT_MODE_TEMPERATURE } from '../../lib/chatPrompt';
import { extractSelectionTextFromRange, formatQuotedFollowUp } from '../../lib/chatQuote';
import { createStreamSmoother, type StreamSmoother } from '../../lib/chatStream';
import { filterChatTurns, groupMessagesIntoTurns, resolveStickToBottom, type ChatTurn } from '../../lib/chatTurns';
import { isTouchTabletOrMobile } from '../../lib/perf';
import { getDocumentPages } from '../../pdf/loader';
import type { ChatImage, ChatMessage } from '../../providers/types';
import { describeError, getChatLLM, langLabel } from '../../services/translate';
import { useReader } from '../../store/reader';
import { useSettings, type ChatContextMode } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { Icon } from '../Icon';
import { Markdown, StreamingMarkdown } from '../Markdown';

const preloadMarkdownBody = () => void import('../MarkdownBody');

const QUICK = [
  { label: '总结全文', prompt: '请总结这篇论文：研究问题、方法、主要结果和结论。' },
  { label: '方法详解', prompt: '详细解释这篇论文的方法 / 模型 / 实验设计。' },
  { label: '创新与局限', prompt: '这篇论文的主要创新点和贡献是什么？有哪些局限或可改进之处？' },
  { label: '关键术语', prompt: '列出这篇论文的关键术语，并给出中英文对照与简短解释（表格）。' },
  { label: '相关工作', prompt: '梳理论文中提到的相关工作，并说明本文与它们的区别。' },
];

/** Leave room for the answer; ~4 chars per token is a rough upper bound for English. */
const CONTEXT_CHARS = 120_000;
const BOTTOM_THRESHOLD_PX = 64;

interface EphemeralSubSession {
  id: string;
  seed: SubSessionSeed;
  messages: ChatMessage[];
  returnScrollTop: number;
}

class StreamChannel {
  private text = '';
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.text;

  set(next: string) {
    if (next === this.text) return;
    this.text = next;
    for (const listener of this.listeners) listener();
  }
}

const LiveStreamBubble = memo(function LiveStreamBubble({
  channel,
  stage,
}: {
  channel: StreamChannel;
  stage: 'context' | 'waiting' | null;
}) {
  const text = useSyncExternalStore(channel.subscribe, channel.getSnapshot, channel.getSnapshot);
  return (
    <div className="msg assistant">
      <div className="bubble">
        {text ? (
          <StreamingMarkdown text={text} />
        ) : (
          <span className="hint">
            <span className="spinner" /> {stage === 'context' ? '正在准备论文上下文…' : '正在思考…'}
          </span>
        )}
      </div>
    </div>
  );
});

interface ChatTurnCardProps {
  turn: ChatTurn;
  collapsed: boolean;
  flashed: boolean;
  onToggleCollapse: (key: string) => void;
  onPreviewImg: (img: ChatImage) => void;
}

const ChatThumbImg = memo(function ChatThumbImg({
  img,
  alt,
  className,
}: {
  img: ChatImage;
  alt: string;
  className?: string;
}) {
  const box = computeThumbBox(img.width, img.height);
  const [resolved, setResolved] = useState<{ img: ChatImage; src: string } | null>(() => {
    const hit = peekChatThumbUrl(img);
    return hit ? { img, src: hit } : null;
  });

  const cached = resolved?.img === img ? resolved.src : peekChatThumbUrl(img);

  useEffect(() => {
    if (peekChatThumbUrl(img)) return;
    let cancelled = false;
    void getChatThumbUrl(img).then((url) => {
      if (!cancelled) setResolved({ img, src: url });
    });
    return () => {
      cancelled = true;
    };
  }, [img]);

  if (!cached) {
    return (
      <span
        className="msg-img-placeholder"
        style={box ? { width: box.width, height: box.height } : undefined}
        aria-label={alt}
      />
    );
  }
  return (
    <img
      src={cached}
      alt={alt}
      className={className}
      width={box?.width}
      height={box?.height}
      decoding="async"
      loading="eager"
    />
  );
});

const ChatTurnCard = memo(function ChatTurnCard({
  turn,
  collapsed,
  flashed,
  onToggleCollapse,
  onPreviewImg,
}: ChatTurnCardProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const hasAnswer = turn.assistants.length > 0;
  const copyAnswer = () => {
    const text = turn.assistants.map((a) => a.content).join('\n\n');
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  };

  return (
    <section
      className={`chat-turn${flashed ? ' flash' : ''}`}
      data-turn={turn.turnNumber}
      data-turn-key={turn.key}
    >
      {turn.user && (
        <div className="msg user">
          <div className="chat-turn-head">
            <span className="chat-turn-badge">Q{turn.turnNumber}</span>
            {turn.firstImagePage !== undefined && (
              <span className="chat-turn-meta">p.{turn.firstImagePage + 1} 图</span>
            )}
            <div className="spacer" />
            {hasAnswer && (
              <button
                type="button"
                className="chat-mini-btn"
                onClick={() => onToggleCollapse(turn.key)}
                title={collapsed ? '展开此轮回答' : '收起此轮回答，方便翻阅'}
              >
                {collapsed ? '展开' : '收起'}
              </button>
            )}
            {hasAnswer && (
              <button type="button" className="chat-mini-btn" onClick={copyAnswer} title="复制此轮回答">
                {copied ? '已复制' : '复制'}
              </button>
            )}
          </div>
          <div className="bubble">
            {turn.user.images && turn.user.images.length > 0 && (
              <div className="msg-images">
                {turn.user.images.map((img, j) => (
                  <button
                    key={j}
                    type="button"
                    className="msg-img-card"
                    title={img.pageIndex !== undefined ? `点击放大查看（第 ${img.pageIndex + 1} 页截图）` : '点击放大查看'}
                    onClick={() => onPreviewImg(img)}
                  >
                    <ChatThumbImg
                      img={img}
                      alt={img.pageIndex !== undefined ? `第 ${img.pageIndex + 1} 页图表` : '图表截图'}
                      className="msg-img-thumb"
                    />
                    {img.pageIndex !== undefined && <span className="chat-thumb-badge">p.{img.pageIndex + 1}</span>}
                  </button>
                ))}
              </div>
            )}
            {turn.quote && (
              <details className="chat-quote-box">
                <summary>引用原文</summary>
                <div className="chat-quote-text">{turn.quote}</div>
              </details>
            )}
            {turn.question && <div className="chat-user-text">{turn.question}</div>}
          </div>
        </div>
      )}
      {hasAnswer && (
        <div className="msg assistant">
          {!turn.user && (
            <div className="chat-turn-head assistant-only">
              <span className="chat-turn-badge">A{turn.turnNumber}</span>
              <div className="spacer" />
              <button type="button" className="chat-mini-btn" onClick={() => onToggleCollapse(turn.key)}>
                {collapsed ? '展开' : '收起'}
              </button>
              <button type="button" className="chat-mini-btn" onClick={copyAnswer}>
                {copied ? '已复制' : '复制'}
              </button>
            </div>
          )}
          <div className="bubble">
            {collapsed ? (
              <button type="button" className="chat-collapsed-bar" onClick={() => onToggleCollapse(turn.key)}>
                已收起回答（约 {turn.answerChars} 字）· 点击展开
              </button>
            ) : (
              turn.assistants.map((a, idx) => (
                <div key={idx} className={idx > 0 ? 'chat-ans-part' : undefined}>
                  <Markdown text={a.content} />
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
});

export function ChatPanel() {
  const docId = useReader((s) => s.docId);
  const pdf = useReader((s) => s.pdf);
  const title = useReader((s) => s.title);
  const sideOpen = useReader((s) => s.sideOpen);
  const sideTab = useReader((s) => s.sideTab);
  const docActive = useTabs((s) => s.active.kind === 'doc' && s.active.docId === docId);
  const chatVisible = docActive && sideOpen && sideTab === 'chat';
  const chatMode = useSettings((s) => s.chatMode);
  const chatContextMode = useSettings((s) => s.chatContextMode ?? 'smart');
  const chatCompactionMode = useSettings((s) => s.chatCompactionMode ?? 'instant');
  const cropMode = useReader((s) => s.cropMode);
  const toggleCropMode = useReader((s) => s.toggleCropMode);
  const chats = useLiveQuery(
    async () =>
      docId
        ? (await db.chats.where('docId').equals(docId).toArray()).sort((a, b) => b.updatedAt - a.updatedAt)
        : [],
    [docId],
  );
  const [chatId, setChatId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [pendingState, setPendingState] = useState<{ docId: string | null; images: ChatImage[] }>({ docId: null, images: [] });
  const [previewState, setPreviewState] = useState<{ docId: string | null; img: ChatImage } | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamChannel] = useState(() => new StreamChannel());
  const [streamStage, setStreamStage] = useState<'context' | 'waiting' | null>(null);
  const [error, setError] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [compactingChatId, setCompactingChatId] = useState<string | null>(null);
  const [lastTraceState, setLastTraceState] = useState<{ chatId: string; trace: ChatContextTrace } | null>(null);
  const [pinnedDraftState, setPinnedDraftState] = useState<{ chatId: string; value: string } | null>(null);
  const [navQuery, setNavQuery] = useState('');
  const [collapsedState, setCollapsedState] = useState<{ scope: string; keys: Record<string, boolean> }>({ scope: '', keys: {} });
  const [flashTurn, setFlashTurn] = useState<number | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [activeTurn, setActiveTurn] = useState(1);
  const [chatSelState, setChatSelState] = useState<{
    scope: string;
    text: string;
    x: number;
    y: number;
    below: boolean;
    turnNumber?: number;
  } | null>(null);
  const [subStackState, setSubStackState] = useState<{
    docId: string | null;
    frames: EphemeralSubSession[];
  }>({ docId: null, frames: [] });
  const chatSelActedRef = useRef<typeof chatSelState>(null);
  const chatSelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRestoreScrollRef = useRef<{ docId: string | null; scrollTop: number } | null>(null);
  const subDepthRef = useRef(0);
  const prevSubDepthRef = useRef(0);

  const subStack = useMemo(
    () => (subStackState.docId === docId ? subStackState.frames : []),
    [subStackState, docId],
  );
  const subDepth = subStack.length;
  const subSession = subDepth > 0 ? subStack[subDepth - 1] : null;
  const pendingImages = pendingState.docId === docId ? pendingState.images : [];
  const previewImg = previewState && previewState.docId === docId ? previewState.img : null;

  useEffect(() => {
    if (!previewImg) return;
    return pushAndroidBackHandler(() => {
      setPreviewState(null);
      return true;
    });
  }, [previewImg]);

  useEffect(() => {
    if (!navOpen) return;
    return pushAndroidBackHandler(() => {
      setNavOpen(false);
      return true;
    });
  }, [navOpen]);

  useEffect(() => {
    if (!memoryOpen) return;
    return pushAndroidBackHandler(() => {
      setMemoryOpen(false);
      return true;
    });
  }, [memoryOpen]);

  const setPendingImages = useCallback(
    (updater: ChatImage[] | ((prev: ChatImage[]) => ChatImage[])) => {
      setPendingState((s) => {
        const base = s.docId === docId ? s.images : [];
        const next = typeof updater === 'function' ? updater(base) : updater;
        return { docId, images: next };
      });
    },
    [docId],
  );
  const setPreviewImg = useCallback(
    (img: ChatImage | null) => {
      setPreviewState(img ? { docId, img } : null);
    },
    [docId],
  );

  const ctrlRef = useRef<AbortController | null>(null);
  const compactCtrlRef = useRef<AbortController | null>(null);
  const pinnedSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listInnerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const docPagesRef = useRef<{ docId: string; pages: PageText[] } | null>(null);
  const docPagesPromiseRef = useRef<{ docId: string; promise: Promise<PageText[]> } | null>(null);
  const stickToBottomRef = useRef(true);
  const isAtBottomRef = useRef(true);
  const prevScrollTopRef = useRef(0);
  const activeTurnRef = useRef(1);
  const smootherRef = useRef<StreamSmoother | null>(null);
  const scrollRafRef = useRef(0);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendRef = useRef<(text: string, forceFullText?: boolean, overrideImages?: ChatImage[]) => Promise<void>>(async () => {});

  const chat: ChatRecord | undefined = chats?.find((c) => c.id === chatId) ?? (chatId === null ? chats?.[0] : undefined);
  const messages = useMemo(() => chat?.messages ?? [], [chat]);
  const chatScope = `${docId ?? ''}:${chat?.id ?? ''}`;
  const collapsedKeys = useMemo(
    () => (collapsedState.scope === chatScope ? collapsedState.keys : {}),
    [collapsedState, chatScope],
  );

  const turns = useMemo(() => groupMessagesIntoTurns(messages), [messages]);
  const displayMessages = subSession ? subSession.messages : messages;
  const displayTurns = useMemo(() => groupMessagesIntoTurns(displayMessages), [displayMessages]);
  const filteredTurns = useMemo(() => filterChatTurns(turns, navQuery), [turns, navQuery]);
  const allCollapsed = turns.length > 0 && turns.every((t) => !!collapsedKeys[t.key]);
  const chatSel = chatSelState && chatSelState.scope === chatScope ? chatSelState : null;

  const captureChatSelection = useCallback(() => {
    const listEl = listRef.current;
    const sel = window.getSelection();
    if (!listEl || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setChatSelState(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!listEl.contains(range.startContainer) || !listEl.contains(range.endContainer)) {
      setChatSelState(null);
      return;
    }
    const anchorEl = (
      range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement
    ) as HTMLElement | null;
    if (!anchorEl || anchorEl.closest('input, textarea, button') || !anchorEl.closest('.bubble, .msg')) {
      setChatSelState(null);
      return;
    }
    const text = extractSelectionTextFromRange(range, sel.toString());
    if (!text) {
      setChatSelState(null);
      return;
    }
    const rawRect = range.getBoundingClientRect();
    const rect = rawRect.width > 0 || rawRect.height > 0 ? rawRect : range.getClientRects()[0];
    if (!rect || (rect.width === 0 && rect.height === 0)) return;
    const listRect = listEl.getBoundingClientRect();
    const isTouch = isTouchTabletOrMobile();
    const below = isTouch ? rect.bottom < window.innerHeight - 96 : rect.top < listRect.top + 46;
    const y = below
      ? Math.min(window.innerHeight - 54, rect.bottom + (isTouch ? 24 : 8))
      : Math.max(54, rect.top - 8);
    const minX = Math.max(listRect.left + 72, 76);
    const maxX = Math.min(listRect.right - 72, window.innerWidth - 76);
    const rawX = rect.left + rect.width / 2;
    const x = minX <= maxX ? Math.min(Math.max(rawX, minX), maxX) : window.innerWidth / 2;
    const turnAttr = anchorEl.closest<HTMLElement>('[data-turn]')?.dataset.turn;
    const turnNumber = turnAttr ? Number(turnAttr) || undefined : undefined;
    setChatSelState({ scope: chatScope, text, x, y, below, turnNumber });
  }, [chatScope]);

  const enterSubSession = useCallback(
    (selText: string, sourceTurnNum?: number) => {
      if (ctrlRef.current) return;
      if (subDepth >= MAX_SUB_SESSION_DEPTH) {
        setChatSelState(null);
        window.getSelection()?.removeAllRanges();
        setError('无法再增加新的子会话（已达 100 层上限）');
        return;
      }
      const returnScrollTop = listRef.current?.scrollTop ?? 0;
      const pinned = subSession
        ? subSession.seed.parentPinnedRules
        : (pinnedDraftState?.chatId === chat?.id ? pinnedDraftState?.value : chat?.pinnedRules)?.trim() || undefined;
      const parentMem = subSession
        ? buildNestedParentSummary(subSession.seed, subSession.messages, 1000) || undefined
        : chat?.memorySummary?.trim() ||
          (messages.length > 0
            ? compileInstantMemory({ slice: messages.slice(0, Math.max(0, messages.length - 2)), maxChars: 900 }) || undefined
            : undefined);
      const sourceTurn =
        (sourceTurnNum ? displayTurns.find((t) => t.turnNumber === sourceTurnNum) : undefined) ??
        displayTurns[displayTurns.length - 1];
      const seed: SubSessionSeed = {
        selectedText: selText,
        parentPinnedRules: pinned,
        parentMemorySummary: parentMem,
        sourceTurnQuestion: sourceTurn ? sourceTurn.question || sourceTurn.quote : undefined,
        sourceTurnAnswer: sourceTurn ? sourceTurn.assistants.map((a) => a.content).join('\n\n') : undefined,
      };
      pendingRestoreScrollRef.current = null;
      setChatSelState(null);
      window.getSelection()?.removeAllRanges();
      setNavOpen(false);
      setMemoryOpen(false);
      setError('');
      setPendingImages([]);
      setInput('');
      const frame: EphemeralSubSession = { id: uid(), seed, messages: [], returnScrollTop };
      setSubStackState((cur) => ({
        docId,
        frames: [...(cur.docId === docId ? cur.frames : []), frame],
      }));
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    [chat, displayTurns, docId, messages, pinnedDraftState, setPendingImages, subDepth, subSession],
  );

  const exitSubSession = useCallback(() => {
    ctrlRef.current?.abort();
    ctrlRef.current = null;
    smootherRef.current?.stop();
    smootherRef.current = null;
    streamChannel.set('');
    setIsStreaming(false);
    setStreamStage(null);
    setError('');
    setPendingImages([]);
    setInput('');
    setChatSelState(null);
    window.getSelection()?.removeAllRanges();
    const popped = subStack[subStack.length - 1];
    pendingRestoreScrollRef.current = popped ? { docId, scrollTop: popped.returnScrollTop } : null;
    setSubStackState((cur) =>
      cur.docId === docId && cur.frames.length > 0 ? { docId, frames: cur.frames.slice(0, -1) } : cur,
    );
  }, [docId, setPendingImages, streamChannel, subStack]);

  const exitAllSubSessions = useCallback(() => {
    ctrlRef.current?.abort();
    ctrlRef.current = null;
    smootherRef.current?.stop();
    smootherRef.current = null;
    streamChannel.set('');
    setIsStreaming(false);
    setStreamStage(null);
    setError('');
    setPendingImages([]);
    setInput('');
    setChatSelState(null);
    window.getSelection()?.removeAllRanges();
    const rootScroll = subStack[0]?.returnScrollTop;
    pendingRestoreScrollRef.current = rootScroll !== undefined ? { docId, scrollTop: rootScroll } : null;
    setSubStackState({ docId: null, frames: [] });
  }, [docId, setPendingImages, streamChannel, subStack]);

  useEffect(() => {
    if (!subSession) return;
    return pushAndroidBackHandler(() => {
      exitSubSession();
      return true;
    });
  }, [subSession, exitSubSession]);

  const quoteIntoInput = useCallback((text: string) => {
    setChatSelState(null);
    window.getSelection()?.removeAllRanges();
    let caretPos = 0;
    setInput((cur) => {
      const next = formatQuotedFollowUp(text, cur);
      caretPos = next.length;
      return next;
    });
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      try {
        el.setSelectionRange(caretPos, caretPos);
      } catch {
        /* ignore */
      }
      el.scrollTop = el.scrollHeight;
    });
  }, []);

  useEffect(() => {
    const onSelectionChange = () => {
      const listEl = listRef.current;
      const sel = window.getSelection();
      if (!listEl || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
        if (chatSelTimerRef.current) {
          clearTimeout(chatSelTimerRef.current);
          chatSelTimerRef.current = null;
        }
        setChatSelState(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!listEl.contains(range.startContainer) || !listEl.contains(range.endContainer)) {
        if (chatSelTimerRef.current) {
          clearTimeout(chatSelTimerRef.current);
          chatSelTimerRef.current = null;
        }
        setChatSelState(null);
        return;
      }
      if (!isTouchTabletOrMobile()) return;
      if (chatSelTimerRef.current) clearTimeout(chatSelTimerRef.current);
      chatSelTimerRef.current = setTimeout(() => {
        chatSelTimerRef.current = null;
        captureChatSelection();
      }, 140);
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      if (chatSelTimerRef.current) {
        clearTimeout(chatSelTimerRef.current);
        chatSelTimerRef.current = null;
      }
    };
  }, [captureChatSelection]);

  useEffect(() => {
    if (!chatSel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setChatSelState(null);
        window.getSelection()?.removeAllRanges();
      }
    };
    const onResize = () => setChatSelState(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    const offBack = pushAndroidBackHandler(() => {
      setChatSelState(null);
      window.getSelection()?.removeAllRanges();
      return true;
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      offBack();
    };
  }, [chatSel]);

  const ensureDocPages = useCallback(
    (targetPdf: NonNullable<typeof pdf>, targetDocId: string): Promise<PageText[]> => {
      if (docPagesRef.current?.docId === targetDocId) return Promise.resolve(docPagesRef.current.pages);
      if (docPagesPromiseRef.current?.docId === targetDocId) return docPagesPromiseRef.current.promise;
      const promise = getDocumentPages(targetPdf, targetDocId)
        .then((pages) => {
          docPagesRef.current = { docId: targetDocId, pages };
          return pages;
        })
        .finally(() => {
          if (docPagesPromiseRef.current?.docId === targetDocId) docPagesPromiseRef.current = null;
        });
      docPagesPromiseRef.current = { docId: targetDocId, promise };
      return promise;
    },
    [],
  );

  // Pre-warm Markdown/KaTeX chunk and extracted PDF text during idle time while the Chat tab is open.
  useEffect(() => {
    if (!sideOpen || sideTab !== 'chat' || !docId || !pdf) return;
    const run = () => {
      preloadMarkdownBody();
      if (chatContextMode !== 'none') void ensureDocPages(pdf, docId).catch(() => {});
    };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(run, { timeout: 1200 });
      return () => cancelIdleCallback(id);
    }
    const t = setTimeout(run, 250);
    return () => clearTimeout(t);
  }, [sideOpen, sideTab, docId, pdf, chatContextMode, ensureDocPages]);

  useEffect(() => {
    if (!previewImg) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewImg(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewImg, setPreviewImg]);

  useEffect(() => {
    let alive = true;
    const apply = () => {
      if (!alive) return;
      const h = useReader.getState().handoff;
      if (h?.target !== 'chat') return;
      useReader.getState().consumeHandoff();
      if (h.image) {
        const img = h.image;
        if (h.autoSend && h.text.trim() && !ctrlRef.current) {
          void sendRef.current(h.text, undefined, [img]);
          return;
        }
        setPendingState((s) => {
          const activeDocId = useReader.getState().docId;
          const base = s.docId === activeDocId ? s.images : [];
          return { docId: activeDocId, images: [...base, img].slice(-MAX_PENDING_IMAGES) };
        });
        if (h.text) {
          setInput((v) => (v.trim() ? v : h.text));
        }
        setTimeout(() => inputRef.current?.focus(), 0);
        return;
      }
      setInput((v) => `> ${h.text.replace(/\n/g, '\n> ')}\n\n${v}`);
      setTimeout(() => inputRef.current?.focus(), 0);
    };
    const unsub = useReader.subscribe(apply);
    queueMicrotask(apply);
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const snapToLatest = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    prevScrollTopRef.current = el.scrollTop;
    const latestTurn = Math.max(1, el.getElementsByClassName('chat-turn').length);
    if (activeTurnRef.current !== latestTurn) {
      activeTurnRef.current = latestTurn;
      setActiveTurn(latestTurn);
    }
  }, []);

  // Restore parent scroll position on pop, or reset to top when entering a deeper empty sub-session.
  useLayoutEffect(() => {
    const prevDepth = prevSubDepthRef.current;
    prevSubDepthRef.current = subDepth;
    subDepthRef.current = subDepth;
    const el = listRef.current;
    const pending = pendingRestoreScrollRef.current;
    if (pending !== null && pending.docId === docId && subDepth < prevDepth) {
      pendingRestoreScrollRef.current = null;
      if (!el) return;
      const apply = () => {
        el.scrollTop = pending.scrollTop;
        prevScrollTopRef.current = el.scrollTop;
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_THRESHOLD_PX;
        stickToBottomRef.current = nearBottom;
        isAtBottomRef.current = nearBottom;
      };
      apply();
      const raf = requestAnimationFrame(() => {
        apply();
        setIsAtBottom(isAtBottomRef.current);
      });
      return () => cancelAnimationFrame(raf);
    }
    if (pending !== null && pending.docId !== docId) {
      pendingRestoreScrollRef.current = null;
    }
    if (subDepth > prevDepth) {
      pendingRestoreScrollRef.current = null;
      if (el) {
        el.scrollTop = 0;
        prevScrollTopRef.current = 0;
      }
      stickToBottomRef.current = true;
      isAtBottomRef.current = true;
      const raf = requestAnimationFrame(() => setIsAtBottom(true));
      return () => cancelAnimationFrame(raf);
    }
  }, [docId, subDepth]);

  // Snap to the latest turn every time Q&A becomes visible or conversation changes.
  useLayoutEffect(() => {
    if (!chatVisible || subDepthRef.current > 0 || pendingRestoreScrollRef.current !== null) return;
    stickToBottomRef.current = true;
    const needsBottomSync = !isAtBottomRef.current;
    isAtBottomRef.current = true;
    snapToLatest();
    const raf = requestAnimationFrame(() => {
      if (!stickToBottomRef.current) return;
      if (needsBottomSync) setIsAtBottom(true);
      snapToLatest();
    });
    return () => cancelAnimationFrame(raf);
  }, [chatVisible, chatScope, snapToLatest]);

  const pinBottomOnly = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight < el.scrollHeight) {
      el.scrollTop = el.scrollHeight;
      prevScrollTopRef.current = el.scrollTop;
    }
  }, []);

  // Keep pinned to the bottom as async Dexie data, lazy Markdown/KaTeX, images, or streaming expand height.
  useEffect(() => {
    if (!chatVisible || typeof ResizeObserver === 'undefined') return;
    const inner = listInnerRef.current;
    if (!inner) return;
    const ro = new ResizeObserver(() => {
      if (stickToBottomRef.current) pinBottomOnly();
    });
    ro.observe(inner);
    return () => ro.disconnect();
  }, [chatVisible, pinBottomOnly]);

  // Only follow the bottom automatically when the user has not scrolled up to read earlier turns.
  useEffect(() => {
    if (!chatVisible || !stickToBottomRef.current) return;
    snapToLatest();
  }, [displayMessages.length, isStreaming, chatVisible, snapToLatest]);

  useEffect(
    () => () => {
      ctrlRef.current?.abort();
      compactCtrlRef.current?.abort();
      smootherRef.current?.stop();
      smootherRef.current = null;
      if (pinnedSaveTimerRef.current) clearTimeout(pinnedSaveTimerRef.current);
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    },
    [],
  );

  const onListScroll = useCallback(() => {
    setChatSelState((prev) => (prev ? null : prev));
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const el = listRef.current;
      if (!el) return;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_THRESHOLD_PX;
      const nextStick = resolveStickToBottom({
        nearBottom,
        prevStick: stickToBottomRef.current,
        scrollTop: el.scrollTop,
        prevScrollTop: prevScrollTopRef.current,
      });
      prevScrollTopRef.current = el.scrollTop;
      stickToBottomRef.current = nextStick;
      if (isAtBottomRef.current !== nextStick) {
        isAtBottomRef.current = nextStick;
        setIsAtBottom(nextStick);
      }

      const sections = el.getElementsByClassName('chat-turn');
      if (sections.length === 0) return;
      const probeTop = el.scrollTop + Math.min(80, el.clientHeight * 0.25);
      let lo = 0;
      let hi = sections.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if ((sections[mid] as HTMLElement).offsetTop <= probeTop) lo = mid;
        else hi = mid - 1;
      }
      const current = Number((sections[lo] as HTMLElement).dataset.turn) || 1;
      if (activeTurnRef.current !== current) {
        activeTurnRef.current = current;
        setActiveTurn(current);
      }
    });
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    isAtBottomRef.current = true;
    setIsAtBottom(true);
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    prevScrollTopRef.current = el.scrollHeight;
  }, []);

  const toggleCollapseTurn = useCallback(
    (key: string) => {
      setCollapsedState((s) => {
        const base = s.scope === chatScope ? s.keys : {};
        return { scope: chatScope, keys: { ...base, [key]: !base[key] } };
      });
    },
    [chatScope],
  );

  const toggleCollapseAll = useCallback(() => {
    if (allCollapsed) {
      setCollapsedState({ scope: chatScope, keys: {} });
      return;
    }
    const next: Record<string, boolean> = {};
    for (const t of turns) {
      if (t.assistants.length > 0) next[t.key] = true;
    }
    setCollapsedState({ scope: chatScope, keys: next });
  }, [allCollapsed, chatScope, turns]);

  const jumpToTurn = useCallback(
    (turnNumber: number, closeDrawer = false) => {
      const target = turns.find((t) => t.turnNumber === turnNumber);
      if (!target) return;
      if (collapsedKeys[target.key]) {
        setCollapsedState((s) => {
          const base = s.scope === chatScope ? s.keys : {};
          return { scope: chatScope, keys: { ...base, [target.key]: false } };
        });
      }
      if (closeDrawer) setNavOpen(false);
      stickToBottomRef.current = false;
      isAtBottomRef.current = false;
      setIsAtBottom(false);
      activeTurnRef.current = turnNumber;
      setActiveTurn(turnNumber);
      setFlashTurn(turnNumber);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlashTurn(null), 1300);
      requestAnimationFrame(() => {
        const el = listRef.current;
        const sec = el?.querySelector<HTMLElement>(`[data-turn="${turnNumber}"]`);
        if (!el || !sec) return;
        const top = Math.max(0, sec.offsetTop - 8);
        prevScrollTopRef.current = top;
        el.scrollTo({ top, behavior: 'smooth' });
      });
    },
    [turns, collapsedKeys, chatScope],
  );

  const runCompaction = useCallback(
    async (
      targetChatId: string,
      fullMessages: ChatMessage[],
      prevSummary: string | undefined,
      prevCovered: number,
      manual: boolean,
    ) => {
      const s = useSettings.getState();
      const compactionMode = s.chatCompactionMode ?? 'instant';
      const plan = evaluateCompactionPlan(fullMessages, prevCovered, {
        mode: compactionMode,
        manual,
      });
      if (!plan.shouldCompact) return;

      const slice = fullMessages.slice(prevCovered, plan.targetCoveredCount);
      if (compactionMode === 'instant') {
        const cleaned = compileInstantMemory({
          prevSummary,
          slice,
          startTurnNumber: Math.floor(prevCovered / 2) + 1,
        });
        if (!cleaned) return;
        const latest = await db.chats.get(targetChatId);
        if (
          !latest ||
          (latest.memoryCoveredCount ?? 0) >= plan.targetCoveredCount ||
          latest.messages.length < plan.targetCoveredCount
        ) {
          return;
        }
        await db.chats.update(targetChatId, {
          memorySummary: cleaned,
          memoryCoveredCount: plan.targetCoveredCount,
          updatedAt: Date.now(),
        });
        return;
      }

      if (compactCtrlRef.current) return;
      let llm;
      try {
        llm = getChatLLM();
      } catch (e) {
        if (manual) setError(describeError(e));
        return;
      }
      const ctrl = new AbortController();
      compactCtrlRef.current = ctrl;
      setCompactingChatId(targetChatId);
      let summaryOut = '';
      try {
        for await (const d of llm.provider.chat({
          messages: buildCompactionMessages({
            title,
            to: langLabel(s.targetLang),
            prevSummary,
            slice,
          }),
          signal: ctrl.signal,
          temperature: 0.1,
        })) {
          summaryOut += d;
        }
        const cleaned = normalizeMemorySummary(summaryOut);
        if (!cleaned || ctrl.signal.aborted) return;
        const latest = await db.chats.get(targetChatId);
        if (
          !latest ||
          (latest.memoryCoveredCount ?? 0) >= plan.targetCoveredCount ||
          latest.messages.length < plan.targetCoveredCount
        ) {
          return;
        }
        await db.chats.update(targetChatId, {
          memorySummary: cleaned,
          memoryCoveredCount: plan.targetCoveredCount,
          updatedAt: Date.now(),
        });
      } catch (e) {
        if (manual && !ctrl.signal.aborted) {
          setError(`记忆压缩失败：${describeError(e)}`);
        }
      } finally {
        if (compactCtrlRef.current === ctrl) {
          compactCtrlRef.current = null;
          setCompactingChatId(null);
        }
      }
    },
    [title],
  );

  const send = async (text: string, forceFullText?: boolean, overrideImages?: ChatImage[]) => {
    const attached = overrideImages ?? pendingImages;
    const trimmed = text.trim();
    // Synchronous lock: the controller is claimed before the first await.
    if (!docId || !pdf || (!trimmed && attached.length === 0) || ctrlRef.current) return;
    setError('');
    let llm;
    try {
      llm = getChatLLM();
    } catch (e) {
      setError(describeError(e));
      return;
    }
    preloadMarkdownBody();
    const activeSub = subSession;
    const effectiveCtxMode: ChatContextMode = forceFullText ? 'full' : chatContextMode;
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    const s = useSettings.getState();
    const compactionMode = s.chatCompactionMode ?? 'instant';
    const mode = s.chatMode ?? 'extended';
    const finalText = trimmed || '请结合论文内容详细解读这张图表。';
    const userMsg: ChatMessage = attached.length ? { role: 'user', content: finalText, images: attached } : { role: 'user', content: finalText };
    const history = activeSub ? [...activeSub.messages, userMsg] : [...messages, userMsg];
    const id = chat?.id ?? uid();
    const existingMemorySummary = chat?.memorySummary;
    const existingMemoryCovered = chat?.memoryCoveredCount ?? 0;
    const existingPinnedRules = (pinnedDraftState?.chatId === chat?.id ? pinnedDraftState?.value : chat?.pinnedRules)?.trim() || '';
    const currentPage = (attached[0]?.pageIndex ?? useReader.getState().currentPage) + 1;
    const recentQuery = activeSub
      ? `${activeSub.seed.selectedText}\n${finalText}`
      : history
          .filter((m) => m.role === 'user')
          .slice(-2)
          .map((m) => m.content)
          .join('\n');
    let out = '';
    let requestHasImages = attached.length > 0;
    const smoother = createStreamSmoother((displayed) => streamChannel.set(displayed));
    smootherRef.current = smoother;
    stickToBottomRef.current = true;
    isAtBottomRef.current = true;
    setIsAtBottom(true);
    streamChannel.set('');
    setIsStreaming(true);
    setStreamStage(effectiveCtxMode !== 'none' ? 'context' : 'waiting');
    if (!overrideImages) setPendingImages([]);
    setInput('');
    try {
      if (activeSub) {
        setSubStackState((cur) => {
          if (cur.docId !== docId || cur.frames.length === 0) return cur;
          const top = cur.frames[cur.frames.length - 1];
          if (top.id !== activeSub.id) return cur;
          return { docId, frames: [...cur.frames.slice(0, -1), { ...top, messages: history }] };
        });
      } else {
        await db.chats.put({
          id,
          docId,
          title: chat?.title ?? finalText.slice(0, 40),
          messages: history,
          updatedAt: Date.now(),
          ...(existingMemorySummary ? { memorySummary: existingMemorySummary } : {}),
          ...(existingMemoryCovered > 0 ? { memoryCoveredCount: existingMemoryCovered } : {}),
          ...(existingPinnedRules ? { pinnedRules: existingPinnedRules } : {}),
        });
        setChatId(id);
      }
      const pages = effectiveCtxMode !== 'none' ? await ensureDocPages(pdf, docId) : null;
      ctrl.signal.throwIfAborted();

      const buildAttempt = (opts: {
        ctxMode: ChatContextMode;
        ragBudget: number;
        frontPages: number;
        recentPrior: number;
        stripCurrentImages: boolean;
        recoveredFromOverflow: boolean;
      }) => {
        let paperContext = '';
        let paperMode: ChatContextTrace['paperMode'] = 'none';
        let selectedPages: number[] = [];
        let totalPages = pages?.length ?? 0;
        if (opts.ctxMode !== 'none' && pages) {
          const built = buildPaperContext(pages, {
            query: recentQuery,
            currentPage,
            fullLimit: CONTEXT_CHARS,
            ragBudget: opts.ragBudget,
            forceRetrieval: opts.ctxMode === 'smart',
            frontPages: opts.frontPages,
          });
          paperContext = `\n\n<paper>\n${built.context}\n</paper>`;
          paperMode = built.mode === 'full' ? 'full' : 'smart';
          selectedPages = built.selectedPages;
          totalPages = built.totalPages;
        }
        const compacted = activeSub
          ? buildSubSessionChatHistory(history, activeSub.seed, {
              recentPrior: opts.recentPrior,
              stripCurrentImages: opts.stripCurrentImages,
            })
          : buildCompactedChatHistory(history, {
              memorySummary: existingMemorySummary,
              memoryCoveredCount: existingMemoryCovered,
              pinnedRules: existingPinnedRules,
              recentPrior: opts.recentPrior,
              stripCurrentImages: opts.stripCurrentImages,
            });
        const apiHistory = prepareMultimodalHistory(compacted.apiMessages);
        const hasImages = apiHistory.some((m) => !!m.images?.length);
        const system = buildChatSystemPrompt({
          template: s.prompts.chatSystem,
          to: langLabel(s.targetLang),
          title,
          mode,
          paperContext,
          hasImages,
        });
        const paperTokens = estimateTextTokens(paperContext);
        const historyTokens = estimatePayloadTokens(apiHistory);
        const estimatedTokens = estimateTextTokens(system) + historyTokens;
        const recentTurns = Math.ceil(Math.max(0, history.length - 1 - compacted.recentStartIndex) / 2);
        const trace: ChatContextTrace = {
          paperMode,
          selectedPages,
          totalPages,
          paperTokens,
          historyTokens,
          estimatedTokens,
          checkpointTurns: existingMemorySummary ? Math.floor(existingMemoryCovered / 2) : 0,
          recentTurns,
          prunedOldImages: compacted.prunedOldImages,
          recoveredFromOverflow: opts.recoveredFromOverflow,
          compactionMode,
        };
        return { wireMessages: [{ role: 'system' as const, content: system }, ...apiHistory], trace, hasImages };
      };

      const runStream = async (wireMessages: ChatMessage[]) => {
        for await (const d of llm.provider.chat({
          messages: wireMessages,
          signal: ctrl.signal,
          temperature: llm.cfg.temperature ?? CHAT_MODE_TEMPERATURE[mode],
        })) {
          out += d;
          smoother.push(d);
        }
      };

      const primary = buildAttempt({
        ctxMode: effectiveCtxMode,
        ragBudget: effectiveCtxMode === 'smart' ? SMART_CONTEXT_BUDGET_CHARS : 52_000,
        frontPages: effectiveCtxMode === 'smart' ? 1 : 3,
        recentPrior: RECENT_HISTORY_MESSAGES,
        stripCurrentImages: false,
        recoveredFromOverflow: false,
      });
      requestHasImages = primary.hasImages;
      if (!activeSub) setLastTraceState({ chatId: id, trace: primary.trace });
      setStreamStage('waiting');

      try {
        await runStream(primary.wireMessages);
      } catch (firstErr) {
        const firstMsg = describeError(firstErr);
        if (out || ctrl.signal.aborted || !isContextOverflowError(firstMsg)) {
          throw firstErr;
        }
        const fallback = buildAttempt({
          ctxMode: effectiveCtxMode === 'none' ? 'none' : 'smart',
          ragBudget: OVERFLOW_RECOVERY_BUDGET_CHARS,
          frontPages: 1,
          recentPrior: 0,
          stripCurrentImages: isImagePayloadOverflowError(firstMsg) || (effectiveCtxMode === 'none' && attached.length > 0),
          recoveredFromOverflow: true,
        });
        requestHasImages = fallback.hasImages;
        if (!activeSub) setLastTraceState({ chatId: id, trace: fallback.trace });
        setStreamStage('waiting');
        await runStream(fallback.wireMessages);
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setError(formatChatErrorWithVisionHint(describeError(e), requestHasImages));
      }
    } finally {
      smoother.stop();
      if (smootherRef.current === smoother) smootherRef.current = null;
      streamChannel.set('');
      if (out) {
        const nextMessages: ChatMessage[] = [...history, { role: 'assistant', content: out }];
        if (activeSub) {
          setSubStackState((cur) => {
            if (cur.docId !== docId || cur.frames.length === 0) return cur;
            const top = cur.frames[cur.frames.length - 1];
            if (top.id !== activeSub.id) return cur;
            return { docId, frames: [...cur.frames.slice(0, -1), { ...top, messages: nextMessages }] };
          });
        } else {
          // update (not put): if the chat was deleted meanwhile it stays deleted
          await db.chats.update(id, { messages: nextMessages, updatedAt: Date.now() });
          void runCompaction(id, nextMessages, existingMemorySummary, existingMemoryCovered, false);
        }
      }
      setIsStreaming(false);
      setStreamStage(null);
      ctrlRef.current = null;
    }
  };

  useEffect(() => {
    sendRef.current = send;
  });

  const onPasteImage = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: Blob[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    }
    if (!files.length) return;
    e.preventDefault();
    try {
      const encoded = await Promise.all(files.slice(0, MAX_PENDING_IMAGES).map((f) => encodeImageFile(f)));
      setPendingImages((prev) => [...prev, ...encoded].slice(-MAX_PENDING_IMAGES));
    } catch (err) {
      setError(describeError(err));
    }
  };

  const displayActiveTurn = Math.min(Math.max(1, activeTurn), Math.max(1, turns.length));
  const showFloatNav = turns.length >= 2 || (!isAtBottom && turns.length > 0);
  const coveredCount = chat?.memoryCoveredCount ?? 0;
  const manualCompactPlan = useMemo(
    () =>
      evaluateCompactionPlan(messages, coveredCount, {
        mode: chatCompactionMode,
        manual: true,
      }),
    [messages, coveredCount, chatCompactionMode],
  );
  const coveredTurns = Math.floor(coveredCount / 2);
  const activeTrace = chat && lastTraceState?.chatId === chat.id ? lastTraceState.trace : null;
  const pinnedRulesValue = chat
    ? pinnedDraftState?.chatId === chat.id
      ? pinnedDraftState.value
      : (chat.pinnedRules ?? '')
    : '';
  const hasMemoryBadge = Boolean(chat && (chat.memorySummary || chat.pinnedRules?.trim()));

  return (
    <>
      {subSession ? (
        <div className="panel-head chat-panel-head chat-sub-head">
          <button
            type="button"
            className="btn sm"
            onClick={exitSubSession}
            title={subDepth === 1 ? '返回主会话并静默清空此临时子会话' : `返回第 ${subDepth - 1} 层子会话并静默清空当前层`}
          >
            <Icon name="back" size={14} /> {subDepth === 1 ? '返回主会话' : `返回第 ${subDepth - 1} 层`}
          </button>
          <span className="chat-sub-badge">
            <Icon name="branch" size={12} /> 子会话 {subDepth} · 退出清空
          </span>
          {subDepth >= 2 && (
            <>
              <div className="spacer" />
              <button
                type="button"
                className="btn ghost sm"
                onClick={exitAllSubSessions}
                title="直接返回主会话并静默清空全部临时子会话"
              >
                主会话
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="panel-head chat-panel-head">
          <select
            className="select chat-head-select"
            value={chat?.id ?? ''}
            onChange={(e) => {
              setChatId(e.target.value || '');
              setNavOpen(false);
              setMemoryOpen(false);
            }}
            disabled={isStreaming}
            aria-label="对话"
          >
            {!chat && <option value="">新对话</option>}
            {chats?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <div className="spacer" />
          {chat && (chat.memorySummary || chat.pinnedRules?.trim() || turns.length >= 1) && (
            <button
              type="button"
              className={`btn sm${memoryOpen ? ' primary' : hasMemoryBadge ? ' active' : ''}`}
              onClick={() => {
                setMemoryOpen((v) => !v);
                setNavOpen(false);
              }}
              title="查看、手动压缩或清空本对话的滚动记忆摘要"
            >
              {compactingChatId === chat.id ? <span className="spinner" /> : <Icon name="sparkle" size={12} />}
              {compactingChatId === chat.id ? '压缩中' : '记忆'}
            </button>
          )}
          {turns.length > 0 && (
            <button
              type="button"
              className={`btn sm${navOpen ? ' primary' : ''}`}
              onClick={() => {
                setNavOpen((v) => !v);
                setMemoryOpen(false);
              }}
              title="打开本对话目录与搜索，快速跳转到任意一轮问答"
            >
              <Icon name="list" size={13} /> 目录 {turns.length}
            </button>
          )}
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setChatId('');
              setNavOpen(false);
              setMemoryOpen(false);
            }}
            disabled={isStreaming}
          >
            <Icon name="plus" size={14} /> 新对话
          </button>
          {chat && (
            <button
              type="button"
              className="icon-btn sm-ico"
              disabled={isStreaming}
              title="删除此对话"
              onClick={() => {
                if (confirm('删除此对话？')) {
                  if (compactCtrlRef.current) compactCtrlRef.current.abort();
                  void db.chats.delete(chat.id);
                  setChatId(null);
                  setNavOpen(false);
                  setMemoryOpen(false);
                }
              }}
            >
              <Icon name="trash" size={15} />
            </button>
          )}
        </div>
      )}

      {!subSession && memoryOpen && chat && (
        <div className="chat-memory-drawer">
          <div className="chat-memory-head">
            <span className="chat-memory-meta">
              {chat.memorySummary
                ? `已压缩前 ${coveredTurns} 轮（${chatCompactionMode === 'instant' ? '本地极速' : '智能摘要'}）`
                : `暂未生成检查点记忆（${chatCompactionMode === 'instant' ? '本地极速 · 0 额外调用' : '智能摘要 · 按 Token 触发'}）`}
            </span>
            <div className="spacer" />
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => openSettings('translate')}
              title="前往设置调整回答模式与正文上下文策略"
            >
              问答设置
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={isStreaming || compactingChatId !== null || !manualCompactPlan.shouldCompact}
              onClick={() => void runCompaction(chat.id, messages, chat.memorySummary, coveredCount, true)}
            >
              {compactingChatId === chat.id ? '压缩中…' : '立即压缩'}
            </button>
            {(chat.memorySummary || coveredCount > 0) && (
              <button
                type="button"
                className="btn ghost sm"
                disabled={isStreaming}
                onClick={() => {
                  if (compactCtrlRef.current) compactCtrlRef.current.abort();
                  void db.chats.update(chat.id, { memorySummary: '', memoryCoveredCount: 0, updatedAt: Date.now() });
                }}
              >
                清空记忆
              </button>
            )}
          </div>
          {activeTrace && <div className="chat-memory-trace">{formatContextTraceSummary(activeTrace)}</div>}
          <div className="chat-pinned-box">
            <label className="chat-pinned-label" htmlFor="pb-chat-pinned-rules">
              本会话固定要求（永不淘汰，每轮自动生效）
            </label>
            <textarea
              id="pb-chat-pinned-rules"
              className="chat-pinned-rules"
              rows={2}
              placeholder="可选：例如「推导不要跳步」「先给结论再证明」「公式全部用 LaTeX」"
              value={pinnedRulesValue}
              disabled={isStreaming}
              onChange={(e) => {
                const val = e.target.value;
                const cid = chat.id;
                setPinnedDraftState({ chatId: cid, value: val });
                if (pinnedSaveTimerRef.current) clearTimeout(pinnedSaveTimerRef.current);
                pinnedSaveTimerRef.current = setTimeout(() => {
                  pinnedSaveTimerRef.current = null;
                  void db.chats.update(cid, { pinnedRules: val.trim(), updatedAt: Date.now() });
                }, 400);
              }}
              onBlur={() => {
                if (pinnedSaveTimerRef.current) {
                  clearTimeout(pinnedSaveTimerRef.current);
                  pinnedSaveTimerRef.current = null;
                }
                void db.chats.update(chat.id, { pinnedRules: pinnedRulesValue.trim(), updatedAt: Date.now() });
              }}
            />
          </div>
          {chat.memorySummary && <div className="chat-memory-body">{chat.memorySummary}</div>}
        </div>
      )}

      {!subSession && navOpen && turns.length > 0 && (
        <div className="chat-nav-drawer">
          <div className="chat-nav-bar">
            <input
              type="text"
              className="input chat-nav-search"
              placeholder="搜索本对话的问题或回答…"
              value={navQuery}
              onChange={(e) => setNavQuery(e.target.value)}
            />
            {navQuery && (
              <button type="button" className="btn ghost sm" onClick={() => setNavQuery('')}>
                清除
              </button>
            )}
            <button type="button" className="btn sm" onClick={toggleCollapseAll}>
              {allCollapsed ? '全部展开' : '全部收起'}
            </button>
          </div>
          <div className="chat-nav-meta">
            {navQuery.trim() ? `命中 ${filteredTurns.length}/${turns.length} 轮` : `共 ${turns.length} 轮问答 · 点击跳转`}
          </div>
          <div className="chat-nav-list">
            {filteredTurns.length === 0 ? (
              <div className="hint" style={{ padding: '8px 4px', textAlign: 'center' }}>
                没有匹配的问答
              </div>
            ) : (
              filteredTurns.map(({ turn, matchedInAnswerOnly }) => (
                <button
                  key={turn.key}
                  type="button"
                  className={`chat-nav-item${displayActiveTurn === turn.turnNumber ? ' active' : ''}`}
                  onClick={() => jumpToTurn(turn.turnNumber, true)}
                >
                  <span className="chat-turn-badge">Q{turn.turnNumber}</span>
                  {turn.firstImagePage !== undefined && <span className="chat-nav-tag">p.{turn.firstImagePage + 1} 图</span>}
                  <span className="chat-nav-summary">{turn.summary}</span>
                  {matchedInAnswerOnly && <span className="chat-nav-tag hit">回答命中</span>}
                </button>
              ))
            )}
          </div>
        </div>
      )}

      <div className="chat-list-wrap">
        <div
          className="chat-list"
          ref={listRef}
          onScroll={onListScroll}
          onMouseUp={() => setTimeout(captureChatSelection, 0)}
        >
          <div className="chat-list-inner" ref={listInnerRef}>
          {displayMessages.length === 0 && !isStreaming && (
            <div className="empty" style={{ paddingTop: 16 }}>
              {subSession ? (
                <p>
                  {subDepth === 1
                    ? '已带入主会话上下文与所选内容，直接输入问题即可追问（退出后自动清空）。'
                    : `已带入上层会话上下文与所选内容（第 ${subDepth} 层），直接输入问题即可追问（退出返回上一层并清空）。`}
                </p>
              ) : (
                <>
                  <p>{chatMode === 'extended' ? '基于论文内容提问，并结合领域知识做补充分析。' : '严格仅依据论文原文回答，适合严谨核查。'}</p>
                  <div className="quick-actions" style={{ justifyContent: 'center' }}>
                    {QUICK.map((q) => (
                      <button key={q.label} className="chip" onClick={() => void send(q.prompt, true)}>
                        {q.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {displayTurns.map((turn) => (
            <ChatTurnCard
              key={turn.key}
              turn={turn}
              collapsed={!!collapsedKeys[turn.key]}
              flashed={flashTurn === turn.turnNumber}
              onToggleCollapse={toggleCollapseTurn}
              onPreviewImg={setPreviewImg}
            />
          ))}
          {isStreaming && <LiveStreamBubble channel={streamChannel} stage={streamStage} />}
          {error && (
            <div className="error-box">
              {error}
              {/尚未配置|切换为支持视觉的模型/.test(error) && (
                <div style={{ marginTop: 8 }}>
                  <button className="btn sm primary" onClick={() => openSettings('providers')}>
                    去设置
                  </button>
                </div>
              )}
            </div>
          )}
          </div>
        </div>

        {!subSession && showFloatNav && (
          <div className="chat-float-nav" role="navigation" aria-label="问答快速跳转">
            {turns.length >= 2 && (
              <>
                <button
                  type="button"
                  className="chat-float-btn"
                  disabled={displayActiveTurn <= 1}
                  title="上一轮提问"
                  onClick={() => jumpToTurn(Math.max(1, displayActiveTurn - 1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="chat-float-btn label"
                  title="展开/收起问答目录"
                  onClick={() => setNavOpen((v) => !v)}
                >
                  Q{displayActiveTurn}/{turns.length}
                </button>
                <button
                  type="button"
                  className="chat-float-btn"
                  disabled={displayActiveTurn >= turns.length}
                  title="下一轮提问"
                  onClick={() => jumpToTurn(Math.min(turns.length, displayActiveTurn + 1))}
                >
                  ↓
                </button>
              </>
            )}
            {!isAtBottom && (
              <button
                type="button"
                className={`chat-float-btn latest${isStreaming ? ' live' : ''}`}
                title="回到底部最新内容"
                onClick={() => scrollToBottom(true)}
              >
                {isStreaming ? '● 生成中 ↓' : '↓ 最新'}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="chat-input">
        {pendingImages.length > 0 && (
          <>
            <div className="chat-attachments">
              {pendingImages.map((img, idx) => (
                <div key={idx} className="chat-thumb">
                  <button
                    type="button"
                    className="chat-thumb-btn"
                    title="点击放大查看"
                    onClick={() => setPreviewImg(img)}
                  >
                    <img src={imageDataUrl(img)} alt={`待发送图表 ${idx + 1}`} decoding="async" />
                    {img.pageIndex !== undefined && <span className="chat-thumb-badge">p.{img.pageIndex + 1}</span>}
                  </button>
                  <button
                    type="button"
                    className="chat-thumb-rm"
                    title="移除截图"
                    aria-label="移除截图"
                    onClick={() => setPendingImages((prev) => prev.filter((_, k) => k !== idx))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <div className="quick-actions">
              {FIGURE_QUICK_PROMPTS.map((q) => (
                <button key={q.label} className="chip" disabled={isStreaming} onClick={() => void send(q.prompt)}>
                  <Icon name="sparkle" size={11} /> {q.label}
                </button>
              ))}
            </div>
          </>
        )}
        {!subSession && messages.length > 0 && pendingImages.length === 0 && (
          <div className="quick-actions">
            {QUICK.slice(0, 4).map((q) => (
              <button key={q.label} className="chip" disabled={isStreaming} onClick={() => void send(q.prompt, true)}>
                {q.label}
              </button>
            ))}
          </div>
        )}
        <div className="chat-compose">
          <textarea
            ref={inputRef}
            className="textarea"
            placeholder={
              pendingImages.length > 0
                ? '针对截图提问，或点上方快捷分析…'
                : chatMode === 'extended'
                  ? '输入问题（Enter 发送，Shift+Enter 换行，支持粘贴截图）'
                  : '按论文原文查证提问（Enter 发送，Shift+Enter 换行）'
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => void onPasteImage(e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(input);
              }
            }}
          />
          <button
            type="button"
            className={`icon-btn${cropMode ? ' active' : ''}`}
            disabled={!pdf || isStreaming}
            title={cropMode ? '退出框选图表' : '框选图表提问（支持画框标注）'}
            aria-label="框选图表提问"
            onClick={toggleCropMode}
          >
            <Icon name="crop" size={16} />
          </button>
          {isStreaming ? (
            <button type="button" className="icon-btn" title="停止" onClick={() => ctrlRef.current?.abort()}>
              <Icon name="stop" />
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn"
              title="发送"
              onClick={() => void send(input)}
              disabled={!input.trim() && pendingImages.length === 0}
            >
              <Icon name="send" />
            </button>
          )}
        </div>
      </div>
      {chatSel && (
        <div
          className={`chat-sel-toolbar${chatSel.below ? ' below' : ''}`}
          style={{ left: chatSel.x, top: chatSel.y }}
          role="toolbar"
          aria-label="划词操作"
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => e.preventDefault()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="btn primary sm"
            title="将选中内容用引号填入提问框"
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              if (chatSelActedRef.current === chatSel) return;
              chatSelActedRef.current = chatSel;
              quoteIntoInput(chatSel.text);
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (chatSelActedRef.current === chatSel) return;
              chatSelActedRef.current = chatSel;
              quoteIntoInput(chatSel.text);
            }}
          >
            <Icon name="sparkle" size={13} /> 提问
          </button>
          {subDepth < MAX_SUB_SESSION_DEPTH ? (
            <button
              type="button"
              className="btn sm"
              disabled={isStreaming}
              title={
                subDepth === 0
                  ? '开启临时子会话深入追问（自动带入当前上下文与所选内容，退出后静默删除）'
                  : `继续开启第 ${subDepth + 1} 层临时子会话追问（退出后返回上一层并静默删除）`
              }
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                if (chatSelActedRef.current === chatSel) return;
                chatSelActedRef.current = chatSel;
                enterSubSession(chatSel.text, chatSel.turnNumber);
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (chatSelActedRef.current === chatSel) return;
                chatSelActedRef.current = chatSel;
                enterSubSession(chatSel.text, chatSel.turnNumber);
              }}
            >
              <Icon name="branch" size={13} /> 子会话
            </button>
          ) : (
            <button
              type="button"
              className="btn sm"
              disabled
              title="已达 100 层递归上限，无法再增加新的子会话"
            >
              无法再增加新的子会话
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title="复制选中内容"
            aria-label="复制选中内容"
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              if (chatSelActedRef.current === chatSel) return;
              chatSelActedRef.current = chatSel;
              void navigator.clipboard.writeText(chatSel.text);
              setChatSelState(null);
              window.getSelection()?.removeAllRanges();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (chatSelActedRef.current === chatSel) return;
              chatSelActedRef.current = chatSel;
              void navigator.clipboard.writeText(chatSel.text);
              setChatSelState(null);
              window.getSelection()?.removeAllRanges();
            }}
          >
            <Icon name="copy" size={14} />
          </button>
        </div>
      )}
      {previewImg && (
        <div className="img-lightbox" role="dialog" aria-modal="true" onClick={() => setPreviewImg(null)}>
          <div className="img-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <div className="img-lightbox-head">
              <span className="hint">
                {previewImg.pageIndex !== undefined ? `第 ${previewImg.pageIndex + 1} 页 · 图表截图` : '图表截图'}
                {previewImg.width && previewImg.height ? ` (${previewImg.width}×${previewImg.height})` : ''}
              </span>
              <button type="button" className="icon-btn sm-ico" title="关闭 (Esc)" onClick={() => setPreviewImg(null)}>
                <Icon name="close" size={15} />
              </button>
            </div>
            <img src={imageDataUrl(previewImg)} alt="图表大图预览" />
          </div>
        </div>
      )}
    </>
  );
}
