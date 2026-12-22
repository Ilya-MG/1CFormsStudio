/* test/FormHuge.xml — a large document form (≈1500 elements, ≈4500 named nodes) for performance work. */
const fs = require('fs'), path = require('path');
const head = fs.readFileSync(path.join(__dirname, 'FormBig.xml'), 'utf8').split('\n').slice(0, 2).join('\n');
const ns = head.match(/<Form [^>]*>/)[0];
let id = 100, out = [];
const T = (n) => '\t'.repeat(n);
const ml = (t, d) => `${T(d)}<Title>\n${T(d + 1)}<v8:item>\n${T(d + 2)}<v8:lang>ru</v8:lang>\n${T(d + 2)}<v8:content>${t}</v8:content>\n${T(d + 1)}</v8:item>\n${T(d)}</Title>`;
const GROUPS = 60, FIELDS = 24;
out.push('<?xml version="1.0" encoding="UTF-8"?>', ns);
out.push('\t<AutoCommandBar name="ФормаКоманднаяПанель" id="-1"/>', '\t<ChildItems>');
for (let g = 1; g <= GROUPS; g++) {
  out.push(`\t\t<UsualGroup name="Группа${g}" id="${id++}">`, ml('Группа ' + g, 3), '\t\t\t<Group>Vertical</Group>', `\t\t\t<ExtendedTooltip name="Группа${g}РасширеннаяПодсказка" id="${id++}"/>`, '\t\t\t<ChildItems>');
  for (let f = 1; f <= FIELDS; f++) {
    const nm = `Поле${g}_${f}`;
    out.push(`\t\t\t\t<InputField name="${nm}" id="${id++}">`, `\t\t\t\t\t<DataPath>Объект.Реквизит${g}_${f}</DataPath>`, ml('Реквизит ' + g + '.' + f, 5), `\t\t\t\t\t<ContextMenu name="${nm}КонтекстноеМеню" id="${id++}"/>`, `\t\t\t\t\t<ExtendedTooltip name="${nm}РасширеннаяПодсказка" id="${id++}"/>`);
    if (f % 6 === 0) out.push('\t\t\t\t\t<Events>', `\t\t\t\t\t\t<Event name="OnChange">${nm}ПриИзменении</Event>`, '\t\t\t\t\t</Events>');
    out.push('\t\t\t\t</InputField>');
  }
  out.push('\t\t\t</ChildItems>', '\t\t</UsualGroup>');
}
out.push('\t</ChildItems>', '\t<Attributes>', '\t\t<Attribute name="Объект" id="1">', '\t\t\t<Type>', '\t\t\t\t<v8:Type>cfg:DocumentObject.Заявка</v8:Type>', '\t\t\t</Type>', '\t\t\t<MainAttribute>true</MainAttribute>', '\t\t</Attribute>', '\t</Attributes>', '</Form>', '');
fs.writeFileSync(path.join(__dirname, 'FormHuge.xml'), out.join('\n'));
console.log('FormHuge.xml', (fs.statSync(path.join(__dirname, 'FormHuge.xml')).size / 1024) | 0, 'KB;', GROUPS * (FIELDS + 1), 'items');
