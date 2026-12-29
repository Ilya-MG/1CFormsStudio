/* Check of every form of a configuration: structure, missing handlers, shared names. */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { JSDOM } = require('jsdom');
const FC = require('../lib/formcheck.js');
const big = fs.readFileSync(path.join(__dirname, 'FormBig.xml'), 'utf8');
const ext = fs.readFileSync(path.join(__dirname, 'FormExt.xml'), 'utf8');
const w = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' }).window;
for (const f of ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit'])
  w.eval(fs.readFileSync(path.join(__dirname, '../core', f + '.js'), 'utf8'));
let n = 0; const ok = (t) => console.log('ok', ++n, t);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onec-check-'));
fs.writeFileSync(path.join(root, 'Configuration.xml'), '<MetaDataObject><Configuration/></MetaDataObject>');
const form = (obj, name, xml, mod) => {
  const dir = path.join(root, 'Documents', obj, 'Forms', name, 'Ext');
  fs.mkdirSync(path.join(dir, 'Form'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Form.xml'), xml);
  if (mod != null) fs.writeFileSync(path.join(dir, 'Form', 'Module.bsl'), mod);
  return path.join(dir, 'Form.xml');
};
const procs = (...names) => names.map((x) => `&НаКлиенте\nПроцедура ${x}(Элемент)\nКонецПроцедуры\n`).join('\n');

// a good form: every handler has a procedure (written in another case on purpose)
const good = form('А', 'Хорошая', big, procs('приоткрытии', 'НОМЕРПРИИЗМЕНЕНИИ', 'ПокупательПриИзменении', 'СформироватьОтчетВыполнить'));
// a broken form: two items share an id
const ids = [...big.matchAll(/<InputField name="([^"]+)" id="(\d+)"/g)];
const broken = form('А', 'Сломанная', big.replace(`<InputField name="${ids[1][1]}" id="${ids[1][2]}"`, `<InputField name="${ids[1][1]}" id="${ids[0][2]}"`), procs('ПриОткрытии', 'НомерПриИзменении', 'ПокупательПриИзменении', 'СформироватьОтчетВыполнить'));
// no module at all
const bare = form('Б', 'БезМодуля', big, null);
// an extension form: its own handlers exist, the base form's handlers (in <BaseForm>) are not asked for
const extension = form('В', 'Расширение', ext, procs('Расш1_ПриОткрытииПосле', 'Расш1_НомерПриИзмененииПосле', 'Расш1_ПокупательПриИзмененииПеред', 'Расш1_СформироватьОтчетПеред', 'Расш1_РасшПолеПриИзменении', 'Расш1_РасшКомандаВыполнить'));
// an item named like its attribute
let shared = w.FormEdit.addElement(big, { element: 'Товары', kind: 'Table', into: 'СтраницаДанные' }).xml;
const sharedFile = form('Г', 'Одноимённые', shared, procs('ПриОткрытии', 'НомерПриИзменении', 'ПокупательПриИзменении', 'СформироватьОтчетВыполнить'));
// something that is not a form, and a form in a skipped folder
fs.mkdirSync(path.join(root, 'Documents', 'Д', 'Forms', 'Чужой', 'Ext'), { recursive: true });
fs.writeFileSync(path.join(root, 'Documents', 'Д', 'Forms', 'Чужой', 'Ext', 'Form.xml'), '<Other/>');
fs.mkdirSync(path.join(root, 'node_modules', 'x', 'Forms', 'Ф', 'Ext'), { recursive: true });
fs.writeFileSync(path.join(root, 'node_modules', 'x', 'Forms', 'Ф', 'Ext', 'Form.xml'), big);

(async () => {
  const r = await FC.checkAll(root);
  assert.strictEqual(r.forms, 5, 'форм: ' + r.forms);
  const by = (file) => (r.items.find((i) => i.file === file) || { problems: [] }).problems;
  assert.deepStrictEqual(by(good), [], 'хорошая форма — без замечаний (регистр имён процедур не важен)');
  ok('проверена вся конфигурация (5 форм), не-формы и node_modules пропущены; у хорошей формы замечаний нет');

  const bp = by(broken);
  const dup = bp.find((p) => p.severity === 'error');
  assert(dup, 'ошибка структуры: ' + JSON.stringify(bp));
  const lines = fs.readFileSync(broken, 'utf8').split('\n');
  assert(lines[dup.line - 1].includes(ids[1][1]) || lines[dup.line - 1].includes(ids[0][1]), `строка ${dup.line}: «${lines[dup.line - 1].trim()}»`);
  ok('повтор id найден как ошибка, строка указывает на элемент');

  const ms = by(bare).filter((p) => p.code === 'handler-missing');
  assert.strictEqual(ms.length, 4);
  assert(ms.every((p) => /Module\.bsl отсутствует/.test(p.message) && p.line > 0));
  assert(ms.some((p) => /СформироватьОтчетВыполнить/.test(p.message) && /команда «СформироватьОтчет»/.test(p.message)));
  ok('форма без модуля: 4 обработчика без процедур, с понятным текстом и строкой');

  assert.deepStrictEqual(by(extension).filter((p) => p.code === 'handler-missing'), [], 'обработчики основы из BaseForm не требуют процедур');
  ok('форма расширения: обработчики снимка BaseForm не считаются потерянными');

  assert.strictEqual(r.sharedNameForms, 1);
  assert.deepStrictEqual(by(sharedFile).filter((p) => p.severity === 'error'), [], 'одноимённые элемент и реквизит не ошибка');
  ok('одноимённые элемент и реквизит не ошибка и учтены в статистике (форм: ' + r.sharedNameForms + ')');

  assert.strictEqual(r.missingHandlers, 4);
  assert(r.errors >= 1 && r.withProblems === 2, JSON.stringify({ e: r.errors, w: r.withProblems }));
  const text = FC.report([r], (f) => path.relative(root, f));
  assert(/Форм проверено: 5/.test(text) && /Сломанная/.test(text) && /БезМодуля/.test(text) && !/Хорошая/.test(text));
  ok('итог: формы с замечаниями — 2; отчёт перечисляет только их');

  let seen = 0;
  const c = await FC.checkAll(root, { isCancelled: () => seen >= 2, onProgress: () => { seen++; } });
  assert(c.cancelled && c.forms === 2);
  const l = await FC.checkAll(root, { limit: 3 });
  assert(l.truncated && l.forms === 3);
  ok('отмена и ограничение числа форм');

  // speed: the whole big form check is quick
  const bigDir = form('Е', 'Огромная', fs.readFileSync(path.join(__dirname, 'FormHuge.xml'), 'utf8'), null);
  const t = Date.now(); const h = await FC.checkAll(path.dirname(path.dirname(path.dirname(path.dirname(bigDir))))); const dt = Date.now() - t;
  assert(dt < 4000, 'форма из 1500 элементов: ' + dt + ' мс');
  ok('форма из 1500 элементов проверяется за ' + dt + ' мс вместе с остальными');
  console.log('CHECK PASSED');
})().catch((e) => { console.error('FAIL', e.stack || e.message); process.exit(1); });
