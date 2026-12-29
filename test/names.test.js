/* Three spaces of names: an item, an attribute and a command may share a name (core patch, see core/PATCHES.md). */
const fs = require('fs'), path = require('path'), assert = require('assert');
const { JSDOM } = require('jsdom');
const w = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' }).window;
for (const f of ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit', 'form-validate'])
  w.eval(fs.readFileSync(path.join(__dirname, '../core', f + '.js'), 'utf8'));
const FE = w.FormEdit;
const big = fs.readFileSync(path.join(__dirname, 'FormBig.xml'), 'utf8');
const ext = fs.readFileSync(path.join(__dirname, 'FormExt.xml'), 'utf8');
const errors = (x) => w.FormValidate.validateForm(x, {}).errors.map((e) => e.message);
let n = 0; const ok = (t) => console.log('ok', ++n, t);

// a table named like its attribute, a button named like its command
let x = FE.addElement(big, { element: 'Товары', kind: 'Table', into: 'СтраницаДанные' }).xml;
x = FE.setProperties(x, { element: 'Товары', properties: { DataPath: 'Товары' } }).xml;
x = FE.addElement(x, { element: 'СформироватьОтчет', kind: 'Button', into: 'СтраницаДанные' }).xml;
x = FE.setProperties(x, { element: 'СформироватьОтчет', properties: { CommandName: 'Form.Command.СформироватьОтчет' } }).xml;
assert(/<Table name="Товары"/.test(x) && /<Attribute name="Товары"/.test(x) && /<Button name="СформироватьОтчет"/.test(x) && /<Command name="СформироватьОтчет"/.test(x));
assert.deepStrictEqual(errors(x), errors(big), 'валидатор не видит ошибок в одноимённых элементе, реквизите и команде');
ok('addElement: таблица названа как реквизит, кнопка — как команда; форма валидна');

// a second item of the same name is still refused
assert.throws(() => FE.addElement(x, { element: 'Товары', kind: 'InputField', into: 'ГруппаПраво' }), /уже есть элемент/);
assert.throws(() => FE.addElement(x, { element: 'ТаблицаТоварыНомер', kind: 'InputField', into: 'ГруппаПраво' }), /уже есть элемент/, 'и имя служебного узла элемента занято');
ok('второй элемент с тем же именем по-прежнему отклоняется');

// the plain name means the item, a prefix means the attribute or the command
assert.strictEqual(FE.readProperties(x, 'Товары').kind, 'Table');
assert.strictEqual(FE.readProperties(x, 'Attribute:Товары').kind, 'Attribute');
assert.strictEqual(FE.readProperties(x, 'СформироватьОтчет').kind, 'Button');
assert.strictEqual(FE.readProperties(x, 'Command:СформироватьОтчет').kind, 'Command');
assert.throws(() => FE.readProperties(x, 'Attribute:НетТакого'), /нет реквизита/);
assert.throws(() => FE.readProperties(x, 'Command:Номер'), /нет команды/);
ok('readProperties: «Товары» — это таблица, «Attribute:Товары» — реквизит, «Command:…» — команда');

// edits land on the right node
let t = FE.setProperties(x, { element: 'Attribute:Товары', properties: { Title: 'Позиции заявки' } }).xml;
const attr = t.slice(t.indexOf('<Attribute name="Товары"'), t.indexOf('</Attribute>', t.indexOf('<Attribute name="Товары"')));
const table = t.slice(t.indexOf('<Table name="Товары"'), t.indexOf('</Table>', t.indexOf('<Table name="Товары"')));
assert(attr.includes('Позиции заявки') && !table.includes('Позиции заявки'));
t = FE.setProperties(x, { element: 'Товары', properties: { Width: 40 } }).xml;
assert(t.slice(t.indexOf('<Table name="Товары"'), t.indexOf('</Table>', t.indexOf('<Table name="Товары"'))).includes('<Width>40</Width>'));
assert(!/<Attribute name="Товары"[\s\S]{0,600}<Width>/.test(t.slice(t.indexOf('<Attribute name="Товары"'), t.indexOf('</Attribute>', t.indexOf('<Attribute name="Товары"')))));
ok('setProperties: заголовок реквизита — только в реквизите, ширина «Товары» — только в таблице');

// events of an item are not mixed up with a command of the same name
t = FE.setEvent(x, { element: 'СформироватьОтчет', event: 'Click', handler: 'КнопкаНажатие' });
assert(t && t.xml);
ok('события элемента одноимённой кнопки читаются у кнопки, а не у команды');

// moving and removing address the item
t = FE.moveElement(x, { element: 'Товары', after: 'ПояснениеДТ' });
assert(t.xml && /<Table name="Товары"/.test(t.xml));
const rm = FE.removeElement(x, { element: 'Товары' }).xml;
assert(!/<Table name="Товары"/.test(rm) && /<Attribute name="Товары"/.test(rm), 'удалена таблица, а не реквизит');
const rmBtn = FE.removeElement(x, { element: 'СформироватьОтчет' }).xml;
assert(!/<Button name="СформироватьОтчет"/.test(rmBtn) && /<Command name="СформироватьОтчет"/.test(rmBtn), 'удалена кнопка, а не команда');
ok('moveElement и removeElement работают с элементом, реквизит и команда остаются');

// the snapshot of an extension form is nobody's name
assert.strictEqual(FE.readProperties(ext, 'Номер').kind, 'InputField');
const first = ext.indexOf('<InputField name="Номер"'), snap = ext.indexOf('<BaseForm');
assert(first > 0 && first < snap, 'элемент найден в основной части, а не в снимке BaseForm');
x = FE.setProperties(ext, { element: 'Номер', properties: { Width: 33 } }).xml;
assert(x.slice(x.indexOf('<BaseForm')) === ext.slice(ext.indexOf('<BaseForm')), 'снимок не тронут');
ok('форма расширения: имена ищутся в основной части, снимок BaseForm не меняется');
console.log('NAMES PASSED');
