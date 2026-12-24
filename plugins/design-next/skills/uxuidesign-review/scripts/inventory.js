async function inventory(page) {
  // 列出页面上用户用得到的东西：标题、链接、按钮、字段、表头、详情项和测试标识，每行一项，按固定顺序排。
  // 改版之前和之后各跑一次，存成两个文件用 diff 比，少掉的行就是丢了的功能或信息。
  // 不改动页面。收在菜单和折叠面板里的也算在内；点开才生成的内容，先点开再跑。用法见 ../references/measuring.md 第 6 节。
  if (page && typeof page.evaluate === 'function') return page.evaluate(inventory);

  const elements = [];
  const collect = (root) => {
    for (const el of root.querySelectorAll('*')) {
      elements.push(el);
      if (el.shadowRoot) collect(el.shadowRoot);
    }
  };
  collect(document.body);

  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const byId = (el, attribute) => (el.getAttribute(attribute) || '').split(/\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)?.textContent || '').join(' ');
  const named = (el) => clean(el.getAttribute('aria-label') || byId(el, 'aria-labelledby') || [...(el.labels || [])].map((item) => item.textContent).join(' ')
    || (el.matches('input, select, textarea') ? el.placeholder || el.name || el.value : el.textContent) || el.title || el.querySelector('img[alt]')?.alt) || '（没有名称）';
  // 地址里的数字和长编号换成 *，同一种页面算一类。
  const address = (el) => {
    const url = new URL(el.href, location.href);
    const path = url.pathname.split('/').map((part) => (/^\d+$|^[0-9a-f-]{16,}$/i.test(part) || part.replace(/\D/g, '').length >= 4 ? '*' : part)).join('/');
    const keys = [...url.searchParams.keys()].sort().join('&');
    return `${url.origin === location.origin ? '' : url.origin}${path}${keys ? `?${keys}` : ''}${url.hash.length > 1 && !/\d{2,}/.test(url.hash) ? url.hash : ''}`;
  };

  const found = new Map();
  const add = (kind, name, detail = '') => {
    const key = `${kind}\t${detail}`;
    if (!found.has(key)) found.set(key, new Map());
    found.get(key).set(name, (found.get(key).get(name) || 0) + 1);
  };
  for (const el of elements) {
    if (/^H[1-6]$/.test(el.tagName)) add('标题', clean(el.textContent), `第 ${el.tagName[1]} 级`);
    else if (el.matches('a[href]')) add('链接', named(el), address(el));
    else if (el.matches('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea')) add('字段', named(el), [el.type, el.name && `name=${el.name}`].filter(Boolean).join(' '));
    else if (el.matches('button, summary, input[type="submit"], input[type="button"], [role="button"], [role="menuitem"], [role="tab"], [role="switch"]')) add('按钮', named(el));
    else if (el.matches('th, [role="columnheader"]')) add('表头', clean(el.textContent) || '（空）');
    else if (el.tagName === 'DT') add('详情项', clean(el.textContent));
    if (el.tagName === 'FORM') add('表单', named(el) === clean(el.textContent) ? '（没有名称）' : named(el), `${el.method} ${el.getAttribute('action') || ''}`.trim());
    for (const name of ['data-testid', 'data-test', 'data-cy', 'data-track', 'data-event']) if (el.hasAttribute(name)) add('标识', el.getAttribute(name).replace(/\d{2,}/g, '*'), name);
  }

  const lines = [];
  for (const [key, names] of found) {
    const [kind, detail] = key.split('\t');
    const tail = detail ? ` | ${detail}` : '';
    // 同一种页面的一批链接，例如列表里每一行，合成一行。
    if (kind === '链接' && names.size >= 5) lines.push(`${kind} | ${names.size} 个不同名称${tail}`);
    else for (const [name, count] of names) lines.push(`${kind} | ${name}${tail}${count > 1 ? ` | ×${count}` : ''}`);
  }
  return lines.sort((a, b) => a.localeCompare(b, 'zh')).join('\n');
}
