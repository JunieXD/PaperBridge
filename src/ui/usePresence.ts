import { useEffect, useState } from 'react';
import { useTheme } from '../theme/runtime';

/** 关掉以后先留在页面上把退场动画放完，再真的卸下。 */
export function usePresence(open: boolean): { mounted: boolean; state: 'open' | 'closed' } {
  const wait = useTheme((s) => parseFloat(s.vars['--t-2']));
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const t = setTimeout(() => setMounted(false), wait);
    return () => clearTimeout(t);
  }, [open, mounted, wait]);
  return { mounted: open || mounted, state: open ? 'open' : 'closed' };
}
