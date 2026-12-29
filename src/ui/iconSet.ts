type Symbols = (typeof import('./icons.material'))['MATERIAL'];

let symbols: Symbols | null = null;

export const materialIcons = () => symbols;

/** Material 的图标比线性图标大得多，用到那种风格时才下载。 */
export async function loadMaterialIcons(): Promise<void> {
  symbols ??= (await import('./icons.material')).MATERIAL;
}
