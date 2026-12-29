import { useSyncExternalStore } from 'react';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** 窄到放不下并排的栏：分类和详情改成盖在上面 */
export const NARROW = '(max-width: 900px)';
/** 手指操作的屏幕，拖不了文件 */
export const TOUCH = '(hover: none)';
