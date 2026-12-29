# 界面风格

界面长什么样，全部由这个文件夹决定。组件和样式表里不写颜色、字号和圆角，只用这里算出来的 CSS 变量（`--ink`、`--fill`、`--r-btn`……），所以换风格不用碰组件。

## 设置怎么变成界面

```text
设置（store/settings.ts 的 look、theme、pdfTheme、readerFontSize）
  → resolve.ts  挑出风格，把主题色、底色、顶栏、纸色、疏密、圆角算成一组变量
  → runtime.ts  写进 <style id="pb-theme">，在 <html> 上标 data-style、data-nav 等属性
  → styles/*.css、theme/css/styles.css  按变量和属性画出来
```

| 文件 | 管什么 |
| --- | --- |
| `styles/*.ts` | 一种风格一个文件：布局、形状、现成的主题色、浅色和深色的配色 |
| `types.ts` | 一种风格要写哪些项，每一项的意思写在注释里 |
| `defaults.ts` | 没写的项用什么 |
| `look.ts` | 用户能调什么，存成什么样；读旧的、残缺的设置时怎么补齐 |
| `paper.ts` | 论文纸色，以及 PDF 画面怎么变成这种颜色 |
| `color.ts` | 换算颜色，保证字在任何底色上都看得清 |
| `css/styles.css` | 变量说不清的装饰，比如书卷的文武线、Material 的涟漪 |

## 加一种风格

1. 在 `types.ts` 的 `STYLE_IDS` 里加上它的名字。
2. 新建 `styles/名字.ts`，照着 `styles/plain.ts` 写。必须写的只有 `layout`、`accents`、`tunes`、`shape` 和 `colors`，其余有默认值。
3. 在 `styles/index.ts` 里登记。
4. 变量说不清的装饰，写进 `css/styles.css`，选择器以 `[data-style='名字']` 开头。
5. 跑 `pnpm vitest run src/theme`。它会拿几百种配色去试这种风格，字看不清的会指出是哪两个颜色。

## 几条约定

- 颜色在这里用 `ok(亮度, 浓度, 色相)` 写，算出来是十六进制，旧的 WebView 也认得。放在有颜色的底上的字用 `readable()`，它会一直调到看得清为止。
- 顶栏是单独的一组变量（`--top-*`）。放进 `.zone-top` 的东西自动换成这一组，所以顶栏可以单独调颜色。
- “阅读界面跟着纸色走”打开时，阅读页是一个单独的 `[data-scope=reader]`，变量按纸色重新算一遍。
- 外观只存在本机，不参与云同步：墨水屏和电脑合适的风格不一样。
- `css.test.ts` 会拦下写死的颜色和字号、没有定义的变量。
