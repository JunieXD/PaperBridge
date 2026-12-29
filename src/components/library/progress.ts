import type { DocRecord } from '../../db/db';
import { STATUS_LABEL } from '../../library/format';

/** 状态和读到哪一页合起来说 */
export function progressOf(d: DocRecord): { text: string; ratio: number } {
  if (d.status === 'unread') return { text: STATUS_LABEL.unread, ratio: 0 };
  if (d.status === 'done') return { text: STATUS_LABEL.done, ratio: 1 };
  if (!d.pageCount) return { text: STATUS_LABEL.reading, ratio: 0 };
  return { text: `${d.lastPage + 1} / ${d.pageCount} 页`, ratio: (d.lastPage + 1) / d.pageCount };
}
