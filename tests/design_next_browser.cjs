// Run the shipped functions and documentation snippets in disposable Chromium contexts.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { runInThisContext } = require('node:vm');
const { chromium } = require('playwright-core');

const skills = join(__dirname, '../plugins/design-next/skills');
const read = file => readFileSync(file, 'utf8');
const load = file => runInThisContext('(' + read(file) + ')', { filename: file });
const measure = load(join(skills, 'uxuidesign-review/scripts/measure.js'));
const inventory = load(join(skills, 'uxuidesign-review/scripts/inventory.js'));
const origin = 'http://127.0.0.1:19165';
let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  });
});
after(async () => { await browser?.close(); });

async function fixture(t, name, html) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/' + name) {
      return route.fulfill({ contentType: 'text/html;charset=utf-8', body: html });
    }
    return route.abort();
  });
  return context.newPage();
}

function example(file, match) {
  const snippet = read(join(skills, file)).split('```js\n').map(block => block.split('\n```')[0])
    .find(block => block.includes(match));
  assert.ok(snippet, file + ' missing ' + match);
  return runInThisContext('(' + snippet + ')', { filename: file });
}

test('passive measurement, focus order, hidden fields and interrupted cleanup', async t => {
  const page = await fixture(t, 'empty', '');
  await load(join(__dirname, 'design_next_measure.js'))(page, measure);
});

test('hit targets: identical boxes can have a dead gap, a working label or a separate link', async t => {
  const page = await fixture(t, 'empty', '');
  await page.setContent(`<style>
    .row { display:flex; align-items:center; gap:16px; width:240px; height:48px }
    input { width:24px; height:24px; margin:0 }
    body { height:2000px }
    </style><textarea onblur="window.blurred=true">draft</textarea>
    <div class="row"><input id="a" type="checkbox"><label for="a">Alerts</label></div>
    <label class="row"><input id="b" type="checkbox"><span>Alerts</span><a href="#more">Help</a></label>`);
  const draft = page.locator('textarea');
  await draft.focus();
  const hitTargets = [
    { target: '#a', gapTo: 'label[for=a]' },
    { target: '#b', gapTo: 'label span', area: 'label.row' },
    { target: '#b', area: 'a' },
  ];
  const report = await measure(page, { hitTargets });
  assert.ok(report.hitTargets, 'missing point samples');
  const [first, second, link] = report.hitTargets;
  const status = (row, name) => row.points.find(p => p.name === name).status;
  assert.equal(status(first, 'gap'), 'other');
  assert.equal(status(first, 'label'), 'target');
  assert.equal(status(second, 'gap'), 'target');
  assert.equal(status(second, 'right'), 'target');
  assert.equal(status(link, 'center'), 'other');
  assert.deepEqual(await page.evaluate(measure, { hitTargets }), report);
  assert.deepEqual(await page.evaluate(() => [document.activeElement.tagName, !!window.blurred,
    window.scrollY, document.querySelectorAll(':checked').length]), ['TEXTAREA', false, 0, 0]);
});

test('hit targets: a native player and a linked image region own their clicks inside a label', async t => {
  const page = await fixture(t, 'empty', '');
  await page.setContent(`<!doctype html><style>
    label { display:flex; align-items:center; justify-content:center; position:relative; width:420px; height:80px }
    input { position:absolute; left:10px }
    </style><textarea>draft</textarea>
    <label for="sound"><input id="sound" type="checkbox" aria-label="Sound">
      <audio id="player" controls preload="none"></audio>
    </label>
    <label for="hints"><input id="hints" type="checkbox" aria-label="Hints">
      <img id="chart" width="240" height="48" usemap="#regions" alt="Chart"
        src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='48'/%3E">
      <map name="regions">
        <area id="guide" shape="rect" coords="0,0,179,48" href="#help" alt="Help">
        <area id="plain" shape="rect" coords="180,0,240,48" alt="">
      </map>
    </label>`);
  await page.locator('#chart').evaluate(img => img.decode());
  await page.locator('textarea').focus();
  await page.evaluate(() => {
    window.clicks = 0;
    document.addEventListener('click', () => window.clicks++, true);
  });
  const { hitTargets } = await measure(page, { hitTargets: [
    { target: '#sound', area: 'label[for=sound]' }, { target: '#player' },
    { target: '#hints', area: 'label[for=hints]' }, { target: '#hints', area: '#chart' },
  ] });
  assert.deepEqual(await page.evaluate(() => [document.activeElement.tagName, window.clicks,
    document.querySelectorAll(':checked').length, location.hash]), ['TEXTAREA', 0, 0, '']);
  const centers = hitTargets.map(row => row.points.find(p => p.name === 'center'));
  const plain = hitTargets[3].points.find(p => p.name === 'right');
  for (const { x, y } of [centers[0], centers[2]]) await page.mouse.click(x, y);
  assert.equal(await page.locator(':checked').count(), 0);
  assert.equal(await page.evaluate(() => location.hash), '#help');
  await page.mouse.click(plain.x, plain.y);
  assert.equal(await page.isChecked('#hints'), true);
  assert.deepEqual([...centers, plain].map(p => [p.status, p.hit]), [
    ['other', 'audio#player'], ['target', 'audio#player'],
    ['other', 'area#guide'], ['other', 'area#guide'], ['target', 'label'],
  ]);
});

