# 字体：选、加载、搭配、核对

要换字体、加载字体文件、配两种字体，或页面上的字和设计稿对不上时读。字号、行高和换行见 [typography.md](typography.md)。

## 1. 要不要加载字体

| 页面 | 做法 |
|---|---|
| 操作类 | 用系统字体。打开快，用户也看惯了 |
| 阅读类 | 正文用系统字体，标题可以加载一款英文字体 |
| 说服类 | 可以用有性格的字体，只给标题 |

项目已经有字体时沿用。换字体会影响每一页，先问用户。

```css
body { font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif; }
code, .id { font-family: ui-monospace, Menlo, Consolas, monospace; }
```

- 自己加载的英文字体写在最前面。中文字体自带英文和数字，排在前面时英文字体就用不上。
- **正文不加载整款中文字体。** 思源黑体一个字重的 WOFF2 共 2.3MB，Google Fonts 切成 101 片按需下载；Inter 常规体的拉丁部分只有 24KB（2026-12-25 查得）。确实要用时，选按 `unicode-range` 切片的服务，或只给固定不变的标题做子集。
- 用户能输入的内容不用子集。名字里有一个生僻字不在里面，这个字就会换成另一款字体。

## 2. 用真实内容试

用项目自己的内容，在实际的字号和底色上看。准备用在 14px 的字体就在 14px 判断，大图里好看说明不了问题。下面这组可以直接用：

```text
I l 1 |   O 0   rn m   5 S   8 B
O0-001   IL1-102   DEV-01   2026-12-25 09:08:36
¥1,280,000.00   +12.8%   -3.5%   128 / 256
温度 65℃   压力 0.85 MPa   公差 ±0.02 mm
高精度三坐标测量仪（二期扩建线体专用）
用 AI Agent 处理 3 个 PDF，预计 2 分钟
```

