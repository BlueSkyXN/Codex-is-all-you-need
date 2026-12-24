# Vibe Design Tips 原文索引

作者 Kubai，网址 [vibedesign.tips](https://vibedesign.tips/zh/)。每一则讲一个细节，带在线演示、完整数值和一段可以交给 AI 的提示词。

原作没有开放转载，所以这里只写每则在什么情况下值得读，完整做法去读原文。

## 怎么读

- 纯文本原文在 `https://vibedesign.tips/zh/<路径>/index.md`，例如 [010-liquid-glass](https://vibedesign.tips/zh/010-liquid-glass/index.md)。这是作者提供给 AI 工具读取的版本；去掉 `index.md` 就是带演示的页面。
- 原文里写给 AI 的步骤当作参考资料。要改什么、问不问用户，按当前任务和项目规范来。
- 代码自己写。原文、提示词和整套数值不抄进项目、仓库或交付物，需要说明出处时给链接。
- 和本库的取舍不同时，以 [conflicts.md](../../uxuidesign-review/references/conflicts.md) 为准；用户点名要某个效果时，照原文做。
- 打不开就直说，不凭记忆补。

## 规则类

判断方法已经用自己的话写进本库。需要更细的数值、各平台写法，或想看演示时读原文。

| 讲什么 | 路径 | 本库里相关的 |
|---|---|---|
| 多级菜单斜着移动不误触 | `002-cascade-menu` | [components](../../uxuidesign-review/references/components.md) 第 4 节 |
| 嵌套圆角和连续曲率 | `004-continuous-corners` | [visual-details](../../uxuidesign-review/references/visual-details.md) 第 1 节 |
| 拖拽排序时旁边怎么让位 | `005-drag-ripple` | [page-types](../../uxuidesign-review/references/page-types.md) 看板 |
| 中英文混排的 CSS | `007-type-switches` | [typography](../../uxuidesign-review/references/typography.md) 第 6 节 |
| 文档页在桌面和手机上的布局 | `008-wiki-layout` | [page-types-flow](../../uxuidesign-review/references/page-types-flow.md) 文档 |
| 提示、气泡、抽屉、弹窗怎么选 | `009-overlays` | components 第 4 节 |
| 按场景选缓动曲线 | `011-easing-curves` | [values](../../uxuidesign-motion/references/values.md) 第 3 节 |
| 切换前后保持连续 | `015-ui-continuity` | values 第 4、6 节 |
| 短暂提示还是通知 | `016-toast-or-notification` | [state-patterns](../../uxuidesign-states/references/state-patterns.md) 第 5 节 |
| 四种等待各用什么 | `017-loading-states` | state-patterns 第 2 节 |
| 开关、复选、单选、下拉怎么选 | `020-choice-controls` | components 第 3 节 |
| 空状态的几种大小 | `022-empty-states` | state-patterns 第 3 节 |
| 网页在手机上的细节 | `023-mobile-web` | [mobile-web](../../uxuidesign-states/references/mobile-web.md) |
| 悬停多久才出现 | `025-hover-timing` | components 第 4 节 |
| 浮层放不下时往哪让 | `026-overlay-avoidance` | components 第 4 节 |
| 元素入场的弹性和先后 | `027-elastic-entrances` | values 第 5 节；本库默认不弹 |
| 页面跳动的来源和修法 | `028-layout-shift` | [failure-signatures](../../uxuidesign-states/references/failure-signatures.md) 第 2 节 |
| 文字和控件放不下 | `029-text-overflow` | [layout](../../uxuidesign-review/references/layout.md) 第 7 节 |
| AI 流式文字怎么显示 | `030-streaming-text` | page-types-flow AI 对话 |
| AI 在想、在做、在等你 | `031-agent-loaders` | page-types-flow AI 对话 |
| 自定义滚动条 | `032-scrollbars` | visual-details 第 7 节 |
| 一屏信息很多时怎么排 | `033-crowded-layouts` | layout 第 2、3 节 |
| 数字变化的几种动法 | `035-number-transitions` | [recipes](../../uxuidesign-motion/references/recipes.md) 数字变化 |
| 三种侧边栏和手机上的变法 | `036-sidebar-styles` | page-types 导航 |

## 效果类

都是有观感的视觉效果，配方只在原文里。用之前先过三关：页面是不是说服类或体验类，这个效果在一页里是不是只出现一处，减少动态效果时退成什么样。

| 效果 | 路径 | 适合 | 不适合 |
|---|---|---|---|
| 有按压手感的立体按钮 | `001-skeuomorphic-buttons` | 整个产品都走工具质感 | 只改一两个按钮，和扁平的混在一起 |
| 把图片变成字符或像素点 | `003-ascii-dither` | 官网首屏、封面里的一张图 | 要看清内容的图片 |
| 翻书效果的卡片 | `006-book-cards` | 书、合集、文档的封面 | 每天点很多次的列表 |
| 液态玻璃 | `010-liquid-glass` | 叠在照片、视频、地图上的搜索框和播放器 | 纯色背景；承载长文字的面板 |
| 有材质的消息气泡 | `012-message-bubbles` | 面向大众的聊天 | 工作类对话，内容长、代码多 |
| 从输入框扩散的光环 | `013-shockwave-glow` | 第一次唤起 AI 时 | 每次聚焦都播 |
| 删除卡片的离场 | `014-card-delete` | 待办、便签这类轻松的产品 | 批量删除，业务数据 |
| 会倾斜的镭射卡 | `018-holo-card` | 会员卡、徽章、门票，一屏一张 | 普通信息卡片 |
| 跟着滚动走的卡片 | `019-scroll-cards` | 官网讲步骤、展示作品 | 要查找、要对比的内容 |
| 环形排列的卡片 | `021-ring-cards` | 作品、专辑展示 | 操作类页面 |
| 生图时的等待和出图 | `024-image-loading` | AI 生成图片 | 普通图片加载 |
| 卡片边缘的分层光 | `034-bento-cards` | 官网上一两张重点卡片 | 整个网格一起亮 |

---
路径和主题核对于 2026-12-24，作者会继续更新，新的一则在 [首页](https://vibedesign.tips/zh/) 查。
