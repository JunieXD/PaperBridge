import type { StyleDef, StyleId } from '../types';
import { book } from './book';
import { classic } from './classic';
import { float } from './float';
import { ink } from './ink';
import { material } from './material';
import { plain } from './plain';
import { work } from './work';

/** 加一种风格：写一个文件，登记到这里，再把名字加进 types.ts 的 STYLE_IDS。 */
export const STYLES: Record<StyleId, StyleDef> = { classic, plain, material, float, book, work, ink };
