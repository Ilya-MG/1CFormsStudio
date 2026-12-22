/* The shared core (as shipped in core/) and the dictionary builder, in jsdom. */
const fs = require('fs'), path = require('path'), assert = require('assert');
const { JSDOM } = require('jsdom');
const Dictionary = require('../lib/dictionary.js');
const mk = () => {
  const w = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' }).window;
  for (const f of ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit', 'form-properties', 'form-validate'])
    w.eval(fs.readFileSync(path.join(__dirname, '../core', f + '.js'), 'utf8'));
  return w;
};
const big = fs.readFileSync(path.join(__dirname, 'FormBig.xml'), 'utf8');
let n = 0; const ok = (t) => console.log('ok', ++n, t);

// ---- engine without a dictionary
let w = mk(); let FE = w.FormEdit, DE = w.DocEdits;
assert.strictEqual(FE.setProperties(big, { element: 'Номер', properties: { Width: 12 } }).xml, big);
ok('ядро: запись того же значения не меняет файл ни на байт');

const crlf = big.replace(/\n/g, '\r\n');
let x = FE.addElement(crlf, { element: 'Склад', kind: 'InputField', into: 'ГруппаЛево' }).xml;
x = FE.setProperties(x, { element: 'Склад', properties: { DataPath: 'Объект.Склад', Title: 'Склад' } }).xml;
x = FE.moveElement(x, { element: 'Склад', before: 'Покупатель' }).xml;
assert(!/[^\r]\n/.test(x), 'смешанные переводы строк');
ok('ядро: на файле с CRLF все вставки тоже CRLF');

const edited = FE.setProperties(big, { element: 'Дата', properties: { Width: 30 } }).xml;
const edits = DE.textEdits(big, edited);
assert.strictEqual(edits.length, 1); assert.strictEqual(DE.applyEdits(big, edits), edited);
ok('DocEdits: правка свойства — один hunk, применение даёт тот же текст');

const bom = '\uFEFF' + big;
assert.strictEqual(FE.setProperties(bom, { element: 'Номер', properties: { Width: 12 } }).xml, bom);
ok('ядро: BOM в начале файла сохраняется');

// ---- dictionary builder
const st = Dictionary.newStats();
['Form.xml', 'FormBig.xml'].forEach((f) => Dictionary.scanForm(fs.readFileSync(path.join(__dirname, f), 'utf8'), st));
const dict = Dictionary.finish(st);
assert.strictEqual(dict.files, 2);
const inp = dict.kinds.InputField;
assert.deepStrictEqual(inp.props.ReadOnly, { kind: 'boolean' });
assert.deepStrictEqual(inp.props.Width, { kind: 'number' });
assert.deepStrictEqual(inp.props.Title, { kind: 'localString' });
assert.strictEqual(inp.props.DataPath.kind, 'string', 'пути к данным не превращаются в перечисление');
assert(!inp.props.ContextMenu && !inp.props.Events, 'служебные узлы — не свойства');
assert(inp.order.indexOf('DataPath') < inp.order.indexOf('Title') && inp.order.indexOf('Width') < inp.order.indexOf('ContextMenu') && inp.order.indexOf('ContextMenu') < inp.order.indexOf('Events'));
const grp = dict.kinds.UsualGroup.props;
assert.strictEqual(grp.Group.kind, 'enum'); assert(grp.Group.values.includes('HorizontalIfPossible'), 'значения-основа добавлены к наблюдаемым');
ok('словарь: типы (boolean/number/localString/string/enum) и порядок выведены из форм');

// contradictory sequences must not hang and must still return every tag once
const m = Dictionary.mergeOrder(new Map([['A B C', 5], ['C B A', 1], ['A D', 2]]));
assert.deepStrictEqual(m.slice().sort(), ['A', 'B', 'C', 'D']);
ok('словарь: противоречивые данные не зацикливают слияние порядка');

// broken / odd input does not throw
const st2 = Dictionary.newStats();
Dictionary.scanForm('<Form><ChildItems><InputField name="a" id="1"><Width>5</Width></InputField><!-- <x> --><![CDATA[<y>]]></ChildItems>', st2);
Dictionary.scanForm('', st2); Dictionary.scanForm('<<<>>>', st2);
assert.doesNotThrow(() => Dictionary.finish(st2));
ok('словарь: мусорный и оборванный XML не роняет сборку');

// ---- engine with the dictionary
w = mk(); FE = w.FormEdit;
w.FormItemProperties = { kinds: dict.kinds };
const props = FE.readProperties(big, 'Номер').properties;
assert(props.find((p) => p.name === 'ReadOnly' && !p.set), 'незаданное свойство теперь предлагается');
assert(props.find((p) => p.name === 'Width' && p.set && p.value == 12));
ok('ядро + словарь: readProperties отдаёт и заданные, и доступные свойства');

x = FE.setProperties(big, { element: 'Номер', properties: { ReadOnly: true } }).xml;
const a = x.indexOf('Объект.Number'), b = x.indexOf('<ReadOnly>true', a), c2 = x.indexOf('<Width>12', a);
assert(b > a && b < c2, 'ReadOnly встал между Title и Width по порядку из словаря: ' + [a, b, c2]);
ok('ядро + словарь: новое свойство вставляется на место, определённое порядком');

assert.throws(() => FE.setProperties(big, { element: 'ГруппаЛево', properties: { Group: 'Sideways' } }), /Недопустимое значение/);
ok('ядро + словарь: значение вне перечисления отклоняется');

x = FE.addElement(big, { element: 'Новое', kind: 'InputField', into: 'ГруппаПраво' }).xml;
const k = x.indexOf('name="Новое"'); const seg = x.slice(k, x.indexOf('</InputField>', k));
assert(seg.indexOf('НовоеКонтекстноеМеню') < seg.indexOf('НовоеРасширеннаяПодсказка'), 'служебные узлы в порядке словаря');
ok('ядро + словарь: служебные элементы нового поля идут в порядке словаря');

assert.strictEqual(w.FormValidate.validateForm(x, {}).errors.length, 0);
ok('результат проходит проверку формы без ошибок');
console.log('CORE PASSED');
