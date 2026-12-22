/* test/FormExt.xml — an adopted form of an extension: the extension's own part with call types
 * plus the <BaseForm> snapshot of the borrowed form. Built from FormBig.xml. */
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const w = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' }).window;
for (const f of ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit'])
  w.eval(fs.readFileSync(path.join(__dirname, '../core', f + '.js'), 'utf8'));
const big = fs.readFileSync(path.join(__dirname, 'FormBig.xml'), 'utf8');
const open = big.indexOf('>\n', big.indexOf('<Form ')) + 2;
const close = big.lastIndexOf('</Form>');
const body = big.slice(open, close);
const snapshot = '\t<BaseForm version="2.17">\n' + body.split('\n').map((l) => (l ? '\t' + l : l)).join('\n') + '\t</BaseForm>\n';

let main = big;
const sub = (a, b) => { if (!main.includes(a)) throw new Error('нет фрагмента: ' + a); main = main.replace(a, b); };
sub('<Event name="OnOpen">ПриОткрытии</Event>', '<Event name="OnOpen" callType="After">Расш1_ПриОткрытииПосле</Event>');
sub('<Event name="OnChange">НомерПриИзменении</Event>', '<Event name="OnChange" callType="After">Расш1_НомерПриИзмененииПосле</Event>');
sub('<Event name="OnChange">ПокупательПриИзменении</Event>', '<Event name="OnChange" callType="Before">Расш1_ПокупательПриИзмененииПеред</Event>');
sub('<Action>СформироватьОтчетВыполнить</Action>', '<Action callType="Before">Расш1_СформироватьОтчетПеред</Action>');
// the extension's own element and command: plain handlers, no call type
let x = main;
x = w.FormEdit.addElement(x, { element: 'РасшПоле', kind: 'InputField', into: 'ГруппаПраво' }).xml;
x = w.FormEdit.setProperties(x, { element: 'РасшПоле', properties: { DataPath: 'Объект.РасшРеквизит', Title: 'Расш. поле' } }).xml;
x = w.FormEdit.setEvent(x, { element: 'РасшПоле', event: 'OnChange', handler: 'Расш1_РасшПолеПриИзменении' }).xml;
x = w.FormEdit.setCommand(x, { name: 'РасшКоманда', action: 'Расш1_РасшКомандаВыполнить' }).xml;
const end = x.lastIndexOf('</Form>');
fs.writeFileSync(path.join(__dirname, 'FormExt.xml'), x.slice(0, end) + snapshot + x.slice(end));
console.log('FormExt.xml', fs.statSync(path.join(__dirname, 'FormExt.xml')).size, 'bytes');
