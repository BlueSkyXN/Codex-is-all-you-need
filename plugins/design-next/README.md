# Design Next

Design Next is a standalone plugin for designing and improving product
interfaces: dashboards, admin panels, tools, settings, and web apps. Its skills
look at the rendered page first, back judgments with measured values, and fix
structure before surface. Skill text is written in Chinese.

## Which print job needs a call first?

Both screens use the same six jobs. The revised layout highlights the first job due that still needs approval, along with its deadline and owner. That costs some room for rows. Try the [print desk](skills/uxuidesign-build/assets/print-desk.html) offline, switch between 原稿 and 定稿, then open 设计拆解 to see the [values behind the layout](skills/uxuidesign-build/references/print-desk.md).

| Original layout | Revised layout |
|---|---|
| ![Four equally sized panels above the job list](previews/print-before.png) | ![The Tide cover proof, due at 15:30, stands out beside the daily figures](previews/print-after.png) |

## What happened on June 6?

The [delivery dashboard](skills/uxuidesign-polish/assets/polish-lab.html) has no report for June 6. Select that day and switch between 误导图 and 精修图. The first chart averages nearby days and shows a false alarm above the 4% threshold. The second leaves a gap.

| Misleading average | Daily readings |
|---|---|
| ![An invented 4.2% delay rate for June 6](previews/delivery-wrong.png) | ![A gap on June 6, distinct from the zero on June 4](previews/delivery-clean.png) |

## Build a dashboard with your own data

Open the [repair board](skills/uxuidesign-build/assets/repair-board.html) with [dashboard.css](skills/uxuidesign-build/assets/dashboard.css) and [mini-charts.js](skills/uxuidesign-build/assets/mini-charts.js) beside it. Switching shops changes the whole dashboard. Searching or filtering for overdue jobs changes only the board. Try a different accent color and check which warnings stay the same.

The [component guide](skills/uxuidesign-build/references/dashboard-kit.md) includes a standalone metric and shows how to use the layout with an existing design system. The stylesheet stays inside `.dn-dash`. Keep the license notice when adapting it.

<details>
<summary>Preview the three shops together</summary>

![Repair jobs in three stages. The return count is missing on June 14 and zero on June 15.](previews/repair-board.png)

</details>

## Skills

| Skill | Use it to | Changes code | Ends when |
|---|---|---|---|
| `uxuidesign-build` | Make a new page, dialog, form, or component, from a design file when there is one | Yes | The main task or read-only answer is checked against the expected result, with gaps listed |
| `uxuidesign-review` | Find misleading information, task obstacles, visual issues, or differences from a design file | No | Findings include location, evidence, impact, and a fix, or a reason to keep the design |
| `uxuidesign-polish` | Improve an interface and compare the same tasks before and after | Yes | A local fix is verified. A full page must meet its goal and pass two checks without new blocking or important findings |
| `uxuidesign-explore` | Compare clickable directions on the same task, with a recommendation when the evidence supports one | Only after you choose | You can keep the current design or choose a change. Temporary prototypes are removed after your decision |
| `uxuidesign-research` | Learn how good products solve one problem, or how a site or effect was built | No | One recommendation, or an explanation, is given with checked evidence |
| `uxuidesign-states` | Check states, interrupted writes, recovery, worst-case data, widths, phones, and keyboard use | Only when asked | Relevant transitions are checked and missing or untested states are listed |
| `uxuidesign-motion` | Decide what should move, tune drag and release, or fix a transition | Yes, unless you only ask | Controls stay usable through interruptions and reduced motion. Feedback matches the actual result |
| `uxuidesign-system` | Write `DESIGN.md`, merge one-off styles, add a dark theme, and document product decisions | Only for merging and themes | Confirmed rules, their sources, exceptions, and open questions are identified |

The skills wait to be called. Seven run only when you type their command:

```text
$design-next:uxuidesign-polish    # Codex
/design-next:uxuidesign-polish    # Claude Code
```

