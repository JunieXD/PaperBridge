import { useTheme } from '../theme/runtime';
import { LINE, type IconName } from './icons.line';
import { materialIcons } from './iconSet';

export type { IconName };

/** `on` 表示它代表的东西处于选中状态：Material 换成实心，其他风格不变。 */
export function Icon({ name, size, on = false }: { name: IconName; size?: 'sm' | 'lg'; on?: boolean }) {
  const set = useTheme((s) => s.layout.icons);
  const symbols = set === 'material' ? materialIcons() : null;
  const cls = `i${size ? ` i-${size}` : ''}${symbols ? ' i-fill' : ''}`;
  const symbol = symbols?.[name];
  return (
    <svg
      className={cls}
      viewBox={symbol ? '0 -960 960 960' : '0 0 24 24'}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: symbol ? ((on && symbol[1]) || symbol[0]) : LINE[name] }}
    />
  );
}
