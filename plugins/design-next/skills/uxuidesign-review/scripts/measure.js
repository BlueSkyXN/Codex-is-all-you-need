async function measure(page, options) {
  // measure(page) 和浏览器里的 measure() 默认只读当前视口。多宽度和键盘检查会触发页面事件，
  // 仅在写入已隔离的测试页显式调用 measure(page, { interactive: true })。见 ../references/measuring.md。
  if (page && typeof page.evaluate === 'function') {
    if (options?.hitTargets !== undefined) {
      if (options.interactive) throw new Error('请分开运行 hitTargets 和 interactive。');
      return page.evaluate(measure, { hitTargets: options.hitTargets });
    }
    if (options?.interactive !== true) return page.evaluate(measure);
    const original = page.viewportSize();
    if (!original) throw new Error('交互检查需要可恢复尺寸的独立测试视口。');
    const saved = await page.evaluateHandle(() => {
      let focus = document.activeElement;
      while (focus?.shadowRoot?.activeElement) focus = focus.shadowRoot.activeElement;
      return { focus, left: scrollX, top: scrollY };
    });
    try {
      return await runInteractive();
    } finally {
      try {
        await page.setViewportSize(original);
        await saved.evaluate(({ focus, left, top }) => {
          if (focus === document.body) document.activeElement?.blur?.();
          else if (focus?.isConnected) focus.focus?.({ preventScroll: true });
          scrollTo({ left, top, behavior: 'instant' });
        });
      } finally {
        await saved.dispose();
      }
    }
  }

  async function runInteractive() {
    const report = {};
    const compact = (value) => Object.fromEntries(Object.entries(value || {}).filter(([, item]) => item && (typeof item !== 'object' || Object.keys(item).length > 0)));
    let onDesktop = [];
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      if (width === 1440) {
        // 先从头滚到尾，让滚动才出现的内容都出现过一次，再回到顶部测。
        await page.evaluate(async () => {
          const wait = (ms) => new Promise((done) => setTimeout(done, ms));
          for (let step = 1; step <= 12 && step * innerHeight * 0.8 < document.documentElement.scrollHeight; step += 1) {
            scrollTo({ top: step * innerHeight * 0.8, behavior: 'instant' });
            await wait(120);
          }
          await wait(500);
          scrollTo({ top: 0, behavior: 'instant' });
          await wait(200);
        });
      }
      // 390 宽度时拿桌面上出现过的文字去对，找出手机上看不到的。
      const { onScreen, ...result } = await page.evaluate(measure, { scrolled: width === 1440, expected: width === 390 ? onDesktop : [] });
      if (width === 1440) onDesktop = onScreen;
      const { page: about, density, overflow, clippedText, spilledText, coveredText, crampedText, missingText, readability, contrast, controls = {} } = result;
      const { under24px, unnamed, cutOff, fieldTextUnder16 } = controls;
      // 第一个宽度给全部数值，其余只给会随宽度变化的。320 是放大到 400% 时的等效宽度，只看放不放得下。
      report[`width${width}`] = width === 1440 ? result
        : width === 320 ? compact({ overflow, controls: compact({ cutOff }), readability: compact({ squeezed: readability?.squeezed }) })
          : compact({ page: about, density, overflow, missingText, clippedText, spilledText, coveredText, crampedText, readability, contrast, controls: compact({ under24px, unnamed, cutOff, fieldTextUnder16 }) });
    }

    // 断行只在某几个宽度出现，再试几种常见的手机宽度。
    const breaks = new Map();
    for (const width of [430, 412, 375, 360, 344, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(150);
      for (const [kind, found] of Object.entries(await page.evaluate(measure, { breaksOnly: true }))) {
        for (const { example } of found.items) {
          const key = `${kind} ${example}`;
          breaks.set(key, { kind, example, widths: [...(breaks.get(key)?.widths || []), width] });
        }
      }
    }
    if (breaks.size) report.phoneBreaks = [...breaks.values()].slice(0, 12);

    // 实际用了哪款字体。没安装、没加载成功或缺字时，浏览器会换成别的，从样式里看不出来。
    await page.setViewportSize({ width: 1440, height: 900 });
    let cdp;
    try {
      cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      await cdp.send('DOM.getDocument');
      // 每种“字体加字重”挑一个文字最多、没有子元素的代表。
      const pick = () => {
        const groups = {};
        for (const el of document.body.querySelectorAll('*')) {
          const text = el.childElementCount ? '' : el.textContent.trim();
          if (!text || /^(SCRIPT|STYLE|OPTION)$/.test(el.tagName) || !el.checkVisibility?.()) continue;
          const style = getComputedStyle(el);
          const key = `${style.fontFamily.split(',')[0].replace(/["']/g, '')} ${style.fontWeight}${/[\u3400-\u9fff]/.test(text) ? '，含中文' : ''}`;
          if (!groups[key] || groups[key].textContent.trim().length < text.length) groups[key] = el;
        }
        return groups;
      };
      const { result: groups } = await cdp.send('Runtime.evaluate', { expression: `(${pick})()` });
      const { result: samples } = await cdp.send('Runtime.getProperties', { objectId: groups.objectId, ownProperties: true });
      report.renderedFonts = [];
      for (const { name, value } of samples.filter((item) => item.enumerable && item.value?.objectId).slice(0, 14)) {
        const { nodeId } = await cdp.send('DOM.requestNode', { objectId: value.objectId });
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        // 可变字体的字重藏在名字里，例如 wght2580000 是十六进制的 600。
        const rendered = new Set(fonts.sort((a, b) => b.glyphCount - a.glyphCount).map((font) => {
          const [face, axes = ''] = (font.postScriptName || font.familyName).split(/_(.*)/);
          const weight = axes.match(/wght([0-9A-F]+)0000/);
          return `${face}${weight ? ` ${parseInt(weight[1], 16)}` : ''}${font.isCustomFont ? '（网页字体）' : ''}`;
        }));
        report.renderedFonts.push(`${name} → ${[...rendered].join('、')}`);
      }
    } catch {
      report.renderedFonts = '读不到，只有 Chromium 提供';
    } finally {
      await cdp?.detach();
    }

    // 键盘：从页面开头按 Tab，看焦点停在哪里、看不看得出来、有没有被固定栏盖住。
    const probe = await page.evaluateHandle(() => {
      // 焦点环有时画在外壳上，所以连同往上四层一起比。
      const near = (el) => { const list = []; for (let node = el; node && list.length < 5; node = node.parentElement) list.push(node); return list; };
      const look = (el) => near(el).flatMap((node) => [undefined, '::before', '::after'].map((pseudo) => {
        const s = getComputedStyle(node, pseudo);
        return [s.outlineStyle === 'none' ? '' : `${s.outlineStyle}${s.outlineWidth}${s.outlineColor}`, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine, s.opacity, s.transform, s.clipPath, s.position].join();
      })).join('|');
      // blur() 会保留上一次 Tab 的起点。从当前模态框或页面的开头重新定位。
      const start = document.createElement('span');
      start.tabIndex = -1;
      const root = document.querySelector('dialog:modal') || document.body;
      root.prepend(start);
      try {
        start.focus({ preventScroll: true });
      } finally {
        start.remove();
      }
      scrollTo(0, 0);
      const focusable = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')];
      return { look, rest: new Map(focusable.map((el) => [el, look(el)])), seen: new Set() };
    });
    const stops = [];
    const LIMIT = 40;
    try {
      for (let index = 0; index < LIMIT; index += 1) {
        await page.keyboard.press('Tab');
        await page.waitForTimeout(30);
        const stop = await page.evaluate(({ look, rest, seen }) => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          if (!el || el === document.body || el === document.documentElement || seen.has(el)) return null;
          seen.add(el);
          const box = el.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          const kind = `${el.tagName.toLowerCase()}${[...el.classList].slice(0, 2).map((name) => `.${name}`).join('')}`;
          const name = (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.innerText || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 24);
          return { kind, name: name || kind, visible: !rest.has(el) || rest.get(el) !== look(el), covered: Boolean(top) && !el.contains(top) && !top.contains(el) && !el.labels?.[0]?.contains(top) };
        }, probe);
        if (!stop) break;
        stops.push(stop);
      }
    } finally {
      await probe.dispose();
    }
    const grouped = (items) => {
      const groups = new Map();
      for (const { kind, name } of items) groups.set(kind, { example: groups.get(kind)?.example || (name ? `${kind} “${name}”` : kind), count: (groups.get(kind)?.count || 0) + 1 });
      return items.length ? { total: items.length, items: [...groups.values()].slice(0, 12) } : undefined;
    };
    report.keyboard = {
      stops: stops.length === LIMIT ? `${LIMIT} 个以上` : stops.length,
      noVisibleFocus: grouped(stops.filter((stop) => !stop.visible)),
      covered: grouped(stops.filter((stop) => stop.covered)),
      order: stops.slice(0, 12).map((stop) => stop.name),
    };
    await page.evaluate(() => document.activeElement?.blur?.());

    if (typeof page.emulateMedia === 'function') {
      const media = await page.evaluate(() => ({
        colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduce' : 'no-preference',
      }));
      try {
        // 深色：只在页面跟随系统设置时测得到。用按钮切换主题的，切换后再运行一次。
        const base = () => [document.documentElement, document.body].map((el) => getComputedStyle(el).backgroundColor).join();
        await page.emulateMedia({ colorScheme: 'light' });
        await page.waitForTimeout(250);
        const light = await page.evaluate(base);
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(250);
        if (await page.evaluate(base) !== light) report.dark = { followsSystem: true, contrast: (await page.evaluate(measure)).contrast };
        // 减少动态效果：列出仍在移动、旋转、缩放的动画。加载用的转圈可以保留。
        await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
        await page.waitForTimeout(250);
        const moving = await page.evaluate(() => document.getAnimations()
          .filter((animation) => animation.playState === 'running' && (animation.effect?.getKeyframes?.() || []).some((frame) => Object.keys(frame).some((key) => /^(transform|translate|rotate|scale|left|top|right|bottom|offsetDistance|backgroundPosition)/.test(key))))
          .map((animation) => animation.effect.target)
          .filter(Boolean)
          .map((el) => ({ kind: `${el.tagName.toLowerCase()}${[...el.classList].slice(0, 2).map((name) => `.${name}`).join('')}`, name: (el.textContent || '').trim().slice(0, 20) })));
        if (moving.length) report.reducedMotion = { stillMoving: grouped(moving) };
      } finally {
        await page.emulateMedia(media);
      }
    }

    return report;
  }

  const CAP = 12;
  const scrolled = page?.scrolled === true;
  // 字体换上来之后文字会重新折行，等它加载完再量，最多等 3 秒。
  await Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 3000))]);

  // 只取当前视口的命中点，不派发事件。预期区域由调用者指定，避免把相邻操作也算进热区。
  if (page?.hitTargets !== undefined) {
    if (page.interactive) throw new Error('请分开运行 hitTargets 和 interactive。');
    if (!Array.isArray(page.hitTargets)) throw new TypeError('hitTargets 需要一个数组。');
    return { hitTargets: page.hitTargets.map(probeTarget) };
  }

  function probeTarget(request) {
    const { target, area, size, gapTo } = request || {};
    const unique = (query) => {
      if (typeof query !== 'string' || !query.trim()) throw new Error('需要 CSS 选择器');
      const matches = document.querySelectorAll(query);
      if (matches.length !== 1) throw new Error(`${query} 匹配了 ${matches.length} 个元素`);
      const el = matches[0];
      if (!el.getClientRects().length) throw new Error(`${query} 没有布局框`);
      return el;
    };
    let control, bounds, caption;
    try {
      control = unique(target);
      bounds = area === undefined ? control : unique(area);
      if (gapTo !== undefined) caption = unique(gapTo);
    } catch (error) {
      return { target, reason: error.message };
    }
    if (size !== undefined && (area !== undefined || !Number.isFinite(size) || size <= 0)) {
      return { target, reason: 'size 需要正数，不能和 area 同用' };
    }
    const box = bounds.getBoundingClientRect();
    if (!box.width || !box.height) return { target, reason: '待测区域没有宽度或高度' };
    const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    const dx = Math.max(0, (size ?? box.width) / 2 - 1);
    const dy = Math.max(0, (size ?? box.height) / 2 - 1);
    function sample(name, x, y) {
      const hit = document.elementFromPoint(x, y);
      if (!hit) return { name, x, y, status: 'outside' };
      // 标签内有独立动作的控件优先。图像映射中没有 href 的区域仍可触发外层标签。
      const owner = hit.closest('a[href],area[href],audio[controls],button,input,textarea,select,summary,label,[role="button"],[role="link"],[role="checkbox"],[role="switch"]');
      const matches = owner === control || (owner?.tagName === 'LABEL' && owner.control === control)
        || (!owner && control.contains(hit));
      const top = owner || hit;
      return { name, x, y, status: matches ? 'target' : 'other', hit: top.localName + (top.id ? '#' + top.id : '') };
    }
    const points = [sample('center', cx, cy), sample('left', cx - dx, cy), sample('right', cx + dx, cy),
      sample('top', cx, cy - dy), sample('bottom', cx, cy + dy)];
    if (caption) {
      const a = control.getBoundingClientRect(), b = caption.getBoundingClientRect();
      points.push(sample('label', b.left + b.width / 2, b.top + b.height / 2));
      const left = Math.max(a.left, b.left), right = Math.min(a.right, b.right);
      const top = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom);
      if ((left > right && top < bottom) || (top > bottom && left < right)) {
        points.push(sample('gap', (left + right) / 2, (top + bottom) / 2));
      } else {
        points.push({ name: 'gap', status: 'unknown', reason: '两框之间没有可单独取样的水平或垂直间隙' });
      }
    }
    return { target, points };
  }

  const elements = [];
  const collect = (root) => {
    for (const el of root.querySelectorAll('*')) {
      elements.push(el);
      if (el.shadowRoot) collect(el.shadowRoot);
    }
  };
  collect(document.body);

  const styles = new Map();
  const css = (el) => {
    if (!styles.has(el)) styles.set(el, getComputedStyle(el));
    return styles.get(el);
  };
  const num = (value) => Math.round((parseFloat(value) || 0) * 10) / 10;
  const parentOf = (el) => el.parentElement || (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);

  // 只给读屏软件看的内容：缩到 1px，或者整个裁掉。里面的元素也一样看不见。
  const clippedAway = new Map();
  const readerOnly = (el) => {
    if (!el || el === document.body) return false;
    if (!clippedAway.has(el)) {
      const style = css(el);
      const box = el.getBoundingClientRect();
      const tiny = (box.width <= 1 || box.height <= 1) && /hidden|clip/.test(style.overflowX);
      clippedAway.set(el, tiny || /inset\((50|100)%/.test(style.clipPath) || /rect\((0px,? ?|1px,? ?){4}\)/.test(style.clip) || readerOnly(parentOf(el)));
    }
    return clippedAway.get(el);
  };
  const isVisible = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || readerOnly(el)) return false;
    if (!el.checkVisibility) return css(el).visibility !== 'hidden';
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true });
  };

  const ownText = (el) => [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  const selector = (el) => `${el.tagName.toLowerCase()}${[...el.classList].slice(0, 2).map((name) => `.${name}`).join('')}`;
  const label = (el) => {
    const text = (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    return `${selector(el)}${el.id ? `#${el.id}` : ''}${text ? ` “${text}”` : ''}`;
  };

  const tally = () => {
    const map = new Map();
    return {
      add(key, el, weight = 1) {
        const item = map.get(key) || { value: key, count: 0, example: label(el) };
        item.count += weight;
        map.set(key, item);
      },
      top(limit = CAP) {
        const items = [...map.values()].sort((a, b) => b.count - a.count);
        return { distinct: items.length, items: items.slice(0, limit) };
      },
    };
  };
  // 同一种元素（标签和类名相同）合并成一条，count 是出现次数，example 是第一处。
  const listed = (found) => {
    const groups = new Map();
    for (const [el, detail] of found) {
      const key = selector(el);
      if (groups.has(key)) groups.get(key).count += 1;
      else groups.set(key, { example: label(el), count: 1, ...detail });
    }
    return { total: found.length, items: [...groups.values()].sort((a, b) => b.count - a.count).slice(0, CAP) };
  };

  // 用画布换算颜色，兼容 oklch()、lab()、color() 等写法。
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const colors = new Map();
  const rgba = (value) => {
    if (!colors.has(value)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      colors.set(value, [r, g, b, a / 255]);
    }
    return colors.get(value);
  };
  const over = (top, bottom) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
  const hex = (color) => `#${color.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const luminance = (color) => {
    const [r, g, b] = color.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // 返回元素背后可能出现的底色。渐变按每个色标各算一种，遇到图片返回 null，留给人眼判断。
  const colorPattern = /(?:rgba?|hsla?|oklch|oklab|lch|lab|color)\([^()]*\)|#[0-9a-f]{3,8}/gi;
  const pageColor = rgba(css(document.documentElement).colorScheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches ? '#121212' : '#fff');
  const backdropCache = new Map();
  const backdrops = (el) => {
    if (!el) return [pageColor];
    if (backdropCache.has(el)) return backdropCache.get(el);
    const style = css(el);
    const fill = rgba(style.backgroundColor);
    const image = style.backgroundImage;
    const stops = image === 'none' ? [] : (image.match(colorPattern) || []).map(rgba);
    let result;
    if (image.includes('url(') || image.includes('image-set(')) {
      result = null;
    } else {
      const opaque = fill[3] >= 0.999 || (stops.length > 0 && stops.every((stop) => stop[3] >= 0.999));
      const below = opaque ? [pageColor] : backdrops(parentOf(el));
      const filled = below && below.map((base) => over(fill, base));
      const painted = filled && (stops.length ? filled.flatMap((base) => stops.map((stop) => over(stop, base))) : filled);
      result = painted && [...new Map(painted.map((color) => [hex(color), color])).values()].slice(0, 16);
    }
    backdropCache.set(el, result);
    return result;
  };

  const shown = elements.filter(isVisible);
  const texts = shown.filter((el) => ownText(el) && !['SCRIPT', 'STYLE', 'OPTION'].includes(el.tagName));
  const viewWidth = document.documentElement.clientWidth;

  // 一段连续排版的文字节点，包括行内的链接和加粗，不包括嵌套的块。
  const flow = (el) => [...el.childNodes].flatMap((node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.data.trim() ? [node] : [];
    return node instanceof HTMLElement && /^(inline|contents)/.test(css(node).display) ? flow(node) : [];
  });
  const marker = document.createRange();
  // 实际折成几行，每行多宽。字号不同的行内文字顶部不齐，竖直方向重叠一半以上就算同一行。
  const sameLine = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    >= Math.min(a.bottom - a.top, b.bottom - b.top) / 2;
  const lineWidths = (nodes) => {
    const lines = [];
    const rects = nodes.flatMap((node) => {
      marker.selectNodeContents(node);
      return [...marker.getClientRects()];
    }).filter((rect) => rect.width > 0).sort((a, b) => a.top - b.top);
    for (const rect of rects) {
      const line = lines[lines.length - 1];
      if (line && sameLine(line, rect)) {
        Object.assign(line, { left: Math.min(line.left, rect.left), right: Math.max(line.right, rect.right), bottom: Math.max(line.bottom, rect.bottom) });
      } else {
        lines.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
      }
    }
    return lines.map((line) => line.right - line.left);
  };

  // 标题和 40 字以内的短文字：数字和单位有没有分在两行，大字的最后一行是不是只剩一两个字。
  const splitUnits = [];
  const lonelyEnd = [];
  const numberUnit = /\d\s*(?:([万亿])\s*)?([元万亿台件个条项人次天年月日周时分秒度米吨克升倍折页份张套箱辆名位级岁%℃]|(?:小时|[kcmμ]?m|k?g|[KMGT]B|kW|MPa|ms)(?![A-Za-z]))/g;
  // 右对齐或居中时，换行后的单位仍可能在数字右边。
  const wraps = (a, b) => a && b && b.top > a.top && !sameLine(a, b);
  const blockOf = (el) => {
    let node = el;
    while (parentOf(node) && /^(inline|contents)/.test(css(node).display)) node = parentOf(node);
    return node;
  };
  for (const el of new Set(texts.map(blockOf))) {
    const nodes = flow(el);
    const text = nodes.map((node) => node.data).join('');
    const heading = /^H[1-6]$/.test(el.tagName);
    if (text.trim().length < 2 || (text.trim().length > 40 && !heading) || el.querySelector('br')) continue;
    const boxAt = (index) => {
      let rest = index;
      for (const node of nodes) {
        if (rest < node.data.length) {
          marker.setStart(node, rest);
          marker.setEnd(node, rest + 1);
          return marker.getClientRects()[0];
        }
        rest -= node.data.length;
      }
      return undefined;
    };
    // “99万元”可能在“99”后换行，也可能在“万”后换行。每段只报第一处。
    let split;
    for (const match of text.matchAll(numberUnit)) {
      const [part, scale = '', unit] = match;
      const digit = boxAt(match.index);
      const last = boxAt(match.index + part.length - unit.length);
      const first = scale ? boxAt(match.index + part.indexOf(scale)) : last;
      const beforeUnit = wraps(digit, first);
      const afterScale = scale && wraps(first, last);
      if (!beforeUnit && !afterScale) continue;
      const value = text.slice(0, match.index + 1).match(/[\d,.]+$/)[0];
      split = beforeUnit ? `${value} / ${scale}${unit}` : `${value}${scale} / ${unit}`;
      break;
    }
    if (split) {
      splitUnits.push([el, { split }]);
      continue;
    }
    const size = num(css(el).fontSize);
    if (!heading && size < 18) continue;
    const widths = lineWidths(nodes);
    if (widths.length >= 2 && widths[widths.length - 1] < size * 2.2 && Math.max(...widths) >= size * 6) lonelyEnd.push([el, { lines: widths.length }]);
  }
  if (page?.breaksOnly) return Object.fromEntries(Object.entries({ splitUnits: listed(splitUnits), lonelyEnd: listed(lonelyEnd) }).filter(([, found]) => found.total));

  // 字体：页面声明的字体文件，加载失败的不算。
  const faces = new Map();
  const failedFiles = new Set();
  const plain = (name) => name.trim().replace(/["']/g, '');
  for (const face of document.fonts) {
    const family = plain(face.family);
    if (!faces.has(family)) faces.set(family, []);
    if (face.status === 'error') failedFiles.add(`${family} ${face.weight.replace('normal', '400')}${face.style === 'normal' ? '' : ' 斜体'}`);
    else faces.get(family).push({ loaded: face.status === 'loaded', range: face.unicodeRange, italic: face.style !== 'normal', heaviest: Math.max(...face.weight.replace('normal', '400').replace('bold', '700').split(' ').map(Number)) });
  }
  // 字体文件可以只管一部分字符，例如只修引号的字体，不能拿它判断正文。
  const covers = (range, letter) => range.split(',').some((part) => {
    const [from, to = from] = part.trim().slice(2).split('-');
    return letter >= parseInt(from.replaceAll('?', '0'), 16) && letter <= parseInt(to.replaceAll('?', 'F'), 16);
  });
  const synthesized = tally();

  // 文字
  const sizes = tally();
  const weights = tally();
  const families = tally();
  const textColors = tally();
  const contrastFails = tally();
  const contrastDetail = new Map();
  let contrastUnknown = 0;
  const clipped = [];
  let clippedSilently = 0;
  const longLines = [];
  const tightLines = [];
  const squeezed = [];
  const spilled = [];
  const justified = [];
  const tracked = [];
  const leftovers = [];
  const covered = [];
  const insets = new Map();
  const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;
  // 漏了格式化的值、没替换掉的占位、没翻译的文案键。
  const rawValue = /\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|\{\{[^{}]*\}\}|\$\{[^{}]*\}|\d\.\d{9,}|\d{4}-\d\d-\d\dT\d\d:\d\d|^null$|[:：]\s*null$|[Ll]orem ipsum/;
  const messageKey = /^(?!www\.)[a-z][a-zA-Z0-9]*(?:[._][a-zA-Z][a-zA-Z0-9]*){2,}$/;
  const fileOrHost = /[._](?:com|org|net|io|dev|cn|json|[cm]?[jt]sx?|css|html?|md|py|ya?ml|toml|txt|go|rs|sh|xml|svg|png|jpe?g|pdf|docx?|xlsx?|csv|lock)$/;
  const inCode = (el) => el.closest('code, pre, kbd, samp, textarea, [contenteditable="true"]') || /mono|consolas|courier|menlo/i.test(css(el).fontFamily.split(',')[0]);
  const textBox = (el) => {
    const range = document.createRange();
    const nodes = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    range.setStartBefore(nodes[0]);
    range.setEndAfter(nodes[nodes.length - 1]);
    return range.getBoundingClientRect();
  };
  const paints = (el) => /^(IMG|VIDEO|CANVAS)$/.test(el.tagName) || rgba(css(el).backgroundColor)[3] >= 0.9 || css(el).backgroundImage !== 'none';
  const floating = (el) => {
    for (let node = el; node && node !== document.body; node = parentOf(node)) {
      if (['fixed', 'sticky'].includes(css(node).position) || node.matches('dialog, [role="dialog"], [aria-modal="true"], [popover], [role="tooltip"], [role="menu"], [role="listbox"]')) return true;
    }
    return false;
  };
  const onlyEmoji = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\s)+$/u;
  for (const el of texts) {
    const style = css(el);
    const chars = ownText(el).length;
    const size = num(style.fontSize);
    const weight = Number(style.fontWeight);
    sizes.add(size, el, chars);
    weights.add(weight, el, chars);
    const family = plain(style.fontFamily.split(',')[0]);
    families.add(family, el, chars);

    const bases = backdrops(el);
    const ink = rgba(style.color);
    if (!bases || ink[3] === 0) {
      contrastUnknown += 1;
    } else if (!onlyEmoji.test(ownText(el))) {
      // 取对比度最低的一种底色。
      const [value, color, base] = bases
        .map((item) => [ratio(over(ink, item), item), over(ink, item), item])
        .sort((a, b) => a[0] - b[0])[0];
      textColors.add(hex(color), el);
      const need = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
      if (value < need && !el.closest(':disabled, [aria-disabled="true"], [aria-hidden="true"]')) {
        const key = `${hex(color)} / ${hex(base)}`;
        contrastFails.add(key, el);
        contrastDetail.set(key, { ratio: Math.round(value * 100) / 100, need: Math.max(need, contrastDetail.get(key)?.need || 0) });
      }
    }

    const all = (el.innerText || '').trim();
    const chinese = (all.match(cjk) || []).length > all.length * 0.3;

    const own = ownText(el);
    // 没有对应的字体文件时，浏览器把常规体描粗、推斜来代替。中文字体都没有斜体。
    const letter = own.match(/[A-Za-z0-9]/)?.[0].codePointAt(0);
    const files = letter ? (faces.get(family) || []).filter((face) => face.loaded && covers(face.range, letter)) : [];
    const slanted = style.fontStyle !== 'normal';
    if (slanted && (own.match(cjk) || []).length > 1) synthesized.add('中文写了斜体', el);
    else if (files.length) {
      if (weight >= 600 && files.every((face) => face.heaviest < 600)) synthesized.add(`${family} 没有 ${weight} 的字体文件`, el);
      else if (slanted && !files.some((face) => face.italic)) synthesized.add(`${family} 没有斜体文件`, el);
    }
    if ((rawValue.test(own) || (messageKey.test(own) && !fileOrHost.test(own))) && !inCode(el)) leftovers.push([el, { text: own.slice(0, 40) }]);

    // 文字离自己所在的卡片边缘有多远。
    const place = textBox(el);
    for (let node = el; node && node !== document.body; node = parentOf(node)) {
      const frame = node.getBoundingClientRect();
      const box = css(node);
      if (frame.width < 120 || frame.height < 40 || box.display === 'inline') continue;
      const edged = num(box.borderLeftWidth) > 0 && num(box.borderTopWidth) > 0 && rgba(box.borderLeftColor)[3] > 0;
      const tinted = rgba(box.backgroundColor)[3] > 0 && num(box.borderTopLeftRadius) > 0;
      if (!edged && !tinted) continue;
      // 伸到卡片外面的归溢出和截断管，这里只看里面的。
      const gap = { left: place.left - frame.left, top: place.top - frame.top, right: frame.right - place.right };
      const seen = insets.get(node) || { left: Infinity, top: Infinity, right: Infinity };
      if (Math.min(gap.left, gap.top, gap.right) >= 0) insets.set(node, { left: Math.min(seen.left, gap.left), top: Math.min(seen.top, gap.top), right: Math.min(seen.right, gap.right) });
      break;
    }

    // 文字压在别的元素下面。只看当前屏幕，固定栏和打开的浮层不算。
    if (place.top >= 0 && place.bottom <= innerHeight && place.left >= 0 && place.right <= viewWidth && el.getRootNode() === document) {
      const hidden = [0.15, 0.5, 0.85].map((part) => {
        const stack = document.elementsFromPoint(place.left + place.width * part, place.top + place.height / 2);
        const index = stack.indexOf(el);
        return index > 0 && stack.slice(0, index).find((other) => !el.contains(other) && !other.contains(el) && paints(other) && !floating(other) && other.textContent.trim() !== el.textContent.trim());
      }).filter(Boolean);
      if (hidden.length >= 2) covered.push([el, { under: label(hidden[0]) }]);
    }

    // 列太窄，一个名称被压成好几行。
    if (all.length >= 6 && chars >= all.length * 0.6 && !all.includes('\n')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size;
      const perLine = Math.round(all.length / lines);
      if (lines >= 3 && perLine < (chinese ? 5 : 10)) squeezed.push([el, { perLine, lines }]);
    }

    // 文字比自己的格子宽，又没有截断，会压到旁边的内容上。
    if (style.display !== 'inline' && style.overflowX === 'visible' && el.scrollWidth > el.clientWidth + 2 && chars >= all.length * 0.6) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const beyond = range.getBoundingClientRect().right - el.getBoundingClientRect().right;
      if (beyond > 2) spilled.push([el, { beyond: Math.round(beyond) }]);
    }

    if (style.display !== 'inline') {
      const cutX = ['hidden', 'clip'].includes(style.overflowX) && el.scrollWidth > el.clientWidth + 1;
      const cutY = ['hidden', 'clip'].includes(style.overflowY) && el.scrollHeight > el.clientHeight + 2;
      if (cutX || cutY) clipped.push([el, { direction: cutX ? 'x' : 'y', text: ownText(el).slice(0, 60) }]);
      if ((cutX || cutY) && !el.title && !el.getAttribute('aria-label') && !el.closest('[title]')) clippedSilently += 1;

      // 行长和行距只看真正折行的文字，行长取最长的一行。中文按 45 字、其他按 80 个字符算过长。
      const leading = style.lineHeight === 'normal' ? size * 1.2 : parseFloat(style.lineHeight);
      const inner = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const lines = Math.round(inner / leading);
      if (lines >= 2 && chars >= all.length * 0.6 && !all.includes('\n')) {
        const widths = lineWidths(flow(el));
        const widest = Math.max(0, ...widths);
        // 中文一个字宽等于字号，半角字符自然只算半个。
        const perLine = Math.round(chinese ? widest / size : (all.length * widest) / widths.reduce((sum, width) => sum + width, 0));
        if (perLine > (chinese ? 45 : 80)) longLines.push([el, { perLine, lines }]);
        if (lines >= 3 && leading / size < (chinese ? 1.4 : 1.3)) tightLines.push([el, { lineHeight: num(leading / size), lines }]);
        if (style.textAlign === 'justify' && !chinese) justified.push([el]);
      }
      if (all.length > 40 && parseFloat(style.letterSpacing) > size * 0.05) tracked.push([el, { letterSpacing: style.letterSpacing }]);
    }
  }

  // 占着位置却透明的文字，多半是入场动画没有触发。没有先滚一遍时只看当前屏幕。
  const invisible = elements.filter((el) => {
    if (ownText(el).length < 2 || ['SCRIPT', 'STYLE', 'OPTION'].includes(el.tagName) || el.closest('[aria-hidden="true"], [inert], dialog, [role="tooltip"], [role="menu"]')) return false;
    const box = el.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || css(el).visibility !== 'visible') return false;
    if (!scrolled && (box.bottom <= 0 || box.top >= innerHeight)) return false;
    let opacity = 1;
    for (let node = el; node && node !== document.body; node = parentOf(node)) {
      if (['absolute', 'fixed'].includes(css(node).position)) return false;
      opacity *= parseFloat(css(node).opacity);
    }
    return opacity <= 0.05;
  }).map((el) => [el]);
  const cramped = [...insets].filter(([, gap]) => gap.left < 8 || gap.top < 4 || gap.right < 4)
    .map(([el, gap]) => [el, { gap: `左 ${Math.round(gap.left)} 上 ${Math.round(gap.top)} 右 ${Math.round(gap.right)}` }]);

  // 文字被外层裁掉大半，等于看不见。能滚动到的不算，改看滚动区自己露出多少。
  const cutAway = (el) => {
    let { left, right, top, bottom, width, height } = textBox(el);
    for (let node = el; node && node !== document.body; node = parentOf(node)) {
      const { overflowX, overflowY } = css(node);
      if (overflowX === 'visible' && overflowY === 'visible') continue;
      const frame = node.getBoundingClientRect();
      if (/auto|scroll/.test(overflowX)) ({ left, right, width } = frame);
      else { left = Math.max(left, frame.left); right = Math.min(right, frame.right); }
      if (/auto|scroll/.test(overflowY)) ({ top, bottom, height } = frame);
      else { top = Math.max(top, frame.top); bottom = Math.min(bottom, frame.bottom); }
    }
    return Math.max(0, right - left) * Math.max(0, bottom - top) < width * height * 0.2;
  };
  // 同一行里的数据在手机上可能从独立单元格移到另一个单元格。保留行和语义角色，
  // 按出现次数配对，避免别处的同名按钮或正文掩盖已经消失的列。
  const onScreen = [];
  if (page?.expected) {
    for (const el of texts) {
      const text = ownText(el);
      if (!/[\p{L}\p{N}]/u.test(text) || el.closest('nav, aside, [role="navigation"]') || cutAway(el)) continue;
      const area = el.closest('table, section, form, dialog, [role="region"]');
      const region = area?.id || area?.getAttribute('aria-label') || area?.tagName || '';
      const row = el.closest('tr')?.rowIndex;
      const control = el.closest('button, a[href], [role="button"], th, [role="columnheader"]');
      const role = control?.getAttribute('role') || control?.tagName || 'text';
      const key = JSON.stringify([region, row, role.toLowerCase(), text]);
      onScreen.push({ key, text, kind: selector(el) });
    }
  }
  const nowShown = new Map();
  for (const { key } of onScreen) nowShown.set(key, (nowShown.get(key) || 0) + 1);
  const gone = new Map();
  for (const { key, text, kind } of page?.expected || []) {
    const count = nowShown.get(key) || 0;
    if (count) nowShown.set(key, count - 1);
    else gone.set(kind, { example: `${kind} “${text.slice(0, 24)}”`, count: (gone.get(kind)?.count || 0) + 1 });
  }
  const missing = [...gone.values()].sort((a, b) => b.count - a.count);

  // 横向溢出
  const overflowX = document.documentElement.scrollWidth - viewWidth;
  const contained = (el) => {
    for (let node = parentOf(el); node && node !== document.body && node !== document.documentElement; node = parentOf(node)) {
      if (css(node).overflowX !== 'visible') return true;
    }
    return false;
  };
  const offenders = overflowX > 0
    ? shown.filter((el) => el.getBoundingClientRect().right > viewWidth + 1 && !contained(el))
      .map((el) => [el, { right: Math.round(el.getBoundingClientRect().right) }])
    : [];

  // 控件
  const interactive = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [tabindex]:not([tabindex="-1"])';
  // 带底色或边框、又有圆角的链接，外观上就是按钮。
  const isButton = (el) => el.matches('button, [role="button"], input[type="submit"], input[type="button"]')
    || (el.matches('a[href]') && num(css(el).borderTopLeftRadius) > 0 && (rgba(css(el).backgroundColor)[3] > 0 || css(el).backgroundImage !== 'none' || num(css(el).borderTopWidth) > 0));
  const isField = (el) => el.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="submit"]):not([type="button"]), select, textarea');
  // 输入框常由无边框的 input 和带边框的外壳组成，量外壳的高度。
  const fieldShell = (el) => {
    const edged = (node) => num(css(node).borderTopWidth) > 0 && num(css(node).borderBottomWidth) > 0;
    let node = el;
    for (let depth = 0; depth < 3 && node && !edged(node); depth += 1) node = parentOf(node);
    return node && edged(node) && node.getBoundingClientRect().height <= 72 ? node : el;
  };
  const buttonHeights = tally();
  const buttonFills = tally();
  const fieldHeights = tally();
  const small = [];
  const unnamed = [];
  const placeholderOnly = [];
  const smallFields = [];
  const faintPlaceholder = [];
  const faintEdge = [];
  const cutOff = [];
  const nameOf = (el) => {
    const byId = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      .map((id) => el.getRootNode().getElementById?.(id)?.textContent || '').join(' ');
    const labels = [...(el.labels || [])].map((item) => item.textContent).join(' ');
    const alt = [...el.querySelectorAll('img[alt], svg title')].map((item) => item.getAttribute('alt') || item.textContent).join(' ');
    const value = el.matches('input[type="submit"], input[type="button"]') ? el.value : '';
    const content = isField(el) ? '' : el.textContent;
    return [el.getAttribute('aria-label'), byId, labels, content, alt, value, el.title].map((item) => (item || '').trim()).find(Boolean) || '';
  };
  for (const el of shown.filter((item) => item.matches(interactive))) {
    const style = css(el);
    const box = el.getBoundingClientRect();
    if (isButton(el)) {
      buttonHeights.add(Math.round(box.height), el);
      const bases = rgba(style.backgroundColor)[3] > 0 ? backdrops(el) : null;
      buttonFills.add(style.backgroundImage.includes('gradient(') ? 'gradient' : bases ? hex(bases[0]) : 'none', el);
    }
    if (isField(el)) {
      const shell = fieldShell(el);
      if (el.tagName !== 'TEXTAREA') fieldHeights.add(Math.round(shell.getBoundingClientRect().height), el);
      const inside = backdrops(shell);
      const outside = backdrops(parentOf(shell));
      if (inside && outside && !el.disabled) {
        if (el.placeholder && !el.value) {
          const hint = getComputedStyle(el, '::placeholder');
          const ink = rgba(hint.color);
          const value = ratio(over([ink[0], ink[1], ink[2], ink[3] * parseFloat(hint.opacity)], inside[0]), inside[0]);
          if (value < 4.5) faintPlaceholder.push([el, { ratio: Math.round(value * 100) / 100 }]);
        }
        // 边框和底色里最分得清的一个，和外面的底色比。
        const edge = num(css(shell).borderTopWidth) > 0 ? ratio(over(rgba(css(shell).borderTopColor), outside[0]), outside[0]) : 1;
        const best = Math.max(edge, ratio(inside[0], outside[0]));
        if (best < 3) faintEdge.push([el, { ratio: Math.round(best * 100) / 100 }]);
      }
    }
    if (isField(el) && innerWidth <= 480 && num(style.fontSize) < 16) smallFields.push([el, { fontSize: num(style.fontSize) }]);
    const targets = [box, ...[...(el.labels || [])].map((item) => item.getBoundingClientRect())];
    const width = Math.max(...targets.map((item) => item.width));
    const height = Math.max(...targets.map((item) => item.height));
    if ((width < 24 || height < 24) && style.display !== 'inline') small.push([el, { size: `${Math.round(width)}x${Math.round(height)}` }]);
    // 只露出一部分的控件，例如被长文字挤出卡片的按钮。完全看不到的多半是收起的面板，不算。
    for (let node = parentOf(el); node && node !== document.body; node = parentOf(node)) {
      if (!/hidden|clip/.test(css(node).overflowX)) continue;
      const frame = node.getBoundingClientRect();
      const seen = Math.min(box.right, frame.right) - Math.max(box.left, frame.left);
      if (seen > 0 && seen < box.width - 4) cutOff.push([el, { by: label(node) }]);
      break;
    }
    if (!nameOf(el)) {
      if (isField(el) && el.placeholder) placeholderOnly.push([el, { placeholder: el.placeholder.slice(0, 24) }]);
      else unnamed.push([el]);
    }
  }

  // 形状、间距、卡片嵌套和常见套路
  const radii = tally();
  const shadows = tally();
  const offGrid = tally();
  const cards = new Set();
  const nested = [];
  const tells = { gradientFill: [], gradientText: [], glow: [], borderPlusWideShadow: [], gridBackground: [], kicker: [], accentWord: [], iconTile: [], emojiIcon: [], spacedUppercase: [], leftAccent: [], middleDot: [], arrowGlyph: [], infiniteAnimation: [], transitionAll: [] };
  const gridded = (style) => style.backgroundImage.includes('linear-gradient') && /^\d+(\.\d+)?px/.test(style.backgroundSize) && parseFloat(style.backgroundSize) <= 120;
  for (const el of [document.documentElement, document.body]) {
    if (gridded(css(el))) tells.gridBackground.push([el]);
    else if (css(el).backgroundImage.includes('gradient(')) tells.gradientFill.push([el]);
  }
  for (const el of shown) {
    const style = css(el);
    const box = el.getBoundingClientRect();
    const borders = ['Top', 'Right', 'Bottom', 'Left'].map((side) => (style[`border${side}Style`] === 'none' || rgba(style[`border${side}Color`])[3] === 0 ? 0 : num(style[`border${side}Width`])));
    const filled = rgba(style.backgroundColor)[3] > 0 || style.backgroundImage !== 'none';
    const shadow = style.boxShadow.replace(/rgba\(0, 0, 0, 0\)( -?[\d.]+px){4}( inset)?(, )?/g, '').replace(/, $/, '');
    const shadowed = shadow !== '' && shadow !== 'none';
    const framed = borders.every((width) => width > 0) || shadowed;
    const radius = num(style.borderTopLeftRadius);

    if (filled || framed) radii.add(style.borderTopLeftRadius.includes('%') ? style.borderTopLeftRadius : radius, el);
    if (shadowed) {
      shadows.add(shadow, el);
      for (const layer of shadow.split(/,(?![^(]*\))/)) {
        const [x = 0, y = 0, blur = 0] = (layer.replace(colorPattern, '').match(/-?[\d.]+px/g) || []).map(parseFloat);
        const [r, g, b, a] = rgba((layer.match(colorPattern) || ['#000'])[0]);
        const colorful = Math.max(r, g, b) - Math.min(r, g, b) > 40 && a > 0.1;
        if (colorful && Math.abs(x) <= 1 && Math.abs(y) <= 1 && blur >= 8) tells.glow.push([el, { shadow: layer.trim() }]);
        if (blur >= 24 && !layer.includes('inset') && borders.every((width) => width > 0)) tells.borderPlusWideShadow.push([el]);
      }
    }
    if (!(el instanceof SVGElement)) {
      const values = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map((key) => num(style[key]));
      if (/flex|grid/.test(style.display)) values.push(num(style.rowGap), num(style.columnGap));
      for (const value of new Set(values)) if (value > 2 && value % 4 !== 0) offGrid.add(value, el);
    }

    if (radius > 0 && (framed || filled) && box.width >= 120 && box.height >= 60 && !el.matches(interactive) && !(el instanceof SVGElement)) {
      cards.add(el);
      for (let node = parentOf(el); node; node = parentOf(node)) {
        if (cards.has(node)) {
          nested.push([el, { inside: label(node) }]);
          break;
        }
      }
    }

    const text = ownText(el);
    if (style.backgroundImage.includes('gradient(')) {
      const onText = style.backgroundClip === 'text' || style.webkitBackgroundClip === 'text';
      tells[onText ? 'gradientText' : 'gradientFill'].push([el]);
    }
    if (text && style.textTransform === 'uppercase' && num(style.letterSpacing) > 0) tells.spacedUppercase.push([el]);
    if (borders[3] >= 2 && borders[3] >= 2 * Math.max(borders[0], borders[1], borders[2], 0.5)) tells.leftAccent.push([el]);
    if ((framed || filled) && box.width >= 120 && box.height >= 40) {
      for (const pseudo of ['::before', '::after']) {
        const part = getComputedStyle(el, pseudo);
        const width = parseFloat(part.width);
        if (part.content !== 'none' && part.position === 'absolute' && width >= 2 && width <= 8 && parseFloat(part.height) >= box.height * 0.6) tells.leftAccent.push([el, { pseudo }]);
      }
    }
    if (gridded(style) && box.width * box.height > innerWidth * innerHeight * 0.4) tells.gridBackground.push([el]);
    if ((framed || filled) && radius > 0 && box.width >= 24 && box.width <= 72 && Math.abs(box.width - box.height) <= 2 && !el.matches(interactive)
      && el.childElementCount === 1 && el.firstElementChild.matches('svg, img, i') && !el.innerText?.trim()
      && el.nextElementSibling?.innerText?.trim() && el.nextElementSibling.getBoundingClientRect().top >= box.bottom) tells.iconTile.push([el]);
    if (text && onlyEmoji.test(text) && /\p{Emoji_Presentation}|\ufe0f/u.test(text) && num(style.fontSize) >= 16) tells.emojiIcon.push([el]);
    if (/(^|\s)[·•](\s|$)/.test(text)) tells.middleDot.push([el]);
    if (/[→←↗➜➔]/.test(text)) tells.arrowGlyph.push([el]);
    if (style.animationName !== 'none' && style.animationIterationCount.includes('infinite')) tells.infiniteAnimation.push([el]);
    if (style.transitionProperty === 'all' && parseFloat(style.transitionDuration) > 0) tells.transitionAll.push([el]);
  }

  const headings = shown.filter((el) => /^H[1-6]$/.test(el.tagName));
  const skipped = [];
  const crowded = [];
  headings.forEach((el, index) => {
    // 标题离上一段比离自己的内容还近。
    const siblings = [...(parentOf(el)?.children || [])].filter((item) => item === el || isVisible(item));
    const previous = siblings[siblings.indexOf(el) - 1]?.getBoundingClientRect();
    const after = siblings[siblings.indexOf(el) + 1]?.getBoundingClientRect();
    const self = ownText(el) ? textBox(el) : el.getBoundingClientRect();
    const gapAbove = previous ? self.top - previous.bottom : 0;
    const gapBelow = after ? after.top - self.bottom : 0;
    if (previous && after && gapAbove >= 0 && gapBelow - gapAbove >= 12 && gapAbove < gapBelow * 0.75) crowded.push([el, { above: Math.round(gapAbove), below: Math.round(gapBelow) }]);
    // 一句标题里单独一个词换了颜色或斜体。
    const words = [...el.querySelectorAll('span, em, i, b, strong, mark')].filter((item) => item.innerText?.trim() && css(item).display.startsWith('inline') && !item.closest('a, button'));
    if (ownText(el).length >= 2 && words.some((item) => css(item).color !== css(el).color || css(item).fontStyle !== css(el).fontStyle || css(item).backgroundImage !== 'none')) tells.accentWord.push([el]);
    const level = Number(el.tagName[1]);
    const before = index > 0 ? Number(headings[index - 1].tagName[1]) : level;
    if (level > before + 1) skipped.push([el, { after: `H${before}` }]);
    const above = el.previousElementSibling;
    if (!(above instanceof HTMLElement) || above.matches('nav, a, button, time, img, h1, h2, h3, h4, h5, h6') || !isVisible(above)) return;
    const text = above.innerText.trim();
    if (text && text.length <= 30 && !text.includes('\n')
      && above.getBoundingClientRect().bottom <= el.getBoundingClientRect().top + 1 && above.getBoundingClientRect().height <= 28
      && num(css(above).fontSize) <= Math.min(14, num(css(el).fontSize) * 0.75)) tells.kicker.push([above, { heading: el.innerText.trim().slice(0, 24) }]);
  });
  const images = shown.filter((el) => el.tagName === 'IMG');
  const brokenImages = images.filter((el) => el.complete && el.naturalWidth === 0).map((el) => [el]);
  const noAlt = images.filter((el) => !el.hasAttribute('alt') && !/^(presentation|none)$/.test(el.getAttribute('role') || '')).map((el) => [el]);

  // 列表密度：找出重复的行，从上到下最多列三组。行高取中位数，另给首屏能完整看到的行数和第一行的起始高度。
  const rowGroups = new Map();
  const stackGaps = tally();
  const siblings = new Map();
  for (const el of shown) {
    const parent = parentOf(el);
    if (!parent || el instanceof SVGElement || ['absolute', 'fixed'].includes(css(el).position)) continue;
    const box = el.getBoundingClientRect();
    const last = siblings.get(parent);
    if (last && box.top >= last.bottom - 0.5) {
      const distance = Math.round(box.top - last.bottom);
      if (distance > 0 && distance <= 96) stackGaps.add(distance, el);
    }
    siblings.set(parent, box);
    if (box.width < viewWidth * 0.4 || box.height < 16 || box.height > 400) continue;
    if (!rowGroups.has(parent)) rowGroups.set(parent, new Map());
    const byTag = rowGroups.get(parent);
    byTag.set(el.tagName, [...(byTag.get(el.tagName) || []), { el, top: box.top + scrollY, height: box.height }]);
  }
  const lists = [];
  for (const byTag of rowGroups.values()) {
    for (const rows of byTag.values()) {
      const heights = rows.map((row) => row.height).sort((a, b) => a - b);
      const median = heights[Math.floor(heights.length / 2)];
      const similar = rows.filter((row) => Math.abs(row.height - median) <= median * 0.35);
      if (similar.length < 5 || similar.length < rows.length * 0.6) continue;
      lists.push({
        row: selector(similar[0].el),
        rows: similar.length,
        rowHeight: Math.round(median),
        firstRowTop: Math.round(similar[0].top),
        fullyVisibleInFirstScreen: similar.filter((row) => row.top + row.height <= innerHeight).length,
      });
    }
  }
  lists.sort((a, b) => a.firstRowTop - b.firstRowTop);

  // 折叠标题没有箭头：summary 设成 flex、grid 或去掉列表样式后，浏览器自带的箭头会消失。
  const plainSummaries = shown.filter((el) => {
    if (el.tagName !== 'SUMMARY' || (css(el).display === 'list-item' && css(el).listStyleType !== 'none')) return false;
    const drawn = ['::before', '::after'].some((pseudo) => !['none', 'normal'].includes(getComputedStyle(el, pseudo).content));
    return !drawn && !el.querySelector('svg, img, i, [class*="icon" i], [class*="chevron" i], [class*="arrow" i]');
  }).map((el) => [el]);
  const rails = shown.filter((el) => el.matches('nav, aside, [role="navigation"], [class*="sidebar" i], [class*="sider" i], [data-sidebar]'))
    .map((el) => ({ el, box: el.getBoundingClientRect() }))
    .filter(({ box }) => box.height >= innerHeight * 0.6 && box.width >= 44 && box.width <= 420 && (box.left <= 1 || box.right >= viewWidth - 1));
  const sidebar = rails.length ? { width: Math.round(rails[0].box.width), side: rails[0].box.left <= 1 ? 'left' : 'right' } : undefined;
  const viewportMeta = document.querySelector('meta[name="viewport"]')?.content || '';
  const bodySize = sizes.top(1).items[0]?.value;
  const largest = Math.max(0, ...headings.map((el) => num(css(el).fontSize)));

  // 排在第一位却没有用上的字体。网页字体看加载状态；其余和两种通用字体比宽度，都一样就是没有安装。
  const generic = /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-.+|-apple-system|BlinkMacSystemFont)$/i;
  const installed = (name) => ['serif', 'monospace'].some((fallback) => {
    const [named, bare] = [`"${name}", ${fallback}`, fallback].map((font) => {
      ctx.font = `72px ${font}`;
      return ctx.measureText('mmwwiill 0123 永国排').width;
    });
    return Math.abs(named - bare) > 0.1;
  });
  // 一款字体常切成很多片，没用到的片不会下载，所以只在有失败、又一片都没成功时才算没用上。
  const failed = (name) => [...failedFiles].some((file) => file.startsWith(`${name} `)) && !faces.get(name).some((face) => face.loaded);
  const notApplied = families.top(20).items.filter(({ value }) => (faces.has(value) ? failed(value) : !generic.test(value) && !installed(value)))
    .map(({ value, count, example }) => ({ family: value, why: faces.has(value) ? '字体文件加载失败' : '没有加载，这台机器也没有安装', characters: count, example }));

  // 去掉空的分组，减少输出。
  const prune = (value) => {
    if (Array.isArray(value)) return value.map(prune);
    if (!value || typeof value !== 'object') return value;
    if (value.total === 0 || value.distinct === 0) return undefined;
    const entries = Object.entries(value).map(([key, item]) => [key, prune(item)])
      .filter(([, item]) => item !== undefined && item !== null && !(Array.isArray(item) && item.length === 0) && !(typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length === 0));
    return Object.fromEntries(entries);
  };

  const fails = contrastFails.top();
  return prune({
    page: { path: location.pathname, title: document.title || '没有标题', lang: document.documentElement.lang || '没有写', viewport: `${innerWidth}x${innerHeight}`, height: document.documentElement.scrollHeight, elements: shown.length, zoomBlocked: /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0+)?(?![.\d])/.test(viewportMeta) || undefined },
    density: { lists: lists.slice(0, 3), sidebar },
    overflow: { x: Math.max(0, overflowX), offenders: listed(offenders) },
    onScreen: page?.expected ? onScreen : undefined,
    missingText: { total: missing.reduce((sum, item) => sum + item.count, 0), items: missing.slice(0, CAP) },
    clippedText: clipped.length ? { ...listed(clipped), withoutTitleOrLabel: clippedSilently } : undefined,
    spilledText: listed(spilled),
    coveredText: listed(covered),
    invisibleText: listed(invisible),
    leftovers: listed(leftovers),
    crampedText: listed(cramped),
    readability: { longLines: listed(longLines), tightLines: listed(tightLines), squeezed: listed(squeezed), justified: listed(justified), trackedText: listed(tracked), skippedHeadings: listed(skipped), crowdedHeadings: listed(crowded), splitUnits: listed(splitUnits), lonelyEnd: listed(lonelyEnd) },
    fonts: { failedFiles: [...failedFiles], notApplied, synthesized: synthesized.top() },
    contrast: { failing: { distinct: fails.distinct, items: fails.items.map((item) => ({ ...item, ...contrastDetail.get(item.value) })) }, notMeasured: contrastUnknown || undefined },
    brokenImages: listed(brokenImages),
    imagesWithoutAlt: listed(noAlt),
    headings: headings.slice(0, 20).map((el) => `${el.tagName} ${num(css(el).fontSize)}px/${css(el).fontWeight} ${el.innerText.trim().slice(0, 30)}`),
    type: { largestHeadingToBody: largest && bodySize ? num(largest / bodySize) : undefined, sizes: sizes.top(), weights: weights.top(), families: families.top(6) },
    textColors: textColors.top(),
    controls: { buttonHeights: buttonHeights.top(), buttonFills: buttonFills.top(), fieldHeights: fieldHeights.top(), under24px: listed(small), unnamed: listed(unnamed), placeholderOnly: listed(placeholderOnly), faintPlaceholder: listed(faintPlaceholder), faintFieldEdge: listed(faintEdge), cutOff: listed(cutOff), summaryWithoutArrow: listed(plainSummaries), fieldTextUnder16: listed(smallFields) },
    shape: { radii: radii.top(), shadows: shadows.top(6), nestedCards: listed(nested) },
    spacing: { stackGaps: stackGaps.top(10), paddingOffGrid4: offGrid.top(8) },
    tells: Object.fromEntries(Object.entries(tells).map(([key, items]) => [key, listed(items)])),
  });
}