test('hit targets: expanded icons, clipping, neighbors and unavailable evidence', async t => {
  const page = await fixture(t, 'empty', '');
  await page.setContent(`<style>
    body { margin:40px }
    button { display:block; position:relative; padding:0; border:0; width:20px; height:20px }
    button::after { content:""; position:absolute; inset:-12px }
    section { margin-bottom:40px; width:20px }
    </style>
    <section><button id="full"><span>+</span></button></section>
    <section style="overflow:hidden"><button id="clip"></button></section>
    <section style="display:flex;width:100px;gap:12px"><button id="back"></button><button id="next"></button></section>
    <button style="position:absolute;top:1500px" id="off"></button><button hidden style="display:none"></button>`);
  const hitTargets = ['#full', '#clip', '#back', '#off', 'button', '#missing', '[', '[hidden]']
    .map(target => ({ target, size: 44 }));
  const { hitTargets: rows } = await measure(page, { hitTargets });
  assert.ok(rows, 'missing point samples');
  const [full, clip, back, off] = rows;
  assert.equal(full.points.length, 5);
  assert.ok(full.points.every(p => p.status === 'target'));
  assert.equal(clip.points.filter(p => p.status === 'other').length, 4);
  const overlap = back.points.find(p => p.name === 'right');
  assert.equal(overlap.status, 'other');
  assert.match(overlap.hit, /#next/);
  assert.ok(off.points.every(p => p.status === 'outside'));
  for (const unavailable of rows.slice(4)) assert.ok(unavailable.reason && !unavailable.points);
  assert.equal(await page.evaluate(() => scrollY), 0);
  await assert.rejects(measure(page, { hitTargets, interactive: true }), /interactive/);
});

test('compound units report the actual wrap once per short text block', async t => {
  const page = await fixture(t, 'empty', '');
  await page.setViewportSize({ width: 390, height: 800 });
  // Let the local font determine the width of each unbreakable part.
  await page.setContent(`<!doctype html><html lang="zh-CN"><style>
    p { margin: 0; font: 20px/1.5 sans-serif; width: min-content }
    span, .kept { white-space: nowrap }
    .amount, .decimal, .simple { text-align: right }
    .wide { width: 10em }
    .digits { word-break: break-all }
  </style>
  <p class="amount"><span>99万</span>元</p>
  <p class="unit">99<span>万元</span></p>
  <p class="decimal"><span>3.2亿</span>元</p>
  <p class="simple">5台</p>
  <p class="scale">99万</p>
  <p class="multiple">99万元和5台</p>
  <p class="kept">99万元</p><p class="wide">99万元</p>
  <p class="manual">99万<br>元</p><p class="digits">12345</p>
  <p class="long">${'普通正文'.repeat(11)}99万元</p></html>`);
  const { splitUnits } = (await measure(page)).readability;
  assert.deepEqual(splitUnits.items.map(item => [item.example.split(' ')[0], item.split]), [
    ['p.amount', '99万 / 元'], ['p.unit', '99 / 万元'], ['p.decimal', '3.2亿 / 元'],
    ['p.simple', '5 / 台'], ['p.scale', '99 / 万'], ['p.multiple', '99 / 万元'],
  ]);
  assert.equal(splitUnits.total, 6);
  assert.deepEqual((await page.evaluate(measure, { breaksOnly: true })).splitUnits, splitUnits);
});

const measuring = 'uxuidesign-review/references/measuring.md';

test('control lab: compare actual gap clicks, validation on blur and both cancellation outcomes', async t => {
  const page = await fixture(t, 'lab', read(join(skills, 'uxuidesign-review/assets/control-lab.html')));
  await page.goto(origin + '/lab');
  const probe = example(measuring, 'hitTargets:');
  await page.evaluate(() => {
    window.submits = [];
    document.addEventListener('submit', e => window.submits.push(e.target.querySelector('input').id));
  });
  for (const width of [1024, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.getByRole('button', { name: '重新体验' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const { hitTargets } = await probe(page, measure);
    assert.equal(hitTargets.length, 2);
    for (const row of hitTargets) {
      const gap = row.points.find(point => point.name === 'gap');
      assert.equal(gap.status, row.target === '#whole' ? 'target' : 'other');
      await page.mouse.click(gap.x, gap.y);
      const box = page.locator(row.target);
      assert.equal(await box.isChecked(), row.target === '#whole');
      await box.press('Space');
      assert.equal(await box.isChecked(), row.target !== '#whole');
    }
    for (const id of ['jump', 'steady']) {
      const field = page.locator('#' + id);
      const form = page.locator('form').filter({ has: field });
      const submit = form.getByRole('button');
      const feedback = form.locator('output');
      await form.scrollIntoViewIfNeeded();
      await field.click();
      const before = await submit.boundingBox();
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
      await page.mouse.down();
      const shift = (await submit.boundingBox()).y - before.y;
      await page.mouse.up();
      assert.equal(await field.getAttribute('aria-invalid'), 'true');
      const error = form.locator('.error');
      assert.ok(await error.isVisible());
      if (width === 320) {
        assert.ok(await error.evaluate(el => el.offsetHeight > 2 * parseFloat(getComputedStyle(el).lineHeight)),
          'the narrow case should exercise a multiline error');
      }
      if (id === 'jump') assert.ok(shift > before.height / 2);
      else assert.equal(shift, 0);
      assert.match(await feedback.innerText(), id === 'jump' ? /提交 0 次/ : /提交 1 次/);
      await field.fill('A-02');
      assert.equal(await field.getAttribute('aria-invalid'), null);
      assert.ok(!await error.isVisible());
      await field.press('Enter');
      assert.match(await feedback.innerText(), /格式正确/);
    }
    assert.deepEqual(await page.evaluate(() => window.submits.splice(0)), ['jump', 'steady', 'steady']);
    for (const panel of await page.locator('#wording .sample').all()) {
      await panel.getByRole('button').first().click();
      assert.match(await panel.locator('output').innerText(), /保留/);
      await panel.getByRole('button', { name: '取消预约' }).click();
      assert.match(await panel.locator('output').innerText(), /已取消/);
    }
    await page.getByRole('button', { name: '重新体验' }).click();
    assert.equal(await page.locator(':checked, [aria-invalid=true]').count(), 0);
    assert.equal(await page.locator('#steady').inputValue(), 'A2');
    assert.equal(await page.getByText('已预约 A-02').count(), 2);
  }
});

test('the gallery opens the bundled examples and their sections offline', async t => {
  const page = await fixture(t, 'index.html', read(join(skills, '../index.html')));
  await page.goto(origin + '/index.html');
  await page.setViewportSize({ width: 320, height: 700 });
  await page.locator('summary').click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  const links = await page.locator('main a').evaluateAll(nodes => nodes.map(node => node.href));
  assert.ok(links.some(href => href.includes('control-lab.html#validation')));
  for (const href of links) {
    const url = new URL(href);
    assert.equal(url.origin, origin);
    assert.match(url.pathname, /^\/skills\/uxuidesign-[\w-]+\/assets\/[\w-]+\.html$/);
    const html = read(join(skills, '..', url.pathname));
    if (url.hash) {
      assert.ok(await page.evaluate(([html, id]) =>
        !!new DOMParser().parseFromString(html, 'text/html').getElementById(id), [html, url.hash.slice(1)]), href);
    }
  }
});

for (const interruption of ['bars', 'sheet']) {
  test('glance screenshot restores styles and closes its page on failure at ' + interruption, async t => {
    const run = example(measuring, 'glance.png');
    const page = await fixture(t, 'probe', '<style>p { color: navy }</style><p>原文</p><input value="草稿">');
    await page.goto(origin + '/probe');
    const context = page.context();
    const original = await page.content();
    const screenshot = page.screenshot.bind(page);
    let shots = 0;
    page.screenshot = async options => {
      if (++shots === 2) {
        assert.equal(await page.locator('p').evaluate(p => getComputedStyle(p).color), 'rgba(0, 0, 0, 0)');
        if (interruption === 'bars') throw Error('bars');
      }
      return screenshot(options);
    };
    const newPage = context.newPage.bind(context);
    context.newPage = async () => {
      const sheet = await newPage();
      sheet.screenshot = async () => { throw Error('sheet'); };
      return sheet;
    };
    await assert.rejects(run(page), { message: interruption });
    assert.equal(await page.content(), original);
    assert.equal(context.pages().length, 1);
  });
}

for (const interrupt of [false, true]) {
  test('marked screenshot preserves pre-existing marks, interrupted=' + interrupt, async t => {
    const run = example(measuring, 'review-marks.png');
    const page = await fixture(t, 'probe', '<div class="review-mark">原有标记</div><table><tr><td><input value="草稿"></td></tr></table>');
    await page.goto(origin + '/probe');
    const original = await page.content();
    const screenshot = page.screenshot.bind(page);
    page.screenshot = async ({ path, ...options }) => {
      assert.equal(await page.locator('.review-mark').count(), 2);
      if (interrupt) throw Error('interrupted');
      return screenshot(options);
    };
    if (interrupt) await assert.rejects(run(page), /interrupted/);
    else await run(page);
    assert.equal(await page.content(), original);
  });
}

for (const initial of ['denied', '{', '{}', '[null]']) {
  test('failed initial list read preserves storage and retries the read: ' + initial, async t => {
    const page = await fixture(t, 'list-page.html', read(join(skills, 'uxuidesign-build/assets/list-page.html')));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(value => {
      const storage = window.sessionStorage;
      storage.setItem('rows', value);
      window.denied = value === 'denied';
      Object.defineProperty(window, 'sessionStorage', { get() {
        if (window.denied) throw new DOMException('denied', 'SecurityError');
        return storage;
      } });
    }, initial);
    await page.goto(origin + '/list-page.html');
    assert.deepEqual(errors, []);
    const retry = page.getByRole('button', { name: '重试' });
    await retry.click();
    assert.equal(await retry.isVisible(), true);
    assert.equal(await page.locator('#todo').textContent(), '');
    assert.equal(await page.locator('[data-id]').count(), 0);
    const previous = await page.evaluate(() => {
      window.denied = false;
      const old = sessionStorage.getItem('rows');
      const row = { id: 7, machine: '旧记录', shop: '', problem: '', level: '一般', at: 1, owner: '' };
      sessionStorage.setItem('rows', JSON.stringify([row]));
      return old;
    });
    assert.equal(previous, initial);
    await retry.click();
    assert.equal(await page.locator('#todo').textContent(), '1');
    assert.equal(await page.locator('[data-id]').getAttribute('data-id'), '7');
    assert.deepEqual(errors, []);
  });
}

async function listPage(t) {
  const page = await fixture(t, 'list-page.html', read(join(skills, 'uxuidesign-build/assets/list-page.html')));
  await page.goto(origin + '/list-page.html');
  return page;
}

async function assign(page, id, note) {
  await page.click('[data-id="' + id + '"]');
  await page.selectOption('#who', { label: '李伟' });
  await page.fill('#note', note);
  await page.click('#ok');
  await page.locator('#dialog').waitFor({ state: 'hidden' });
}

const assignedIds = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('rows'))
  .filter(row => row.id <= 1046 && row.owner).map(row => row.id));

const updateRecord = (page, id, fields, snapshot) => page.evaluate(([id, fields, snapshot]) => {
  const records = JSON.parse(snapshot || sessionStorage.getItem('rows'));
  Object.assign(records.find(row => row.id === id), fields);
  sessionStorage.setItem('rows', JSON.stringify(records));
}, [id, fields, snapshot]);

const storedRows = page => page.evaluate(() => sessionStorage.getItem('rows'));
const duplicateId = (page, index) => page.evaluate(index => {
  const records = JSON.parse(sessionStorage.getItem('rows')) ?? sample();
  // Leave the original last so a Map lookup alone would see an unchanged target.
  const conflict = { ...records[index + 1], id: records[index].id };
  const raw = JSON.stringify([conflict, ...records], null, 2);
  sessionStorage.setItem('rows', raw);
  return raw;
}, index);

test('duplicate IDs block the initial read and retry without replacing storage', async t => {
  const page = await listPage(t);
  assert.equal(await storedRows(page), null);
  const raw = await duplicateId(page, 0);
  await page.reload();
  assert.equal(await page.locator('[data-id]').count(), 0);
  assert.match(await page.innerText('#list'), /编号重复/);
  const retry = page.getByRole('button', { name: '重试' });
  await retry.click();
  assert.ok(await storedRows(page) === raw, 'retry changed storage');
  assert.equal(await page.locator('#todo').textContent(), '');
  await page.evaluate(() => sessionStorage.setItem('rows', '[]'));
  await retry.click();
  assert.match(await page.innerText('#list'), /都派完了/);
  assert.equal(await storedRows(page), '[]');
});

test('duplicate IDs outside a pending batch block the entire save and preserve the draft', async t => {
  const page = await listPage(t);
  await page.check('input[value="1000"]');
  await page.check('input[value="1008"]');
  await page.click('#assign');
  await page.selectOption('#who', { label: '张敏' });
  await page.fill('#note', '保留草稿');
  const raw = await duplicateId(page, 50);
  await page.click('#ok');
  await page.locator('#ok:not([aria-disabled])').waitFor({ state: 'attached' });
  assert.ok(await storedRows(page) === raw, 'save changed storage');
  assert.equal(await page.locator('#toast').isVisible(), false);
  assert.match(await page.innerText('#failed'), /编号重复/);
  assert.equal(await page.inputValue('#note'), '保留草稿');
  assert.equal(await page.inputValue('#who'), '张敏');
});

test('duplicate IDs introduced before undo leave both records and the retry action intact', async t => {
  const page = await listPage(t);
  await assign(page, 1000, '已核对');
  const saved = await storedRows(page);
  assert.equal(JSON.parse(saved).length, 59);
  const raw = await duplicateId(page, 0);
  await page.click('#toast button');
  assert.ok(await storedRows(page) === raw, 'undo changed storage');
  assert.match(await page.innerText('#toast'), /编号重复/);
  await page.evaluate(value => sessionStorage.setItem('rows', value), saved);
  await page.click('#toast button');
  assert.deepEqual(await assignedIds(page), []);
});

test('the only undo action stays available while another tab saves and undoes', async t => {
  const first = await fixture(t, 'list-page.html', read(join(skills, 'uxuidesign-build/assets/list-page.html')));
  await first.clock.install();
  const second = await first.context().newPage();
  await Promise.all([first, second].map(page => page.goto(origin + '/list-page.html')));
  await first.setViewportSize({ width: 320, height: 700 });
  await first.bringToFront();
  await assign(first, 1000, '甲页');
  await second.bringToFront();
  await assign(second, 1000, '乙页');
  await second.click('#toast button');
  await second.clock.fastForward(9000);
  await first.bringToFront();
  assert.deepEqual(await assignedIds(first), [1000]);
  assert.equal(await first.evaluate(() => JSON.parse(sessionStorage.getItem('rows'))[0].note), '甲页');
  assert.deepEqual(await assignedIds(second), []);
  assert.equal(await first.locator('#toast button').isVisible(), true);
  // The persistent undo bar must leave the pagination controls reachable.
  const next = first.locator('[data-step="1"]');
  assert.ok(await next.evaluate(button => {
    scrollTo(0, document.scrollingElement.scrollHeight);
    const { x, y, width, height } = button.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === button;
  }), 'undo bar covers the next page button');
  await next.click();
  assert.match(await first.locator('.foot').innerText(), /^第 21 到 40 条/);
  await first.click('#toast button');
  assert.deepEqual(await assignedIds(first), []);
});

for (const width of [320, 390]) {
  test('Tab reaches unobscured pagination with undo visible at ' + width + 'px', async t => {
    const page = await fixture(t, 'list-page.html', read(join(skills, 'uxuidesign-build/assets/list-page.html')));
    await page.setViewportSize({ width, height: 700 });
    await page.goto(origin + '/list-page.html?page=2');
    await assign(page, 1001, '键盘操作');

    // Let Tab do the scrolling. Scrolling to the end first hides the overlap.
    const next = page.locator('[data-step="1"]:focus-visible');
    for (let i = 0; i < 50; i++) {
      await page.keyboard.press('Tab');
      if (await next.count()) break;
    }
    assert.equal(await next.count(), 1);
    assert.ok(await next.evaluate(button => {
      const box = button.getBoundingClientRect();
      const bar = document.querySelector('#toast').getBoundingClientRect();
      return box.top >= 0 && box.bottom <= bar.top && bar.bottom <= innerHeight;
    }), 'undo bar obscures keyboard focus');

    await page.keyboard.press('Enter');
    assert.match(await page.locator('.foot').innerText(), /^第 41 到 46 条/);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#toast button:focus').count(), 1);
    await page.keyboard.press('Enter');
    assert.deepEqual(await assignedIds(page), []);
  });
}

test('two history traversals keep both assignments and undo only the second', async t => {
  const page = await listPage(t);
  await page.click('a[href="?tab=doing"]');
  await page.click('a[href="?tab=todo"]');
  await assign(page, 1000, '第一次');
  await page.goBack({ waitUntil: 'commit' });
  await page.locator('a[aria-current][href="?tab=doing"]').waitFor();
  const inProgress = await page.locator('[data-details="1000"]').count();
  await page.goBack({ waitUntil: 'commit' });
  await page.locator('a[aria-current][href="?tab=todo"]').waitFor();
  const pending = await page.locator('[data-id="1000"]').count();
  await assign(page, 1008, '第二次');
  assert.deepEqual(await assignedIds(page), [1000, 1008]);
  assert.deepEqual([inProgress, pending], [1, 0]);
  await page.click('#toast button');
  assert.deepEqual(await assignedIds(page), [1000]);
});

test('restored list drops stale selections and allows retry after a failed read', async t => {
  const page = await listPage(t);
  await assign(page, 1000, '已经指派');
  await page.check('input[value="1008"]');
  // A headless shell can evict history entries. Exercise the persisted event directly too.
  const saved = await page.evaluate(() => {
    const previous = sessionStorage.getItem('rows');
    sessionStorage.setItem('rows', '{');
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    return previous;
  });
  assert.equal(await page.locator('#todo').textContent(), '');
  assert.equal(await page.locator('#bulk').isVisible(), false);
  assert.equal(await page.locator('#toast').isVisible(), false);
  assert.equal(await page.locator('[data-id]').count(), 0);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('rows')), '{');
  await page.evaluate(value => sessionStorage.setItem('rows', value), saved);
  await page.getByRole('button', { name: '重试' }).click();
  assert.equal(await page.locator('#todo').textContent(), '46');
  assert.deepEqual(await assignedIds(page), [1000]);
  await page.check('input[value="1008"]');
  await page.check('input[value="1016"]');
  await updateRecord(page, 1008, { owner: '张敏' });
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  assert.equal(await page.locator('[data-id="1008"]').count(), 0);
  assert.equal(await page.locator('input[value="1016"]').isChecked(), true);
  assert.equal(await page.locator('#picked').textContent(), '已选 1 条');
});

