---
name: uxuidesign-build
description: "做新的页面、弹窗、表单或组件：先定主次和骨架，用项目已有的组件和变量，连同空、加载、报错一起做好；有设计稿时照稿还原；也回答用弹窗还是抽屉、数据用什么图这类选择。只在用户输入 $design-next:uxuidesign-build 或 /design-next:uxuidesign-build 时使用，平时写功能带到的界面不用。"
disable-model-invocation: true
metadata:
  version: "0.5"
  updated: "2027-01-02"
---

# 做界面

第一次就把主次、分组和各种状态做对，不留到以后打磨。

**只做用户要的这一块。** 相邻页面、公共组件和已有样式不动；看到别的问题，交付时列一句，不顺手改。要加依赖、改公共组件或改接口时先问。

先看是哪一种：

| 情况 | 做法 |
|---|---|
| 只问一个选择：用弹窗还是抽屉，行高多少，用什么图 | 先核对项目对当前场景的约定，再查第 2 节对应的文件，直接给答案、理由和什么时候例外，不改代码 |
| 有设计稿、Figma 或要照着做的图 | 稿子说了算，按 [references/from-design.md](references/from-design.md) 做 |
| 项目里有同类页面 | 复用合适的组件和样式。按[设计判断](../uxuidesign-review/references/design-judgment.md)第 5 节核对哪些做法适合这次任务 |
| 从零开始 | 走第 1 到 5 节 |

小组件只核对相关操作、状态和宽度。无论从设计稿、已有页面还是空白开始，涉及提交时都要按第 4 节验证结果。

## 1. 先写四行

- 谁在什么情况下，要做成什么或判断什么：
- 最先看到的一样东西：
- 主操作和成功的依据（只读页可没有主操作，写清用什么数据核对结论）：
- 数据：通常多少条，最长多长，哪些会缺

选择默认值、操作范围或结果提示前，查项目对这项操作的约定和实际行为。拿不准怎样核实结果时，见[设计判断](../uxuidesign-review/references/design-judgment.md)第 1 节。会改变用户操作或页面结构、又查不清的，问一次，最多两个问题。

## 2. 选骨架和控件

| 要做 | 读 |
|---|---|
| 工作台、仪表盘、列表、详情、设置、看板、关系图、导航 | [page-types.md](../uxuidesign-review/references/page-types.md)；仪表盘先用 [dashboard-patterns.md](../uxuidesign-review/references/dashboard-patterns.md) 定类型 |
| 搜索、登录、分步流程、跨几天办完的事、导入、审批、文档、AI 对话 | [page-types-flow.md](../uxuidesign-review/references/page-types-flow.md) |
| 官网、落地页、定价 | [page-types-public.md](../uxuidesign-review/references/page-types-public.md) |
| 按钮、选择控件、弹窗、表格操作、筛选 | [components.md](../uxuidesign-review/references/components.md) |
| 表单和设置项：结构、报错句式、怎么保存 | [forms.md](../uxuidesign-review/references/forms.md) |
| 操作按钮、确认选项、结果提示 | [copy.md](../uxuidesign-review/references/copy.md) 第 2 到 4 节，按实际生效范围选词 |
| 数字、金额、时间、空值、脱敏 | [data-format.md](../uxuidesign-review/references/data-format.md) |
| 大标题、价格、长文、中英文混排 | [typography.md](../uxuidesign-review/references/typography.md)；要加载字体再读 [fonts.md](../uxuidesign-review/references/fonts.md) |
| 图表 | [charts.md](../uxuidesign-review/references/charts.md) |

只读用得上的一节，**记下哪几条适用**，第 4 节要拿它们逐条对照。项目没有规范时，尺寸用 [criteria.md](../uxuidesign-review/references/criteria.md) 的默认数值。

按任务选例子：

- 筛选、跨页选择、校验和提交，看[指派列表](assets/list-page.html)。
- 接班先处理一件事，看[印务交接](references/print-desk.md)怎样突出这件事、保留整表。
- 比较指标、按工序分单，先查[每个数能配什么](../uxuidesign-review/references/dashboard-patterns.md#一排指标该放什么)。需要现成布局或小图时看[后台组件](references/dashboard-kit.md)，已有主题沿用项目组件和变量。

## 3. 写

1. **先结构后样式**：用对标签和标题层级，按主次排好顺序，再调间距分组，最后才是字号和颜色。
2. **用现成的**：项目的组件、变量、图标。缺一个时，先确认真的没有，再用原生元素或已装的库，最后才自己写；写成公共组件时，先按 [components.md](../uxuidesign-review/references/components.md) 第 1 节定好它和页面的分工。
3. **状态一起做**：加载、空、筛选无结果、失败、提交中、没有权限，按数据能到达的来，写法见 [state-patterns.md](../uxuidesign-states/references/state-patterns.md)。
4. **内容用真的**：接口有就接上；没有就用接近真实的示例，示例之间对得上，合计加得起来，交付时说明哪些是示例。还没接通的按钮和表单写明没接通，不显示“已提交”。
5. **不加没人要的**：解说页面的句子、装饰、入场动画、凑数的指标卡、没有功能的按钮。

## 4. 看着结果改

1. 跑起来，在 1440 和 390 宽度截图，两张都亲眼看过。按 [测量方法](../uxuidesign-review/references/measuring.md) 第 4 节看三秒缩略图，最显眼的是不是第 1 节写的那一样。
2. 运行测量脚本，处理溢出、截断、对比度和没有名称的控件。多宽度和键盘焦点检查按测量方法在写入已隔离的测试页运行。
3. **拿第 2 节记下的规则逐条对照**，没做到的补上，或说明为什么不做。写的时候最容易漏：骨架里的表头，批量时停用单行按钮，标出当前排序，处理完之后焦点去哪。
4. 放进一条特别长的、一条缺字段的数据，再看一次。
5. 按第 1 节写的依据核实结果。只读页从页面读出答案，再对照源数据。可操作的页面从入口走到结果，例如保存后重新打开，逐项核对提交的字段。涉及发送、支付、删除或改动真实数据时，用隔离环境或模拟请求验证。未经明确授权不执行真实操作，写清模拟了哪一步、哪些没测。
6. 有默认选择时，按[设计判断](../uxuidesign-review/references/design-judgment.md)第 5 节核对首次进入、手动改选和返回后的结果。和同类页面并排看组件和样式，用本页的任务和约定解释有意保留的差异。

后台页面再用测试数据改变一次结论。例如把最急的一单标成办完，下一单能不能接替？再试没有异常的样本，确认其余记录和统计仍能独立显示。

改了控件时，在隔离页从边缘点一次，再只用键盘完成相同操作。包了一层现成组件时，对照[原组件的行为](../uxuidesign-review/references/components.md#1-先用现成的)。会在失焦时报错的表单，按 [forms.md](../uxuidesign-review/references/forms.md) 第 3 节核对第一次点击。

有问题就改完再看。改了三轮主次还不清楚，说明骨架选错了，回到第 2 节。没有浏览器时，说明视觉部分没有看过。

## 5. 交付

说明在哪里打开、用了哪些现成组件、新加了什么、哪些数据是示例、哪些状态和宽度没有看。项目的检查和测试照常跑。

写之前对一遍：用户要的、你做了的、你准备说的，每一条都在页面上亲眼看到过；没看到的写成没有验证。
