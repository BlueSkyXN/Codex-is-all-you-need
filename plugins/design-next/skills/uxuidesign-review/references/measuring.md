# 测量、标注和前后对比

用 [measure.js](../scripts/measure.js) 读取页面。默认只测当前视口，不滚动、不移动焦点、不改变视口或系统偏好模拟。

## 1. 怎么运行

| 手上的工具 | 做法 |
|---|---|
| 能运行 Playwright 代码 | 按文件路径执行脚本，或在加载函数后调用 `measure(page)`，直接读取当前视口的结果 |
| 报“不允许访问该路径” | 工具只读项目目录。把脚本复制到项目里不进版本库的位置（Playwright MCP 用 `.playwright-mcp/`）再执行，用完删除 |
| 只能在页面里执行脚本，页面在本机 | 在脚本所在目录起一个本地服务，用下面几行加载并测量当前视口 |
| 只能在页面里执行脚本，页面在外网 | 浏览器会拦截外网页面读本机文件，这时才贴全文 |
| 没有浏览器 | 跳过，并在报告里写明 |

**交互检查**：另开可丢弃的测试页，使用测试数据并确认写入已隔离或已拦截。把 `measure.js` 的函数定义放进 Playwright 的 `async (page) => { … }` 中，末尾加 `return measure(page, { interactive: true });`。它会改变宽度、滚动、按 Tab、切换深色和减少动态效果。失焦可能触发自动保存，恢复视口和焦点无法撤销写入。仅新开一个真实业务页面仍有这个风险。没有隔离条件时只做默认测量。

**页面内测量**：在本机测试页需要加载脚本时，执行以下命令。

```bash
python3 -m http.server 8123 --bind 127.0.0.1    # 在脚本所在目录执行，用完关掉
```

在工具里作为 `async` 函数的内容执行：

```js
const tag = document.createElement('script');
tag.src = 'http://127.0.0.1:8123/measure.js';
await new Promise((done, fail) => { tag.onload = done; tag.onerror = fail; document.head.append(tag); });
tag.remove();
return measure();
```

这种方式只测当前宽度和状态，实际字体、键盘、深色和减少动态效果要自己看。页面需要登录或先点开弹窗时，先操作到那个状态再测。[拆解脚本](../../uxuidesign-research/scripts/dissect.js) 的运行方法相同，函数名是 `dissect`。

## 2. 怎么读

默认结果直接包含 `page`、`density` 等字段。交互结果按 `width1440`、`width1024`、`width390`、`width320` 分组，另有 `phoneBreaks`、`renderedFonts`、`keyboard`、`dark`、`reducedMotion` 等专项结果。报告中分清未测的项目和检查过但未发现问题的项目，写入结论前回到页面确认。