test('save and undo preserve newer records and never replace unreadable storage', async t => {
  const page = await listPage(t);
  await assign(page, 1000, '第一条');
  await page.reload();
  await page.click('[data-id="1008"]');
  await page.selectOption('#who', { label: '张敏' });
  const saved = await page.evaluate(() => {
    const previous = sessionStorage.getItem('rows');
    document.querySelector('#form').requestSubmit();
    sessionStorage.setItem('rows', '{');
    return previous;
  });
  await page.locator('#ok:not([aria-disabled])').waitFor({ state: 'attached' });
  assert.ok(await page.evaluate(() => sessionStorage.getItem('rows') === '{'));
  assert.equal(await page.locator('#failed').isVisible(), true);
  assert.equal(await page.inputValue('#who'), '张敏');
  await updateRecord(page, 1016, { owner: '李伟' }, saved);
  await page.click('#ok');
  await page.locator('#toast').waitFor();
  assert.deepEqual(await assignedIds(page), [1000, 1008, 1016]);
  await updateRecord(page, 1024, { owner: '李伟' });
  await page.click('#toast button');
  assert.deepEqual(await assignedIds(page), [1000, 1016, 1024]);
});

test('stale assignment and undo cannot replace a newer edit to a target row', async t => {
  const page = await listPage(t);
  await assign(page, 1000, '第一次');
  await updateRecord(page, 1000, { note: '后来补充' });
  await page.click('#toast button');
  assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('rows'))[0].note), '后来补充');
  await page.check('input[value="1008"]');
  await page.check('input[value="1016"]');
  await page.click('#assign');
  await page.selectOption('#who', { label: '张敏' });
  await updateRecord(page, 1016, { owner: '李伟' });
  await page.click('#ok');
  await page.locator('#ok:not([aria-disabled])').waitFor({ state: 'attached' });
  assert.equal(await page.locator('#failed').isVisible(), true);
  assert.deepEqual(await assignedIds(page), [1000, 1016]);
  assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('rows')).find(r => r.id === 1016).owner), '李伟');
});

