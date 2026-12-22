/* Adaptive layout of the workbench in real Chromium, at the widths VS Code panels really have. */
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url'), assert = require('assert');
const { chromium } = require('playwright');
const { page } = require('./harness');
let n = 0; const ok = (t) => console.log('ok', ++n, t);
const box = (p, sel) => p.locator(sel).first().boundingBox();
const visible = (p, sel) => p.locator(sel).first().isVisible();

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 800 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const htmlPath = path.join(os.tmpdir(), 'onec-forms-studio-layout-test.html');
  fs.writeFileSync(htmlPath, page({}));
  await p.goto(pathToFileURL(htmlPath).href);
  await p.waitForSelector('.tree .row[data-id]'); await p.waitForTimeout(500);
  const settle = () => p.waitForTimeout(250);
  const mode = () => p.evaluate(() => document.getElementById('studio').className);
  const select = async (name) => { await p.click(`.tree .row[data-id]:has(> .nm:text-is("${name}"))`); await settle(); };

  // wide: three columns side by side
  assert.match(await mode(), /mode-wide/);
  let t = await box(p, '.pane-tree'), v = await box(p, '.pane-preview'), r = await box(p, '.pane-props');
  assert(t.x + t.width <= v.x + 1 && v.x + v.width <= r.x + 1, 'три колонки подряд');
  ok('≥1150 px: дерево | форма | свойства в ряд');

  // medium: the user's real panel width
  await p.setViewportSize({ width: 1100, height: 800 }); await settle();
  assert.match(await mode(), /mode-medium/);
  t = await box(p, '.pane-tree'); r = await box(p, '.pane-props'); v = await box(p, '.pane-preview');
  assert(Math.abs(t.x - r.x) < 2 && r.y >= t.y + t.height - 1, 'свойства под деревом: ' + JSON.stringify([t, r]));
  assert(v.x >= t.x + t.width && v.width > 700, 'форме досталось ' + Math.round(v.width) + ' px');
  ok('720–1150 px: свойства под деревом, форме остаётся ' + Math.round(v.width) + ' px из 1100');

  // header never wraps and the page never scrolls sideways
  for (const w of [1400, 1100, 900, 720, 600, 480, 380]) {
    await p.setViewportSize({ width: w, height: 800 }); await settle();
    const h = (await box(p, '.topbar')).height;
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(h < 46, `шапка переносится при ${w} px: высота ${h}`);
    assert(over <= 0, `горизонтальная прокрутка при ${w} px: ${over}`);
    const cut = await p.evaluate(() => { const bar = document.querySelector('.topbar'); return Array.from(bar.children).filter((c) => c.getBoundingClientRect().right > bar.getBoundingClientRect().right + 1 && c.offsetParent).length; });
    assert.strictEqual(cut, 0, `кнопки шапки вылезают за край при ${w} px`);
  }
  ok('шапка в одну строку, без вылезающих кнопок и без горизонтальной прокрутки на 380…1400 px');

  // narrow: one pane at a time
  await p.setViewportSize({ width: 480, height: 800 }); await settle();
  assert.match(await mode(), /mode-narrow/);
  assert(await visible(p, '.paneswitch'));
  assert(await visible(p, '.pane-tree') && !(await visible(p, '.pane-preview')) && !(await visible(p, '.pane-props')));
  await select('Номер');
  assert.match(await p.locator('.paneswitch [data-pane=props]').textContent(), /Свойства · Номер/);
  await p.click('.paneswitch [data-pane=preview]'); await settle();
  assert(await visible(p, '.pane-preview') && !(await visible(p, '.pane-tree')));
  assert((await box(p, '.preview-host')).width > 400, 'форма занимает всю ширину');
  await p.click('.preview-host >> text=Проведён'); await settle();
  assert(await visible(p, '.pane-props') && !(await visible(p, '.pane-preview')), 'клик по форме открывает свойства');
  assert.match(await p.locator('.fp-props-title').textContent(), /Проведен/);
  await p.click('.paneswitch [data-pane=tree]'); await settle();
  assert(await visible(p, '.pane-tree'));
  ok('<720 px: по одной области, переключатель показывает выбранный элемент, клик по форме ведёт к свойствам');

  // back to wide with the selection intact; hide/show panes
  await p.setViewportSize({ width: 1400, height: 800 }); await settle();
  assert(await visible(p, '.pane-tree') && await visible(p, '.pane-props') && await visible(p, '.pane-preview'));
  assert.match(await p.locator('.fp-props-title').textContent(), /Проведен/, 'выделение пережило смену режима');
  const wBefore = (await box(p, '.pane-preview')).width;
  await p.click('button[title^="Показать или скрыть дерево"]'); await settle();
  assert(!(await visible(p, '.pane-tree')));
  const wAfter = (await box(p, '.pane-preview')).width;
  assert(wAfter > wBefore + 200, `форма расширилась: ${Math.round(wBefore)} → ${Math.round(wAfter)}`);
  await p.click('button[title^="Показать или скрыть свойства"]'); await settle();
  assert(!(await visible(p, '.pane-props')));
  assert((await box(p, '.pane-preview')).width > 1300);
  assert.strictEqual(await p.evaluate(() => JSON.stringify(window.__studio.S.hide)), '{"tree":true,"props":true}');
  await p.click('button[title^="Показать или скрыть дерево"]'); await p.click('button[title^="Показать или скрыть свойства"]'); await settle();
  assert(await visible(p, '.pane-tree') && await visible(p, '.pane-props'));
  ok('кнопки скрывают и возвращают дерево и свойства, форма занимает освободившееся место');

  // medium with hidden tree: properties fill the column
  await p.setViewportSize({ width: 1000, height: 800 }); await settle();
  await p.click('button[title^="Показать или скрыть дерево"]'); await settle();
  const pr = await box(p, '.pane-props'), col = await box(p, '.col-left');
  assert(pr.height > 600, 'свойства заняли колонку: ' + Math.round(pr.height));
  await p.click('button[title^="Показать или скрыть дерево"]'); await settle();
  ok('средний режим: при скрытом дереве свойства занимают всю левую колонку');

  // splitters
  await p.setViewportSize({ width: 1400, height: 800 }); await settle();
  const s1 = await box(p, '.split.s1'); const w0 = (await box(p, '.pane-tree')).width;
  await p.mouse.move(s1.x + 2, s1.y + 200); await p.mouse.down(); await p.mouse.move(s1.x + 82, s1.y + 200, { steps: 6 }); await p.mouse.up(); await settle();
  assert(Math.abs((await box(p, '.pane-tree')).width - (w0 + 80)) < 4, 'ширина дерева изменилась на 80 px');
  await p.setViewportSize({ width: 1000, height: 800 }); await settle();
  const s3 = await box(p, '.split.s3'); const h0 = (await box(p, '.pane-props')).height;
  await p.mouse.move(s3.x + 100, s3.y + 2); await p.mouse.down(); await p.mouse.move(s3.x + 100, s3.y - 78, { steps: 6 }); await p.mouse.up(); await settle();
  assert(Math.abs((await box(p, '.pane-props')).height - (h0 + 80)) < 4, 'высота свойств изменилась на 80 px');
  ok('разделители: тянутся по горизонтали (дерево) и по вертикали (свойства)');

  // maximise
  await p.click('button[title^="Развернуть редактор"]');
  assert((await p.evaluate(() => window.__sent.filter((m) => m.type === 'maximize').length)) === 1);
  ok('кнопка «развернуть» отправляет команду хосту');

  // the preview is re-fitted after every switch without errors
  assert.deepStrictEqual(errs, [], 'ошибки консоли: ' + errs.join('\n'));
  ok('за всё время переключений в консоли нет ошибок');
  await b.close();
  fs.rmSync(htmlPath, { force: true });
  console.log('LAYOUT PASSED');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
