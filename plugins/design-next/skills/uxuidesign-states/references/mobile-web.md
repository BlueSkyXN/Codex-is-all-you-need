# 手机上的网页

以下问题大多在桌面浏览器的手机模拟里看不出来。能从代码确认的先改，手感、键盘、安全区要真机确认，没有真机就写明没测。

## 1. 现象和修法

| 看到 | 修法 | 原因 |
|---|---|---|
| 点过之后悬停样式一直留着 | 悬停规则放进 `@media (hover: hover)`；和焦点写在一起的拆开 | 触屏把第一次点按当成悬停 |
| 点一下闪一块灰 | `html { -webkit-tap-highlight-color: transparent }`，同时给每个控件按下的样子 | 浏览器默认高亮 |
| 底部按钮被地址栏挡住 | 应用外壳用 `100dvh`，首屏区块用 `100svh` | `100vh` 按地址栏收起时算 |
| 点输入框页面放大 | 输入框文字不小于 16px | iOS 自动放大小字输入框 |
| 点按反应慢半拍 | `touch-action: manipulation`，样式写在 `:active` | 浏览器在等双击；反馈放在抬手才出现 |
| 弹层里滚到头，后面的页面跟着动 | 内层 `overscroll-behavior: contain` | 滚动传给了外层 |
| 下拉误触刷新 | 应用型页面在 `html` 上设 `overscroll-behavior: none` | 文章类页面保留下拉刷新 |
| 内容被刘海、底部横条挡住 | `viewport-fit=cover` 加 `env(safe-area-inset-*)` | 不加前者，后者的值都是 0 |
| 长按按钮选中了文字 | 只在控件上 `user-select: none` | 正文、地址、报错要能复制 |
| 横向滑动时页面上下晃 | 轮播设 `touch-action: pan-y` | 告诉浏览器只管纵向 |
| 状态栏颜色对不上 | 深浅色各写一个 `theme-color` | 新版 iOS Safari 多半改看贴边元素的底色，真机确认 |
| 隐藏在悬停里的按钮点不到 | `@media (hover: none)` 下直接显示，或放进菜单 | |

## 2. 起步代码

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0a0a0a">
```

```css
html { -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: 100%; }
button, a, [role="button"] { touch-action: manipulation; }
@media (pointer: coarse) { input, textarea, select { font-size: 16px; } }
.bottom-bar { padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); }
```

`interactive-widget` 让安卓 Chrome 弹出键盘时缩小布局，底部输入框不被盖住。

不要写 `user-scalable=no` 和 `maximum-scale=1`，它们会禁止视力不好的用户放大。

## 3. 布局

- 重新排内容的先后，不直接把桌面版压窄。主要任务放最前，主操作放拇指够得到的下半屏。
- 两到五个常去的地方放底部标签栏；图标配文字；点当前项回到顶部。
- 菜单、选择器从底部升起。固定的页头加底栏不超过屏高的三分之一，横屏也看一次。
- 表格改成名称加两三个关键字段。
- 点击目标 44px 高，相邻之间至少隔 8px。
- 平板是宽屏加手指：可以用列表加详情，但目标仍按触屏的大小。
- 分屏时平板会给出手机那么窄的窗口，按宽度排版就自然适应。

## 4. 原生应用

本套主要针对网页。原生应用先守平台规矩，品牌只体现在主色、文字和内容上。

| | iOS | 安卓 |
|---|---|---|
| 主导航 | 底部标签栏，2 到 5 项 | 底部导航栏；宽屏换成侧边导航轨 |
| 返回 | 左边缘右滑，不要占用 | 系统返回手势和按钮，不要拦截 |
| 点击目标 | 44×44pt | 48×48dp，间隔 8dp |
| 文字 | 用系统文字样式，随系统字号变化 | 用 sp 和 Material 字号角色 |
| 颜色 | 系统语义色 | Material 颜色角色 |
| 短暂反馈 | 行内或系统样式 | Snackbar |
| 选择、确认 | 操作表、系统弹窗 | 底部面板、Material 对话框 |

两个平台的控件不互相搬。平板上重新安排结构，不把手机界面拉宽。

---
来源：Emil Kowalski `mobile-native`；Impeccable `adapt`、`ios`、`android`（后两份出自 ehmo/platform-design-skills，MIT）；Jakub Krehel `better-typography`；Vercel Web Interface Guidelines；Vibe Design Tips 023（思路）。
