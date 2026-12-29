/**
 * OKLCH 取色。主题里的颜色都按「明度、浓度、色相」写，在这里换算成普通的十六进制，
 * 所以老一点的 WebView（不认识 oklch()）也能正常显示。
 */
interface Lch {
  /** 0–100 */
  l: number;
  /** 0–0.37 */
  c: number;
  /** 0–360 */
  h: number;
}

type Rgb = [number, number, number];

function toLinear({ l, c, h }: Lch): Rgb {
  const L = l / 100;
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const x = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
}

const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const inGamut = (rgb: Rgb) => rgb.every((v) => v > -0.0005 && v < 1.0005);

/** 屏幕显示不出的浓度就降下来，明度和色相不变。 */
function toRgb(color: Lch): Rgb {
  let rgb = toLinear(color);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = color.c;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(toLinear({ ...color, c: mid }))) lo = mid;
      else hi = mid;
    }
    rgb = toLinear({ ...color, c: lo });
  }
  return rgb.map((v) => Math.round(255 * Math.min(1, Math.max(0, encode(Math.max(0, v)))))) as Rgb;
}

const hex2 = (v: number) => v.toString(16).padStart(2, '0');
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** 明度 0–100、浓度、色相 → `#rrggbb`；带第四个参数时返回半透明的 `rgba()`。 */
export function ok(l: number, c: number, h: number, alpha?: number): string {
  const [r, g, b] = toRgb({ l: Math.min(100, Math.max(0, l)), c: Math.max(0, c), h });
  return alpha === undefined ? `#${hex2(r)}${hex2(g)}${hex2(b)}` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function fade(hex: string, alpha: number): string {
  return `rgba(${rgbOf(hex).join(', ')}, ${alpha})`;
}

/** 把 `top` 按比例盖在 `under` 上，得到不透明的结果。 */
export function mix(under: string, top: string, ratio: number): string {
  const a = rgbOf(under);
  const b = rgbOf(top);
  return `#${a.map((v, i) => hex2(Math.round(v + (b[i] - v) * ratio))).join('')}`;
}

export function fromHex(hex: string): Lch {
  const [r, g, b] = rgbOf(hex).map((v) => decode(v / 255));
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z;
  const B = 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z;
  return {
    l: 100 * (0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z),
    c: Math.hypot(A, B),
    h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360,
  };
}

function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((v) => decode(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 对比度，1–21。 */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** 色相和浓度照给的来，明度朝远离底色的方向调，直到和每一种底色的对比度都够。 */
export function readable(color: Lch, on: string | string[], min = 4.5): string {
  const grounds = Array.isArray(on) ? on : [on];
  const darker = grounds.every((g) => luminance(g) > 0.18);
  let l = color.l;
  for (;;) {
    const hex = ok(l, color.c, color.h);
    if (l <= 0 || l >= 100 || grounds.every((g) => contrast(hex, g) >= min)) return hex;
    l += darker ? -1 : 1;
  }
}

/** 写在这种底色上的字：深底配浅字，浅底配深字。底色不深不浅、柔和的字压不住时，用纯白或近黑。 */
export function inkOn(ground: string, h: number, c = 0.012): string {
  const pick = (light: string, dark: string) => (contrast(light, ground) >= contrast(dark, ground) ? light : dark);
  const soft = pick(ok(98.5, Math.min(c, 0.01), h), ok(22, c, h));
  return contrast(soft, ground) >= 4.6 ? soft : pick('#ffffff', ok(10, c, h));
}