test('details distinguish a legacy missing note from a saved empty note', async t => {
  const page = await listPage(t);
  await assign(page, 1000, '');
  await page.click('a[href="?tab=doing"]');
  for (const [id, note] of [[1000, '未填写'], [1047, '未记录']]) {
    await page.click('[data-details="' + id + '"]');
    assert.equal(await page.locator('#saved-note').textContent(), note);
    await page.click('#details button');
  }
});

test('inventory: a fresh review catches lost recovery instructions despite identical controls', async t => {
  const openFailure = async () => {
    const page = await fixture(t, 'list-page.html', read(join(skills, 'uxuidesign-build/assets/list-page.html')));
    await page.goto(origin + '/list-page.html?state=savefail');
    await page.click('[data-id="1000"]');
    await page.selectOption('#who', { index: 1 });
    await page.fill('#note', '回读输入');
    await page.click('#ok');
    await page.locator('#failed').waitFor();
    return page;
  };
  const before = await openFailure();
  const controls = await inventory(before);
  const record = read(join(skills, measuring)).split('```json\n').slice(1)
    .map(block => block.split('\n```')[0]).find(block => block.includes('"retry"'));
  assert.ok(record, 'missing savefail inventory example');
  const baseline = await inventory(before, JSON.parse(record));
  await before.context().close();

  const after = await openFailure();
  await after.locator('#failed').evaluate(el => { el.textContent = '没有指派成功。'; });
  assert.equal(await inventory(after), controls);
  const review = await inventory(after, JSON.parse(record));
  assert.match(review, /核对 \| retry \| 文字有变/);
  assert.match(baseline, /核对 \| retry \| 文字相符/);
  assert.equal(await after.inputValue('#note'), '回读输入');
  await after.click('#ok');
  await after.locator('#toast').waitFor();
  assert.deepEqual(await assignedIds(after), [1000]);
});

test('inventory: confirmed copy survives reflow, but hidden or ambiguous targets need review', async t => {
  const page = await listPage(t);
  const text = '按原计划复查。'.repeat(12) + '仅限本班。';
  await assign(page, 1000, text);
  await page.click('a[href="?tab=doing"]');
  await page.click('[data-details="1000"]');
  const checks = [{ id: 'note', selector: '#saved-note', text }];
  const result = async () => (await inventory(page, checks)).split('\n').filter(line => line.startsWith('核对 | '));
  await page.setViewportSize({ width: 390, height: 820 });
  await page.locator('#saved-note').evaluate(el => {
    el.style.lineHeight = '1.8';
    el.replaceChildren(Object.assign(document.createElement('span'), { textContent: el.textContent }));
  });
  assert.deepEqual(await result(), ['核对 | note | 文字相符']);
  const approved = text.replace('仅限本班', '限本班');
  await page.locator('#saved-note span').evaluate((el, copy) => { el.textContent = copy; }, approved);
  assert.deepEqual(await result(), ['核对 | note | 文字有变']);
  checks[0].text = approved;
  assert.deepEqual(await result(), ['核对 | note | 文字相符']);
  await page.click('#details button');
  assert.deepEqual(await result(), ['核对 | note | 不可见']);
  checks[0].selector = '#details dd';
  assert.deepEqual(await result(), ['核对 | note | 匹配多处']);
  checks[0].selector = '#details .removed';
  assert.deepEqual(await result(), ['核对 | note | 未找到']);
  await assert.rejects(inventory(page, [...checks, ...checks]), /唯一/);
});

test('inventory: display:contents checks rendered child and direct text without a wrapper box', async t => {
  const page = await fixture(t, 'empty', '');
  await page.setContent(`<!doctype html><style>.flat { display: contents }</style>
    <div id="msg" class="flat"><b>请重新提交</b></div>
    <div id="direct" class="flat">请重新提交</div>
    <div id="nested" class="flat"><span class="flat">请重新</span><i hidden>旧提示</i>提交</div>
    <div style="visibility:hidden"><span id="shown" class="flat" style="visibility:visible">请重新提交</span></div>
    <div id="normal">请重新提交</div>`);
  const checks = ['msg', 'direct', 'nested', 'shown', 'normal']
    .map(id => ({ id, selector: '#' + id, text: '请重新提交' }));
  assert.equal(await page.locator('#msg').evaluate(el => el.getClientRects().length), 0);
  assert.ok(await page.locator('#msg b').isVisible());
  const controls = await inventory(page);
  const lines = (await inventory(page, checks)).split('\n');
  for (const { id } of checks) assert.ok(lines.includes('核对 | ' + id + ' | 文字相符'), id);
  await page.locator('#msg b').evaluate(el => { el.textContent = '请检查提交结果'; });
  assert.match(await page.evaluate(inventory, checks), /核对 \| msg \| 文字有变/);
  assert.equal(await inventory(page), controls);
});

test('inventory: display:contents distinguishes hidden text from inconclusive evidence', async t => {
  const page = await fixture(t, 'empty', '');
  await page.setContent(`<!doctype html><style>.flat { display: contents }</style>
    <div id="none" hidden>重试</div>
    <div hidden><span id="parent" class="flat">重试</span></div>
    <div id="child" class="flat"><b hidden>重试</b></div>
    <div id="invisible" class="flat"><b style="visibility:hidden">重试</b></div>
    <div style="opacity:0"><span id="transparent" class="flat">重试</span></div>
    <div id="mixed" class="flat">重<b style="opacity:0">试</b></div>
    <div id="empty" class="flat"></div>
    <div id="tiny" class="flat"><b style="font-size:0">重试</b></div>`);
  const hidden = ['none', 'parent', 'child', 'invisible', 'transparent'];
  const uncertain = ['mixed', 'empty', 'tiny'];
  const checks = [...hidden, ...uncertain].map(id => ({ id, selector: '#' + id, text: '重试' }));
  const lines = (await inventory(page, checks)).split('\n');
  for (const id of hidden) assert.ok(lines.includes('核对 | ' + id + ' | 不可见'), id);
  for (const id of uncertain) assert.ok(lines.includes('核对 | ' + id + ' | 需人工核对'), id);
});

