// 生成 src/theme/styles/material.palettes.json：每 10 度色相一套 Material 3 配色（TonalSpot），浅色和深色各一份。
import * as m from '@material/material-color-utilities';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { Hct, SchemeTonalSpot, MaterialDynamicColors, hexFromArgb } = m;
// 顺序和 src/theme/styles/material.ts 的 ROLES 一致
const ROLES = [
  'primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer',
  'secondaryContainer', 'onSecondaryContainer', 'tertiaryContainer', 'onTertiaryContainer',
  'surface', 'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest',
  'onSurface', 'onSurfaceVariant', 'outline', 'outlineVariant', 'inverseSurface', 'inverseOnSurface', 'error', 'errorContainer',
];
const table = {};
for (let hue = 0; hue < 360; hue += 10) {
  table[hue] = [false, true].map((dark) => {
    const scheme = new SchemeTonalSpot(Hct.from(hue, 48, 45), dark, 0);
    return ROLES.map((role) => hexFromArgb(MaterialDynamicColors[role].getArgb(scheme)).slice(1)).join('');
  });
}
writeFileSync(join(import.meta.dirname, '..', 'src', 'theme', 'styles', 'material.palettes.json'), JSON.stringify(table));