| 字段 | 看什么 |
|---|---|
| `overflow` | `x` 大于 0 就是页面能横着滚。`offenders` 是撑破的元素 |
| `width320` | 相当于放大到 400%。这里溢出，视力不好的用户就看不全 |
| `width390.missingText` | 按区域、表格行和控件角色比较文字及出现次数，含单个数字，导航除外。布局重排或数据变化可能造成误报，回到手机画面逐项核对 |
| `clippedText` | `withoutTitleOrLabel` 是截断后没有任何办法看到全文的数量 |
| `spilledText` | 文字比自己的格子宽，压到旁边的内容上。换一种语言时最常见 |
| `coveredText` | 文字被别的元素盖住，`under` 是盖住它的那个 |
| `invisibleText` | 占着位置却是透明的，多半是入场动画没有触发。用户看到的是一块空白 |
| `leftovers` | 界面上露出 `undefined`、`NaN`、没换掉的 `{{name}}`、没翻译的文案键、没格式化的时间 |
| `crampedText` | 文字离卡片边缘太近，`gap` 是左、上、右三边的距离 |
| `imagesWithoutAlt`、`brokenImages` | 图片没有写 `alt`（装饰图也要写空的）；图片没有加载出来 |
| `readability` | `squeezed` 列太窄，一个名称被压成三行以上；`crowdedHeadings` 标题离上一段比离自己的内容还近；`longLines` 一行太长，按最长的一行算；`splitUnits` 短文字里数字和单位分在两行；`lonelyEnd` 大字的最后一行只剩一两个字 |
| `phoneBreaks` | 另外六种手机宽度上的 `splitUnits` 和 `lonelyEnd`，`widths` 是出现的宽度。断行常常只坏在其中一两种 |
| `fonts` | `failedFiles` 加载失败的字体文件；`notApplied` 排在第一位却没用上的字体；`synthesized` 浏览器硬做的粗体和斜体。做法见 [fonts.md](fonts.md) |
| `renderedFonts` | 左边是样式里写的字体和字重，右边是实际画出来的。400 和强调字重右边一样，强调就看不出来 |
| `density.lists` | 从上到下每组列表的行高、第一行起点、首屏完整行数，和 [实测数值](../../uxuidesign-research/references/reference-values.md) 比 |
| `contrast` | `need` 是要求的比值。渐变按最不利的颜色算，确认文字实际落在哪一段 |
| `controls` | 高度和底色的种类；`unnamed` 没有可访问名称；`cutOff` 只露出一部分；`under24px` 太小；`summaryWithoutArrow` 折叠标题没有箭头；`faintPlaceholder` 占位符太浅；`faintFieldEdge` 输入框边界看不清 |
| `page` | `title` 和 `lang` 有没有写。每一页的标题应当不同 |
| `keyboard` | `noVisibleFocus` 走到时看不出来；`covered` 被固定栏盖住；`order` 是从当前模态框或页面开头起的前十二个停留点 |
| `dark` | 页面跟随系统切换深色时才有。用按钮切换的，切到深色后再测一次 |
| `reducedMotion` | 用户要求减少动态效果后仍在移动的动画 |
| `type`、`shape`、`spacing` | 字号、字重、圆角、阴影、间距各有几种，常用的是哪几种 |
| `tells` | 常见套路，对照 [ai-tells.md](ai-tells.md) 判断要不要处理 |

## 3. 常见的误报

- 字号有 7 种、按钮高度有 5 种，先看是不是同类元素。工具栏的小按钮和主按钮本来就不同高。
- 轮播、横向滚动条里露出一半的下一项会算进 `cutOff`，这是有意留的线索。
- 加载用的转圈会出现在 `reducedMotion` 里，可以保留。
- `faintFieldEdge` 在很多成熟产品上也有。标签、占位符和图标已经能让人认出这是输入框时，降为轻微；一排空框看不出在哪，才是重要问题。
- 讲代码的文章里会真的写到 `undefined`；行内编辑的表格平时本来就没有输入框边界。
- `notApplied` 里有别的系统才自带的字体，例如在 macOS 上测到 `Segoe UI`，是正常的后备。
- 法律声明、脚注常常一行很长，没人连着读时降为轻微。
- 图片背景上的文字、iframe 里的内容、悬停样式不在统计里，要自己看。

## 4. 一眼看主次和分组

看原图时，注意力会被文字的意思带走。换两种看法：缩到 480px 宽，看最显眼的是什么；把文字换成灰条，看分成几组、哪里对不齐。下面这段把两张并排存成一张图。

判断文字块的深浅用保留字形的那张。看不出标题属于哪一段时，回到原尺寸比较它离上下内容各有多远。用同一份内容、同一宽度重排，核对分组是否更清楚、关键操作是否仍可见。只在结构和数据相同的列表间比较首屏完整行数。

`crowdedHeadings` 只提示明显靠近上一段的标题。上下等距时还要看缩进、对齐和字重。交互汇总会省略部分宽度的字段，要复查指定宽度的标题间距或正文换行，在那个视口单独运行默认测量。

本节和下一节的代码会临时改变页面，只在独立测试页使用。只有用户正在操作的页面时，直接看原始截图。

