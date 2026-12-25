# 把规范做成能看的一页

`DESIGN.md` 写完后，用户很难只看文字判断对不对。做一页把规则都画出来，确认起来快得多，之后也能当作检查清单。用户没要求时先问一句，不默认做。

放在开发环境的独立页面，用项目真实的组件和变量，不另写一套样式。

## 1. 页面顺序

先基础，再组件，最后拼成一个真实画面。

| 段落 | 放什么 |
|---|---|
| 颜色 | 底色和文字成对显示：一块底色，上面写“文字”，旁边是变量名、色值和**实测对比度**。原始色阶放在后面 |
| 文字 | 每个角色一行：名称、字号、行高、字重、用在哪、一句真实内容。下面放一段正文，看行长和行距；再放 [fonts.md](../../uxuidesign-review/references/fonts.md) 第 2 节那组编号、金额和中英文混排 |
| 间距 | 从小到大的横条，再标明用途：组件内、同组之间、组与组之间、区块之间 |
| 圆角和层次 | 同一个方块在每一级的样子，写明谁用这一级 |
| 基础组件 | 按钮、输入框、开关、标签：变体乘以状态的表格 |
| 组合组件 | 卡片、表格、弹窗、空状态：先放最常见的样子，再逐个加东西 |
| 要和不要 | 最容易做错的两到四条规则，画成对照 |
| 一个真实画面 | 只用上面这些拼一页列表或设置。拼不出来，说明规范还缺东西 |

## 2. 规则

- 每个组件先放最常见的用法，用真实内容，不用占位文字。
- 不把所有组合都画出来。基础组件画变体乘状态，其余画典型的，加上难看的情况：超长文字、空、报错、加载、缺图。
- 状态名写在表头，不写进组件里。
- 规则说“这个状态不变”，那一列就画成一样，看的人才知道是有意的。
- 对比度不够的照实标出来，即使规范里就是这么定的。

弹窗、筛选、上传、拖动这类要动手试的组件，旁边放四个小工具。基础组件有状态表就够，不用加。

| 工具 | 用来 |
|---|---|
| 自己的地址 | 组件和当前状态写进地址，发给别人打开就是同一处。写法可以借用 [切换器](../../uxuidesign-explore/assets/switcher.html) |
| 恢复初始 | 关掉的、拖走的、填过的一次还原，不用刷新整页 |
| 换底色 | 页面实际用到的几种底色和深色各看一次，浅色描边常在某一种上消失 |
| 改参数 | 改文字长短、数量和状态，看会不会坏 |

## 3. 不用手去碰，也能看到悬停和聚焦

给组件加一个只在这一页使用的属性，让状态固定住：

```css
.button:hover, .button[data-preview~="hover"] { background: var(--color-accent-solid-hover); }
.button:focus-visible, .button[data-preview~="focus"] { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.button:active, .button[data-preview~="active"] { transform: scale(0.97); }
```

用 Tailwind CSS 4 时一处定义，全部组件生效：

```css
@custom-variant hover { @media (hover: hover) { &:hover { @slot; } } &[data-preview~="hover"] { @slot; } }
@custom-variant focus-visible (&:focus-visible, &[data-preview~="focus"]);
@custom-variant active (&:active, &[data-preview~="active"]);
```

## 4. 对比度当场算

写死的数字改了颜色就过期。让页面自己量，`oklch()`、`color-mix()` 和半透明色都能算：

```js
function toRgb(color, backdrop = '#fff') {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  for (const fill of [backdrop, color]) { context.fillStyle = fill; context.fillRect(0, 0, 1, 1); }
  return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
}
function luminance(rgb) {
  const [r, g, b] = rgb.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(element) {
  const style = getComputedStyle(element);
  const background = toRgb(style.backgroundColor);
  const text = toRgb(style.color, `rgb(${background})`);
  const [light, dark] = [luminance(background), luminance(text)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}
```

切换主题后重新算一遍。

## 5. 做完检查

- [ ] 每个颜色角色都成对出现，低于 4.5:1 的正文配色在报告里列出
- [ ] 每个文字角色、每级圆角和层次都写了谁在用
- [ ] 按钮有加载中，输入框有报错
- [ ] 有超长文字、空、报错、加载、缺图
- [ ] 支持深色时，整页能切换
- [ ] 要动手试的组件能恢复初始，地址能直接打开到指定状态
- [ ] 真实画面里没有写死的颜色和尺寸

---
来源：shadcn/ui `design-system-page` 和 `assets/showcase`（页面顺序、状态表、固定状态、对比度算法），有删减和改动；Mose（预览小工具，思路）。许可证见 [THIRD_PARTY_NOTICES.md](../../../THIRD_PARTY_NOTICES.md)。
