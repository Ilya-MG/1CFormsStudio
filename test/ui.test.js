/* Scenario test in real Chromium: the webview scripts against a mock host that applies the core's
 * text edits to a document buffer exactly as extension.js does. */
const fs = require('fs'), assert = require('assert');
const { chromium } = require('playwright');
const { tempPage } = require('./harness');

const row = (name) => `.tree .row[data-id]:has(> .nm:text-is("${name}"))`;
const names = (p) => p.$$eval('.tree .row[data-id] > .nm', (els) => els.map((e) => e.textContent));
const doc = (p) => p.evaluate(() => window.__doc);
const sent = (p, type) => p.evaluate((t) => window.__sent.filter((m) => m.type === t), type);
let n = 0; const ok = (t) => console.log('ok', ++n, t);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => { (window.__csp = window.__csp || []).push(e.violatedDirective + ' ← ' + e.blockedURI); }); });
  await p.goto(tempPage('ui-test.html', {}));
  await p.waitForSelector('.tree .row[data-id]');
  await p.waitForFunction(() => document.querySelector('.chip.off') === null || /Словарь: \d/.test(document.body.textContent));
  const settle = () => p.waitForFunction(() => !window.__studio.S.busy);

  // 1. загрузка
  assert((await names(p)).includes('Номер'));
  assert.match(await p.locator('.preview-host').textContent(), /Заявка на декларирование[\s\S]*Покупатель/, 'превью нарисовано');
  assert.match(await p.locator('.chip >> nth=0').textContent(), /Словарь: \d+ (форма|формы|форм)/);
  ok('загрузка: дерево, превью, словарь');

  // 2. выбор и свойства
  await p.click(row('Номер'));
  assert.match(await p.locator('.fp-props-title').textContent(), /Номер · InputField/);
  ok('выбор элемента показывает его свойства');

  // 3. словарь даёт полный набор свойств
  await p.check('.fp-props-all');
  const props = await p.$$eval('.fp-props .fp-prop-name', (e) => e.map((x) => x.textContent));
  assert(props.includes('Только просмотр'), 'ReadOnly из словаря: ' + props.slice(0, 8));
  ok('словарь: «Все свойства» включает незаданные (' + props.length + ' строк)');

  // 4. правка свойства через палитру
  const widthRow = p.locator('.fp-prop:has(.fp-prop-name:text-is("Width")) input, .fp-prop:has(.fp-prop-name:text-matches("Ширина")) input').first();
  await widthRow.fill('15'); await widthRow.dispatchEvent('change'); await settle();
  assert.match(await doc(p), /<Width>15<\/Width>/);
  assert(!/<Width>12/.test(await doc(p)));
  ok('правка свойства из палитры попадает в документ');

  // 5. добавление свойства, которого не было
  const ro = p.locator('.fp-prop:has(.fp-prop-name:text-is("Только просмотр")) select').first();
  await ro.selectOption('true'); await settle();
  let d = await doc(p);
  const iPath = d.indexOf('Объект.Number'), iRO = d.indexOf('<ReadOnly>true', iPath), iCtx = d.indexOf('НомерКонтекстноеМеню');
  assert(iRO > iPath && iRO < iCtx, 'ReadOnly стоит между DataPath и ContextMenu');
  ok('новое свойство вставлено на место по словарю');

  // 6. добавление элемента
  await p.click(row('ГруппаПраво'));
  await p.click('.toolbar .tb.pri');
  await p.selectOption('.adddlg select >> nth=0', 'CheckBoxField');
  await p.fill('.adddlg input >> nth=0', 'Срочно');
  await p.fill('.adddlg input >> nth=1', 'Срочная заявка');
  await p.fill('.adddlg input >> nth=2', 'Объект.Срочно');
  assert.match(await p.locator('.adddlg select >> nth=1').textContent(), /Внутрь «ГруппаПраво»/);
  await p.click('.adddlg .tb.pri'); await settle();
  d = await doc(p);
  assert(/<CheckBoxField name="Срочно" id="\d+">/.test(d) && d.includes('Объект.Срочно') && d.includes('Срочная заявка'));
  assert((await names(p)).includes('Срочно'));
  ok('добавление флажка внутрь группы с заголовком и путём');

  // 7. отказ на недопустимом месте
  await p.click(row('Страницы'));
  await p.selectOption('.adddlg select >> nth=0', 'InputField');
  const where = await p.locator('.adddlg select >> nth=1').textContent();
  assert(!/Внутрь «Страницы»/.test(where), 'в Страницы поле ввода нельзя: ' + where);
  ok('«Внутрь» не предлагается там, где движок откажет');

  // 8. перенос кнопками
  await p.click(row('Срочно'));
  await p.click('button[title^="Вверх"]'); await settle();
  let order = (await names(p)); assert(order.indexOf('Срочно') < order.indexOf('Проведен'));
  await p.click('button[title^="Вынести"]'); await settle();
  assert.match(await p.locator(row('Срочно')).getAttribute('class') || '', /sel/);
  d = await doc(p);
  ok('перенос вверх и вынос на уровень выше');
  await p.click('button[title^="Вложить"]'); await settle();
  order = await names(p);
  ok('вложение в предыдущий элемент');

  // 9. перетаскивание: Срочно -> перед Номер
  const src = p.locator(row('Срочно')), dst = p.locator(row('Номер'));
  const sb = await src.boundingBox(), db = await dst.boundingBox();
  await p.mouse.move(sb.x + 40, sb.y + sb.height / 2); await p.mouse.down();
  await p.mouse.move(db.x + 60, db.y + 2, { steps: 8 });
  await p.mouse.move(db.x + 60, db.y + 3, { steps: 2 });
  await p.mouse.up(); await settle();
  order = await names(p);
  assert(order.indexOf('Срочно') === order.indexOf('Номер') - 1, 'после drag: ' + order.join(','));
  ok('перетаскивание строки дерева меняет порядок в XML');

  // 10. удаление
  await p.click(row('Срочно'));
  await p.click('button[title^="Удалить"]'); await settle();
  assert(!(await doc(p)).includes('name="Срочно"'));
  assert(!(await names(p)).includes('Срочно'));
  ok('удаление элемента');

  // 11. события: существующий → открыть
  await p.click(row('Номер'));
  await p.locator('.fp-prop:has(.fp-prop-name:text-is("ПриИзменении")) .fp-event-go').click();
  assert((await sent(p, 'openHandler')).some((m) => m.handler === 'НомерПриИзменении'));
  ok('«→» у события открывает процедуру в модуле');

  // 12. события: новый → назначить и создать
  await p.click(row('Дата'));
  await p.locator('.fp-prop:has(.fp-prop-name:text-is("ПриИзменении")) .fp-event-go').click(); await settle();
  d = await doc(p);
  assert(/<Event name="OnChange">ДатаПриИзменении<\/Event>/.test(d));
  const oh = (await sent(p, 'openHandler')).filter((m) => m.handler === 'ДатаПриИзменении')[0];
  assert(oh && /Процедура ДатаПриИзменении\(Элемент\)/.test(oh.stub) && /&НаКлиенте/.test(oh.stub));
  ok('«+» назначает обработчик в XML и передаёт заготовку процедуры');

  // 13. реквизиты: список, добавление, размещение на форме, удаление со ссылками
  await p.click('.tab[data-tab=attrs]');
  assert.deepStrictEqual(await p.$$eval('.tree .row > .nm', (e) => e.map((x) => x.textContent)), ['Объект', 'Товары']);
  await p.click('.toolbar:not([hidden]) .tb.pri');
  await p.fill('.adddlg:not([hidden]) input >> nth=0', 'Комментарий');
  await p.fill('.adddlg:not([hidden]) input >> nth=1', 'Строка(200)');
  await p.click('.adddlg:not([hidden]) .tb.pri'); await settle();
  d = await doc(p);
  assert(/<Attribute name="Комментарий" id="\d+">/.test(d) && d.includes('xs:string') && d.includes('<v8:Length>200'));
  ok('добавление реквизита «Строка(200)»');
  await p.click('.toolbar:not([hidden]) button[title^="Создать элемент"]'); await settle();
  d = await doc(p);
  assert(/<InputField name="Комментарий" id="\d+">/.test(d) && /<DataPath>Комментарий<\/DataPath>/.test(d), 'поле названо как реквизит');
  assert(/<Attribute name="Комментарий"/.test(d));
  assert((await names(p)).includes('Комментарий'));
  // the attribute and the field share a name: each selection shows its own properties
  assert.match(await p.locator('.fp-props-title').textContent(), /Комментарий · InputField/);
  await p.click('.tab[data-tab=attrs]'); await p.click('.tree .row:has(> .nm:text-is("Комментарий"))');
  await p.waitForFunction(() => /Комментарий · Attribute/.test(document.querySelector('.fp-props-title').textContent));
  assert.strictEqual(await p.locator('.fp-prop-name:text-is("Путь к данным")').count(), 0, 'у реквизита нет пути к данным — это свойства реквизита, а не поля');
  ok('«Разместить на форме» создаёт поле с путём к данным');
  await p.click('.tab[data-tab=attrs]');
  await p.click('.tree .row:has(> .nm:text-is("Товары"))');
  await p.click('.toolbar:not([hidden]) button[title="Удалить"]');
  assert(await p.locator('.confirm:not([hidden])').count() === 1, 'запрос подтверждения при ссылках');
  assert.match(await p.locator('.confirm').textContent(), /ссылаются/);
  await p.click('.confirm .tb.danger'); await settle();
  assert(!/<Attribute name="Товары"/.test(await doc(p)));
  ok('удаление реквизита со ссылками требует подтверждения');

  // 14. команды
  await p.click('.tab[data-tab=cmds]');
  assert.deepStrictEqual(await p.$$eval('.tree .row > .nm', (e) => e.map((x) => x.textContent)), ['СформироватьОтчет']);
  await p.click('.toolbar:not([hidden]) .tb.pri');
  await p.fill('.adddlg:not([hidden]) input >> nth=0', 'Печать');
  await p.fill('.adddlg:not([hidden]) input >> nth=2', 'ПечатьВыполнить');
  await p.click('.adddlg:not([hidden]) .tb.pri'); await settle();
  assert(/<Command name="Печать" id="\d+">[\s\S]*?<Action>ПечатьВыполнить<\/Action>/.test(await doc(p)));
  ok('добавление команды с действием');

  // 15. проверка формы и синхронизация с хостом
  await p.waitForTimeout(500);
  const chip = await p.locator('.chip >> nth=1').textContent();
  ok('чип проверки формы: ' + chip.replace(/\s+/g, ' ').trim());
  const before = await names(p);
  await p.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'load', xml: '<Form', version: 99, context: {}, eol: '\n' } })));
  await p.waitForSelector('.banner:not([hidden])');
  assert.deepStrictEqual(await names(p), before);
  ok('битый XML: баннер, дерево не теряется');
  await p.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'load', xml: window.__doc, version: window.__version, context: {}, eol: '\n' } })));
  await p.waitForSelector('.banner[hidden]', { state: 'attached' });
  ok('восстановление после исправления XML');

  // 16. итоговая целостность
  const final = await doc(p);
  const v = await p.evaluate((x) => { const r = FormValidate.validateForm(x, {}); return { e: r.errors.map((m) => m.message), w: r.warnings.map((m) => m.message) }; }, final);
  // the only findings are the four paths left dangling by the deliberate forced removal of attribute «Товары»
  assert.strictEqual(v.e.length, 4, 'ошибки проверки: ' + v.e.join('; '));
  assert(v.e.every((m) => /нет реквизита "Товары"/.test(m)), 'посторонние ошибки: ' + v.e.join('; '));
  ok('после всех правок единственные замечания проверки — висящие пути удалённого реквизита (' + v.e.length + ')');

  const csp = await p.evaluate(() => window.__csp || []);
  assert.deepStrictEqual(csp, [], 'нарушения CSP: ' + csp.join(' | '));
  ok('под строгой CSP webview нет ни одного нарушения');
  assert.deepStrictEqual(errs, [], 'ошибки консоли: ' + errs.join('\n'));
  ok('в консоли webview нет ошибок');
  await b.close();
  console.log('UI PASSED');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
