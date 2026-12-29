import { useEffect, useRef } from 'react';
import { pushAndroidBackHandler } from './nav';

/** 安卓返回键先关最后打开的那一层。先后只看什么时候打开的，中途换了处理函数不会重新排队。 */
export function useAndroidBack(close: () => void, open: boolean) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open) return;
    return pushAndroidBackHandler(() => {
      latest.current();
      return true;
    });
  }, [open]);
}