Only `uxuidesign-review` can also start from a plain request, and only when you
ask for a judgment on an interface. It never changes code.

Not covered: brand identity, illustration, video and 3D, formal accessibility
certification, and full native app guidelines.

## What the skills leave to you

- **Starting.** The seven command-only skills set `allow_implicit_invocation:
  false` for Codex and `disable-model-invocation: true` for Claude Code, so their
  descriptions stay out of the model's skill list. In Claude Code, a scheduled
  task or `/loop` passes their commands to the model as plain text.
- **Chaining.** No skill starts another. When a result calls for different work,
  it names the skill to use and stops.
- **Scope.** Edits stay on the pages or parts you name. Changes to shared
  components, tokens, or navigation that reach other pages are described first.
  Full-page polishing stops after at most three rounds of edits unless you ask it to go on. Two checks can use the same revision.
- **Evidence.** A read-only view can succeed without a primary button. Check what the reader can conclude against the source data. For writes, use an isolated test environment or mock requests. A timeout can leave the outcome unknown. Check the original operation before offering another submission.
- **Reusing a pattern.** Two pages can share a button and act on different records. Check the current task, approved scope, and actual behavior before copying a default. When asked to [document a decision](skills/uxuidesign-system/references/product-decisions.md), keep it with the relevant workflow and preserve any exceptions. No new project file is required.
- **Resuming a review or polish pass.** Check the [original content and approved decisions](skills/uxuidesign-review/references/design-judgment.md) against the current task. Keep the original baseline available across sessions. For a light polish, preserve copy and structure and recheck the affected states.
- **Delivery.** Commits, pushes, pull requests, and deployments follow your
  request and the project's instructions.

`disable-model-invocation` is not an Agent Skills specification field, so
validators that accept only specification fields reject it. Install the skills as
this plugin rather than as separate uploads.

## Open these first

Open the [example gallery](index.html) from a local copy of the plugin. Pick a question to try the relevant interaction or compare layouts. Keep the plugin directory together so the links work offline. Each demo also opens directly in a browser.

