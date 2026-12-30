const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const TABLE_ROW_RE = /^ {0,3}\|.*\|?\s*$/;
const CONTINUATION_RE = /^(?:[ \t]+|[-*+][ \t]+|\d+[.)][ \t]+|>|\|)/;
const MAYBE_CONTINUATION_PREFIX_RE = /^(?:[ \t]|[-*+]|>|\||\d+(?:[.)])?$)/;
const TOP_UL_RE = /^[-*+][ \t]+\S/;
const THEMATIC_BREAK_RE = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TOP_OL_RE = /^(\d+)[.)][ \t]+\S/;
const PARTIAL_UL_MARKER_RE = /^[-*+][ \t]+[-*+ \t]*$/;
const MIN_FRAME_MS = 15;

function matchSplittableListStart(line: string): 'ul' | 'ol-next' | null {
  if (TOP_UL_RE.test(line) && !THEMATIC_BREAK_RE.test(line)) return 'ul';
  const m = TOP_OL_RE.exec(line);
  if (m && Number(m[1]) > 1) return 'ol-next';
  return null;
}

function isAnyTopLevelListStart(line: string): boolean {
  return (TOP_UL_RE.test(line) && !THEMATIC_BREAK_RE.test(line)) || TOP_OL_RE.test(line);
}

function isSafeNextBlockStart(line: string): boolean {
  return !CONTINUATION_RE.test(line);
}

function isTableLikeLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  return TABLE_ROW_RE.test(line) || (t.includes('|') && /^:?-{2,}:?(?:\s*\|\s*:?-{2,}:?)+$/.test(t));
}

function countUnescapedDollarPairs(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] === '$' && line[i + 1] === '$') {
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) backslashes++;
      if (backslashes % 2 === 0) {
        count++;
        i++;
      }
    }
  }
  return count;
}

/**
 * Split a live-streaming Markdown response into a frozen `stable` prefix and a short active `tail`.
 *
 * Invariant: `stable + tail === text` always holds losslessly.
 * Safe cut points are blank-line boundaries outside code fences, display math blocks, tables,
 * and indented/list/quote continuations. `stable` advances in chunks of `minChunkChars` so the
 * already-completed prefix stays memoized while only the short tail is re-parsed each frame.
 */
export function splitStreamingMarkdown(text: string, minChunkChars = 320): { stable: string; tail: string } {
  if (text.length < minChunkChars) return { stable: '', tail: text };

  const chunk = Math.max(1, minChunkChars);
  const quantizedLimit = Math.floor(text.length / chunk) * chunk;
  let fenceChar = '';
  let fenceLen = 0;
  let inDollarMath = false;
  let inBracketMath = false;

  let prevNonEmptyLine = '';
  let quantizedSafeEnd = 0;
  let offset = 0;

  while (offset < text.length && offset < quantizedLimit) {
    const nl = text.indexOf('\n', offset);
    const lineEnd = nl === -1 ? text.length : nl;
    const rawLine = text.slice(offset, lineEnd);
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const nextOffset = nl === -1 ? text.length : nl + 1;
    const trimmed = line.trim();

    if (fenceChar) {
      const m = FENCE_RE.exec(line);
      if (m && m[1][0] === fenceChar && m[1].length >= fenceLen && line.slice(m[0].length).trim() === '') {
        fenceChar = '';
        fenceLen = 0;
      }
      if (trimmed) prevNonEmptyLine = line;
      offset = nextOffset;
      continue;
    }

    if (trimmed === '') {
      // Detect blank-line boundary only when not inside math/fence and when followed by a safe new block.
      if (!inDollarMath && !inBracketMath && prevNonEmptyLine && !isTableLikeLine(prevNonEmptyLine)) {
        let scan = nextOffset;
        while (scan < text.length) {
          const snl = text.indexOf('\n', scan);
          const sEnd = snl === -1 ? text.length : snl;
          const sRaw = text.slice(scan, sEnd);
          const sLine = sRaw.endsWith('\r') ? sRaw.slice(0, -1) : sRaw;
          if (sLine.trim() !== '') {
            if (scan <= quantizedLimit && isSafeNextBlockStart(sLine)) {
              quantizedSafeEnd = scan;
            }
            break;
          }
          if (snl === -1) break;
          scan = snl + 1;
        }
      }
      offset = nextOffset;
      continue;
    }

    // Track code fences when outside math blocks.
    if (!inDollarMath && !inBracketMath) {
      const fm = FENCE_RE.exec(line);
      if (fm) {
        fenceChar = fm[1][0];
        fenceLen = fm[1].length;
        prevNonEmptyLine = line;
        offset = nextOffset;
        continue;
      }
    }

    // Track $$ ... $$ display math blocks.
    if (!inBracketMath) {
      const dd = countUnescapedDollarPairs(line);
      if (dd % 2 === 1) inDollarMath = !inDollarMath;
    }

    // Track \[ ... \] display math blocks.
    if (!inDollarMath) {
      if (!inBracketMath) {
        const openIdx = line.indexOf('\\[');
        if (openIdx !== -1 && line.indexOf('\\]', openIdx + 2) === -1) inBracketMath = true;
      } else if (line.includes('\\]')) {
        inBracketMath = false;
      }
    }

    prevNonEmptyLine = line;
    offset = nextOffset;
  }

  if (quantizedSafeEnd <= 0) return { stable: '', tail: text };
  return { stable: text.slice(0, quantizedSafeEnd), tail: text.slice(quantizedSafeEnd) };
}

