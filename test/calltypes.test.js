/* Extension forms: Before / After / Override handlers of the form, its items and the actions of its commands. */
const fs = require('fs'), path = require('path'), assert = require('assert');
const { JSDOM } = require('jsdom');
const X = require('../media/xmltext.js');
const ext = fs.readFileSync(path.join(__dirname, 'FormExt.xml'), 'utf8');
const w = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' }).window;
for (const f of ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit', 'form-validate'])
  w.eval(fs.readFileSync(path.join(__dirname, '../core', f + '.js'), 'utf8'));
const FE = w.FormEdit;
const errorsOf = (x) => w.FormValidate.validateForm(x, {}).errors.map((e) => e.message);
const parses = (x) => { const m = w.FormPreview.parse(x, '', {}, '', {}, {}, {}, 'Any'); return !(m && m.error); };
let n = 0; const ok = (t) => console.log('ok', ++n, t);
const calls = (x, owner) => X.readEventCalls(x, owner).map((e) => `${e.event}/${e.callType || '-'}=${e.handler}`);

// ---- what is borrowed, what is the extension's own
assert.strictEqual(X.isExtensionForm(ext), true);
assert.strictEqual(X.isExtensionForm(fs.readFileSync(path.join(__dirname, 'FormBig.xml'), 'utf8')), false);
const b = X.borrowed(ext);
assert(b.items['Номер'] && b.items['Покупатель'] && b.commands['СформироватьОтчет'] && b.attrs['Товары']);
assert(!b.items['РасшПоле'] && !b.commands['РасшКоманда'], 'свои элементы и команды расширения не заимствованы');
ok('isExtensionForm и borrowed: заимствованное отличается от своего по снимку BaseForm');

// ---- handlers of the extension only, never the snapshot
const hs = X.scanHandlers(ext);
const key = (h) => `${h.owner || 'Форма'}|${h.event}|${h.callType || '-'}|${h.handler}`;
assert.deepStrictEqual(hs.map(key).sort(), [
  'Форма|OnOpen|After|Расш1_ПриОткрытииПосле', 'Покупатель|OnChange|Before|Расш1_ПокупательПриИзмененииПеред', 'Номер|OnChange|After|Расш1_НомерПриИзмененииПосле',
  'РасшПоле|OnChange|-|Расш1_РасшПолеПриИзменении', 'СформироватьОтчет||Before|Расш1_СформироватьОтчетПеред', 'РасшКоманда||-|Расш1_РасшКомандаВыполнить'].sort());
assert(!hs.some((h) => /^(ПриОткрытии|НомерПриИзменении|ПокупательПриИзменении|СформироватьОтчетВыполнить)$/.test(h.handler)), 'обработчики основы из BaseForm не попадают в список');
ok('scanHandlers: только обработчики расширения, с типом вызова; обработчики основы из BaseForm пропущены');

// ---- renaming: borrowed is refused, own is fine, the snapshot is never touched
assert.throws(() => X.renameItem(ext, { name: 'Номер', newName: 'НомерНовый' }), /заимствован/);
assert.throws(() => X.renameCommand(ext, { name: 'СформироватьОтчет', newName: 'Отчёт2' }), /заимствован/);
assert.throws(() => X.renameAttribute(ext, { name: 'Товары', newName: 'Позиции' }), /заимствован/);
let r = X.renameItem(ext, { name: 'РасшПоле', newName: 'РасшПоле2' });
assert(r.xml.includes('name="РасшПоле2"') && !r.xml.includes('name="РасшПоле"'));
assert.strictEqual(r.xml.slice(r.xml.indexOf('<BaseForm')), ext.slice(ext.indexOf('<BaseForm')), 'снимок BaseForm не изменился');
r = X.renameCommand(ext, { name: 'РасшКоманда', newName: 'РасшКоманда2' });
assert(r.xml.includes('<Command name="РасшКоманда2"'));
// a name that exists only in the snapshot-less world is free; one used by a borrowed element is not
assert.throws(() => X.renameItem(ext, { name: 'РасшПоле', newName: 'Номер' }), /уже есть/);
ok('переименование: заимствованное отклоняется, своё работает, BaseForm остаётся побайтно');
const mm = X.mentions(ext, 'Номер');
const baseStart = ext.slice(0, ext.indexOf('<BaseForm')).split('\n').length;
assert(mm.length > 0 && mm.every((m) => m.line < baseStart), 'упоминания ищутся только вне BaseForm');
ok('mentions: строки внутри BaseForm не попадают в список');

// ---- read variants
assert.deepStrictEqual(calls(ext, 'Номер'), ['OnChange/After=Расш1_НомерПриИзмененииПосле']);
assert.deepStrictEqual(calls(ext, ''), ['OnOpen/After=Расш1_ПриОткрытииПосле']);
assert.deepStrictEqual(X.readActionCalls(ext, 'СформироватьОтчет'), [{ callType: 'Before', handler: 'Расш1_СформироватьОтчетПеред' }]);
ok('readEventCalls / readActionCalls: варианты владельца без записей снимка');

// ---- add a second variant to an item that already has one: a new line next to the first
let x = X.setEventCall(ext, { owner: 'Номер', event: 'OnChange', callType: 'Before', handler: 'Расш1_НомерПриИзмененииПеред' }, FE);
assert.deepStrictEqual(calls(x, 'Номер').sort(), ['OnChange/After=Расш1_НомерПриИзмененииПосле', 'OnChange/Before=Расш1_НомерПриИзмененииПеред']);
const lines = x.split('\n');
const iA = lines.findIndex((l) => l.includes('Расш1_НомерПриИзмененииПосле'));
assert(lines[iA + 1].includes('callType="Before"') && /^\t+<Event/.test(lines[iA + 1]) && lines[iA + 1].match(/^\t+/)[0] === lines[iA].match(/^\t+/)[0], 'тот же отступ, строка следом');
assert(parses(x));
assert.deepStrictEqual(errorsOf(x), errorsOf(ext));
ok('setEventCall: второй вариант события добавлен строкой рядом, с тем же отступом; форма валидна');

// ---- all three variants, replace and remove
x = X.setEventCall(x, { owner: 'Номер', event: 'OnChange', callType: 'Override', handler: 'Расш1_НомерВместо' }, FE);
assert.strictEqual(calls(x, 'Номер').length, 3);
x = X.setEventCall(x, { owner: 'Номер', event: 'OnChange', callType: 'Override', handler: 'Расш1_НомерВместоДругое' }, FE);
assert(calls(x, 'Номер').includes('OnChange/Override=Расш1_НомерВместоДругое') && calls(x, 'Номер').length === 3);
x = X.setEventCall(x, { owner: 'Номер', event: 'OnChange', callType: 'Override', handler: '' }, FE);
x = X.setEventCall(x, { owner: 'Номер', event: 'OnChange', callType: 'Before', handler: '' }, FE);
assert.deepStrictEqual(calls(x, 'Номер'), ['OnChange/After=Расш1_НомерПриИзмененииПосле']);
x = X.setEventCall(x, { owner: 'Номер', event: 'OnChange', callType: 'After', handler: '' }, FE);
assert.deepStrictEqual(calls(x, 'Номер'), []);
const numBlock = x.slice(x.indexOf('<InputField name="Номер"'), x.indexOf('</InputField>', x.indexOf('<InputField name="Номер"')));
assert(!numBlock.includes('<Events>'), 'последний обработчик убрал и сам блок Events');
assert(parses(x));
ok('setEventCall: три варианта, замена имени, удаление; пустой Events исчезает вместе с последним');

// ---- an item that has no Events yet: the core creates the block, the call type is added
x = X.setEventCall(ext, { owner: 'Дата', event: 'OnChange', callType: 'Override', handler: 'Расш1_ДатаВместо' }, FE);
assert(/<Event name="OnChange" callType="Override">Расш1_ДатаВместо<\/Event>/.test(x));
assert.deepStrictEqual(calls(x, 'Дата'), ['OnChange/Override=Расш1_ДатаВместо']);
assert(parses(x)); assert.deepStrictEqual(errorsOf(x), errorsOf(ext));
// the form itself: a second event next to OnOpen
x = X.setEventCall(ext, { owner: '', event: 'OnCreateAtServer', callType: 'Before', handler: 'Расш1_ПриСозданииПеред' }, FE);
assert.deepStrictEqual(calls(x, '').sort(), ['OnCreateAtServer/Before=Расш1_ПриСозданииПеред', 'OnOpen/After=Расш1_ПриОткрытииПосле']);
ok('setEventCall: блок событий создаётся ядром на своём месте и получает callType; события самой формы');

// ---- own element of the extension keeps plain events
x = X.setEventCall(ext, { owner: 'РасшПоле', event: 'OnChange', callType: '', handler: 'Расш1_Другое' }, FE);
assert.deepStrictEqual(calls(x, 'РасшПоле'), ['OnChange/-=Расш1_Другое']);
ok('собственный элемент расширения: обычный обработчик без callType');

// ---- command actions
x = X.setActionCall(ext, { command: 'СформироватьОтчет', callType: 'After', handler: 'Расш1_СформироватьОтчетПосле' }, FE);
assert.deepStrictEqual(X.readActionCalls(x, 'СформироватьОтчет').map((a) => a.callType + '=' + a.handler), ['Before=Расш1_СформироватьОтчетПеред', 'After=Расш1_СформироватьОтчетПосле']);
x = X.setActionCall(x, { command: 'СформироватьОтчет', callType: 'Before', handler: '' }, FE);
assert.deepStrictEqual(X.readActionCalls(x, 'СформироватьОтчет').map((a) => a.callType), ['After']);
assert(parses(x)); assert.deepStrictEqual(errorsOf(x), errorsOf(ext));
x = X.setActionCall(ext, { command: 'РасшКоманда', callType: '', handler: 'Расш1_Иначе' }, FE);
assert.deepStrictEqual(X.readActionCalls(x, 'РасшКоманда'), [{ callType: '', handler: 'Расш1_Иначе' }]);
ok('setActionCall: действия команды по типам вызова; своя команда — без callType');

// ---- CRLF stays CRLF
const crlf = ext.replace(/\r?\n/g, '\r\n');
x = X.setEventCall(crlf, { owner: 'Номер', event: 'OnChange', callType: 'Before', handler: 'Расш1_НомерПеред' }, FE);
assert(!/[^\r]\n/.test(x), 'смешанные переводы строк');
assert.strictEqual(X.readEventCalls(x, 'Номер').length, 2);
ok('CRLF: вставленные строки тоже CRLF');

// ---- bad input
assert.throws(() => X.setEventCall(ext, { owner: 'Номер', event: 'OnChange', callType: 'Instead', handler: 'А' }, FE), /Неизвестный тип вызова/);
assert.throws(() => X.setEventCall(ext, { owner: 'Номер', event: 'OnChange', callType: 'Before', handler: '1 плохо' }, FE), /идентификатор/);
assert.throws(() => X.setEventCall(ext, { owner: 'НетТакого', event: 'OnChange', callType: 'Before', handler: 'А' }, FE), /нет элемента/);
assert.strictEqual(X.setEventCall(ext, { owner: 'Номер', event: 'OnChange', callType: 'Before', handler: '' }, FE), ext, 'удалять нечего — файл не меняется');
ok('ошибочный ввод отклоняется, пустая операция не меняет файл');
console.log('CALLTYPES PASSED');
