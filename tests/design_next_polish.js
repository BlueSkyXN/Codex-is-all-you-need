async (page) => {
  // 用表中已知的原始计数核对曲线和标记。提示文字正确时，线条本身仍可能画错。
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const current = page.locator('#current');
  const text = selector => current.locator(selector).innerText();
  const day = n => current.locator('.day input').nth(n - 1);
  const drawing = async () => current.locator('.plot').evaluate(plot => {
    const path = plot.querySelector('path');
    const bounds = plot.querySelector('svg').getBoundingClientRect();
    const hasInk = (x, y) => path.isPointInStroke(new DOMPoint(x, y));
    const points = [...plot.querySelectorAll('.dot')].map(dot => {
      if (!dot.getClientRects().length) return null;
      const box = dot.getBoundingClientRect();
      return [
        Math.round(110 * (box.x + box.width / 2 - bounds.x) / bounds.width),
        Math.round(80 * (box.y + box.height / 2 - bounds.y) / bounds.height),
      ];
    });
    return {
      zero: hasInk(30, 80), peak: hasInk(90, 8),
      gap: !Array.from({length: 81}, (_, y) => hasInk(50, y)).some(Boolean),
      mean: hasInk(50, 38), points,
    };
  });

  const expected = [26, 38, 32, 0, 48, null, 36, 56, 38, 72, 50, 62];
  for (const step of [1, 2, 3, 4, 5]) {
    await page.locator(`.step[data-stage="${step}"]`).click();
    const chart = await drawing();
    check(chart.zero && chart.peak && chart.gap, `阶段 ${step} 折线丢了零值、峰值或跨过缺口`);
    check(chart.points.length === expected.length && chart.points.every((p, i) => expected[i] === null ? p === null
      : p?.[0] === 10 * i && p[1] === 80 - expected[i]), `阶段 ${step} 标记与日值不符`);
    check((await text('.scope')).includes('仅统计已签收订单'), '丢失了统计范围');
  }
  check(await text('.rate') === '6.2%' && (await text('.change')).includes('1.2 个百分点'), '比较基准或单位有误');
  await current.locator('summary').click();
  await day(4).check();
  check(await text('.rate') === '0.0%' && await text('.late') === '0 单', '零值未显示');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  check(await day(6).isChecked() && await text('.rate') === '缺测', '方向键未选中缺测日');
  const row = await text('tr.selected');
  check(row.includes('6 月 6 日') && row.includes('缺测'), '明细未跟随日期更新');
  await current.locator('[data-mode="wrong"]').click();
  check((await drawing()).mean && (await text('.warning')).includes('4.2%'), '误导示例未显示均值和警告');
  check(await text('tr.selected') === row && await text('.rate') === '缺测', '反例污染了原始读数');
  await current.locator('[data-mode="clean"]').click();
  check((await drawing()).gap && await current.locator('.warning').isHidden(), '切回后缺口或提示未恢复');
  await page.locator('#scenario').selectOption('full');
  check(await text('.rate') === '3.2%' && !(await drawing()).gap, '补齐数据后仍有缺口');

  await page.locator('#scenario').selectOption('gap');
  for (const width of [540, 768]) {
    await page.setViewportSize({width, height: 850});
    check(await current.locator('.plots').evaluate(el => el.scrollWidth <= el.clientWidth), '首尾日期的点击区超出了图表');
  }
  await page.setViewportSize({width: 1440, height: 900});
  await page.locator('#compare').click();
  await page.locator('#phone').click();
  await current.locator('.date-picker').selectOption('9');
  const pair = () => page.locator('.sheet .rate').allTextContents();
  check((await pair()).join() === '7.2%,7.2%', '原稿与定稿日期不同步');
  check((await current.locator('.bar b').allTextContents()).join() === '17 单,12 单,7 单', '原因数量与峰值日不符');
  await page.locator('#original [data-zone="1"]').click();
  await current.locator('.date-picker').selectOption('11');
  check((await pair()).join() === '1.8%,1.8%' && await text('.change') === '前一日缺测', '跨过缺测日比较或筛选未同步');
  for (const width of [390, 320]) {
    await page.setViewportSize({width, height: 844});
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} 宽度溢出`);
    check(await current.locator('.date-picker').isVisible(), '手机无法直接选日期');
  }
  for (const state of ['empty', 'failed']) {
    await page.locator('#scenario').selectOption(state);
    check(await page.locator('.results:visible').count() === 0, '无数据时残留旧图');
    check((await text('.message h3')).includes(state === 'empty' ? '没有签收' : '失败'), '空和失败状态混淆');
  }
  await current.locator('.message button').click();
  check(await day(12).isChecked() && await text('.change') === '较前一日低 1.3 个百分点', '恢复后未保留区域或所选日期');
}
