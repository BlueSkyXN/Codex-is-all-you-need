# 圆角、阴影、图标和触感

## 1. 圆角

嵌套的圆角要同心：**外圆角 = 内圆角 + 间距 + 边框宽度**。父子用同一个圆角，是最常见的“说不出哪里别扭”。

```css
/* 反例 */ .card { border-radius: 12px; padding: 8px; }  .card-inner { border-radius: 12px; }
/* 正例 */ .card { border-radius: 20px; padding: 8px; }  .card-inner { border-radius: 12px; }
```

- 间距超过 24px 时两层各算各的，不套公式。
- 算出来小于 4px 时用 4px。
- 全站圆角收在两到三级：控件、容器、浮层。胶囊形只给小控件和标签。
- 想要过渡更顺的圆角，加一条 `corner-shape: squircle`，不支持的浏览器照常显示普通圆角。胶囊和圆形保持原样。

## 2. 阴影和边框

先为全站选一种抬升方式，再保持一致：只用边框（密集工具）、只用柔和阴影、或只用底色深浅。

- 边框负责结构：分隔线、表格、输入框、选中项。阴影负责抬升：菜单、弹窗、浮在上面的面板。
- 同一个元素不同时用实线边框和大面积阴影。一排卡片都带细边框加宽阴影，是典型的模板样子。
- 边框用半透明黑或白，不用实色灰。它应该需要时找得到，不需要时看不见。
- 抬升时边缘和阴影写在同一条 `box-shadow` 里：

```css
:root {
  --shadow-raised:
    0 0 0 1px rgb(0 0 0 / 0.06),
    0 1px 2px -1px rgb(0 0 0 / 0.06),
    0 2px 4px 0 rgb(0 0 0 / 0.04);
}
.dark { --shadow-raised: 0 0 0 1px rgb(255 255 255 / 0.08); }   /* 深色下阴影看不见，只留一圈亮边 */
.raised { border: 1px solid transparent; box-shadow: var(--shadow-raised); }
```

透明边框是给高对比模式留的：系统会去掉所有阴影，那时靠它画出边缘。

- 没有偏移、带颜色、向四周扩散的光晕是装饰，删掉。
- 侧边一条彩色竖线不表达层级，改用底色、图标或文字。

## 3. 图片

照片和截图加一圈向内的 1px 描边，浅色下纯黑 10%，深色下纯白 10%。用带色相的灰会在图片边缘留下一圈脏色。标志和透明底插图不加。

```css
.photo { outline: 1px solid rgb(0 0 0 / 0.1); outline-offset: -1px; }
```

图片写上宽高或 `aspect-ratio`，加载时不挤动内容。

## 4. 图标

- 全站一套图标，线条粗细一致。先统一现有的，换图标库交给用户决定。
- 线条粗细配合旁边的文字：400 字重配 1.5px，500 到 600 配 2px，700 配 2.5px。这是渲染后的粗细，24 格的图标缩到 16px 时，2px 只剩约 1.3px。
- 行内图标是文字的 1 到 1.25 倍大小。
- 用 `currentColor`，悬停、选中、禁用靠颜色变化，不换图。
- 有描边和填充两种样式时，描边表示未选中，填充表示选中，不混着用。
- 只有图标的按钮要有可访问名称，写动作（“删除项目”），不写图形（“垃圾桶”）。桌面上配提示。
- 导航用图标加文字。只有图标的导航要靠记忆。
- 尺寸由组件统一控制：

```tsx
// 反例：每处自己写尺寸和间距
<Button><SearchIcon className="mr-2 size-4" />搜索</Button>
// 正例：组件决定
<Button><SearchIcon data-icon="inline-start" />搜索</Button>
```

## 5. 悬停、按下和指针

- 悬停样式放进 `@media (hover: hover)`。触屏点过之后悬停样式会留在上面，看着像一直选中。
- 悬停只改颜色、底色或阴影，不改尺寸、边框宽度和字重。边框只在某个状态出现时，其他状态放透明边框占位。
- 卡片悬停要抬起时，移动里面的一层，不移动卡片本身。整张卡片上移，指针在边缘会反复进出、闪烁。
- 每个能点的元素都有按下的样子。
- 盖在内容上的装饰层加 `pointer-events: none`，否则下面的按钮点不到。

## 6. 半透明材质

- 只放在有内容的东西上面：照片、视频、地图、滚动的列表。底下是纯色时没有东西可透，只会发灰。
- 模糊的同时把饱和度提高，颜色才透得过来。
- 文字对比度按底下最亮和最暗的两种情况各量一次，不够就加重底色。承载长文字的面板用实色。
- 半透明上面不再叠半透明。
- 不支持模糊、或用户要求减少透明效果时，换成实色。

```css
.glass { background: rgb(255 255 255 / 0.8); backdrop-filter: blur(20px) saturate(1.6); }
@supports not (backdrop-filter: blur(1px)) { .glass { background: #fff; } }
@media (prefers-reduced-transparency: reduce) { .glass { background: #fff; backdrop-filter: none; } }
```

## 7. 滚动

- 弹窗、抽屉、菜单里的滚动区加 `overscroll-behavior: contain`，滚到头不带动后面的页面。
- 页面加 `scrollbar-gutter: stable`，打开弹窗或内容变长时不左右跳。
- 有固定页头时设 `scroll-padding-block-start`，锚点和键盘焦点不会藏到页头下面。
- 滚动条可以做细，滚动行为用浏览器原生的。自己画滚动条时：不占内容宽度，跟随系统“始终显示”或“滚动时显示”的设置，滑块不短于 32px。
- 按日期或字母分组的长列表，拖动滚动条时在旁边显示当前到了哪一组。
- 只能滚动、里面没有可聚焦元素的区域，加 `tabindex="0"` 和名称，键盘才能滚动它。

---
来源：Jakub Krehel `better-ui`；interface-design；Impeccable `craft-floor`、`animate` 和规则表；shadcn/ui `rules/icons`；Emil Kowalski `fix-layout-shift`；Vibe Design Tips 004、010、032、036（思路，原文见 [索引](../../uxuidesign-research/references/vibe-tips.md)）。
