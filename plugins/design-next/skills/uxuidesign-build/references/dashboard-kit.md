# 用现成组件搭数据后台

先看用户要判断什么，再挑需要的部分。两份成品分别展示了两种取舍：

- [印务交接台](../assets/print-desk.html)要催一笔最早到期的待确认工单。留大块位置给这笔工单，其他单据用表格对齐。见[设计拆解](print-desk.md)。
- [车行维修看板](../assets/repair-board.html)要比较几家店的进度，找出卡在哪道工序的车。相同口径的统计并排，工单按工序分列。门店影响整页，搜索和“只看逾期”仅影响工单。

## 先选复用方式

| 现状 | 怎么做 |
|---|---|
| 已有组件库和主题 | 找到项目的导航、统计、筛选、状态组件。把下面的角色映射到已有变量和组件参数，保留原来的链接、事件、焦点、权限和测试标识。无需再引入一份样式表 |
| 新建独立 HTML，项目没有现成规则 | 可把 [dashboard.css](../assets/dashboard.css) 放到页面旁，只在目标区域加 `dn-dash`。要用小图再放 [mini-charts.js](../assets/mini-charts.js)。完整例子用相邻的 `repair-board.html` 打开，无需构建或联网 |
| 正在精修 | 先比较内容归属和阅读顺序。只缺一致的间距就调间距，图和主数口径不同就分别标时段，不为对齐样例改版 |
| 用户指定稿子或品牌 | 以项目为准。样例可用于查漏，不把这里的色号、尺寸或业务规则写成项目决定 |

### 只取一个组件

下面是一块独立的统计区域。把两个文件和页面放在一起，脚本加载一次。实际项目用本次查询结果同时更新标题、主数和小图，替换示例数据。

```html
<link rel="stylesheet" href="dashboard.css">
<section class="dn-dash" style="--dn-accent: #096855" aria-label="接待情况">
  <dl class="dn-stat">
    <dt>周五到访</dt>
    <dd class="dn-value">14<small>人</small></dd>
    <dd class="dn-caption">本周一至周五每日到访人数</dd>
    <dd class="dn-visual" id="visits"></dd>
  </dl>
</section>
<script src="mini-charts.js"></script>
<script>
  dashboardCharts.series(document.querySelector('#visits'), [
    { label: '一', value: 7 }, { label: '二', value: 0 }, { label: '三', value: null },
    { label: '四', value: 17 }, { label: '五', value: 14 },
  ]);
</script>
```

接入已有主题时，例如项目有 `--color-accent-solid` 和 `--color-accent-subtle`，就在目标容器上让 `--dn-accent`、`--dn-selected` 分别引用它们。深色背景还要检查文字、表面、分隔线和状态色。沿用原项目的 React 或 Vue 组件时，按下表处理层次和状态即可，不引入整页 HTML 或第二套全局变量。

### 把取值用在一起

| 区域 | 组件和起点 | 要保留的关系 |
|---|---|---|
| 导航和工具栏 | `.dn-nav`、`.dn-toolbar`、`.dn-field`、`.dn-action` | 全局条件离标题近，局部操作跟着受影响的内容。计数用次要文字。搜索框有可访问名称，快捷键真的能用才写。任务有明确主操作时再加 `.dn-primary` |
| 指标 | `.dn-stats`、`.dn-stat`、`.dn-value` | 同排间隔 12px，容器圆角 16px，标签 14px，主数 38px。长金额优先保证单位和精度。对齐主数后，下面可分别放比较、图或留空 |
| 工序和工单 | `.dn-board`、`.dn-lane`、`.dn-card`、`.dn-foot` | 列底色分组，工单之间留 6px。列名说进度，卡片突出故障，编号用于查单。约定和实际时间即使相同，也要让人知道各自含义 |
| 图标和状态 | `.dn-icon`、`.dn-tag` | 先沿用当前图标库，示例用 18px 线性图标。状态有文字，标签圆角 4px，操作控件圆角 6px。换品牌时一起复核强调色、选中底色、焦点和对比度。逾期色不跟着品牌变 |

## 小图按数据选

每次渲染只替换给定容器里的子节点。把它留给图和读数，标题、单位、时段和操作放在外面。列表按传入顺序排，调用方补齐日期，缺报的位置传 `null`。下表中的 `el` 是一个 DOM 元素，`points` 形如上例。

| 用法 | 适合 | 数据变化时 |
|---|---|---|
| `dashboardCharts.series(el, points)` | 用短柱比较一组非负值 | 零柱不垫高。每组从零到本组峰值，跨组比较绝对大小请用同轴完整图 |
| `dashboardCharts.series(el, points, 'dots')` | 少量事件，一点一件 | 超过五件或有小数时整组只列数，避免把数值压到五档。两种图遇到负数都保留读数、撤掉图形 |
| `dashboardCharts.share(el, part, total)` | 同一范围的部分与整体 | 保留分子分母。空集合、无效值或超出整体时不给进度条。超额达标用实际值和目标做比较 |

给 `series` 传空列表或 `null` 会撤掉旧图。缺报日期、真实零值和整段未提供分开处理。大数据量、跨时区、双向增减或需要缩放时，沿用项目图表组件和[图表规则](../../uxuidesign-review/references/charts.md)。

## 换数据再看一次

1. 在维修看板打开“全部门店”。6 月 14 日有一家店没报返修量，合计标缺报。改选江湾店，这天有 1 台。
2. 选“只看逾期”，打开 WX-021 核实约定时间。工单只剩一笔，完工率仍按全店计算，为 1 / 5。关闭详情，再点一次“只看逾期”取消筛选。
3. 选西桥店，没有当日工单，仍有前几天的接车记录。取消“接入历史日报”，回到全部门店，只有今日数据可用。
4. 在手机上点“看工单”，搜 `028`。只有最后一列有结果时，应直接看见该单。回到自己的产品，换一组会改变结果的输入，核对入口、实际记录与统计范围。见[按记录复核](../../uxuidesign-review/references/measuring.md#按记录核对改版前后的值)。

---
布局和部分样式改编自 [Yasir Ahmad Noori 的 Unslop Dashboard](https://github.com/yasirnoori/unslop-dashboard/tree/dfdefd48ee9116746b7d3be188c71133bb2d510d)。保留了 CSS 文件头的来源和 MIT 许可。车行案例、图标和小图实现由本项目编写，见[来源说明](../../../THIRD_PARTY_NOTICES.md)。