- [Booking controls](skills/uxuidesign-review/assets/control-lab.html): click the gap beside a checkbox, press a button while a field loses focus, and try both ways to cancel a booking. All three examples use local data.
- [Good and bad examples](skills/uxuidesign-review/assets/examples.html):
  twenty-one pairs covering hierarchy, forms, number formats, failed loads, and overflow.
  Compare [heading spacing](skills/uxuidesign-review/assets/examples.html#grouping) and
  [inline code wrapping](skills/uxuidesign-review/assets/examples.html#inline-code) with the same text on each side.
- [A finished list page](skills/uxuidesign-build/assets/list-page.html): filters,
  selection across pages, a dialog with validation and saving, and loading,
  empty, and failed states you can switch to.
- [Print desk](skills/uxuidesign-build/assets/print-desk.html): filter by 待确认 and open each job. Turn off 提供日报 to remove the historical series. Today's totals still come from all six jobs.
- [Repair board](skills/uxuidesign-build/assets/repair-board.html): compare 全部门店 with 江湾店 for June 14, then select 西桥店 to see how the page handles a day without jobs. The two local support files are listed [above](#build-a-dashboard-with-your-own-data).
- [Style specimens](skills/uxuidesign-explore/assets/styles.html): one page drawn
  in eight styles, switched with the arrow keys.
- [Shift handover](skills/uxuidesign-explore/assets/task-views.html) shows the same inspection reports by time and by workshop. In each view, find who reported the latest severe issue and which workshop has the most severe issues. Compare what you have to open or count.
- [Motion lab](skills/uxuidesign-motion/assets/motion-lab.html) compares interrupted motion, save feedback, digit changes, and filtered results. Choose **看差异** to pause at the point where the two examples diverge. Drag either handle, change the simulated response, or replay at 0.1×. All data stays in the page.
- [Dashboard polish](skills/uxuidesign-polish/assets/polish-lab.html) shows five views of one delivery dashboard. Compare the original with a later view at the same width. Select a day to check the line against the counts and reasons for delays. Choose **误导图** to see how averaging can invent a reading on a day with no report.

[PROMPTS.md](PROMPTS.md) has twenty-two standalone prompts for tools that cannot
install the plugin.

## The rule library

The skills share one library of rules, values, and good and bad examples. Each
topic has one source file:

| Topic | File |
|---|---|
| Check order, page modes, default values | [criteria](skills/uxuidesign-review/references/criteria.md) |
| Task outcomes, trade-offs, and evidence for keeping or changing a design | [design judgment](skills/uxuidesign-review/references/design-judgment.md) |
| Running the scripts, reading results, marking screenshots | [measuring](skills/uxuidesign-review/references/measuring.md) |
| Building from a design file and checking against it | [from-design](skills/uxuidesign-build/references/from-design.md) |
| Layout, type, color, surfaces and icons | [layout](skills/uxuidesign-review/references/layout.md), [typography](skills/uxuidesign-review/references/typography.md), [color](skills/uxuidesign-review/references/color.md), [visual-details](skills/uxuidesign-review/references/visual-details.md) |
| Choosing, loading, pairing, and verifying fonts | [fonts](skills/uxuidesign-review/references/fonts.md) |
| Components, forms and saving, copy, accessibility | [components](skills/uxuidesign-review/references/components.md), [forms](skills/uxuidesign-review/references/forms.md), [copy](skills/uxuidesign-review/references/copy.md), [accessibility](skills/uxuidesign-review/references/accessibility.md) |
| Numbers, dates, missing values, masking | [data-format](skills/uxuidesign-review/references/data-format.md) |
| Home pages, dashboards, lists, details, settings, boards, graphs, navigation | [page-types](skills/uxuidesign-review/references/page-types.md), [dashboard-patterns](skills/uxuidesign-review/references/dashboard-patterns.md) |
| Search, sign-in, multi-step flows, check pages, task lists, imports, approvals, docs, AI chat and agents | [page-types-flow](skills/uxuidesign-review/references/page-types-flow.md) |
| Public websites, landing pages, pricing | [page-types-public](skills/uxuidesign-review/references/page-types-public.md) |
| A full page worked through, with before and after numbers | [case-status-panel](skills/uxuidesign-polish/references/case-status-panel.md) |
| Charts, task flow, generated-looking patterns | [charts](skills/uxuidesign-review/references/charts.md), [task-flow](skills/uxuidesign-review/references/task-flow.md), [ai-tells](skills/uxuidesign-review/references/ai-tells.md) |
| States, failure causes, phones, worst-case data | [state-patterns](skills/uxuidesign-states/references/state-patterns.md), [failure-signatures](skills/uxuidesign-states/references/failure-signatures.md), [mobile-web](skills/uxuidesign-states/references/mobile-web.md), [worst-case-data](skills/uxuidesign-states/references/worst-case-data.md) |
| Motion | [when to animate](skills/uxuidesign-motion/references/values.md), [micro-interactions and demos](skills/uxuidesign-motion/references/interactions.md), [spring tuning](skills/uxuidesign-motion/references/physics.md), [recipes](skills/uxuidesign-motion/references/recipes.md), [fixes](skills/uxuidesign-motion/references/fixes.md), [vocabulary](skills/uxuidesign-motion/references/vocabulary.md) |
| Benchmarks, measured product values, reading how a page was built | [benchmark](skills/uxuidesign-research/references/benchmark.md), [reference-values](skills/uxuidesign-research/references/reference-values.md), [dissect](skills/uxuidesign-research/references/dissect.md) |
| Where to read the original of a detail or visual effect | [vibe-tips](skills/uxuidesign-research/references/vibe-tips.md) |
| Direction and styles | [direction](skills/uxuidesign-explore/references/direction.md), [styles](skills/uxuidesign-explore/references/styles.md) |
| Tokens, naming, a page that shows the rules | [tokens](skills/uxuidesign-system/references/tokens.md), [showcase](skills/uxuidesign-system/references/showcase.md) |

**Conflicting advice.** The sources disagree on many points, such as how long a
dialog should animate or whether bold text is allowed.
[conflicts](skills/uxuidesign-review/references/conflicts.md) lists each
disagreement, the choice made here, and when to depart from it. Existing project
tokens, components, and design documents override all of it.

## Page scripts

By default, `measure(page)` reads the current viewport without moving focus, scrolling, resizing, or changing media preferences. The in-page `measure()` call has the same scope.

To check a specific control, [sample its hit area](skills/uxuidesign-review/references/measuring.md#7-点在这里会命中谁) with `measure(page, { hitTargets: [{ target: '#save', size: 44 }] })`. This returns only the sampled points. It never clicks. Verify the actual effect separately in an isolated test page.

| Script | Reports |
|---|---|
| [measure.js](skills/uxuidesign-review/scripts/measure.js) | List density, overflow, clipped text and controls, text that spills over its neighbors, sits under another element, or stays transparent, names squeezed into narrow columns, raw values such as `undefined`, longest line, numbers split from their units, font files that failed or were never applied, synthesized bold and italic, type sizes, control heights, radii, spacing, contrast failures, small targets, unnamed controls, nested cards, and common template patterns. With Playwright also text that phones never show, bad breaks at six more phone widths, the fonts actually rendered (Chromium only), invisible keyboard focus, dark mode contrast, and motion that ignores the reduced motion setting |
| [inventory.js](skills/uxuidesign-review/scripts/inventory.js) | Headings, links, buttons, fields, column headers, and detail labels for comparison. Optional [text checks](skills/uxuidesign-review/references/measuring.md) compare approved wording at specific locations. Check meaning and task behavior separately. |
| [dissect.js](skills/uxuidesign-research/scripts/dissect.js) | Design tokens and what they resolve to, the type scale, the layers behind visual effects, shadows, transitions and running animations, breakpoints, fonts, and evidence about the stack |

- For interactive checks, use a disposable Playwright page with test data and writes isolated or intercepted. Call `measure(page, { interactive: true })` to check four viewports, six additional line-break samples, fonts, keyboard navigation and media preferences. Scrolling, resizing or moving focus can trigger application events such as autosave. Restoring the view cannot undo those actions.
- With a tool that only evaluates page scripts, serve the folder on localhost and
  load the file with a script tag instead of pasting it.
  [measuring](skills/uxuidesign-review/references/measuring.md) has the snippet.
- Some browser tools only read files inside the project. The skills then copy
  the script to an untracked folder in the project and remove it afterwards.

They do not see iframes, closed shadow roots, or hover styles. Contrast on
gradients uses the least favorable color stop, and text on images is counted as
not measured. The skills still work without a browser and report the visual part
as not reviewed.

## Package layout

The tree shows selected files. For interactive examples, see [Open these first](#open-these-first).

```text
plugins/design-next/
├── .codex-plugin/plugin.json
├── .claude-plugin/plugin.json
├── README.md, index.html, PROMPTS.md, THIRD_PARTY_NOTICES.md
├── previews/
├── LICENSES/
└── skills/
    ├── uxuidesign-build/      SKILL.md, references/, assets/list-page.html, assets/print-desk.html
    │   └── assets/           repair-board.html, dashboard.css, mini-charts.js
    ├── uxuidesign-review/     SKILL.md, references/, scripts/measure.js, scripts/inventory.js, assets/examples.html, assets/control-lab.html
    ├── uxuidesign-polish/     SKILL.md, references/case-status-panel.md
    ├── uxuidesign-explore/    SKILL.md, references/, assets/switcher.html, assets/styles.html
    │   └── assets/task-views.html
    ├── uxuidesign-research/   SKILL.md, references/, scripts/dissect.js
    ├── uxuidesign-states/     SKILL.md, references/
    ├── uxuidesign-motion/     SKILL.md, references/, assets/motion-lab.html
    └── uxuidesign-system/     SKILL.md, references/, assets/DESIGN.template.md
```

Skills read each other's `references/`, `assets/`, and `scripts/` by relative
path, so install the whole plugin rather than copying a single skill. Skills are
plugin-only and have no `examples/catalog/` mirror.

## Install

Codex:

```bash
codex plugin marketplace add https://github.com/BlueSkyXN/Codex-is-all-you-need.git
codex plugin add design-next@codex-is-all-you-need
```

Claude Code:

```bash
claude plugin marketplace add https://github.com/BlueSkyXN/Codex-is-all-you-need.git
claude plugin install design-next@codex-is-all-you-need
```

If the marketplace was added earlier with an explicit sparse path list, re-add
it with `plugins/design-next` included, as described for
[Visual Brainstorming](../visual-brainstorming/README.md#existing-sparse-marketplace-installs).

## Local development

```bash
python3 scripts/check_skill_metadata.py check --base-ref origin/main
claude plugin validate --strict plugins/design-next
git diff --check -- plugins/design-next
```

Run the browser regressions from the repository root with Node.js 22, `playwright-core` and Chrome. Set `CHROME_BIN` to the Chrome executable if Playwright has no local Chromium. The [CI workflow](../../.github/workflows/ci.yml) installs the test dependency only in the browser job.

```bash
node --test tests/design_next_browser.cjs
```

- After changing `measure.js`, run the [measurement regression](../../tests/design_next_measure.js) with a disposable Playwright page and the measurement function. Then run interactive checks on `examples.html?side=bad`,
  `examples.html?side=good`, and `list-page.html`. The first must report the
  planted defects. The good side may report only one name in `clippedText`,
  shortened with its full text in `title`. The list page may report only its
  table header in `width390.missingText`, which phones replace with a sort menu.
  On the [type check page](../../tests/design_next_type.html), compare the
  result with the list in its opening comment. Run it on the motion lab too. The SVG before the main heading must not interrupt the scan or count as a text label.
- After editing a CSS sample, load it in a browser once; agents copy samples as
  written.
- For the motion lab, [replay the four comparisons](../../tests/design_next_scenarios.md#动效对照页) at desktop and phone widths. Include a reversed seek and a change to the system motion preference.
- For dashboard polish, [compare the graph with the daily records](../../tests/design_next_scenarios.md#看板精修对照) and check how the same task goes on a different dataset.
- For the print desk, run the [record checks](skills/uxuidesign-review/references/measuring.md#按记录核对改版前后的值) in both layouts. Use the [venue exercise](../../tests/design_next_scenarios.md#场馆结算) for a separate task. To refresh the previews, capture both unfiltered print layouts at 1218 × 940 with reports enabled. Capture the delivery chart at a viewport width of 1050 with June 6 selected in the default East dataset.
- For the repair board, open the three files together offline and check the [shop and search scopes](skills/uxuidesign-build/references/dashboard-kit.md#换数据再看一次). The preview uses the initial view at 1312 × 940.
- For behavior checks in a repository checkout, run the [manual scenarios](../../tests/design_next_scenarios.md) in isolated copies. Use host records to check skill selection. The [bookmobile exercise](../../tests/design_next_scenarios.md#流动图书馆) compares decisions with and without the skill on the same interface.

## Status

Checked in Chromium: the three scripts on test pages and public sites, the CSS
and script samples in the library except one Tailwind-only snippet, the main
motion recipes, the switcher with three working variants, and the pages above at
desktop and phone width. The build steps were followed once to make the list
page, and the review and polish steps once on a copy of this repository's
dashboard. Not yet checked: which plain requests start the review skill, the
other skills on representative projects, real phones, Windows fonts, and screen
readers.

## Sources and license

Design Next follows the repository license declared in the root `LICENSE` file.
It adapts rules, examples, and code from works under the MIT, Apache 2.0, and
CC BY 4.0 licenses. From public works without an open license it takes ideas and
facts only and links to the originals.
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists each work, its owner, and
what was used; those terms apply to this plugin only.