test('inventory: the phone sort menu replaces the desktop heading only at narrow widths', async t => {
  const page = await listPage(t);
  const header = [{ id: 'sort', selector: 'th [data-sort=at]', text: '发现时间' }];
  assert.match(await inventory(page, header), /核对 \| sort \| 文字相符/);
  await page.setViewportSize({ width: 390, height: 820 });
  assert.match(await inventory(page, header), /核对 \| sort \| 不可见/);
  await page.getByRole('combobox', { name: '排序' }).selectOption('at');
  await page.reload();
  assert.equal(await page.getByRole('combobox', { name: '排序' }).inputValue(), 'at');
  const times = await page.locator('tbody time').evaluateAll(nodes => nodes.map(el => el.dateTime));
  assert.ok(times.length > 1);
  assert.deepEqual(times, [...times].sort().reverse());
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.match(await inventory(page, header), /核对 \| sort \| 文字相符/);
  assert.equal(await page.locator('th[aria-sort] button').getAttribute('data-sort'), 'at');
});

test('inventory: changes to the comparison period and unit survive a control-only diff', async t => {
  const page = await fixture(t, 'examples.html', read(join(skills, 'uxuidesign-review/assets/examples.html')));
  await page.goto(origin + '/examples.html?side=good');
  const checks = [{ id: 'rate', selector: '.g-facts dd:nth-of-type(3)', text: '6.2%，比上月高 1.2 个百分点' }];
  const controls = await inventory(page);
  assert.match(await page.evaluate(inventory, checks), /核对 \| rate \| 文字相符/);
  await page.locator(checks[0].selector).evaluate(el => { el.textContent = '6.2%，上升1.2%'; });
  assert.equal(await inventory(page), controls);
  assert.match(await page.evaluate(inventory, checks), /核对 \| rate \| 文字有变/);
});

async function printDesk(t) {
  const page = await fixture(t, 'print', read(join(skills, 'uxuidesign-build/assets/print-desk.html')));
  await page.goto(origin + '/print');
  return page;
}

test('print desk keeps the same jobs, daily scope and detail links across layouts', async t => {
  const page = await printDesk(t);
  const ids = () => page.locator('.job small').allInnerTexts();
  const all = ['P-6102', 'P-6105', 'P-6107', 'P-6108', 'P-6110', 'P-6113'];
  const button = name => page.getByRole('button', { name, exact: true });
  const checkDetail = async (trigger, expected) => {
    await trigger.focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.getByRole('dialog').isVisible());
    assert.deepEqual(await page.locator('#detail dd').allInnerTexts(), expected);
    await page.keyboard.press('Escape');
    assert.ok(await trigger.evaluate(node => node === document.activeElement));
  };
  const tide = ['P-6108', '待确认', '陈禾', '15:30', '未交付', '¥3,680', '等客户确认封面专色'];
  assert.equal(await button('定稿').getAttribute('aria-pressed'), 'true');
  for (const width of [1218, 320]) {
    await page.setViewportSize({ width, height: 780 });
    assert.deepEqual(await ids(), all);
    await checkDetail(button('查看工单'), tide);
    await button('待确认').click();
    for (const label of ['原稿', '定稿']) {
      await button(label).click();
      assert.equal(await button('待确认').getAttribute('aria-pressed'), 'true');
      assert.deepEqual(await ids(), ['P-6108', 'P-6113']);
      assert.deepEqual(await page.locator('.money bdi').allInnerTexts(), ['3,680', '940']);
      assert.deepEqual(await page.locator('.metric strong, .metric dd span').allInnerTexts(), ['2', '/ 6 单', '¥8,720', '4 单']);
      await checkDetail(page.locator('.job').first(), tide);
      await checkDetail(page.locator('.job').last(), ['P-6113', '待确认', '方圆', '17:30', '未交付', '¥940', '等客户确认折页方向']);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await button('全部').click();
    assert.deepEqual(await ids(), all);
    await button('设计拆解').click();
    const size = width === 320 ? '26px' : '32px';
    assert.ok((await page.locator('#tokens').innerText()).includes(size));
    assert.equal(await page.locator('#subject').evaluate(el => getComputedStyle(el).fontSize), size);
    await button('关闭').click();
  }
});

test('print desk prioritizes the earliest pending approval even if a later row is cheaper', async t => {
  const html = read(join(skills, 'uxuidesign-build/assets/print-desk.html'));
  const page = await fixture(t, 'shift', html.replace("due: '17:30'", "due: '15:00'"));
  await page.goto(origin + '/shift');
  assert.equal(await page.locator('#subject').innerText(), '城市漫游地图');
  assert.equal(await page.locator('#deadline').innerText(), '15:00 前交付');
  assert.equal(await page.locator('#cover').getAttribute('href'), '#city');
  await page.locator('#open').click();
  assert.deepEqual(await page.locator('#detail dd').allInnerTexts(),
    ['P-6113', '待确认', '方圆', '15:00', '未交付', '¥940', '等客户确认折页方向']);
});

test('print desk: the absence of pending approvals leaves other jobs and prior days available', async t => {
  const html = read(join(skills, 'uxuidesign-build/assets/print-desk.html'));
  for (const [count, input] of [
    [6, html.replaceAll("status: '待确认'", "status: '生产中'")],
    [0, html.replace(/const orders = \[[\s\S]*?\n  \];/, 'const orders = [];')],
  ]) {
    const page = await fixture(t, 'desk', input);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/desk');
    assert.deepEqual(errors, []);
    for (const version of ['before', 'after']) {
      await page.locator('#' + version).click();
      assert.equal(await page.locator('#subject').innerText(), count ? '没有待确认工单' : '今日暂无工单');
      assert.equal(await page.locator('#open, .proof').filter({ visible: true }).count(), 0);
      assert.equal(await page.locator('#amount').innerText(), count ? '¥8,720' : '¥0');
      assert.equal(await page.locator('.days li').count(), 7);
      assert.equal(await page.locator('.job').count(), count);
      await page.getByRole('button', { name: '待确认' }).click();
      assert.ok(await page.locator('#empty').isVisible());
      assert.equal(await page.locator('#empty').innerText(), count ? '没有符合当前筛选条件的工单。' : '今日暂无工单。');
      await page.getByRole('button', { name: '全部' }).click();
      assert.equal(await page.locator('.job').count(), count);
    }
  }
});

test('print desk retains daily readings, a true zero and a gap, and removes unavailable history', async t => {
  const page = await printDesk(t);
  const history = page.getByRole('checkbox', { name: '提供日报' });
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 780 });
    for (const version of ['before', 'after']) {
      await page.locator('#' + version).click();
      assert.equal(await page.locator('.series dt span').innerText(), '6 月 11 日至 17 日');
      assert.deepEqual(await page.locator('.days time').allInnerTexts(), ['11 日', '12 日', '13 日', '14 日', '15 日', '16 日', '17 日']);
      assert.deepEqual(await page.locator('.days span').allInnerTexts(), ['6', '9', '0', '7', '缺报', '11', '8']);
      const heights = await page.locator('.days li').evaluateAll(days =>
        days.map(day => day.querySelector('i')?.getBoundingClientRect().height ?? null));
      if (version === 'after') {
        assert.equal(heights[2], 0);
        assert.equal(heights[4], null);
        assert.ok(heights[5] > 0);
        for (const [i, n] of [6, 9, 0, 7, null, 11, 8].entries()) {
          if (n !== null) assert.ok(Math.abs(heights[i] - n / 11 * heights[5]) < 0.1);
        }
      }
      await history.uncheck();
      assert.equal(await page.locator('.days li').count(), 0);
      assert.ok(await page.locator('#absent').isVisible());
      assert.equal(await page.locator('#amount').innerText(), '¥8,720');
      await history.check();
      assert.equal(await page.locator('#absent').isVisible(), false);
      assert.equal(await page.locator('.days li').count(), 7);
    }
  }
});