/**
 * Split a live-streaming Markdown response into an array of immutable, finalized block strings
 * plus the active streaming `tail`.
 *
 * Invariants:
 *  - `blocks.join('') + tail === text` always holds losslessly.
 *  - Monotonic: once a block ends up in `blocks`, appending more characters will never retract
 *    or alter it, so each finalized block hits `React.memo` and is never re-parsed again.
 */
export function splitStreamingMarkdownBlocks(text: string): { blocks: string[]; tail: string } {
  if (!text) return { blocks: [], tail: '' };

  const blocks: string[] = [];
  let blockStart = 0;
  let blockIsList = false;
  let fenceChar = '';
  let fenceLen = 0;
  let inDollarMath = false;
  let inBracketMath = false;
  let prevNonEmptyLine = '';
  let offset = 0;

  while (offset < text.length) {
    const nl = text.indexOf('\n', offset);
    const lineEnd = nl === -1 ? text.length : nl;
    const rawLine = text.slice(offset, lineEnd);
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const nextOffset = nl === -1 ? text.length : nl + 1;
    const trimmed = line.trim();

    if (fenceChar) {
      const m = FENCE_RE.exec(line);
      if (m && m[1][0] === fenceChar && m[1].length >= fenceLen && line.slice(m[0].length).trim() === '') {
        fenceChar = '';
        fenceLen = 0;
      }
      if (trimmed) prevNonEmptyLine = line;
      offset = nextOffset;
      continue;
    }

    if (trimmed === '') {
      if (!inDollarMath && !inBracketMath && prevNonEmptyLine && !isTableLikeLine(prevNonEmptyLine)) {
        let scan = nextOffset;
        while (scan < text.length) {
          const snl = text.indexOf('\n', scan);
          const sEnd = snl === -1 ? text.length : snl;
          const sRaw = text.slice(scan, sEnd);
          const sLine = sRaw.endsWith('\r') ? sRaw.slice(0, -1) : sRaw;
          if (sLine.trim() !== '') {
            // Monotonicity guard: if the next line is still incomplete and looks like it could
            // turn into a list/quote/table/indented continuation, wait until it settles.
            const maybeContinuation = snl === -1 && MAYBE_CONTINUATION_PREFIX_RE.test(sLine);
            const isListSplit =
              matchSplittableListStart(sLine) !== null || (!blockIsList && isAnyTopLevelListStart(sLine));
            const canSplit = (!maybeContinuation && isSafeNextBlockStart(sLine)) || isListSplit;
            if (canSplit) {
              blocks.push(text.slice(blockStart, scan));
              blockStart = scan;
              blockIsList = false;
              prevNonEmptyLine = '';
            }
            break;
          }
          if (snl === -1) break;
          scan = snl + 1;
        }
      }
      offset = nextOffset;
      continue;
    }

    // Split tight top-level list items on single-newline boundaries so long lists don't re-parse in full.
    if (!inDollarMath && !inBracketMath && blockIsList && offset > blockStart && prevNonEmptyLine && !isTableLikeLine(prevNonEmptyLine)) {
      const maybePartialThematic = nl === -1 && PARTIAL_UL_MARKER_RE.test(line);
      if (!maybePartialThematic && matchSplittableListStart(line) !== null) {
        blocks.push(text.slice(blockStart, offset));
        blockStart = offset;
        prevNonEmptyLine = '';
        blockIsList = true;
      }
    }

    if (!prevNonEmptyLine && !inDollarMath && !inBracketMath) {
      blockIsList = isAnyTopLevelListStart(line);
    }

    if (!inDollarMath && !inBracketMath) {
      const fm = FENCE_RE.exec(line);
      if (fm) {
        fenceChar = fm[1][0];
        fenceLen = fm[1].length;
        prevNonEmptyLine = line;
        offset = nextOffset;
        continue;
      }
    }

    if (!inBracketMath) {
      const dd = countUnescapedDollarPairs(line);
      if (dd % 2 === 1) inDollarMath = !inDollarMath;
    }

    if (!inDollarMath) {
      if (!inBracketMath) {
        const openIdx = line.indexOf('\\[');
        if (openIdx !== -1 && line.indexOf('\\]', openIdx + 2) === -1) inBracketMath = true;
      } else if (line.includes('\\]')) {
        inBracketMath = false;
      }
    }

    prevNonEmptyLine = line;
    offset = nextOffset;
  }

  return { blocks, tail: text.slice(blockStart) };
}

