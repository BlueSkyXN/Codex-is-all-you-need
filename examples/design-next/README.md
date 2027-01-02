# Design Next dashboard examples

Each example shows a decision you can check against the records on the page. To try the controls, open the [interactive gallery](../../plugins/design-next/index.html) in a local copy of the repository.

## Which print job needs a call first?

The job due at 14:40 is already in production. The cover due at 15:30 still needs approval. Both layouts show the same six jobs. The revised layout gives the pending approval more space, so fewer rows fit on a short screen.

| Original layout | Revised layout |
|---|---|
| ![Four equally sized panels above the job list](previews/print-before.png) | ![The cover due at 15:30 stands out beside the daily figures](previews/print-after.png) |

In the [print desk](../../plugins/design-next/skills/uxuidesign-build/assets/print-desk.html), switch between 原稿 and 定稿. Compare the time and owner on the highlighted job with its row in the table.

## Did the delay rate cross 4% on June 6?

The report for June 6 is missing. The chart on the left averages nearby readings and shows a false alarm. The gap on the right distinguishes a missing report from a measured zero on June 4.

| Misleading average | Reported values |
|---|---|
| ![A calculated value of 4.2% appears above the alert threshold on June 6](previews/delivery-wrong.png) | ![A shaded gap on June 6 and a zero on June 4](previews/delivery-clean.png) |

In the [delivery dashboard](../../plugins/design-next/skills/uxuidesign-polish/assets/polish-lab.html), select June 6 and switch between 误导图 and 精修图. Check the chart against the daily records.

## Which totals should change when you filter the board?

In the [repair board](../../plugins/design-next/skills/uxuidesign-build/assets/repair-board.html), switching shops changes all the figures. Selecting 只看逾期 narrows the job list while the completion rate still covers every job at the selected shops.

![Jobs grouped by repair stage. Across all shops, two of eight jobs are complete.](previews/repair-board.png)

## Refresh the screenshots

Save images in this guide's `previews/` directory. Capture both unfiltered print layouts at 1218 × 940 with reports enabled. For the delivery charts, select June 6 in the default East dataset and capture the chart at a viewport width of 1050 px. Capture the repair board in its initial state at 1312 × 940.