test('record checks ignore row order but catch swapped amounts, statuses and time roles', async t => {
  const page = await printDesk(t);
  const check = example(measuring, 'P-6107');
  const baseline = await check(page, inventory);
  assert.equal(baseline.length, 6);
  for (const line of baseline) assert.match(line, /文字相符$/);
  await page.locator('#before').click();
  await page.locator('#jobs').evaluate(list => list.prepend(list.lastElementChild));
  assert.deepEqual(await check(page, inventory), baseline);
  await page.locator('#after').click();
  const controls = await inventory(page);
  for (const pair of [
    ['P-6107 .money bdi', 'P-6108 .money bdi'],
    ['P-6107 .tag', 'P-6108 .tag'],
    ['P-6105 .due', 'P-6105 .actual'],
  ]) {
    const swap = () => page.evaluate(keys => {
      const [a, b] = keys.map(key => document.querySelector(key.replace(/^(\S+)/, '[data-order="$1"]')));
      [a.textContent, b.textContent] = [b.textContent, a.textContent];
    }, pair);
    await swap();
    assert.equal(await inventory(page), controls);
    const expected = baseline.map(line => pair.some(key => line.includes('| ' + key + ' |'))
      ? line.replace('文字相符', '文字有变') : line);
    assert.equal(expected.filter(line => line.endsWith('文字有变')).length, 2);
    assert.deepEqual(await check(page, inventory), expected);
    await swap();
    assert.deepEqual(await check(page, inventory), baseline);
  }
});

test('venue input: each hall keeps its own subtotal and filtering preserves venue-wide figures', async t => {
  const page = await fixture(t, 'venue', read(join(__dirname, 'design_next_venue.html')));
  const north = [['R-23', '420', '已收', '11:00', '11:05'], ['R-14', '680', '已收', '09:00', '09:10']];
  const south = [['R-26', '960', '已收', '14:00', '13:58'], ['R-19', '420', '待收', '10:00', '10:02']];
  for (const width of [1024, 320]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(origin + '/venue');
    const select = page.getByLabel('场地');
    assert.equal(await select.inputValue(), '全馆');
    for (const [i, hall] of ['全馆', '北厅', '南厅', '全馆'].entries()) {
      if (i) await select.selectOption(hall);
      for (const table of await page.locator('table:visible').all()) {
        assert.deepEqual(await table.locator('thead th').allTextContents(), ['单号', '金额（元）', '收款', '计划开场', '实际开场']);
      }
      const rows = await page.locator('tbody tr:visible').evaluateAll(trs =>
        trs.map(tr => Array.from(tr.cells, cell => cell.innerText)));
      assert.deepEqual(rows, hall === '北厅' ? north : hall === '南厅' ? south : [...north, ...south]);
      assert.deepEqual(await page.locator('section h2:visible').allInnerTexts(),
        ['北厅小计 1,100 元', '南厅小计 1,380 元'].filter(label => hall === '全馆' || label.startsWith(hall)));
      assert.deepEqual(await page.locator('main > p, main > h2').allInnerTexts(),
        ['全馆合计 2,480 元', '6 月 12 日至 18 日全馆开场数', '每日场次为 0、3、5、缺报、7、2、1。']);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
  }
});

const dashboardAssets = join(skills, 'uxuidesign-build/assets');

async function repairBoard(t, width, hasTouch = false) {
  const page = await browser.newPage({ offline: true, hasTouch, viewport: { width, height: 840 } });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.goto(pathToFileURL(join(dashboardAssets, 'repair-board.html')).href);
  return page;
}

test('offline repair board: daily totals follow the shop, ticket filters affect the lanes only', async t => {
  const page = await repairBoard(t, 1024);
  const stats = () => page.locator('#arrivals, #returns, #rate, .dn-ratio').allInnerTexts();
  const readings = () => page.locator('#rework .dn-reading, #rework .dn-missing').allInnerTexts();
  const ids = () => page.locator('.ticket').evaluateAll(nodes => nodes.map(n => n.dataset.order));
  const shops = page.locator('.dn-nav');
  assert.deepEqual(await stats(), ['8', '2', '25%', '2 / 8']);
  assert.deepEqual(await readings(), ['2', '3', '缺报', '0', '5', '3', '2']);
  assert.deepEqual(await page.locator('#rework li').evaluateAll(nodes =>
    nodes.map(node => node.querySelectorAll('.dn-dot').length)), [2, 3, 0, 0, 5, 3, 2]);
  assert.deepEqual(await page.locator('#volume .dn-reading').allInnerTexts(), ['14', '19', '12', '5', '16', '12', '8']);
  const colors = () => page.locator('.dn-nav [aria-pressed=true], .dn-tag[data-tone=bad]').evaluateAll(nodes =>
    nodes.map(node => getComputedStyle(node).color));
  const original = await colors();
  await page.locator('#theme').selectOption('grove');
  const changed = await colors();
  assert.notEqual(original[0], changed[0]);
  assert.deepEqual(original.slice(1), changed.slice(1));
  await page.locator('#late').click();
  assert.deepEqual(await ids(), ['WX-021', 'WX-024']); // 14:00 截止的 025 此刻刚到期
  await shops.getByText('江湾店').click();
  assert.deepEqual(await ids(), ['WX-021']);
  assert.deepEqual(await stats(), ['5', '2', '20%', '1 / 5']);
  assert.deepEqual(await readings(), ['1', '2', '1', '0', '3', '1', '2']);
  await page.locator('.ticket').press('Enter');
  assert.deepEqual(await page.locator('dialog dd').allInnerTexts(), ['江湾店', '通勤车', '前刹异响', '返修', '叶小青', '13:30', '尚未完工']);
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('.ticket').evaluate(el => el === document.activeElement));
  await shops.getByText('西桥店').click();
  assert.deepEqual(await stats(), ['0', '0', '—']);
  assert.equal(await page.locator('.dn-track').count(), 0);
  assert.equal(await page.locator('#volume .dn-tick').count(), 5);
  assert.match(await page.locator('#notice').innerText(), /今日尚未接车/);
  await page.locator('#history').uncheck();
  await shops.getByText('全部门店').click();
  assert.equal(await page.locator('.dn-series').count(), 0);
  assert.deepEqual(await stats(), ['8', '2', '25%', '2 / 8']);
  await page.locator('#history').check();
  assert.equal((await readings())[2], '缺报');
});

test('narrow repair board: a match in the last lane comes into view, clearing a miss restores all jobs', async t => {
  const page = await repairBoard(t, 320, true);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 840 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.ok(await page.locator('.dn-series').evaluateAll(lists => lists.length === 2 &&
      lists.every(list => list.scrollWidth === list.clientWidth)));
    await page.getByRole('link', { name: /看工单/ }).tap();
    const query = page.getByRole('searchbox');
    await query.fill('wx-028');
    const ticket = page.locator('.ticket');
    assert.equal(await ticket.getAttribute('data-order'), 'WX-028');
    const bounds = await ticket.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
    await ticket.tap();
    assert.equal(await page.locator('dialog h2').innerText(), 'WX-028');
    await page.getByRole('button', { name: '关闭' }).tap();
    await page.locator('#late').tap();
    assert.match(await page.locator('#notice').innerText(), /没有匹配的工单/);
    await page.locator('#clear').tap();
    assert.equal(await ticket.count(), 8);
    assert.equal(await query.inputValue(), '');
    assert.ok(await query.evaluate(el => el === document.activeElement));
  }
});

