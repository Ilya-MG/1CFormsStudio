/* Rename (F2), the list of leftover mentions, missing-handler warnings and the jump from the module — in Chromium. */
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url'), assert = require('assert');
const { chromium } = require('playwright');
const { page } = require('./harness');
const row = (name) => `.tree .row[data-id]:has(> .nm:text-is("${name}"))`;
const names = (p) => p.$$eval('.tree .row > .nm, .tree .row > input.rename', (els) => els.map((e) => e.textContent || e.value));
const doc = (p) => p.evaluate(() => window.__doc);
const sent = (p, type) => p.evaluate((t) => window.__sent.filter((m) => m.type === t), type);
let n = 0; const ok = (t) => console.log('ok', ++n, t);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => { (window.__csp = window.__csp || []).push(e.violatedDirective); }); });
  const htmlPath = path.join(os.tmpdir(), 'onec-forms-studio-rename-test.html');
  fs.writeFileSync(htmlPath, page({}));
  await p.goto(pathToFileURL(htmlPath).href);
  await p.waitForSelector('.tree .row[data-id]');
  await p.waitForFunction(() => window.__studio.S.procsLoaded);
  const settle = () => p.waitForFunction(() => !window.__studio.S.busy);
  const type = async (value, key = 'Enter') => { await p.keyboard.press('Control+a'); await p.keyboard.type(value); await p.keyboard.press(key); };

  // ---- 1. F2 on an element
  await p.evaluate(() => { window.__moduleHits = [{ line: 12, text: 'Элементы.Номер.Видимость = Ложь;' }]; });
  await p.click(row('Номер'));
  await p.focus('.tree'); await p.keyboard.press('F2');
  await p.waitForSelector('.tree input.rename');
  assert.strictEqual(await p.inputValue('.tree input.rename'), 'Номер');
  await type('НомерДок'); await settle();
  let d = await doc(p);
  assert(d.includes('name="НомерДок" id=') && d.includes('name="НомерДокКонтекстноеМеню"') && d.includes('name="НомерДокРасширеннаяПодсказка"'));
  assert(!d.includes('name="Номер"'));
  assert(d.includes('<Event name="OnChange">НомерПриИзменении</Event>'), 'имя процедуры-обработчика остаётся');
  assert((await names(p)).includes('НомерДок'));
  assert.match(await p.locator('.row.sel > .nm').textContent(), /НомерДок/, 'выделение осталось на переименованном');
  assert.match(await p.locator('.fp-props-title').textContent(), /НомерДок/);
  ok('F2: элемент и его служебные узлы переименованы, обработчик не тронут, выделение и свойства следуют за именем');

  // ---- 2. leftover mentions: form and module
  await p.waitForSelector('.mentions:not([hidden])');
  const head = await p.locator('.mn-h').textContent();
  assert.match(head, /Старое имя «Номер» ещё встречается: [1-9]/);
  const rows = await p.$$eval('.mn', (e) => e.map((x) => x.textContent));
  assert(rows.some((x) => /^Form\.xml:\d+/.test(x)) && rows.some((x) => /^Module\.bsl:12/.test(x) && /Видимость/.test(x)), rows.join(' | '));
  await p.click('.mn:has-text("Module.bsl:12")');
  assert((await sent(p, 'openModuleAt')).some((m) => m.line === 12));
  await p.click('.mn:has-text("Form.xml")');
  assert((await sent(p, 'revealXml')).some((m) => m.line > 0));
  await p.click('.mn-x'); assert(await p.locator('.mentions').isHidden());
  ok('после переименования показаны остаточные упоминания в Form.xml и Module.bsl; клик ведёт к строке');

  // ---- 3. cancel, blur, bad names
  await p.click(row('Дата')); await p.focus('.tree'); await p.keyboard.press('F2');
  await type('Другое', 'Escape');
  assert((await doc(p)).includes('name="Дата"') && (await names(p)).includes('Дата'));
  ok('Esc отменяет переименование');
  await p.click(row('Дата')); await p.focus('.tree'); await p.keyboard.press('F2');
  await type('НомерДок');
  assert.match(await p.locator('.toast').textContent(), /уже есть/);
  assert((await doc(p)).includes('name="Дата"'));
  await p.click(row('Дата')); await p.focus('.tree'); await p.keyboard.press('F2');
  await type('1Дата');
  assert.match(await p.locator('.toast').textContent(), /не годится/);
  ok('занятое и недопустимое имя отклоняются понятным сообщением, XML не меняется');
  await p.click(row('Дата')); await p.focus('.tree'); await p.keyboard.press('F2');
  await p.keyboard.press('Control+a'); await p.keyboard.type('ДатаДок'); await p.click('.filter'); await settle();
  assert((await doc(p)).includes('name="ДатаДок"'));
  ok('потеря фокуса применяет новое имя');

  // ---- 4. attribute: paths follow
  await p.click('.tab[data-tab=attrs]'); await p.click('.tree .row:has(> .nm:text-is("Товары"))');
  await p.click('.toolbar:not([hidden]) button[title^="Переименовать"]');
  await p.waitForSelector('.tree input.rename');
  await type('Позиции'); await settle();
  d = await doc(p);
  assert(d.includes('<Attribute name="Позиции"') && d.includes('<DataPath>Позиции</DataPath>') && d.includes('<DataPath>Позиции.Номенклатура</DataPath>') && d.includes('<DataPath>Объект.Number</DataPath>'));
  assert.deepStrictEqual(await p.$$eval('.tree .row > .nm', (e) => e.map((x) => x.textContent)), ['Объект', 'Позиции']);
  assert.match(await p.locator('.toast').textContent(), /исправлено ссылок: 4/);
  assert(await p.locator('.row.sel').count() === 1, 'реквизит остался выбранным');
  ok('реквизит: имя и все пути к данным переписаны, колонки и чужие пути на месте');

  // ---- 5. command
  await p.click('.tab[data-tab=cmds]'); await p.click('.tree .row:has(> .nm:text-is("СформироватьОтчет"))');
  await p.focus('.tree'); await p.keyboard.press('F2'); await type('Отчёт'); await settle();
  d = await doc(p);
  assert(d.includes('<Command name="Отчёт"') && d.includes('<CommandName>Form.Command.Отчёт</CommandName>') && d.includes('<Action>СформироватьОтчетВыполнить</Action>'));
  ok('команда: имя и CommandName кнопок; процедура-действие остаётся');

  // ---- 6. missing handlers
  await p.click('.tab[data-tab=elements]');
  await p.click('.chip >> nth=1');
  await p.waitForSelector('.problems:not([hidden]) .pb.warning');
  await p.waitForFunction(() => /команда «Отчёт»/.test(document.querySelector('.problems').textContent), null, { timeout: 5000 }); // the check runs 350 ms after the last edit
  let warn = await p.$$eval('.pb', (e) => e.filter((x) => /не найден в модуле/.test(x.textContent)).map((x) => x.textContent));
  assert(warn.some((x) => /ПокупательПриИзменении/.test(x) && /Покупатель/.test(x)), warn.join(' | '));
  assert(warn.some((x) => /СформироватьОтчетВыполнить/.test(x) && /команда «Отчёт»/.test(x)), warn.join(' | '));
  assert(!warn.some((x) => /НомерПриИзменении|ПриОткрытии/.test(x)), 'существующие процедуры не отмечены');
  const countBefore = warn.length;
  await p.click('.pb:has-text("ПокупательПриИзменении") .pb-fix'); await settle();
  const oh = (await sent(p, 'openHandler')).filter((m) => m.handler === 'ПокупательПриИзменении').pop();
  assert(oh && /Процедура ПокупательПриИзменении\(Элемент\)/.test(oh.stub));
  await p.waitForFunction((c) => Array.from(document.querySelectorAll('.pb')).filter((x) => /не найден в модуле/.test(x.textContent)).length < c, countBefore);
  ok('необработанные события и команды — предупреждения с кнопкой «Создать»; после создания процедуры предупреждение исчезает');
  const diags = (await sent(p, 'problems')).pop().list;
  assert(diags.some((x) => x.code === 'handler-missing' && x.line > 0));
  ok('предупреждения уходят и в панель «Проблемы» VS Code (с номером строки)');

  // BSL does not care about case
  await p.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'procs', procs: ['ПРИОТКРЫТИИ', 'номерприизменении', 'сформироватьотчетвыполнить', 'покупательприизменении'], hasModule: true } })));
  await p.waitForFunction(() => !Array.from(document.querySelectorAll('.pb')).some((x) => /не найден в модуле/.test(x.textContent)));
  ok('сравнение имён процедур не зависит от регистра');

  // ---- 7. jump from the module
  const sel = async (name, kind) => { await p.evaluate((m) => window.dispatchEvent(new MessageEvent('message', { data: Object.assign({ type: 'select' }, m) })), { name, kind }); await p.waitForTimeout(150); };
  await p.click('.tab[data-tab=cmds]');
  await sel('ДатаДок', 'InputField');
  assert.match(await p.locator('.tab[aria-selected=true]').textContent(), /Элементы/);
  assert.match(await p.locator('.row.sel > .nm').textContent(), /ДатаДок/);
  await sel('Отчёт', 'Command');
  assert.match(await p.locator('.tab[aria-selected=true]').textContent(), /Команды/);
  assert.match(await p.locator('.row.sel > .nm').textContent(), /Отчёт/);
  await sel('', 'Form');
  assert.match(await p.locator('.row.form').getAttribute('class'), /sel/);
  ok('select из модуля: элемент, команда и сама форма выбираются, вкладка переключается');

  const csp = await p.evaluate(() => window.__csp || []);
  assert.deepStrictEqual(csp, [], 'CSP: ' + csp.join(','));
  assert.deepStrictEqual(errs, [], errs.join('\n'));
  ok('нарушений CSP и ошибок консоли нет');
  await b.close();
  fs.rmSync(htmlPath, { force: true });
  console.log('RENAME PASSED');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
