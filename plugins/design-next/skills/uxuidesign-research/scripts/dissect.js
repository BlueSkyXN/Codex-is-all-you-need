async function dissect(page) {
  // 拆解一个打开的页面是怎么做出来的：变量、字号体系、产生视觉效果的图层、动效、断点、字体和技术栈线索。
  // 只读，不改动页面。结果里没有出现的项，表示没有读到。
  //
  // 两种用法：
  // 1. Playwright：把本文件作为 (page) => 结果 的函数执行。先读当前宽度，再读 390 宽度下的字号，结束后恢复窗口尺寸。
  // 2. 只能在页面里执行脚本的工具或浏览器控制台：把本文件内容作为函数执行，不传参数，只读当前宽度。
  //
  // 读法改编自 Jakub Krehel 的 explain-interface（MIT），合并成一次读取并压缩了输出。
  if (page && typeof page.evaluate === 'function') {
    const original = page.viewportSize();
    const report = await page.evaluate(dissect);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const narrow = await page.evaluate(dissect);
    if (original) await page.setViewportSize(original);
    report.typeAt390 = narrow.type?.slice(0, 6);
    return report;
  }

  const elements = [...document.querySelectorAll('body, body *')];
  const root = getComputedStyle(document.documentElement);
  const short = (value, length = 160) => (value.length > length ? `${value.slice(0, length)}…` : value);
  const name = (el) => `${el.tagName.toLowerCase()}${[...el.classList].slice(0, 2).map((item) => `.${item}`).join('')}`;
  const ranked = (map, count) => [...map.values()].sort((a, b) => b.count - a.count).slice(0, count);
  const tally = (map, key, extra) => {
    const item = map.get(key) || { value: key, count: 0, ...extra };
    item.count += 1;
    map.set(key, item);
  };

  // 样式表：变量、断点、关键帧。跨域的样式表读不到，列出来，不当作没有。
  const tokens = new Map();
  const breakpoints = new Set();
  const keyframes = new Set();
  const unreadableSheets = [];
  const onRoot = (selector) => { try { return document.documentElement.matches(selector); } catch { return false; } };
  const walk = (rules) => {
    for (const rule of rules || []) {
      if (rule instanceof CSSKeyframesRule) { keyframes.add(rule.name); continue; }
      const media = rule.media?.mediaText;
      for (const match of (media || '').matchAll(/(min|max)-width:\s*[\d.]+(px|r?em)|width\s*[<>]=?\s*[\d.]+(px|r?em)/g)) breakpoints.add(match[0]);
      const applies = !media || matchMedia(media).matches;
      if (applies && rule.selectorText && onRoot(rule.selectorText)) {
        for (const property of rule.style) {
          if (property.startsWith('--') && !property.startsWith('--tw-')) tokens.set(property, [...(tokens.get(property) || []), rule.style.getPropertyValue(property).trim()]);
        }
      }
      if (rule.cssRules) walk(rule.cssRules);
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules); } catch { unreadableSheets.push(sheet.href); }
  }
  // 构建工具生成的变量名是一串随机字符，没有含义，只计数。
  const generated = [...tokens.keys()].filter((token) => /^--[a-z]{1,4}-(?=[a-z]*\d)[a-z\d]{5,}$/.test(token));
  const groups = {};
  for (const [token, declared] of tokens) {
    if (generated.includes(token)) continue;
    const group = token.slice(2).split('-')[0];
    const value = root.getPropertyValue(token).trim();
    // 同一个变量常有几处定义（主题、媒体查询）。只在写法是引用别的变量时，才把写法和结果都列出来。
    const reference = declared.includes(value) ? undefined : declared.find((item) => item.includes('var('));
    (groups[group] ||= []).push(reference ? `${token}: ${short(reference, 40)} → ${short(value, 40)}` : `${token}: ${short(value, 60)}`);
  }
  const tokenGroups = Object.fromEntries(Object.entries(groups)
    .sort((a, b) => b[1].length - a[1].length).slice(0, 14)
    .map(([group, list]) => [group, { count: list.length, sample: list.slice(0, 6) }]));

  // 字号体系：按出现的文字量排序，常用的在前，零散的在后。
  const typeMap = new Map();
  const box = (el) => el.getBoundingClientRect();
  for (const el of elements) {
    const text = [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join(' ').replace(/\s+/g, ' ').trim();
    if (!text || box(el).width < 2 || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    const lineHeight = style.lineHeight === 'normal' ? 'normal' : Math.round((parseFloat(style.lineHeight) / size) * 100) / 100;
    const tracking = style.letterSpacing === 'normal' ? 0 : Math.round((parseFloat(style.letterSpacing) / size) * 1000) / 1000;
    const key = `${size}px/${style.fontWeight} 行高 ${lineHeight} 字距 ${tracking}em`;
    const item = typeMap.get(key) || { value: key, characters: 0, family: style.fontFamily.split(',')[0].replace(/["']/g, ''), example: text.slice(0, 24) };
    item.characters += text.length;
    typeMap.set(key, item);
  }

  // 视觉效果：真正起作用的常常是伪元素，所以元素和两个伪元素都读。
  const idle = new Set(['none', 'normal', '1', 'blur(0px)', 'auto', '']);
  const layers = [];
  elements.forEach((el, order) => {
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(el, pseudo);
      if (pseudo && (style.content === 'none' || style.content === 'normal')) continue;
      const found = {};
      const read = { background: style.backgroundImage, filter: style.filter, backdrop: style.backdropFilter, blend: style.mixBlendMode, mask: style.maskImage || style.webkitMaskImage, clip: style.clipPath };
      for (const [property, value] of Object.entries(read)) if (value && !idle.has(value)) found[property] = short(value);
      if (!Object.keys(found).length) continue;
      const area = box(el);
      if (area.width < 2 || area.height < 2) continue;
      const opacity = style.opacity !== '1' ? { opacity: style.opacity } : {};
      layers.push({ layer: name(el) + (pseudo || ''), order, zIndex: style.zIndex, position: style.position, box: `${Math.round(area.width)}×${Math.round(area.height)} @ ${Math.round(area.left)},${Math.round(area.top + scrollY)}`, ...found, ...opacity, area: area.width * area.height });
    }
  });
  const effects = layers.sort((a, b) => b.area - a.area).slice(0, 16).sort((a, b) => a.order - b.order).map(({ area, ...layer }) => layer);

  const media = [...document.querySelectorAll('canvas, video, iframe')].map((el) => ({ kind: el.tagName.toLowerCase(), box: `${Math.round(box(el).width)}×${Math.round(box(el).height)}` })).slice(0, 8);

  // 表面：圆角和阴影各有几种，全站是不是一套。
  const radii = new Map();
  const shadows = new Map();
  const transitions = new Map();
  for (const el of elements) {
    const style = getComputedStyle(el);
    if (style.borderRadius !== '0px') tally(radii, style.borderRadius, { example: name(el) });
    const shadow = style.boxShadow.split(/,\s*(?![^(]*\))/).filter((layer) => layer !== 'none' && !/ 0px 0px 0px 0px/.test(layer)).join(', ');
    if (shadow) tally(shadows, short(shadow, 200), { example: name(el) });
    if (!/^0s(, 0s)*$/.test(style.transitionDuration)) tally(transitions, `${short(style.transitionProperty, 70)} ${style.transitionDuration.split(', ')[0]} ${style.transitionTimingFunction.split(/, (?=[a-z])/)[0]}`, { example: name(el) });
  }
  const running = document.getAnimations().slice(0, 12).map((animation) => {
    const timing = animation.effect?.getTiming?.() || {};
    const frames = animation.effect?.getKeyframes?.() || [];
    const moving = [...new Set(frames.flatMap((frame) => Object.keys(frame)))].filter((key) => !['offset', 'easing', 'composite', 'computedOffset'].includes(key));
    return { target: animation.effect?.target ? name(animation.effect.target) : '', name: animation.animationName || animation.transitionProperty || '脚本驱动', duration: timing.duration, delay: timing.delay, easing: frames[0]?.easing || timing.easing, properties: moving };
  });

  // 技术栈只是推断，每条都带上依据。没有命中时只能说没看出来。
  const resources = performance.getEntriesByType('resource').map((entry) => entry.name);
  const loaded = (pattern) => resources.some((url) => pattern.test(url));
  const has = (selector) => Boolean(document.querySelector(selector));
  const clues = [
    [loaded(/\/_next\/static/) || window.__NEXT_DATA__, 'Next.js', '/_next/static'],
    [loaded(/\/_nuxt\//) || window.__NUXT__, 'Nuxt', '/_nuxt/'],
    [has('astro-island, [data-astro-cid]'), 'Astro', 'astro-island'],
    [has('[class*="svelte-"]'), 'Svelte', 'svelte- 类名'],
    [has('[ng-version]'), 'Angular', 'ng-version'],
    [has('[data-v-app]') || window.__VUE__, 'Vue', 'data-v-app'],
    [root.getPropertyValue('--tw-ring-offset-width') !== '' || has('[class*="bg-gradient-to-"], [class*="bg-linear-to-"]'), 'Tailwind CSS', '--tw- 变量或工具类'],
    [has('[data-radix-popper-content-wrapper], [data-radix-scroll-area-viewport]'), 'Radix', 'data-radix-'],
    [has('[data-headlessui-state]'), 'Headless UI', 'data-headlessui-state'],
    [has('[class^="ant-"], [class*=" ant-"]'), 'Ant Design', 'ant- 类名'],
    [has('[class^="Mui"], [class*=" Mui"]'), 'MUI', 'Mui 类名'],
    [has('[data-slot]'), 'shadcn/ui 一类', 'data-slot'],
    [window.gsap, 'GSAP', 'window.gsap'],
    [loaded(/three(\.module)?(\.min)?\.js|ogl|pixi/i) || window.THREE, 'WebGL 库', '脚本文件名'],
  ].filter(([hit]) => hit).map(([, tool, evidence]) => `${tool}（依据：${evidence}）`);

  const result = {
    page: { path: location.pathname, title: document.title, viewport: `${innerWidth}x${innerHeight}`, colorScheme: root.colorScheme, themeClass: document.documentElement.className.slice(0, 80) },
    tokens: { total: tokens.size, generatedNames: generated.length || undefined, pointingToOtherTokens: [...tokens.values()].filter((declared) => declared.some((item) => item.includes('var('))).length, groups: tokenGroups },
    type: [...typeMap.values()].sort((a, b) => b.characters - a.characters).slice(0, 12),
    fonts: [...new Set([...document.fonts].filter((font) => font.status === 'loaded').map((font) => `${font.family.replace(/["']/g, '')} ${font.weight}`))].slice(0, 12),
    effects,
    media,
    surfaces: { radii: ranked(radii, 8), shadows: ranked(shadows, 6) },
    motion: { transitions: ranked(transitions, 8), running, keyframes: [...keyframes].slice(0, 20) },
    breakpoints: [...breakpoints],
    stackClues: clues,
    unreadableSheets,
  };
  return Object.fromEntries(Object.entries(result).filter(([, value]) => !(Array.isArray(value) && value.length === 0)));
}
