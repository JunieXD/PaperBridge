import { createContext } from 'react';

/** 外面这一层还开着没有。它收起时，从它里面再打开的（子菜单）也跟着收 */
export const LayerOpen = createContext(true);