/** Avoid cutting mid UTF-16 surrogate pair or leaving a lone trailing backslash before buffered chars. */
export function snapSafeSliceEnd(text: string, targetEnd: number): number {
  let end = Math.max(0, Math.min(text.length, Math.floor(targetEnd)));
  if (end > 0 && end < text.length) {
    const prevCode = text.charCodeAt(end - 1);
    if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
      end++;
    }
  }
  if (end > 0 && end < text.length && text[end - 1] === '\\') {
    end++;
    if (end < text.length) {
      const prevCode = text.charCodeAt(end - 1);
      if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
        end++;
      }
    }
  }
  return Math.min(text.length, end);
}

/** Adaptive catch-up rate (chars/sec): gentle flow at normal backlog, catches up smoothly on large bursts. */
export function computeSmoothRate(backlog: number): number {
  if (backlog <= 0) return 0;
  const base = backlog * 3.2;
  const high = backlog > 180 ? (backlog - 180) * 3.2 : 0;
  const surge = backlog > 500 ? (backlog - 500) * 4 : 0;
  return Math.max(28, base + high + surge);
}

export interface StreamSmootherOptions {
  schedule?: (cb: (now: number) => void) => number;
  cancel?: (id: number) => void;
  now?: () => number;
}

export interface StreamSmoother {
  push: (delta: string) => void;
  setTarget: (full: string) => void;
  flush: () => void;
  finish: (maxWaitMs?: number) => Promise<void>;
  stop: () => void;
  getTarget: () => string;
}

/**
 * Frame-rate-independent character reveal smoother that turns bursty SSE chunks
 * into a steady, silky stream with velocity damping, 60Hz cadence cap, and slow-frame backpressure.
 */