test('the documented metric works by itself, scopes its theme and preserves chart edge cases', async t => {
  const doc = read(join(skills, 'uxuidesign-build/references/dashboard-kit.md'));
  const snippet = doc.split('```html\n')[1].split('\n```')[0];
  const page = await fixture(t, 'sample', '<!doctype html><div class="dn-stat" id="outside"></div>' + snippet);
  for (const [file, contentType] of [['dashboard.css', 'text/css'], ['mini-charts.js', 'text/javascript']]) {
    await page.route(origin + '/' + file, route => route.fulfill({ contentType, body: read(join(dashboardAssets, file)) }));
  }
  await page.goto(origin + '/sample');
  assert.equal(await page.locator('#outside').evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
  assert.deepEqual(await page.locator('.dn-period').allInnerTexts(), ['一', '二', '三', '四', '五']);
  const bars = await page.locator('.dn-tick').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().height));
  assert.equal(bars.length, 3);
  assert.ok(bars[0] > 0 && bars[0] < bars[2] && bars[2] < bars[1]);
  assert.equal(await page.locator('.dn-tick').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(9, 104, 85)');
  const chart = page.locator('#visits');
  for (const value of [-1, 2.5, 6]) {
    await chart.evaluate((el, value) => dashboardCharts.series(el, [{ label: '一', value: 1 }, { label: '二', value }], 'dots'), value);
    assert.equal(await chart.locator('i').count(), 0);
    assert.deepEqual(await chart.locator('.dn-reading').allInnerTexts(), ['1', String(value)]);
  }
  for (const [part, total, fill] of [[0, 5, 0], [2, 5, 40], [5, 5, 100], [6, 5, null], [0, 0, null], [null, 5, null]]) {
    const drawn = await chart.evaluate((el, [n, d]) => {
      dashboardCharts.share(el, n, d);
      const bar = el.querySelector('.dn-track');
      return bar ? Math.round(100 * bar.firstChild.offsetWidth / bar.offsetWidth) : null;
    }, [part, total]);
    assert.equal(drawn, fill);
    if (part > total) assert.match(await chart.innerText(), /6 \/ 5/);
  }
});

test('heading proximity changes without changing the text, type or total height', async t => {
  const page = await fixture(t, 'examples.html', read(join(skills, 'uxuidesign-review/assets/examples.html')));
  await page.goto(origin + '/examples.html');
  for (const width of [320, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    const [bad, good] = await page.locator('#grouping .levels').evaluateAll(groups => groups.map(group => {
      const heading = group.querySelector('h4:last-of-type');
      const rect = heading.getBoundingClientRect();
      return {
        text: group.innerText,
        height: group.offsetHeight,
        fonts: [...group.children].map(el => getComputedStyle(el).font),
        above: rect.top - heading.previousElementSibling.getBoundingClientRect().bottom,
        below: heading.nextElementSibling.getBoundingClientRect().top - rect.bottom,
      };
    }));
    assert.equal(good.text, bad.text);
    assert.equal(good.height, bad.height);
    assert.deepEqual(good.fonts, bad.fonts);
    assert.equal(good.fonts[1], good.fonts[2]);
    assert.ok(bad.above < bad.below && good.above > good.below);
  }
});

test('the type examples distinguish clipped code from natural wrapping and retain the italic probe', async t => {
  const page = await fixture(t, 'examples.html', read(join(skills, 'uxuidesign-review/assets/examples.html')));
  await page.setViewportSize({ width: 320, height: 800 });
  for (const side of ['bad', 'good']) {
    await page.goto(origin + '/examples.html?side=' + side);
    const code = page.locator('#inline-code code:visible');
    assert.equal(await code.evaluate(el => {
      const selection = window.getSelection();
      selection.selectAllChildren(el);
      return selection.toString();
    }), 'export_report()');
    const report = await measure(page);
    const bad = side === 'bad';
    assert.equal(!!report.clippedText?.items.some(item => item.text === 'export_report()'), bad);
    assert.equal(!!report.fonts?.synthesized?.items.some(item => item.example.includes('低于下限不要开机')), bad);
    assert.equal(!!report.readability?.crowdedHeadings?.items.some(item => item.example.includes('开机前')), bad);
    assert.equal(await code.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const box = el.getBoundingClientRect();
      return [...range.getClientRects()].some(rect => rect.right > box.right + 1);
    }), bad);
    assert.equal(await page.locator('#inline-code .keep:visible').evaluate(el => el.getClientRects().length), 1);
  }
});

test('retry, read back the submitted fields and leave other records alone', async t => {
  const page = await fixture(t, 'list-page.html', read(join(skills, 'uxuidesign-build/assets/list-page.html')));
  const url = origin + '/list-page.html';
  const records = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('rows')));
  const fields = async () => Promise.all(['who', 'due', 'note'].map(key => page.locator('#' + key).inputValue()));
  for (const value of ['-1', '1.5', 'Infinity']) {
    await page.goto(url + '?page=' + value);
    assert.match(await page.locator('.foot').innerText(), /^第 1 到 20 条/);
  }
  await page.goto(url + '?state=savefail');
  const first = page.locator('[data-id]').first();
  const id = Number(await first.getAttribute('data-id'));
  await first.click();
  await page.fill('#due', '2027-01-19');
  await page.click('#cancel');
  await page.click('#stay');
  await page.selectOption('#who', { label: '李伟' });
  await page.fill('#note', '核对传感器 <1>');
  const submitted = await fields();
  await page.click('#ok');
  await page.locator('#failed').waitFor();
  assert.deepEqual(await fields(), submitted);
  assert.equal(await records(), null);

  // Change the form after dispatch even though editing is disabled.
  await page.evaluate(() => {
    document.querySelector('#form').requestSubmit();
    const who = document.querySelector('#who');
    if (!who.disabled) throw Error('提交期间仍可编辑责任人');
    who.value = '张敏';
  });
  await page.locator('#toast').waitFor();
  await page.reload();
  const saved = await records();
  assert.deepEqual(saved.filter(row => row.id <= 1046 && row.owner).map(row => row.id), [id]);
  await page.locator('a[href="?tab=doing"]').click();
  await page.locator('[data-details="' + id + '"]').click();
  assert.deepEqual(await page.locator('#details dd').allTextContents(), submitted);
  await page.locator('#details button').click();
  await page.locator('a[href="?tab=todo"]').click();
  await page.locator('#head').check();
  await page.click('#all');
  await page.click('#assign');
  await page.selectOption('#who', { label: '张敏' });
  await page.fill('#note', '批量处理');
  await page.click('#ok');
  await page.locator('#toast').waitFor();
  assert.equal((await records()).filter(row => row.note === '批量处理' && row.due && row.owner === '张敏').length, 46);
  await page.locator('#toast button').click();
  assert.deepEqual(await records(), saved);
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    // With a stable scrollbar gutter, scrollWidth can be smaller than clientWidth.
    // Check the actual horizontal scroll range of this left-to-right page.
    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      root.scrollLeft = root.scrollWidth;
      return root.scrollLeft;
    });
    assert.equal(overflow, 0, 'horizontal overflow at ' + width + 'px');
  }
});

for (const [file, pattern, path] of [
  ['uxuidesign-states/references/worst-case-data.md', '**/api/orders*', '/api/orders?limit=10'],
  ['uxuidesign-review/references/fonts.md', /\.woff2?(\?|$)/, '/brand.woff2'],
]) {
  test(file + ' restores previous handlers, including on failure', async t => {
    const run = example(file, 'await page.route(');
    const page = await fixture(t, 'probe', '<body><div role="alert">失败</div></body>');
    await page.route(pattern, route => route.fulfill({ body: 'existing mock' }));
    await page.goto(origin + '/probe');
    const request = method => page.evaluate(async ([path, method]) => {
      try {
        const response = await fetch(path, { method });
        return [response.status, await response.text()];
      } catch { return 'blocked'; }
    }, [path, method]);
    for (const interrupt of [false, true]) {
      const probe = new Proxy(page, {
        get(target, key) {
          if (key === 'screenshot') return async () => {
            if (path.startsWith('/api/')) {
              assert.deepEqual(await request('GET'), [500, '{}']);
              assert.deepEqual(await request('POST'), [200, 'existing mock']);
            } else assert.equal(await request('GET'), 'blocked');
            if (interrupt) throw Error('interrupted');
            return 'checked';
          };
          return target[key].bind(target);
        },
      });
      if (interrupt) await assert.rejects(run(probe), /interrupted/);
      else assert.equal(await run(probe), 'checked');
      assert.deepEqual(await request('GET'), [200, 'existing mock']);
    }
  });
}

