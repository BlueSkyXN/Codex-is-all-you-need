async (page, measure) => {
  // 用独立页模拟失焦保存。保存计数只留在页面内。
  const test = await page.context().newPage();
  const check = (ok, detail) => { if (!ok) throw Error(detail); };
  try {
    await test.setViewportSize({ width: 860, height: 640 });
    await test.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await test.setContent(`<!doctype html><html lang="zh-CN"><title>草稿</title>
      <style>body{height:2300px} input{margin-top:400px} p{font:20px/1.5 sans-serif}</style>
      <style>@media(max-width:500px){.desktop{display:none}}</style>
      <button>第一个</button><button>第二个</button>
      <label>草稿<input value="初稿" onblur="if(this.value!==this.defaultValue) window.saves++"></label>
      <button>取消</button>
      <table><tr><th>通过</th><th class="desktop">失败</th></tr>
      <tr><td>18</td><td class="desktop">3</td></tr></table>
      <p>失败</p><button>提交</button><button class="desktop">提交</button>
      <p class="price" id="price" style="width:1.5em;line-height:1.1;text-align:right">99元</p>
      <p class="quantity" id="quantity" style="width:1.1em">5台</p><p id="intact">99元</p>
      <script>window.saves = 0; window.tabs = 0;
        document.addEventListener('keydown', e => { if (e.key === 'Tab') window.tabs++; });
      </script></html>`);
    await test.getByLabel('草稿').fill('编辑中');
    await test.evaluate(() => scrollTo(0, 240));
    const state = () => test.evaluate(() => ({
      width: innerWidth, height: innerHeight, top: scrollY,
      focus: document.activeElement === document.querySelector('input'),
      dark: matchMedia('(prefers-color-scheme: dark)').matches,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    }));
    const before = await state();
    const restored = async () => check(JSON.stringify(before) === JSON.stringify(await state()), '视口、焦点或媒体设置改变');
    const current = await measure(test);
    await restored();
    check(await test.evaluate(() => !window.saves && !window.tabs), '默认测量触发了保存或 Tab');
    check(current.page.viewport === '860x640' && !current.keyboard, '默认测量应只读当前视口');
    const problems = current.readability.splitUnits.items.map(item => item.example);
    check(problems.some(x => x.includes('#price')) && problems.some(x => x.includes('#quantity'))
      && !problems.some(x => x.includes('#intact')), '短数字与单位断行检查失败');

    const full = await measure(test, { interactive: true });
    await restored();
    check(full.width1440 && full.width320 && full.keyboard && await test.evaluate(() => window.saves && window.tabs),
      '显式交互检查未覆盖多宽度、失焦和键盘');
    check(full.keyboard.order.slice(0, 4).join() === '第一个,第二个,草稿,取消', 'Tab 检查从原焦点后面开始');
    const missing = full.width390.missingText;
    check(missing?.total === 3 && ['失败', '3', '提交'].every(text =>
      missing.items.some(item => item.example.includes('“' + text + '”'))), '遗漏了隐藏列、单个数字或同名按钮');

    // 模拟切换媒体设置后出错，确保异常路径也执行恢复。
    const interrupted = new Proxy(test, {
      get(target, key) {
        if (key === 'emulateMedia') return async settings => {
          await target.emulateMedia(settings);
          if (settings.colorScheme === 'light') throw Error('模拟中断');
        };
        const value = target[key];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    await measure(interrupted, { interactive: true }).then(
      () => { throw Error('没有触发预期中断'); },
      error => check(error.message === '模拟中断', error.message)
    );
    await restored();
    return { viewport: current.page.viewport, splitUnits: problems, restoredAfterFailure: true };
  } finally {
    await test.close();
  }
}