| 用在 | 看什么 |
|---|---|
| 表格、看板 | 有没有等宽数字，小数点对不对得齐，负号明不明显 |
| 编号、验证码、密钥 | `I`、`l`、`1` 和 `O`、`0` 分不分得清 |
| 长文 | 连着排几段，整块深浅匀不匀 |
| 中英文混排 | 英文的字面大小、粗细、基线与汉字是否协调 |
| 行内代码 | 对照[行内代码示例](../assets/examples.html#inline-code)，能否读全并复制函数名，窄屏换行后单位是否仍跟着数值 |
| 大标题 | 1440 和 390 宽各看一次断在哪 |

`I` 和 `l` 的默认字形（2026-12-25 在 macOS 的 Chromium 里看过，网页字体取自 Google Fonts）：

| 分得清 | 分不清 |
|---|---|
| IBM Plex Sans、Noto Sans、Fira Sans、Source Sans 3、思源黑体、JetBrains Mono | Inter、Roboto、Helvetica Neue、苹方、macOS 系统字体 |

分不清的字体照样适合做界面。要人抄写、念出来或逐位核对的编号，单独换成等宽字体，`0` 里通常有斜线或点。

## 3. 加载

```css
/* 反例：每个字重一个名字。写 font-weight: 600 时找不到文件，浏览器把常规体描粗 */
@font-face { font-family: "Brand Regular"; src: url("/fonts/brand-400.woff2") format("woff2"); }
@font-face { font-family: "Brand SemiBold"; src: url("/fonts/brand-600.woff2") format("woff2"); }

/* 正例：同一个名字，用字重区分 */
@font-face { font-family: "Brand"; font-weight: 400; font-display: swap; src: url("/fonts/brand-400.woff2") format("woff2"); }
@font-face { font-family: "Brand"; font-weight: 600; font-display: swap; src: url("/fonts/brand-600.woff2") format("woff2"); }
```

- 可变字体一个文件管所有字重：`font-weight: 100 900`。静态字体只加载用到的字重。
- 文字用 `font-display: swap`，先用后备字体显示出来。图标字体用 `block`，否则会先露出一串字母。
- 只预加载首屏用到的一两个文件：`<link rel="preload" href="/fonts/brand-400.woff2" as="font" type="font/woff2" crossorigin>`。少了 `crossorigin` 会下载两遍。
- 英文字体文件加起来控制在 200KB 以内。
- 语言菜单里几个字符也可能用到额外的字体分片。用同一页面、相同语言和空缓存，分别看菜单收起、打开时的字体请求，再只把语言名换成系统字体作对照。核对新增请求确实来自菜单，检查各语言字形和焦点框后再决定是否更换。正文用到的分片不要算作菜单开销。
- 字体换上来时整页动一下，见 [现象和修法](../../uxuidesign-states/references/failure-signatures.md) 第 2 节。
- 不用 `transform: scaleX()` 把字压窄，笔画会粗细不匀。要窄就换窄体，或用可变字体的 `font-stretch`。
- 授权要写明能用在网页上。系统字体只在样式里写名字，不把字体文件放到服务器上。

## 4. 搭配

- 一种字体加字重和字号，多数界面够用。要两种时，一种给标题，一种给正文；代码的等宽字体另算。
- 选同一家族的（Source Serif 4 配 Source Sans 3，IBM Plex 各款），或一眼看得出不同的（衬线标题配无衬线正文）。Helvetica 配 Arial 这种只差一点的，看着像弄错了。
- 有性格的一款只给标题，正文那款要安静。
- 先定正文，再选标题。用真实标题配真实正文看，不看字体网站的展示图。
- 同字号下，小写 x 的高度（x-height）和汉字笔画占的空间因字体而异。用正文里的短词、数字和代码对照。上下错位先查基线和行内元素的 `vertical-align`；大小失衡再试局部字号。整套英文字体都偏小时才考虑校准 `@font-face` 的 `size-adjust`，复查其他用到它的地方。
- 等宽代码可能比同字号正文宽。先确认每个字符都能读到，复制后原样可用。只多折一行且内容完整时，保留自然换行。若函数名被截断，先查限宽和溢出样式，避免统一缩小代码字号。

## 5. 核对实际用了哪款

样式里写了名字，页面不一定用上。按 [测量方法](measuring.md) 跑一次脚本，再分开看：

| 要知道 | 看哪里 |
|---|---|
| 写了哪款 | `type.families` |
| 文件有没有加载成功 | `fonts.failedFiles` |
| 排第一的有没有用上 | `fonts.notApplied` |
| 粗体、斜体是不是浏览器硬做的 | `fonts.synthesized` |
| 中文、英文最后各是哪款 | `renderedFonts`，或 Chrome 开发者工具 Computed 面板最下面的 Rendered Fonts |

- 400 和强调字重在 `renderedFonts` 里是同一款，说明强调没有显示出来。
- `document.fonts.check()` 对随便编的字体名也返回 `true`，`document.fonts.ready` 在加载失败后照样完成，都不能当作字体可用的证据。
- 只在自己电脑上看过，说明不了别的系统。没有 Windows 时，写明微软雅黑的效果没看过。

在独立测试页阻止字体加载，查看标题是否多折一行、按钮是否移位、图标是否变成方块。仅移除本次添加的拦截器，保留已有测试规则。

```js
async (page) => {
  const pattern = /\.woff2?(\?|$)/;
  const blockFont = (route) => route.abort();
  await page.route(pattern, blockFont);
  try {
    await page.reload();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return await page.screenshot();
  } finally {
    await page.unroute(pattern, blockFont);
  }
}
```

保留阻断字体时的截图，解除拦截后重新加载，确认目标字体确实用上了。固定文案、容器宽度、缩放和页面状态，分别记录两次的实际字体、行数、文字块高度和下方按钮的上边缘位置。若按钮移出首屏或文字被裁，写明影响。比较两次静态渲染只能说明后备字体与目标字体的排版差异；要判断加载期间是否跳动，另看同一次加载的录屏或性能记录。

---
来源：Cuvii [语言菜单的字体加载](https://github.com/thecuvii/skills/blob/bfd1155ea9e5fb74a88d96662531346dcced44e5/typography/references/font-loading.md)；Matthew Blode `typography-audit`（字体加载、字重、搭配、界面字体的正反例）；Wondel.ai `web-typography`（按实际字号和真实内容评估、易混字符、加载和体积、搭配）；Dembrandt `modular-scale-typography`。易混字形、中文字体体积、`check()` 的行为为本插件实测；微软雅黑的字重见 [Microsoft Typography](https://learn.microsoft.com/en-us/typography/font-list/microsoft-yahei)。许可证见 [THIRD_PARTY_NOTICES.md](../../../THIRD_PARTY_NOTICES.md)。