export function createStreamSmoother(
  onUpdate: (displayed: string) => void,
  opts?: StreamSmootherOptions,
): StreamSmoother {
  const schedule =
    opts?.schedule ??
    (typeof requestAnimationFrame === 'function'
      ? (cb) => requestAnimationFrame(cb)
      : (cb) => setTimeout(() => cb(Date.now()), 16) as unknown as number);
  const cancel =
    opts?.cancel ??
    (typeof cancelAnimationFrame === 'function'
      ? (id) => cancelAnimationFrame(id)
      : (id) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>));
  const nowFn =
    opts?.now ??
    (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? () => performance.now()
      : () => Date.now());

  let target = '';
  let displayedLen = 0;
  let carry = 0;
  let rafId = 0;
  let lastEmitTime = 0;
  let adaptiveIntervalMs = MIN_FRAME_MS;
  let velocity = 0;
  let arrivalRate = 0;
  let lastPushTime = 0;
  let finishing = false;
  let finishDeadline = 0;
  let finishResolvers: Array<() => void> = [];
  let stopped = false;

  const resolveFinish = () => {
    finishing = false;
    if (!finishResolvers.length) return;
    const resolvers = finishResolvers;
    finishResolvers = [];
    for (const resolve of resolvers) resolve();
  };

  const cancelPending = () => {
    if (rafId) {
      cancel(rafId);
      rafId = 0;
    }
  };

  const recordArrival = (added: number) => {
    if (added <= 0) return;
    const now = nowFn();
    if (lastPushTime > 0) {
      const dtPush = now - lastPushTime;
      if (dtPush >= 12 && dtPush <= 1500) {
        const instRate = Math.min(500, Math.max(28, (added * 1000) / dtPush));
        arrivalRate = arrivalRate > 0 ? arrivalRate * 0.7 + instRate * 0.3 : instRate;
      }
    }
    lastPushTime = now;
  };

  const tick = (now: number) => {
    rafId = 0;
    if (stopped) {
      resolveFinish();
      return;
    }

    if (lastEmitTime > 0 && now - lastEmitTime < adaptiveIntervalMs && !finishing) {
      rafId = schedule(tick);
      return;
    }

    const dtMs = lastEmitTime > 0 ? Math.min(64, Math.max(4, now - lastEmitTime)) : 16.67;

    const backlog = target.length - displayedLen;
    if (backlog <= 0) {
      carry = 0;
      velocity = 0;
      lastEmitTime = 0;
      resolveFinish();
      return;
    }

    let desiredRate: number;
    if (finishing) {
      const remainingMs = Math.max(16, finishDeadline - now);
      desiredRate = Math.max((backlog * 1000) / remainingMs, computeSmoothRate(backlog) * 2.5, 240);
    } else {
      const catchup = computeSmoothRate(backlog);
      const paced = arrivalRate > 0 ? Math.min(arrivalRate * 0.92, backlog * 8) : 0;
      desiredRate = Math.max(catchup, paced);
    }

    if (velocity <= 0) {
      velocity = desiredRate;
    } else {
      const tau = desiredRate > velocity ? 65 : 110;
      const alpha = 1 - Math.exp(-dtMs / tau);
      velocity += (desiredRate - velocity) * alpha;
    }

    const stepFloat = carry + (velocity * dtMs) / 1000;
    const rawStep = Math.min(backlog, Math.floor(stepFloat));
    carry = stepFloat - rawStep;

    if (rawStep > 0) {
      const nextLen = snapSafeSliceEnd(target, displayedLen + rawStep);
      displayedLen = nextLen;
      if (displayedLen >= target.length) carry = 0;
      const t0 = nowFn();
      onUpdate(target.slice(0, displayedLen));
      const renderMs = Math.max(0, nowFn() - t0);
      adaptiveIntervalMs = renderMs > 6 ? Math.min(75, Math.max(MIN_FRAME_MS, renderMs * 2.4)) : MIN_FRAME_MS;
      lastEmitTime = now;
    } else if (lastEmitTime === 0) {
      lastEmitTime = now;
    }

    if (!stopped && displayedLen < target.length) {
      if (finishing && now >= finishDeadline) {
        displayedLen = target.length;
        carry = 0;
        velocity = 0;
        lastEmitTime = 0;
        onUpdate(target);
        resolveFinish();
      } else {
        rafId = schedule(tick);
      }
    } else {
      lastEmitTime = 0;
      velocity = 0;
      resolveFinish();
    }
  };

  const ensureScheduled = () => {
    if (stopped || rafId || displayedLen >= target.length) return;
    rafId = schedule(tick);
  };

  return {
    push(delta: string) {
      if (stopped || !delta) return;
      target += delta;
      recordArrival(delta.length);
      ensureScheduled();
    },
    setTarget(full: string) {
      if (stopped) return;
      const added = full.length - target.length;
      target = full;
      if (added > 0) recordArrival(added);
      if (displayedLen > target.length) {
        displayedLen = target.length;
        carry = 0;
        velocity = 0;
        onUpdate(target);
      }
      if (displayedLen < target.length) {
        ensureScheduled();
      } else {
        cancelPending();
        carry = 0;
        velocity = 0;
        lastEmitTime = 0;
        resolveFinish();
      }
    },
    flush() {
      cancelPending();
      displayedLen = target.length;
      carry = 0;
      velocity = 0;
      lastEmitTime = 0;
      if (!stopped && target) onUpdate(target);
      resolveFinish();
    },
    finish(maxWaitMs = 180) {
      if (stopped || displayedLen >= target.length) return Promise.resolve();
      if (maxWaitMs <= 0) {
        cancelPending();
        displayedLen = target.length;
        carry = 0;
        velocity = 0;
        lastEmitTime = 0;
        if (!stopped && target) onUpdate(target);
        resolveFinish();
        return Promise.resolve();
      }
      finishing = true;
      finishDeadline = nowFn() + maxWaitMs;
      return new Promise<void>((resolve) => {
        finishResolvers.push(resolve);
        ensureScheduled();
      });
    },
    stop() {
      stopped = true;
      cancelPending();
      carry = 0;
      velocity = 0;
      lastEmitTime = 0;
      resolveFinish();
    },
    getTarget() {
      return target;
    },
  };
}
