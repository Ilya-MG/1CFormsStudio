/* Responsiveness on a large form (≈1500 elements). Budgets are generous: they catch a regression to the
 * old behaviour (≈1.2 s per edit), not machine noise. */
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url'), assert = require('assert');
const { chromium } = require('playwright');
const { page } = require('./harness');
let n = 0; const ok = (t) => console.log('ok', ++n, t);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 800 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const htmlPath = path.join(os.tmpdir(), 'onec-forms-studio-perf-test.html');
  fs.writeFileSync(htmlPath, page({ xmlFile: 'FormHuge.xml', csp: false }));
  const t0 = Date.now();
  await p.goto(pathToFileURL(htmlPath).href);
  await p.waitForSelector('.tree .row[data-id]', { timeout: 60000 });
  const firstRow = Date.now() - t0;
  await p.waitForFunction(() => window.__studio.S.perf.preview > 0, null, { timeout: 60000 });
  const total = Date.now() - t0;
  const rows = await p.locator('.tree .row').count();
  assert(rows < 120, 'в DOM только видимые строки, а не 1500: ' + rows);
  assert.strictEqual(await p.evaluate(() => window.__studio.S.rows.length), 1502);
  ok(`открытие: дерево через ${firstRow} мс, превью готово через ${total} мс, строк в DOM ${rows} из 1502`);
  assert(firstRow < 2500, 'дерево слишком долго: ' + firstRow);

  // an edit answers (tree and properties) long before the picture is redrawn
  const r = await p.evaluate(async () => {
    const st = window.__studio;
    const next = FormEdit.setProperties(st.S.xml, { element: 'Поле5_5', properties: { Width: 11 } }).xml;
    const a = performance.now();
    st.commit(next);
    const sync = performance.now() - a;
    await new Promise((res) => setTimeout(res, 1500));
    return { sync: Math.round(sync), perf: st.S.perf };
  });
  ok(`правка: интерфейс отвечает за ${r.sync} мс (разбор ${r.perf.parse}, дерево+свойства ${r.perf.ui}), превью дорисовывается ${r.perf.preview} мс`);
  assert(r.sync < 700, 'правка блокирует интерфейс: ' + r.sync + ' мс');

  // a handler rename does not redraw the form
  const h = await p.evaluate(async () => {
    const st = window.__studio; const before = st.S.perf.preview; const mark = performance.now();
    st.S.previewDirty = false; window.__drawn = 0;
    const orig = FormPreview.render; FormPreview.render = function () { window.__drawn++; return orig.apply(this, arguments); };
    await new Promise((res) => setTimeout(res, 300)); // let the previous ack arrive
    st.S.busy = false;
    const next = FormEdit.setEvent(st.S.xml, { element: 'Поле6_6', event: 'OnChange', handler: 'ДругоеИмя' }).xml;
    st.commit(next);
    await new Promise((res) => setTimeout(res, 400));
    const afterHandler = window.__drawn;
    st.S.busy = false;
    st.commit(FormEdit.setProperties(st.S.xml, { element: 'Поле6_6', properties: { Width: 9 } }).xml);
    await new Promise((res) => setTimeout(res, 1200));
    FormPreview.render = orig;
    return { afterHandler, afterVisual: window.__drawn };
  });
  assert.strictEqual(h.afterHandler, 0, 'смена имени обработчика не должна перерисовывать форму');
  assert.strictEqual(h.afterVisual, 1, 'правка внешнего вида — перерисовывает');
  ok('смена имени обработчика не перерисовывает превью, правка ширины — перерисовывает');

  // scrolling the tree swaps the window of rows and keeps it light
  const sc = await p.evaluate(async () => {
    const t = document.querySelector('.tree'); t.scrollTop = 24 * 900;
    await new Promise((res) => setTimeout(res, 150));
    const names = Array.from(document.querySelectorAll('.tree .row .nm')).map((e) => e.textContent);
    return { count: names.length, has: names.some((x) => /^Поле\d+_\d+$/.test(x)), first: names[0], last: names[names.length - 1] };
  });
  assert(sc.count < 120 && sc.has, 'окно строк после прокрутки: ' + JSON.stringify(sc));
  ok(`прокрутка на строку 900: в DOM ${sc.count} строк (${sc.first} … ${sc.last})`);

  // selecting something far away from the preview reveals it in the tree
  const rev = await p.evaluate(async () => {
    const st = window.__studio; const e = st.S.outline.find((x) => x.name === 'Поле55_20');
    st.selectEntry(e); await new Promise((res) => setTimeout(res, 150));
    const row = Array.from(document.querySelectorAll('.tree .row.sel .nm')).map((x) => x.textContent);
    return row;
  });
  assert.deepStrictEqual(rev, ['Поле55_20']);
  ok('выбор далёкого элемента прокручивает дерево к нему и раскрывает группы');

  // keyboard navigation over the virtual list
  await p.focus('.tree');
  const k = await p.evaluate(async () => {
    const t = document.querySelector('.tree');
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((res) => setTimeout(res, 100));
    return window.__studio.S.sel.name;
  });
  assert.strictEqual(k, 'Поле55_21');
  ok('стрелки в дереве идут по модели строк, а не по DOM');

  // filter is fast
  const f = await p.evaluate(async () => {
    const i = document.querySelector('.filter'); const a = performance.now();
    i.value = 'Поле12_'; i.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 50));
    return { ms: Math.round(performance.now() - a), rows: window.__studio.S.rows.length };
  });
  assert(f.rows > 20 && f.rows < 60 && f.ms < 400, JSON.stringify(f));
  ok(`поиск по дереву: ${f.rows} строк за ${f.ms} мс`);
  assert.deepStrictEqual(errs, [], errs.join('\n'));
  await b.close();
  fs.rmSync(htmlPath, { force: true });
  console.log('PERF PASSED');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
