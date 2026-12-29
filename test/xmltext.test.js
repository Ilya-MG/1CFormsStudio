/* XmlText: renaming with references, handler scan, mentions — on the fixtures and on a hand-made worst case. */
const fs = require('fs'), path = require('path'), assert = require('assert');
const { JSDOM } = require('jsdom');
const X = require('../media/xmltext.js');
const big = fs.readFileSync(path.join(__dirname, 'FormBig.xml'), 'utf8');
const huge = fs.readFileSync(path.join(__dirname, 'FormHuge.xml'), 'utf8');
const w = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' }).window;
for (const f of ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit', 'form-validate'])
  w.eval(fs.readFileSync(path.join(__dirname, '../core', f + '.js'), 'utf8'));
const errorsOf = (x) => w.FormValidate.validateForm(x, {}).errors.length;
const parses = (x) => { const m = w.FormPreview.parse(x, '', {}, '', {}, {}, {}, 'Any'); return !(m && m.error); };
let n = 0; const ok = (t) => console.log('ok', ++n, t);
const cnt = (s, sub) => s.split(sub).length - 1;

// ---- handlers
const hs = X.scanHandlers(big);
const by = (h) => hs.find((x) => x.handler === h);
assert.deepStrictEqual(hs.map((x) => x.handler).sort(), ['НомерПриИзменении', 'ПокупательПриИзменении', 'ПриОткрытии', 'СформироватьОтчетВыполнить'].sort());
assert.strictEqual(by('ПриОткрытии').ownerTag, 'Form'); assert.strictEqual(by('ПриОткрытии').owner, '');
assert.strictEqual(by('НомерПриИзменении').owner, 'Номер'); assert.strictEqual(by('НомерПриИзменении').ownerTag, 'InputField'); assert.strictEqual(by('НомерПриИзменении').event, 'OnChange');
assert.strictEqual(by('СформироватьОтчетВыполнить').ownerTag, 'Command');
assert.strictEqual(big.split('\n')[by('НомерПриИзменении').line - 1].includes('НомерПриИзменении'), true, 'номер строки указывает на обработчик');
ok('scanHandlers: события формы и элементов, действия команд, номера строк');

// ---- rename item: companions follow, children and their own companions do not
let r = X.renameItem(big, { name: 'ТаблицаТовары', newName: 'ТаблицаПозиции' });
assert(r.xml.includes('name="ТаблицаПозиции"') && r.xml.includes('name="ТаблицаПозицииКонтекстноеМеню"') && r.xml.includes('name="ТаблицаПозицииРасширеннаяПодсказка"'));
assert(r.xml.includes('name="ТаблицаТоварыНомер"') && r.xml.includes('name="ТаблицаТоварыНомерКонтекстноеМеню"'), 'дочерние элементы не тронуты');
assert(!r.xml.includes('name="ТаблицаТовары"'));
assert(r.edits.length >= 4 && r.edits.length <= 8, 'правок: ' + r.edits.length);
assert.strictEqual(errorsOf(r.xml), errorsOf(big)); assert(parses(r.xml));
assert.strictEqual(X.applyEdits(big, r.edits), r.xml);
ok('renameItem: переименован элемент и его служебные узлы (' + r.renamed.length + '), дети на месте, форма валидна');
const added = big.indexOf('SearchStringAddition');
assert(/<AdditionSource>[\s\S]*?<Item>ТаблицаПозиции<\/Item>/.test(r.xml) === /<AdditionSource>/.test(big));
ok('renameItem: AdditionSource/Item следует за новым именем');

// the only differences are the renamed names
const diffChars = r.edits.reduce((s, e) => s + (e.end - e.start), 0);
assert(r.xml.length - big.length === r.edits.reduce((s, e) => s + e.text.length - (e.end - e.start), 0));
assert(diffChars < 400);
ok('renameItem: файл меняется только в местах имён');

// ---- validation
assert.throws(() => X.renameItem(big, { name: 'Номер', newName: 'Дата' }), /уже есть/);
assert.throws(() => X.renameItem(big, { name: 'Номер', newName: '1abc' }), /не годится/);
// an item may carry the name of an attribute or of a command: those are other spaces
const asAttr = X.renameItem(big, { name: 'ТаблицаТовары', newName: 'Товары' });
assert(asAttr.xml.includes('<Table name="Товары"') && asAttr.xml.includes('<Attribute name="Товары"'), 'таблица названа как реквизит');
assert.strictEqual(errorsOf(asAttr.xml), errorsOf(big)); assert(parses(asAttr.xml));
assert(X.renameItem(big, { name: 'КнопкаОтчет', newName: 'СформироватьОтчет' }).xml.includes('<Button name="СформироватьОтчет"'), 'кнопка названа как команда');
assert(X.renameAttribute(big, { name: 'Товары', newName: 'Номер' }).xml.includes('<Attribute name="Номер"'), 'реквизит назван как элемент');
assert(X.renameCommand(big, { name: 'СформироватьОтчет', newName: 'КнопкаОтчет' }).xml.includes('<Command name="КнопкаОтчет"'), 'команда названа как кнопка');
assert.throws(() => X.renameAttribute(big, { name: 'Товары', newName: 'Объект' }), /реквизит/, 'а среди реквизитов имя занято');
const extForm = fs.readFileSync(path.join(__dirname, 'FormExt.xml'), 'utf8');
assert.throws(() => X.renameCommand(extForm, { name: 'РасшКоманда', newName: 'СформироватьОтчет' }), /команда «СформироватьОтчет»/, 'среди команд имя занято');
assert.throws(() => X.renameItem(big, { name: 'НетТакого', newName: 'Х' }), /Не удалось/);
assert.throws(() => X.renameItem(big, { name: 'Номер', newName: 'Номер Два' }), /не годится/);
assert.doesNotThrow(() => X.renameItem(big, { name: 'Номер', newName: 'Номер' }), 'то же имя — не конфликт');
ok('renameItem: отказы на занятое в своём пространстве имя, недопустимое имя и отсутствующий элемент; совпадение с реквизитом или командой допустимо');

// ---- rename attribute: paths follow, columns and other names do not
r = X.renameAttribute(big, { name: 'Товары', newName: 'Позиции' });
assert(r.xml.includes('<Attribute name="Позиции" id="2">'));
assert(r.xml.includes('<DataPath>Позиции</DataPath>') && r.xml.includes('<DataPath>Позиции.НомерСтроки</DataPath>') && r.xml.includes('<DataPath>Позиции.Номенклатура</DataPath>'));
assert(r.xml.includes('<DataPath>Объект.Number</DataPath>'), 'пути других реквизитов не тронуты');
assert(r.xml.includes('<Column name="Номенклатура" id="2">'), 'имена колонок не тронуты');
assert.strictEqual(r.references, 4);
assert(!/<DataPath>Товары/.test(r.xml));
assert(parses(r.xml));
ok('renameAttribute: имя и все пути к данным (' + r.references + ' ссылки), колонки и чужие пути не тронуты');
const men = X.mentions(r.xml, 'Товары');
assert(men.length >= 1 && men.every((m) => m.line > 0 && m.text));
assert(!men.some((m) => /DataPath/.test(m.text)));
ok('mentions: остались только непереписанные упоминания (' + men.length + '), с номерами строк');

// ---- rename command
r = X.renameCommand(big, { name: 'СформироватьОтчет', newName: 'Отчёт' });
assert(r.xml.includes('<Command name="Отчёт" id="1">') && r.xml.includes('<CommandName>Form.Command.Отчёт</CommandName>'));
assert(r.xml.includes('<Action>СформироватьОтчетВыполнить</Action>'), 'имя процедуры не меняется');
assert.strictEqual(r.references, 1);
assert(parses(r.xml));
ok('renameCommand: имя и CommandName кнопок; процедура-обработчик остаётся');

// ---- the worst case: a table and its attribute have the same name
const dup = `<?xml version="1.0" encoding="UTF-8"?>
<Form xmlns="http://v8.1c.ru/8.3/xcf/logform" xmlns:v8="http://v8.1c.ru/8.1/data/core" version="2.17">
\t<ChildItems>
\t\t<Table name="Товары" id="1">
\t\t\t<DataPath>Товары</DataPath>
\t\t\t<ContextMenu name="ТоварыКонтекстноеМеню" id="2"/>
\t\t\t<AutoCommandBar name="ТоварыКоманднаяПанель" id="3">
\t\t\t\t<ChildItems>
\t\t\t\t\t<Button name="ТоварыДобавить" id="30"/>
\t\t\t\t</ChildItems>
\t\t\t</AutoCommandBar>
\t\t\t<SearchStringAddition name="ТоварыСтрокаПоиска" id="4">
\t\t\t\t<AdditionSource>
\t\t\t\t\t<Item>Товары</Item>
\t\t\t\t\t<Type>SearchStringRepresentation</Type>
\t\t\t\t</AdditionSource>
\t\t\t</SearchStringAddition>
\t\t\t<ChildItems>
\t\t\t\t<InputField name="ТоварыНоменклатура" id="5">
\t\t\t\t\t<DataPath>Товары.Номенклатура</DataPath>
\t\t\t\t</InputField>
\t\t\t</ChildItems>
\t\t</Table>
\t</ChildItems>
\t<Attributes>
\t\t<Attribute name="Товары" id="1">
\t\t\t<Columns>
\t\t\t\t<Column name="Номенклатура" id="1"/>
\t\t\t</Columns>
\t\t</Attribute>
\t</Attributes>
</Form>
`;
const dupLine = dup.split('\n').findIndex((l) => l.includes('<Table name="Товары"')) + 1;
let a = X.renameItem(dup, { name: 'Товары', newName: 'Позиции', line: dupLine });
assert(a.xml.includes('<Table name="Позиции" id="1">') && a.xml.includes('<Attribute name="Товары" id="1">'), 'реквизит остался');
assert(a.xml.includes('name="ПозицииКонтекстноеМеню"') && a.xml.includes('name="ПозицииКоманднаяПанель"') && a.xml.includes('name="ПозицииСтрокаПоиска"'));
assert(a.xml.includes('name="ТоварыДобавить"') && a.xml.includes('name="ТоварыНоменклатура"'), 'вложенные элементы не тронуты');
assert(a.xml.includes('<Item>Позиции</Item>'));
assert(a.xml.includes('<DataPath>Товары</DataPath>'), 'путь к реквизиту остался');
let b = X.renameAttribute(dup, { name: 'Товары', newName: 'Строки' });
assert(b.xml.includes('<Table name="Товары" id="1">') && b.xml.includes('<Attribute name="Строки" id="1">'), 'таблица осталась');
assert(b.xml.includes('<DataPath>Строки</DataPath>') && b.xml.includes('<DataPath>Строки.Номенклатура</DataPath>'));
const noLine = X.renameItem(dup, { name: 'Товары', newName: 'Х' });
assert(noLine.xml.includes('<Table name="Х"') && noLine.xml.includes('<Attribute name="Товары"'), 'элемент ищется только среди ChildItems, реквизит не задевается и без номера строки');
ok('одинаковые имена у таблицы и реквизита: переименование трогает только нужное');

// ---- speed on the big form
let t = Date.now();
X.renameItem(huge, { name: 'Группа30', newName: 'ГруппаТридцать' });
const tRename = Date.now() - t; t = Date.now();
const hh = X.scanHandlers(huge); const tScan = Date.now() - t;
assert(tRename < 400 && tScan < 400 && hh.length === 60 * 4, `rename ${tRename} мс, scan ${tScan} мс, обработчиков ${hh.length}`);
ok(`форма на 1500 элементов: переименование ${tRename} мс, разбор обработчиков ${tScan} мс (${hh.length})`);


// ---- metadata: object descriptor, form attributes, data paths, type spelling
const doc = `<?xml version="1.0" encoding="UTF-8"?>
<MetaDataObject xmlns="http://v8.1c.ru/8.3/MDClasses" xmlns:v8="http://v8.1c.ru/8.1/data/core">
\t<Document uuid="1">
\t\t<Properties><Name>Заявка</Name><Synonym/></Properties>
\t\t<ChildObjects>
\t\t\t<Attribute uuid="2"><Properties><Name>Контрагент</Name><Type><v8:Type>cfg:CatalogRef.Контрагенты</v8:Type></Type></Properties></Attribute>
\t\t\t<Attribute uuid="3"><Properties><Name>Сумма</Name></Properties></Attribute>
\t\t\t<TabularSection uuid="4">
\t\t\t\t<Properties><Name>Товары</Name></Properties>
\t\t\t\t<ChildObjects>
\t\t\t\t\t<Attribute uuid="5"><Properties><Name>Номенклатура</Name></Properties></Attribute>
\t\t\t\t\t<Attribute uuid="6"><Properties><Name>Количество</Name></Properties></Attribute>
\t\t\t\t</ChildObjects>
\t\t\t</TabularSection>
\t\t\t<Form>ФормаДокумента</Form>
\t\t</ChildObjects>
\t</Document>
</MetaDataObject>`;
const op = X.objectPaths(doc);
assert.strictEqual(op.kind, 'Document'); assert.strictEqual(op.name, 'Заявка');
assert.deepStrictEqual(op.standard, ['Ref', 'DeletionMark', 'Date', 'Number', 'Posted']);
assert.deepStrictEqual(op.attrs, ['Контрагент', 'Сумма']);
assert.deepStrictEqual(op.tabular, [{ name: 'Товары', attrs: ['Номенклатура', 'Количество'] }]);
const cat = X.objectPaths('<MetaDataObject><Catalog><Properties><Name>К</Name><Hierarchical>true</Hierarchical><HierarchyType>HierarchyFoldersAndItems</HierarchyType><Owners><xr:Item>Catalog.Х</xr:Item></Owners></Properties><ChildObjects/></Catalog></MetaDataObject>');
assert.deepStrictEqual(cat.standard, ['Ref', 'DeletionMark', 'Code', 'Description', 'Parent', 'IsFolder', 'Owner']);
assert.strictEqual(X.objectPaths(''), null);
assert.strictEqual(X.objectPaths('<MetaDataObject/>'), null);
ok('objectPaths: вид, стандартные реквизиты, реквизиты и табличные части; иерархия и владелец справочника');

const fa = X.formAttributes(big);
assert.deepStrictEqual(fa.map((a) => [a.name, a.main, a.columns.join(',')]), [['Объект', true, ''], ['Товары', false, 'НомерСтроки,Номенклатура,Количество']]);
assert.strictEqual(fa[0].type, 'cfg:DocumentObject.Заявка');
const fe = X.formAttributes(fs.readFileSync(path.join(__dirname, 'FormExt.xml'), 'utf8'));
assert.deepStrictEqual(fe.map((a) => a.name), ['Объект', 'Товары'], 'атрибуты снимка BaseForm не дублируются');
ok('formAttributes: реквизиты формы, главный, колонки таблиц; снимок BaseForm пропускается');

const paths = X.dataPaths(fa, op);
['Объект', 'Товары', 'Товары.Номенклатура', 'Объект.Number', 'Объект.Date', 'Объект.Контрагент', 'Объект.Товары', 'Объект.Товары.Количество'].forEach((x) => assert(paths.includes(x), x));
assert(!paths.includes('Товары.Контрагент') && !paths.includes('Объект.Номенклатура'));
assert.strictEqual(new Set(paths).size, paths.length, 'без повторов');
assert.deepStrictEqual(X.dataPaths(fa, null).filter((p) => /^Объект\./.test(p)), [], 'без дескриптора — только реквизиты формы');
ok('dataPaths: реквизиты формы, колонки, реквизиты и табличные части главного реквизита');

assert.strictEqual(X.typeSpelling('СправочникСсылка.Контрагенты'), 'CatalogRef.Контрагенты');
assert.strictEqual(X.typeSpelling('ДокументОбъект.Заявка'), 'DocumentObject.Заявка');
assert.strictEqual(X.typeSpelling('СправочникСсылка.А | ДокументСсылка.Б'), 'CatalogRef.А|DocumentRef.Б');
assert.strictEqual(X.typeSpelling('ОпределяемыйТип.Номенклатура'), 'DefinedType.Номенклатура');
assert.strictEqual(X.typeSpelling('ТаблицаЗначений'), 'ValueTable');
assert.strictEqual(X.typeSpelling('Строка(100)'), 'Строка(100)'); assert.strictEqual(X.typeSpelling('CatalogRef.Уже'), 'CatalogRef.Уже');
ok('typeSpelling: русские виды метаданных переводятся в XML-имена, остальное не трогается');
assert(X.META_KINDS.length === 10 && X.META_KINDS.every((k) => k.folder && k.refRu && k.ref));

// ---- procedures
assert.deepStrictEqual(X.procedureNames('&НаКлиенте\nПроцедура А(Х)\nКонецПроцедуры\n// Процедура Б()\nФункция В() Экспорт\nКонецФункции'), ['А', 'В']);
ok('procedureNames');
console.log('XMLTEXT PASSED');