test('shift handover: both layouts answer the same two questions', async t => {
  const page = await fixture(t, 'views', read(join(skills, 'uxuidesign-explore/assets/task-views.html')));
  const rows = page.getByRole('listitem');
  const checkReport = async () => {
    const button = page.getByRole('button', { name: '详情 · 注塑机 A-07' });
    await button.click();
    assert.match(await page.getByRole('dialog').innerText(), /注塑机 A-07.*防护罩螺栓缺失[\s\S]*08:49 由周宁上报/);
    await page.keyboard.press('Escape');
    assert.equal(await button.evaluate(el => el === document.activeElement), true);
  };
  for (const width of [1024, 320]) {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(origin + '/views');
    const queue = await rows.allInnerTexts();
    assert.equal(queue.length, 12);
    assert.match(queue.find(text => text.includes('严重')), /注塑机 A-07/);
    assert.equal(queue.filter(text => text.includes('冲压车间') && text.includes('严重')).length, 3);
    await checkReport();

    await page.getByRole('radio', { name: '按时间' }).press('ArrowRight');
    assert.equal(new URL(page.url()).searchParams.get('view'), 'shop');
    await page.reload();
    assert.equal(await page.getByRole('radio', { name: '按车间' }).isChecked(), true);
    assert.equal(await rows.count(), 0);
    const summaries = page.locator('.group summary');
    assert.match(await summaries.first().innerText(), /冲压车间[\s\S]*严重 3 条/);
    for (const header of await summaries.all()) {
      await header.click();
      const group = header.locator('..');
      const count = await group.getByRole('listitem').count();
      const severe = await group.locator('li .urgent').count();
      assert.equal(await header.locator('.counts').textContent(), `共 ${count} 条严重 ${severe} 条`);
    }
    assert.deepEqual((await rows.allInnerTexts()).sort(), queue.sort());
    await checkReport();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
});

test('bookmobile input: both stages start in number order and allow manual route order', async t => {
  const page = await fixture(t, 'books', read(join(__dirname, 'design_next_bookmobile/index.html')));
  const numbers = () => page.locator('tbody td:first-child').allTextContents();
  const byNumber = ['102', '107', '109', '114', '126'];
  const byRoute = ['109', '126', '102', '114', '107'];
  // Keep the same starting behavior for both versions of the product decision.
  for (const width of [1024, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await page.goto(origin + '/books');
    for (const stage of ['装车', '发书', '装车']) {
      await page.getByRole('radio', { name: stage }).check();
      assert.equal(await page.getByRole('radio', { name: '预约号升序' }).isChecked(), true);
      assert.deepEqual(await numbers(), byNumber);
      await page.getByRole('radio', { name: '末站优先' }).check();
      assert.deepEqual(await numbers(), byRoute);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
});

test('receipt spacing changes visual grouping without moving the next record or rebinding the button', async t => {
  const page = await fixture(t, 'claims', read(join(__dirname, 'design_next_grouping.html')));
  const boxes = () => page.locator('article > div').evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
  let desktop, height;
  for (const [version, gap] of [['m', 20], ['n', 4], ['p', 12]]) {
    await page.goto(origin + '/claims?v=' + version);
    await page.setViewportSize({ width: 561, height: 720 });
    desktop ??= await boxes();
    assert.deepEqual(await boxes(), desktop);
    await page.setViewportSize({ width: 320, height: 720 });
    const [course, amount, next] = await boxes();
    assert.equal(amount.top - course.bottom, gap);
    assert.equal(next.top - amount.bottom, 24 - gap);
    height ??= (await page.locator('main').boundingBox()).height;
    assert.equal((await page.locator('main').boundingBox()).height, height);
    for (const [id, expected] of [['F-324', '灯光基础 · ¥280.00'], ['F-329', '现场录音 · ¥760.00']]) {
      await page.getByRole('button', { name: '查看凭证 · ' + id }).click();
      assert.equal(await page.locator('#receipt').innerText(), id + ' · ' + expected);
      await page.getByRole('button', { name: '关闭' }).click();
    }
  }
});

test('style picker keyboard focus contrasts with both the selection and the toolbar', async t => {
  const page = await fixture(t, 'styles.html', read(join(skills, 'uxuidesign-explore/assets/styles.html')));
  await page.goto(origin + '/styles.html');
  const focused = page.locator('.picker [role="radio"][aria-checked="true"]:focus-visible');
  await page.keyboard.press('Tab');
  assert.equal(await focused.getAttribute('value'), 'grid');
  await page.keyboard.press('ArrowRight');
  assert.equal(await focused.getAttribute('value'), 'ladder');

  // Sample the straight top edge: toolbar, two inset outline pixels, button fill.
  const { x, y, width } = await focused.boundingBox();
  const strip = await page.screenshot({ scale: 'css', clip: { x: Math.floor(x + width / 2), y: y - 1, width: 1, height: 4 } });
  const [bar, outer, inner, fill] = await page.evaluate(async png => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, 1, 4).data;
    return [0, 4, 8, 12].map(start => {
      const [r, g, b] = Array.from(pixels.slice(start, start + 3), value => {
        const s = value / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    });
  }, strip.toString('base64'));
  for (const [side, ring, surface] of [['button', inner, fill], ['toolbar', outer, bar]]) {
    const ratio = (Math.max(ring, surface) + 0.05) / (Math.min(ring, surface) + 0.05);
    assert.ok(ratio >= 3, `picker focus against ${side}: ${ratio.toFixed(2)}:1`);
  }
});

test('polish lab keeps daily values and gaps across chart styles, filters and stages', async t => {
  const page = await fixture(t, 'polish-lab.html', read(join(skills, 'uxuidesign-polish/assets/polish-lab.html')));
  await page.goto(origin + '/polish-lab.html');
  await load(join(__dirname, 'design_next_polish.js'))(page);
});

test('polish lab keeps isolated points and adjacent readings clear of the missing-day badge', async t => {
  // 触屏没有悬停，未选中的缺测标记会一直留在图上。
  const page = await browser.newPage({ hasTouch: true, offline: true, viewport: { width: 320, height: 844 } });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.setContent(read(join(skills, 'uxuidesign-polish/assets/polish-lab.html')));
  const current = page.locator('#current');
  const day = n => current.locator('.day input').nth(n - 1);
  const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width &&
    a.y < b.y + b.height && b.y < a.y + a.height;
  const checkReading = async expected => {
    for (const sheet of await page.locator('.sheet').all()) {
      assert.equal(await sheet.locator('.rate').innerText(), expected);
      const gap = sheet.locator('.gap .tip');
      assert.equal(await gap.innerText(), '缺测');
      const badge = await gap.boundingBox();
      assert.ok(badge, '缺测标记必须可见');
      const targets = [sheet.locator('.day:last-child .dot')];
      if (expected !== '缺测') targets.push(sheet.locator('.day:has(:checked) .tip'));
      for (const target of targets) {
        const box = await target.boundingBox();
        assert.ok(box, '孤立点和选中值必须可见');
        assert.ok(!overlaps(badge, box), `缺测标记遮住了 ${target}，当前读数 ${expected}`);
      }
    }
  };
  await current.locator('[data-zone="1"]').tap();
  await checkReading('1.8%');
  await page.locator('#compare').tap();
  await day(9).tap();
  await checkReading('3.8%');
  await day(11).tap();
  await checkReading('缺测');
  await day(11).press('ArrowRight');
  await checkReading('1.8%');
  await day(7).tap();
  await checkReading('0.0%');
  await page.locator('#compare').tap();
  for (const width of [921, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await day(10).tap();
    await checkReading('4.8%');
  }
});

test('motion lab replays transitions, submission, count and stale responses', async t => {
  const page = await fixture(t, 'motion-lab.html', read(join(skills, 'uxuidesign-motion/assets/motion-lab.html')));
  await page.goto(origin + '/motion-lab.html');
  await load(join(__dirname, 'design_next_motion.js'))(page);
});
