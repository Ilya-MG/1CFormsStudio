/* A form of an extension: Before / After / Override for the form, its borrowed items and the actions of its commands. */
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url'), assert = require('assert');
const { chromium } = require('playwright');
const { page } = require('./harness');
const row = (name) => `.tree .row[data-id]:has(> .nm:text-is("${name}"))`;
const doc = (p) => p.evaluate(() => window.__doc);
const sent = (p, type) => p.evaluate((t) => window.__sent.filter((m) => m.type === t), type);
const evRow = (title) => `.ext-ev:has(.fp-prop-name:text-is("${title}"))`;
const chip = (title, label) => `${evRow(title)} .ext-chip:text-is("${label}")`;
let n = 0; const ok = (t) => console.log('ok', ++n, t);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => { (window.__csp = window.__csp || []).push(e.violatedDirective); }); });
  const procs = ['Расш1_ПриОткрытииПосле', 'Расш1_НомерПриИзмененииПосле', 'Расш1_ПокупательПриИзмененииПеред', 'Расш1_СформироватьОтчетПеред', 'Расш1_РасшПолеПриИзменении', 'Расш1_РасшКомандаВыполнить'];
  const htmlPath = path.join(os.tmpdir(), 'onec-forms-studio-ext-test.html');
  fs.writeFileSync(htmlPath, page({ xmlFile: 'FormExt.xml', procs, ctx: { namePrefix: 'Расш1_' } }));
  await p.goto(pathToFileURL(htmlPath).href);
  await p.waitForSelector('.tree .row[data-id]');
  await p.waitForFunction(() => window.__studio.S.procsLoaded);
  const settle = () => p.waitForFunction(() => !window.__studio.S.busy);
  const handlersWarned = () => p.$$eval('.pb', (e) => e.filter((x) => /не найден в модуле/.test(x.textContent)).map((x) => x.textContent));

  // 1. badge; the base form's handlers are nobody's business
  assert(await p.locator('.ext-badge').isVisible());
  await p.waitForTimeout(600);
  await p.click('.chip >> nth=1');
  assert.deepStrictEqual(await handlersWarned(), [], 'обработчики основы из BaseForm не должны считаться потерянными');
  ok('форма расширения помечена; обработчики основы (BaseForm) не дают предупреждений');

  // 2. a borrowed item gets the call-type block instead of the plain one
  await p.click(row('Номер'));
  await p.waitForSelector('.ext-events');
  assert.strictEqual(await p.locator('.fp-props-list > .fp-props-section:text-is("События")').count(), 0, 'обычный блок событий заменён');
  assert.match(await p.locator(chip('ПриИзменении', 'После')).getAttribute('class'), /\bon\b/);
  assert.doesNotMatch(await p.locator(chip('ПриИзменении', 'Перед')).getAttribute('class'), /\bon\b/);
  assert.match(await p.locator(chip('ПриИзменении', 'После')).getAttribute('title'), /Расш1_НомерПриИзмененииПосле/);
  ok('заимствованный элемент: блок «События расширения», у ПриИзменении выделен вариант «После»');

  // 3. add «Перед»: a suggested name with the extension prefix, the line next to the existing one, a stub
  await p.click(chip('ПриИзменении', 'Перед'));
  const input = p.locator('.ext-editor input');
  assert.strictEqual(await input.getAttribute('placeholder'), 'Расш1_НомерПриИзмененииПеред');
  await p.click('.ext-editor .fp-event-go'); await settle();
  let d = await doc(p);
  assert(/<Event name="OnChange" callType="Before">Расш1_НомерПриИзмененииПеред<\/Event>/.test(d) && /<Event name="OnChange" callType="After">Расш1_НомерПриИзмененииПосле<\/Event>/.test(d));
  const oh = (await sent(p, 'openHandler')).filter((m) => m.handler === 'Расш1_НомерПриИзмененииПеред').pop();
  assert(oh && /&НаКлиенте\s+Процедура Расш1_НомерПриИзмененииПеред\(Элемент\)/.test(oh.stub), oh && oh.stub);
  assert.match(await p.locator(chip('ПриИзменении', 'Перед')).getAttribute('class'), /\bon\b/);
  ok('«Перед»: имя с префиксом расширения, Event с callType="Before" рядом с «После», создана процедура с сигнатурой события');

  // 4. «Вместо» with an own name
  await p.click(chip('ПриИзменении', 'Вместо'));
  await p.fill('.ext-editor input', 'Расш1_СвоёИмя');
  await p.click('.ext-editor .fp-event-go'); await settle();
  assert(/<Event name="OnChange" callType="Override">Расш1_СвоёИмя<\/Event>/.test(await doc(p)));
  ok('«Вместо» со своим именем процедуры');

  // 5. rename an existing variant, remove another
  await p.click(chip('ПриИзменении', 'После'));
  await p.fill('.ext-editor input', 'Расш1_НомерПослеНовое'); await p.press('.ext-editor input', 'Enter'); await p.locator('.ext-editor input').blur(); await settle();
  assert(/callType="After">Расш1_НомерПослеНовое</.test(await doc(p)));
  await p.click(chip('ПриИзменении', 'Вместо'));
  await p.click('.ext-editor .ext-x'); await settle();
  d = await doc(p);
  assert(!d.includes('callType="Override">Расш1_СвоёИмя'));
  assert.match(await p.locator(chip('ПриИзменении', 'Вместо')).getAttribute('class'), /^((?!\bon\b).)*$/);
  ok('смена имени у варианта и его удаление кнопкой ×');

  // 6. the extension's own element keeps the plain block
  await p.click(row('РасшПоле'));
  await p.waitForSelector('.fp-event-value');
  assert.strictEqual(await p.locator('.ext-events').count(), 0, 'у своего элемента расширения варианты вызова не нужны');
  assert(await p.locator('.fp-props-section:text-is("События")').count() === 1);
  ok('собственный элемент расширения: обычный блок событий');

  // 7. the form itself
  await p.click('.row.form');
  await p.waitForSelector('.ext-events');
  assert.match(await p.locator(chip('ПриОткрытии', 'После')).getAttribute('class'), /\bon\b/);
  await p.click(chip('ПриСозданииНаСервере', 'Перед'));
  assert.strictEqual(await p.locator('.ext-editor input').getAttribute('placeholder'), 'Расш1_ПриСозданииНаСервереПеред');
  await p.click('.ext-editor .fp-event-go'); await settle();
  assert(/<Event name="OnCreateAtServer" callType="Before">Расш1_ПриСозданииНаСервереПеред<\/Event>/.test(await doc(p)));
  const oh2 = (await sent(p, 'openHandler')).filter((m) => m.handler === 'Расш1_ПриСозданииНаСервереПеред').pop();
  assert(/Процедура Расш1_ПриСозданииНаСервереПеред\(Отказ, СтандартнаяОбработка\)/.test(oh2.stub), oh2.stub);
  ok('события самой формы: «После» подсвечен, «Перед» для ПриСозданииНаСервере создаёт процедуру с параметрами события');

  // 8. command actions
  await p.click('.tab[data-tab=cmds]'); await p.click('.tree .row:has(> .nm:text-is("СформироватьОтчет"))');
  await p.waitForSelector('.ext-events');
  assert.match(await p.locator(chip('Действие команды СформироватьОтчет', 'Перед')).getAttribute('class'), /\bon\b/);
  await p.click(chip('Действие команды СформироватьОтчет', 'После'));
  assert.strictEqual(await p.locator('.ext-editor input').getAttribute('placeholder'), 'Расш1_СформироватьОтчетПосле');
  await p.click('.ext-editor .fp-event-go'); await settle();
  d = await doc(p);
  assert(/<Action callType="Before">Расш1_СформироватьОтчетПеред<\/Action>\s*<Action callType="After">Расш1_СформироватьОтчетПосле<\/Action>/.test(d));
  const oh3 = (await sent(p, 'openHandler')).filter((m) => m.handler === 'Расш1_СформироватьОтчетПосле').pop();
  assert(/Процедура Расш1_СформироватьОтчетПосле\(Команда\)/.test(oh3.stub), oh3.stub);
  await p.click('.tree .row:has(> .nm:text-is("РасшКоманда"))');
  await p.waitForTimeout(200);
  assert.strictEqual(await p.locator('.ext-events').count(), 0, 'собственная команда расширения — без вариантов');
  ok('действия команды: варианты по типам вызова (два <Action> подряд), собственная команда — без них');

  // 9. renaming a borrowed item is refused
  await p.click('.tab[data-tab=elements]'); await p.click(row('Номер'));
  const before = await doc(p);
  await p.focus('.tree'); await p.keyboard.press('F2'); await p.keyboard.press('Control+a'); await p.keyboard.type('НомерИной'); await p.keyboard.press('Enter');
  assert.match(await p.locator('.toast').textContent(), /заимствован/);
  assert.strictEqual(await doc(p), before);
  ok('переименование заимствованного элемента отклонено понятным сообщением');

  // 10. a missing procedure of the extension is reported with its call type
  await p.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'procs', procs: ['Расш1_ПриОткрытииПосле'], hasModule: true } })));
  await p.waitForFunction(() => Array.from(document.querySelectorAll('.pb')).some((x) => /не найден в модуле/.test(x.textContent)));
  const w = (await handlersWarned()).join(' | ');
  assert(/Номер, ПриИзменении, после/.test(w) && /Расш1_НомерПослеНовое/.test(w), w);
  assert(!/(^|\s)ПриИзменении»|НомерПриИзменении»/.test(w), 'основа не упоминается: ' + w);
  ok('отсутствующая процедура расширения: «Номер, ПриИзменении, после»');

  assert.deepStrictEqual(await p.evaluate(() => window.__csp || []), []);
  assert.deepStrictEqual(errs, [], errs.join('\n'));
  ok('нарушений CSP и ошибок консоли нет');
  await b.close();
  fs.rmSync(htmlPath, { force: true });
  console.log('EXT PASSED');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
