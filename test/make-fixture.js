/* Builds test/FormBig.xml: a document form in Configurator format, made by the core's own editor. */
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const w = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' }).window;
for (const f of ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit', 'form-properties', 'form-validate'])
  w.eval(fs.readFileSync(path.join(__dirname, '../core', f + '.js'), 'utf8'));
const FE = w.FormEdit;
const ml = (t) => `<v8:item><v8:lang>ru</v8:lang><v8:content>${t}</v8:content></v8:item>`;
let xml = `<?xml version="1.0" encoding="UTF-8"?>
<Form xmlns="http://v8.1c.ru/8.3/xcf/logform" xmlns:app="http://v8.1c.ru/8.2/managed-application/core" xmlns:cfg="http://v8.1c.ru/8.1/data/enterprise/current-config" xmlns:dcscor="http://v8.1c.ru/8.1/data-composition-system/core" xmlns:dcssch="http://v8.1c.ru/8.1/data-composition-system/schema" xmlns:dcsset="http://v8.1c.ru/8.1/data-composition-system/settings" xmlns:ent="http://v8.1c.ru/8.1/data/enterprise" xmlns:lf="http://v8.1c.ru/8.2/managed-application/logform" xmlns:style="http://v8.1c.ru/8.1/data/ui/style" xmlns:sys="http://v8.1c.ru/8.1/data/ui/fonts/system" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:v8ui="http://v8.1c.ru/8.1/data/ui" xmlns:web="http://v8.1c.ru/8.1/data/ui/colors/web" xmlns:win="http://v8.1c.ru/8.1/data/ui/colors/windows" xmlns:xr="http://v8.1c.ru/8.3/xcf/readable" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="2.17">
\t<Title>
\t\t${ml('Заявка на декларирование')}
\t</Title>
\t<AutoCommandBar name="ФормаКоманднаяПанель" id="-1">
\t\t<ChildItems>
\t\t\t<Button name="ФормаЗаписатьИЗакрыть" id="1">
\t\t\t\t<Type>CommandBarButton</Type>
\t\t\t\t<CommandName>Form.StandardCommand.WriteAndClose</CommandName>
\t\t\t\t<ExtendedTooltip name="ФормаЗаписатьИЗакрытьРасширеннаяПодсказка" id="2"/>
\t\t\t</Button>
\t\t\t<Button name="ФормаЗаписать" id="3">
\t\t\t\t<Type>CommandBarButton</Type>
\t\t\t\t<CommandName>Form.StandardCommand.Write</CommandName>
\t\t\t\t<ExtendedTooltip name="ФормаЗаписатьРасширеннаяПодсказка" id="4"/>
\t\t\t</Button>
\t\t</ChildItems>
\t</AutoCommandBar>
\t<Events>
\t\t<Event name="OnOpen">ПриОткрытии</Event>
\t</Events>
\t<ChildItems>
\t\t<UsualGroup name="ГруппаШапка" id="5">
\t\t\t<Group>Horizontal</Group>
\t\t\t<ExtendedTooltip name="ГруппаШапкаРасширеннаяПодсказка" id="6"/>
\t\t</UsualGroup>
\t</ChildItems>
\t<Attributes>
\t\t<Attribute name="Объект" id="1">
\t\t\t<Type>
\t\t\t\t<v8:Type>cfg:DocumentObject.Заявка</v8:Type>
\t\t\t</Type>
\t\t\t<MainAttribute>true</MainAttribute>
\t\t\t<SavedData>true</SavedData>
\t\t</Attribute>
\t\t<Attribute name="Товары" id="2">
\t\t\t<Title>
\t\t\t\t${ml('Товары')}
\t\t\t</Title>
\t\t\t<Type>
\t\t\t\t<v8:Type>v8:ValueTable</v8:Type>
\t\t\t</Type>
\t\t\t<Columns>
\t\t\t\t<Column name="НомерСтроки" id="1">
\t\t\t\t\t<Type>
\t\t\t\t\t\t<v8:Type>xs:decimal</v8:Type>
\t\t\t\t\t\t<v8:NumberQualifiers><v8:Digits>5</v8:Digits><v8:FractionDigits>0</v8:FractionDigits><v8:AllowedSign>Nonnegative</v8:AllowedSign></v8:NumberQualifiers>
\t\t\t\t\t</Type>
\t\t\t\t</Column>
\t\t\t\t<Column name="Номенклатура" id="2">
\t\t\t\t\t<Type>
\t\t\t\t\t\t<v8:Type>xs:string</v8:Type>
\t\t\t\t\t\t<v8:StringQualifiers><v8:Length>100</v8:Length><v8:AllowedLength>Variable</v8:AllowedLength></v8:StringQualifiers>
\t\t\t\t\t</Type>
\t\t\t\t</Column>
\t\t\t\t<Column name="Количество" id="3">
\t\t\t\t\t<Type>
\t\t\t\t\t\t<v8:Type>xs:decimal</v8:Type>
\t\t\t\t\t\t<v8:NumberQualifiers><v8:Digits>15</v8:Digits><v8:FractionDigits>3</v8:FractionDigits><v8:AllowedSign>Any</v8:AllowedSign></v8:NumberQualifiers>
\t\t\t\t\t</Type>
\t\t\t\t</Column>
\t\t\t</Columns>
\t\t</Attribute>
\t</Attributes>
\t<Commands>
\t\t<Command name="СформироватьОтчет" id="1">
\t\t\t<Title>
\t\t\t\t${ml('Сформировать отчёт')}
\t\t\t</Title>
\t\t\t<Action>СформироватьОтчетВыполнить</Action>
\t\t</Command>
\t</Commands>
</Form>
`;
const add = (el, kind, where, props) => {
  xml = FE.addElement(xml, Object.assign({ element: el, kind }, where)).xml;
  if (props) xml = FE.setProperties(xml, { element: el, properties: props }).xml;
};
add('ГруппаЛево', 'UsualGroup', { into: 'ГруппаШапка' }, { Group: 'Vertical', ShowTitle: false, Representation: 'None' });
add('Покупатель', 'InputField', { into: 'ГруппаЛево' }, { DataPath: 'Объект.Покупатель', Title: 'Покупатель' });
add('ЗаказПокупателя', 'InputField', { into: 'ГруппаЛево' }, { DataPath: 'Объект.ЗаказПокупателя', Title: 'Заказ покупателя' });
add('НомерПапки', 'InputField', { into: 'ГруппаЛево' }, { DataPath: 'Объект.НомерПапки', Title: '№ папки' });
add('ГруппаПраво', 'UsualGroup', { into: 'ГруппаШапка' }, { Group: 'Vertical', ShowTitle: false, Representation: 'None' });
add('Номер', 'InputField', { into: 'ГруппаПраво' }, { DataPath: 'Объект.Number', Title: 'Номер', Width: 12 });
add('Дата', 'InputField', { into: 'ГруппаПраво' }, { DataPath: 'Объект.Date', Title: 'от', Width: 18 });
add('Проведен', 'CheckBoxField', { into: 'ГруппаПраво' }, { DataPath: 'Объект.Проведен', Title: 'Проведён' });
add('Страницы', 'Pages', { into: 'Form' });
add('СтраницаДанные', 'Page', { into: 'Страницы' }, { Title: 'Данные заявки' });
add('СтраницаДокументы', 'Page', { into: 'Страницы' }, { Title: 'Товарно-транспортные документы' });
add('ПояснениеДТ', 'LabelDecoration', { into: 'СтраницаДокументы' }, { Title: 'Если в одной ДТ находятся товары по нескольким заказам, нужно заполнить упаковочный.' });
add('ТаблицаТовары', 'Table', { into: 'СтраницаДанные' }, { DataPath: 'Товары' });
add('ТаблицаТоварыНомер', 'InputField', { into: 'ТаблицаТовары' }, { DataPath: 'Товары.НомерСтроки', Title: 'N' });
add('ТаблицаТоварыНоменклатура', 'InputField', { into: 'ТаблицаТовары' }, { DataPath: 'Товары.Номенклатура', Title: 'Номенклатура' });
add('ТаблицаТоварыКоличество', 'InputField', { into: 'ТаблицаТовары' }, { DataPath: 'Товары.Количество', Title: 'Количество' });
add('КнопкаОтчет', 'Button', { into: 'СтраницаДанные' }, { CommandName: 'Form.Command.СформироватьОтчет' });
xml = FE.setEvent(xml, { element: 'Номер', event: 'OnChange', handler: 'НомерПриИзменении' }).xml;
xml = FE.setEvent(xml, { element: 'Покупатель', event: 'OnChange', handler: 'ПокупательПриИзменении' }).xml;
fs.writeFileSync(path.join(__dirname, 'FormBig.xml'), xml);
console.log('FormBig.xml', xml.length, 'bytes,', xml.split('\n').length, 'lines');
const v = w.FormValidate.validateForm(xml, {});
console.log('validate: errors', v.errors.length, 'warnings', v.warnings.length, v.errors.concat(v.warnings).slice(0, 4).map(x => '\n  - ' + x.message).join(''));
