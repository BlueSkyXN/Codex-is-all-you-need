# 动效配方

从最接近的一段开始改。变量见 [values.md](values.md) 第 3 节。原生 CSS 能做的不引入动画库。涉及连续状态或请求结果时，先看 [微交互](interactions.md)。

| 需要 | 用什么 |
|---|---|
| 悬停、按下、开关 | CSS `transition` |
| 出现时的动画 | `@starting-style` |
| 页面忙时也要流畅的固定动画 | CSS `animation`，只动 `transform` 和 `opacity` |
| 要用脚本控制 | `element.animate()` |
| 弹簧、跨位置移动、拖拽 | 项目已有的动画库 |

## 减少动态效果

写在最前面，以下每段都要遵守。淡入淡出保留，位移和缩放只在用户没有要求减少时加上：

```css
.panel { transition: opacity 150ms var(--ease-out); }
@media (prefers-reduced-motion: no-preference) {
  .panel { transition: opacity 200ms var(--ease-out), transform 200ms var(--ease-out); }
}
```

用动画库时，全局样式管不到它，要用库自己的开关，例如 Motion 的 `<MotionConfig reducedMotion="user">`。

## 按钮按下

```css
.button { transition: transform 150ms var(--ease-out), background-color 150ms ease; }
.button:not(:disabled):active { transform: scale(0.97); }
```

## 菜单、气泡、提示

```css
.popup {
  transform-origin: var(--transform-origin, top left);  /* 组件库通常会给出朝向触发点的变量 */
  transition: opacity 150ms var(--ease-out), transform 150ms var(--ease-out);
}
.popup[data-starting-style], .popup[data-ending-style] { opacity: 0; transform: scale(0.96); }
.popup[data-instant] { transition-duration: 0ms; }      /* 同组里第二个起立即出现 */
```

`data-starting-style` 是 Base UI 的写法；Radix 用 `data-state`，朝向变量也另有名字，以项目所用的库为准。

一天打开很多次的菜单，去掉打开动画，只留关闭时的淡出。

## 原生 popover 和 dialog

元素从 `display: none` 出现，没有上一帧可以过渡，要用 `@starting-style` 补上：

```css
[popover] {
  opacity: 0; transform: translateY(4px);
  transition: opacity 120ms var(--ease-out), transform 120ms var(--ease-out), display 120ms allow-discrete, overlay 120ms allow-discrete;
}
[popover]:popover-open { opacity: 1; transform: none; transition-duration: 180ms; }
@starting-style { [popover]:popover-open { opacity: 0; transform: translateY(4px); } }
```

`dialog[open]` 和 `::backdrop` 写法相同。不支持的浏览器会直接显示，功能不受影响。

## 抽屉

```css
.drawer { transform: translateX(0); transition: transform 350ms var(--ease-drawer); }
.drawer[data-closed] { transform: translateX(100%); transition-duration: 220ms; }
.drawer[data-dragging] { transition: none; }   /* 手指按着时跟手，不加过渡 */
```

用百分比移动，不用写死宽度。正在关闭时立刻加 `pointer-events: none`，不挡住后面的点击。

## 折叠展开

```css
.collapse { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 200ms var(--ease-out); }
.collapse[data-open] { grid-template-rows: 1fr; }
.collapse > div { overflow: hidden; min-height: 0; }
```

高度是少数值得动的布局属性。收起时给内容加 `inert`，否则键盘还能走进去。

## 图标互换

复制变成打勾、播放变成暂停，两个图标放在同一格里交叉：

```css
.icon-swap { display: inline-grid; }
.icon-swap > * { grid-area: 1 / 1; transition: opacity 200ms var(--ease-out), transform 200ms var(--ease-out); }
.icon-swap > [data-hidden] { opacity: 0; transform: scale(0.5); }
```

只用于不常发生的切换。标签页图标直接换。

两个装饰图标都设 `aria-hidden="true"`，按钮只保留一个准确的可访问名称。图标重影时先缩短交叠，必要时直接替换。正文、金额和相反的结果不用模糊或叠字遮盖切换。

## 标签页指示条

指示条单独一个元素，切换时移动它，文字不动：

```css
.tab-indicator { position: absolute; inset-block-end: 0; inset-inline-start: 0; height: 2px; width: var(--w); transform: translateX(var(--x)); transition: transform 200ms var(--ease-in-out), width 200ms var(--ease-in-out); }
```

首次加载时先定位再打开过渡，不要一进页面就滑过来。用键盘切换时不动。

## 短暂提示

```css
.toast { opacity: 1; transform: none; transition: opacity 250ms var(--ease-out), transform 250ms var(--ease-out);
  @starting-style { opacity: 0; transform: translateY(12px); } }
.toast[data-leaving] { opacity: 0; transform: translateY(12px); transition-duration: 150ms; }
```

用 `transition`，不用 `@keyframes`：连续来几条时，关键帧会从头播，提示会跳。

## 按住确认

```css
.hold { position: relative; }
.hold .fill { position: absolute; inset: 0; clip-path: inset(0 100% 0 0); transition: clip-path 200ms var(--ease-out); }  /* 松开：快速退回 */
.hold:active .fill { clip-path: inset(0 0 0 0); transition: clip-path 1.5s linear; }                                       /* 按住：匀速，代表时间 */
```

键盘和读屏用户按不出“按住”，同时提供普通的确认方式。

## 首次出现依次入场

只用在很少见到的页面：

```css
.enter > * { animation: enter 300ms var(--ease-out) both; animation-delay: var(--delay, 0ms); }
@keyframes enter { from { opacity: 0; transform: translateY(8px); } }
@media (prefers-reduced-motion: reduce) { .enter > * { animation-name: enter-fade; animation-delay: 0ms; } }
@keyframes enter-fade { from { opacity: 0; } }
```

隐藏状态只写在关键帧的 `from` 里，不写在元素本身。动画没跑起来时，内容照样看得见。

## 数字变化

- 值真的变了、读者正在看，才动。首次出现直接显示结果。
- 用户自己加减的数量：新数字从上方或下方 6px 滑入，150 到 200ms。
- 每秒变几次的、密集表格里的：不动，用等宽数字。等宽只能解决同样位数的抖动。`999 → 1,000` 要给分隔符和新增的一位留空间，单位固定，见 [数字进位](../assets/motion-lab.html#count)。
- 中途又来新值，从当前显示的值接着走，不排队。
- 读屏只播报最终值。

## 切换主题

切换瞬间关掉所有过渡，否则每个颜色各自渐变，页面会糊一下：

```js
function setTheme(apply) {
  const style = document.createElement('style');
  style.textContent = '*,*::before,*::after{transition:none!important}';
  document.head.append(style);
  apply();
  void document.body.offsetHeight;                                             // 让新颜色先生效
  requestAnimationFrame(() => requestAnimationFrame(() => style.remove()));
}
```

---
来源：Emil Kowalski `animate/RECIPES`、`choreograph/RECIPES`；Jakub Krehel `better-motion`（`transitions`、`enter-exit`、`icon-transitions`）。时长按本套取舍改过。
