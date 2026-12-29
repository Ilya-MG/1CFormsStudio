/* Hints taken from the configuration: types of attributes and data paths of fields. */
const assert = require('assert');
const { chromium } = require('playwright');
const { tempPage } = require('./harness');
const doc = (p) => p.evaluate(() => window.__doc);
let n = 0; const ok = (t) => console.log('ok', ++n, t);

const objectMeta = `<?xml version="1.0" encoding="UTF-8"?>
<MetaDataObject xmlns="http://v8.1c.ru/8.3/MDClasses"><Document uuid="1"><Properties><Name>Заявка</Name></Properties><ChildObjects>
<Attribute uuid="2"><Properties><Name>Контрагент</Name></Properties></Attribute>
<Attribute uuid="3"><Properties><Name>Сумма</Name></Properties></Attribute>
<TabularSection uuid="4"><Properties><Name>Товары</Name></Properties><ChildObjects>
<Attribute uuid="5"><Properties><Name>Номенклатура</Name></Properties></Attribute></ChildObjects></TabularSection>
</ChildObjects></Document></MetaDataObject>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => { (window.__csp = window.__csp || []).push(e.violatedDirective); }); });
  await p.goto(tempPage('hints.html', { ctx: { objectMeta } }));
  await p.waitForSelector('.tree .row[data-id]');
  await p.waitForFunction(() => window.__studio.S.procsLoaded);
  const settle = () => p.waitForFunction(() => !window.__studio.S.busy);
  const opts = (id) => p.$$eval('#' + id + ' option', (e) => e.map((x) => x.value));
  const send = (m) => p.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: d })), m);

  // ---- types of attributes
  assert(!(await opts('dl-types')).some((x) => /СправочникСсылка/.test(x)), 'до ответа хоста метаданных нет');
  await send({ type: 'metadata', types: ['ДокументОбъект.Заявка', 'ДокументСсылка.Заявка', 'ОпределяемыйТип.Номенклатура', 'ПеречислениеСсылка.Состояния', 'СправочникОбъект.Контрагенты', 'СправочникСсылка.Контрагенты'] });
  const types = await opts('dl-types');
  assert(types.includes('СправочникСсылка.Контрагенты') && types.includes('ПеречислениеСсылка.Состояния') && types.includes('Строка(100)') && types.includes('ТаблицаЗначений'));
  ok('типы реквизитов: примитивы и объекты метаданных конфигурации в одном списке');

  await p.click('.tab[data-tab=attrs]'); await p.click('.toolbar:not([hidden]) .tb.pri');
  await p.fill('.adddlg:not([hidden]) input >> nth=0', 'Контрагент');
  await p.fill('.adddlg:not([hidden]) input >> nth=1', 'СправочникСсылка.Контрагенты');
  await p.click('.adddlg:not([hidden]) .tb.pri'); await settle();
  assert(/<Attribute name="Контрагент" id="\d+">\s*<Type>\s*<v8:Type>cfg:CatalogRef\.Контрагенты<\/v8:Type>/.test(await doc(p)));
  await p.click('.toolbar:not([hidden]) .tb.pri');
  await p.fill('.adddlg:not([hidden]) input >> nth=0', 'Состояние');
  await p.fill('.adddlg:not([hidden]) input >> nth=1', 'ПеречислениеСсылка.Состояния | ОпределяемыйТип.Номенклатура');
  await p.click('.adddlg:not([hidden]) .tb.pri'); await settle();
  const d = await doc(p);
  assert(/cfg:EnumRef\.Состояния<\/v8:Type>\s*<v8:TypeSet>cfg:DefinedType\.Номенклатура/.test(d), d.slice(d.indexOf('name="Состояние"'), d.indexOf('name="Состояние"') + 400));
  ok('реквизит «СправочникСсылка.Контрагенты» записан как cfg:CatalogRef, составной тип — как набор из ссылки и определяемого типа');

  // ---- data paths in the add dialog
  await p.click('.tab[data-tab=elements]'); await p.click('.toolbar:not([hidden]) .tb.pri');
  const paths = await opts('dl-datapaths');
  ['Объект', 'Товары', 'Товары.Номенклатура', 'Контрагент', 'Объект.Number', 'Объект.Date', 'Объект.Контрагент', 'Объект.Сумма', 'Объект.Товары', 'Объект.Товары.Номенклатура'].forEach((x) => assert(paths.includes(x), 'нет ' + x));
  assert.strictEqual(await p.locator('.adddlg:not([hidden]) input >> nth=2').getAttribute('list'), 'dl-datapaths');
  ok('диалог добавления поля: пути из реквизитов формы, колонок и дескриптора объекта (' + paths.length + ')');

  // ---- data path of a selected field in the property panel
  await p.click('.adddlg:not([hidden]) .tb >> text=Закрыть');
  await p.click('.tree .row[data-id]:has(> .nm:text-is("Покупатель"))');
  const input = p.locator('.fp-prop:has(.fp-prop-name:text-is("Путь к данным")) input');
  await input.waitFor();
  assert.strictEqual(await input.getAttribute('list'), 'dl-datapaths');
  ok('поле «Путь к данным» в панели свойств связано со списком подсказок');

  // ---- the list follows the form: a new attribute appears in it
  await p.click('.tab[data-tab=attrs]'); await p.click('.toolbar:not([hidden]) .tb.pri');
  await p.fill('.adddlg:not([hidden]) input >> nth=0', 'Комментарий'); await p.fill('.adddlg:not([hidden]) input >> nth=1', 'Строка(200)');
  await p.click('.adddlg:not([hidden]) .tb.pri'); await settle();
  await p.click('.tab[data-tab=elements]'); await p.click('.tree .row[data-id]:has(> .nm:text-is("Номер"))');
  await p.locator('.fp-prop:has(.fp-prop-name:text-is("Путь к данным")) input').waitFor();
  assert((await opts('dl-datapaths')).includes('Комментарий'));
  ok('новый реквизит сразу появляется среди подсказок путей');

  // ---- no descriptor: still the attributes of the form
  const q = await b.newPage({ viewport: { width: 1400, height: 860 } });
  await q.goto(tempPage('hints2.html', {}));
  await q.waitForSelector('.tree .row[data-id]');
  await q.click('.tree .row[data-id]:has(> .nm:text-is("Покупатель"))');
  await q.locator('.fp-prop:has(.fp-prop-name:text-is("Путь к данным")) input').waitFor();
  const bare = await q.$$eval('#dl-datapaths option', (e) => e.map((x) => x.value));
  assert(bare.includes('Объект') && bare.includes('Товары.Номенклатура') && !bare.some((x) => /^Объект\./.test(x)), bare.join(','));
  ok('без дескриптора объекта подсказываются реквизиты формы и колонки таблиц');

  assert.deepStrictEqual(await p.evaluate(() => window.__csp || []), []);
  assert.deepStrictEqual(errs, [], errs.join('\n'));
  ok('нарушений CSP и ошибок консоли нет');
  await b.close();
  console.log('HINTS PASSED');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
