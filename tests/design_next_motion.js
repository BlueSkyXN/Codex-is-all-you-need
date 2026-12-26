async (page) => {
  // 在已打开本地 motion-lab.html 的独立 Playwright 测试页中执行。用时间轴定位，不按墙钟猜帧。
  const local = await page.evaluate(() =>
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && location.pathname.endsWith('/motion-lab.html'));
  if (!local) throw Error('请先在独立测试页打开本机的 motion-lab.html');
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const choose = async name => {
    await page.locator(`nav a[href="#${name}"]`).click();
    await page.locator(`nav a[href="#${name}"][aria-current]`).waitFor();
  };
  const seek = ms => page.locator('#time').evaluate((input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, ms);
  const left = async selector => (await page.locator(selector).first().boundingBox()).x;
  const state = () => page.locator('#good .message').getAttribute('data-state');
  const original = page.viewportSize();
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.reload();
    await choose('spring');
    if (await page.locator('#reduce').isChecked()) await page.locator('#reduce').uncheck();
    await page.selectOption('#damping', '40');
    await page.locator('#jump').click();
    const positions = () => page.locator('.rail').evaluateAll(rails => rails.map(el => Number(el.getAttribute('aria-valuenow'))));
    const turn = await positions();
    await page.locator('#time').press('ArrowLeft');
    const before = await positions();
    check(turn[0] - before[0] > 40 && Math.abs(turn[1] - before[1]) <= 1, '转向时正反例没有呈现跳变和接续的差别');
    await seek(550);
    await seek(90);
    check(String(await positions()) === String(turn), '逆序定位后滑块位置变了');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#reduce:checked:disabled').waitFor();
    await seek(91);
    check((await positions()).every(value => value === 0), '减少动态效果时滑块仍在途中');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await choose('submit');
    const resetX = await left('#good .reset');
    for (const outcome of ['success', 'error', 'unknown', 'stale']) {
      await page.selectOption('#outcome', outcome);
      await seek(750);
      check(await state() === 'pending', '回执前提前显示结果');
      check(await left('#good .reset') === resetX, '提交中挤动了相邻按钮');
      await seek(900);
      check(await state() === outcome, '反馈与模拟回执不符');
      if (outcome !== 'success') {
        await page.locator('#good .primary').click();
        await seek(1800);
        check(await state() === 'success', '后续操作无法完成');
      }
    }

    await choose('count');
    await page.selectOption('#amount', '999');
    for (const width of [320, 1440, 390, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await seek(0);
      const start = await left('#good .unit');
      await seek(640);
      check(await left('#good .unit') === start, `${width}px 下千位进位挤动了单位`);
      check(await page.locator('#good .baseline b').innerText() === '0 px', '切换宽度后仍在使用旧的测量起点');
      check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '页面横向溢出');
    }

    await choose('list');
    await page.selectOption('#requests', 'race');
    await seek(400);
    const rows = await page.locator('#good li').allInnerTexts();
    check(rows.length === 4 && rows.every(text => text.includes('风机')), '当前请求的结果不完整');
    await seek(1650);
    check(String(await page.locator('#good li').allInnerTexts()) === String(rows), '旧响应覆盖了当前结果');
    check((await page.locator('#bad li').first().innerText()).includes('泵组'), '反例未复现旧响应覆盖');
    return { before, turn, outcomes: 4, widths: 4, rows: rows.length };
  } finally {
    if (original) await page.setViewportSize(original);
    await page.emulateMedia({ reducedMotion: null });
  }
}