```js
async (page) => {
  const capture = () => page.screenshot({ type: 'jpeg', caret: 'initial' });   // 保留输入框原有的光标样式
  const shots = [await capture()];
  const bars = await page.addStyleTag({ content: '* { color: transparent !important; text-decoration: line-through 0.8em #9aa0a6 !important; text-decoration-skip-ink: none !important; }' });
  try {
    shots.push(await capture());
  } finally {
    await bars.evaluate((tag) => tag.remove());
    await bars.dispose();
  }
  const sheet = await page.context().newPage();
  try {
    await sheet.setViewportSize({ width: 1000, height: 340 });
    await sheet.setContent(shots.map((shot) => `<img width="480" src="data:image/jpeg;base64,${shot.toString('base64')}">`).join(' '));
    await sheet.screenshot({ path: 'glance.png' });
  } finally {
    await sheet.close();
  }
}
```

看三秒就移开，写下记得的东西。记得的和这一页的任务对不上，就是主次的问题。

## 5. 在截图上标号

问题超过三条，或读报告的人不看代码时，附一张标了号的截图，号码和清单一致。用 Playwright 时：

```js
async (page) => {
  const marks = [[1, 'table td:first-child'], [2, '.toolbar .primary']];   // 清单编号，选择器
  const frames = await page.evaluateHandle((marks) => {
    const created = [];
    for (const [number, selector] of marks) {
      const target = document.querySelector(selector);
      if (!target) continue;
      const box = target.getBoundingClientRect();
      const frame = document.createElement('div');
      frame.className = 'review-mark';
      frame.style.cssText = `position:absolute;z-index:2147483647;pointer-events:none;left:${box.left + scrollX - 4}px;top:${box.top + scrollY - 4}px;width:${box.width + 8}px;height:${box.height + 8}px;border:2px solid #d6006c;border-radius:4px`;
      const place = box.left > 32 ? 'right:100%;top:-2px' : 'bottom:100%;left:-2px';   // 编号放在框外，不盖住文字
      frame.innerHTML = `<b style="position:absolute;${place};padding:0 6px;background:#d6006c;color:#fff;font:700 13px/20px system-ui">${number}</b>`;
      created.push(frame);
    }
    document.body.append(...created);
    return created;
  }, marks);
  try {
    await page.screenshot({ path: 'review-marks.png', fullPage: true, caret: 'initial' });
  } finally {
    await frames.evaluate((created) => created.forEach((frame) => frame.remove()));
    await frames.dispose();
  }
}
```

截图放在项目不进版本库的目录，或交给用户后删除。

## 6. 前后对比

- 数据、宽度、主题、登录状态和滚动位置完全相同，否则比的不是设计。
- **改之前先存一份清单。** [inventory.js](../scripts/inventory.js) 的 `inventory(page)` 列出标题、链接、按钮、字段、表头和详情项等。改完在同一状态重跑，用 `diff` 找变化。名称可能被截短或合并，菜单里的内容也可能已移到别处。逐项确认去向，清单相同也要检查正文和提示。
- 先写下这一轮想让哪个数变，改完看它变了没有，再看别的数有没有变差。
- 截图并排放，标明“之前”“之后”和宽度。
- 反过来问一次：旧版有什么比新版好？以前一步能做、一眼能看到的，现在有没有变难？

### 按记录核对改版前后的值

1. 固定同一批输入、角色、筛选条件和统计时段。以原始记录或确认过的快照为准。改动前已有的矛盾单列。数据在变化又没有同一时点的证据时，说明哪些差异无法判断。
2. 对照稳定编号和字段含义，不靠行号或金额认人。重排前后核对有没有漏项、重复项，金额和单位、状态、计划与实际时间分别归哪一笔。能进详情就从相邻两条各打开一次。只有截图时只判断画面。
3. 按原始记录重算分组和总计。切换一次筛选再恢复，分别检查列表、统计和图的范围。只抽查了几笔就列出编号和未查范围。业务数据用脱敏样本。

例如打开[印务交接台](../../uxuidesign-build/assets/print-desk.html)的“全部”，把下列函数和 `inventory` 一起用于独立测试页。先查原稿，再查定稿。预期值取自交接记录。给两笔工单交换金额后，即使总额没变，两项也都应报“文字有变”。

```js
async (page, inventory) => {
  const checks = [
    ['P-6107', '.money bdi', '2,480'],
    ['P-6108', '.money bdi', '3,680'],
    ['P-6107', '.tag', '生产中'],
    ['P-6108', '.tag', '待确认'],
    ['P-6105', '.due', '12:00'],
    ['P-6105', '.actual', '12:04'],
  ].map(([order, field, text]) => ({
    id: order + ' ' + field, selector: `[data-order="${order}"] ${field}`, text,
  }));
  const report = await inventory(page, checks);
  return report.split('\n').filter(line => line.startsWith('核对 | '));
}
```

这里仅查六处显示文字。另核对行里可见的编号与详情是否相同。切到“待确认”后 P-6107 不在当前范围，不能沿用“全部”的清单报丢单。改版换了选择器，先按记录重找对应位置。

### 只核对指定位置的定稿文字

例如在[指派样例](../../uxuidesign-build/assets/list-page.html)加 `?state=savefail`，选一条待指派记录，选择责任人、填写说明并提交。首次明确失败时，假设要求保留弹窗里的警告原文，只改排版。将下列核对项和对应的状态一起留给下一轮：

```json
[
  {
    "id": "retry",
    "selector": "#dialog[open] #failed[role=alert]",
    "text": "没有指派成功，检查网络后重试。填的内容还在。"
  }
]
```

在 Playwright 中传入 `inventory(page, checks)`，页面内用 `inventory(checks)`，其中 `checks` 是上面的数组。每项用唯一的简短编号和能定位一个 HTML 元素的 CSS 选择器。核对行只列编号和结果；普通清单仍含页面内容，使用脱敏数据。

- 每轮直接读核对行。即使两轮都报“文字有变”，差异文件也可能是空的。先查页面状态、位置和原件。用户确认了新写法时，按新依据更新对应项，保留变更原因。
- `display: contents` 容器没有自己的布局框。脚本查看直接文字和子元素文字的行框。文字都被隐藏时报告“不可见”；缺少有效行框，或能确认显示的文字与 `innerText` 对不上时，报告“需人工核对”。
- “文字相符”只表示通过基本可见性检查且完整的 `innerText` 相同。另看截图排除裁切和遮挡，核实输入确实保留，再重试并回读。表单值、图形和允许改写的内容按任务单独核对。

## 7. 点在这里会命中谁

`under24px` 量的是控件和标签的外框。小图标可能有向外扩的热区，足够宽的标签也可能和方框隔着一条点不到的缝。先说清哪块区域应当触发哪个动作。在[工位预约](../assets/control-lab.html#target)顶部试下面的调用，或换成项目自己的选择器。

```js
async (page, measure) => measure(page, { hitTargets: [
  { target: '#split', gapTo: 'label[for=split]' },
  { target: '#whole', gapTo: 'label.choice span', area: 'label.choice' },
] })
```

- 页面内调用 `measure({ hitTargets: [...] })`。这是一次独立的只读取样，只返回 `hitTargets`。不与 `interactive` 同用。脚本不滚动、不移动焦点、不派发点击事件。
- `target` 指向预期控件。默认取外框中心和四条边向内 1px 的中点。用 `area` 指定本应整块可点的行，或用 `size: 44` 检查以小图标为中心的 44px 方形，两者选一。别把行里独立的链接算进复选框。`gapTo` 指向文字所在的小框，另查文字中心和它与控件之间的间隙。
- 每个选择器须在当前文档中唯一，查不到、匹配多个或没有布局框时看 `reason`。每个点记录视口坐标和命中的元素或所属控件。`target` 表示命中预期控件、其内部内容或关联标签，`other` 时查看 `hit`，排查父容器裁切、遮挡和邻项重叠。视口外是 `outside`，取不到独立间隙是 `unknown`，都算未测。
- 对照页两边都能点文字，只有第二组的 `gap` 命中标签。固定坐标取样无法保证整块区域都可点，也看不出事件被取消、控件禁用或委托给父级的实际效果。遇到多行文字、非矩形控件、iframe 或 Shadow DOM，直接在隔离页检查对应位置。最终核对勾选、弹窗或请求对应的记录，区分命中位置和实际结果。
