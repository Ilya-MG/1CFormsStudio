/* extension.js against a fake VS Code and a real (temporary) configuration dump. */
const Module = require('module'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const vs = require('./fake-vscode');
const orig = Module._load;
Module._load = function (req, ...a) { return req === 'vscode' ? vs : orig.call(this, req, ...a); };
const ext = require('../extension.js');
let n = 0; const ok = (t) => console.log('ok', ++n, t);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await wait(20); } throw new Error('timeout'); };

(async () => {
  // a configuration dump: Configuration.xml, Documents/Заявка.xml (object descriptor), the form and its module
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const formDir = path.join(root, 'Documents', 'Заявка', 'Forms', 'ФормаДокумента', 'Ext');
  fs.mkdirSync(formDir, { recursive: true });
  fs.mkdirSync(path.join(formDir, 'Form'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Configuration.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<MetaDataObject xmlns="http://v8.1c.ru/8.3/MDClasses"><Configuration><Properties><NamePrefix>Расш1_</NamePrefix></Properties></Configuration></MetaDataObject>');
  fs.writeFileSync(path.join(root, 'Documents', 'Заявка.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<MetaDataObject xmlns="http://v8.1c.ru/8.3/MDClasses"><Document><Properties><Name>Заявка</Name></Properties></Document></MetaDataObject>');
  // objects of the configuration: only the file names matter for the hints
  const meta = (folder, name, dir) => { fs.mkdirSync(path.join(root, folder), { recursive: true }); fs.writeFileSync(path.join(root, folder, name + '.xml'), '<MetaDataObject/>'); if (dir) fs.mkdirSync(path.join(root, folder, name, 'Forms'), { recursive: true }); };
  meta('Catalogs', 'Контрагенты', true); meta('Enums', 'Состояния'); meta('DefinedTypes', 'Номенклатура'); meta('Tasks', 'Поручение');
  const formFile = path.join(formDir, 'Form.xml');
  fs.copyFileSync(path.join(__dirname, 'FormBig.xml'), formFile);
  const modulePath = path.join(formDir, 'Form', 'Module.bsl');
  fs.writeFileSync(modulePath, '&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\n\t// ...\nКонецПроцедуры\n\n// Процедура Закомментирована(Х)\nФункция Служебная() Экспорт\nКонецФункции\n');

  assert.deepStrictEqual(ext._test.procedureNames(fs.readFileSync(modulePath, 'utf8')), ['ПриОткрытии', 'Служебная']);
  ok('procedureNames: русские Процедура/Функция, закомментированные игнорируются');

  const ctx = Object.freeze({ extensionUri: vs.Uri.file(path.resolve(__dirname, '..')), extensionPath: path.resolve(__dirname, '..'), subscriptions: [], globalStorageUri: vs.Uri.file(path.join(root, '.storage')) });
  ext.activate(ctx);
  assert(vs._commands.has('onecFormsStudio.open') && vs._commands.has('onecFormsStudio.rebuildDictionary'));
  ok('activate: команды зарегистрированы');

  await vs._commands.get('onecFormsStudio.open')(vs.Uri.file(formFile));
  const panel = vs._log.panels[0];
  assert.match(panel.title, /ФормаДокумента/);
  assert.match(panel.webview.html, /Content-Security-Policy[^>]*script-src 'nonce-/);
  assert(!/'unsafe-eval'/.test(panel.webview.html), 'без unsafe-eval');
  assert((panel.webview.html.match(/<script nonce=/g) || []).length === 10, 'скриптов ядра и оболочки: 10');
  assert(/<base href="vscode-webview:[^"]*\/core\/">/.test(panel.webview.html), '<base> должен оканчиваться на /core/');
  ok('webview: CSP с nonce, без unsafe-eval, <base> на core/, 10 скриптов');

  panel.send({ type: 'ready' });
  const load = await until(() => panel.posted.find((m) => m.type === 'load'));
  assert.strictEqual(load.xml, fs.readFileSync(formFile, 'utf8'));
  assert.strictEqual(load.version, 1);
  assert.strictEqual(load.formName, 'ФормаДокумента');
  assert.strictEqual(load.eol, '\n');
  assert(load.context && typeof load.context === 'object');
  assert.strictEqual(load.context.namePrefix, 'Расш1_', 'префикс расширения из Configuration.xml');
  ok('ready → load с текстом формы, версией, контекстом конфигурации и префиксом расширения');
  const metaMsg = await until(() => panel.posted.find((m) => m.type === 'metadata'));
  ['СправочникСсылка.Контрагенты', 'СправочникОбъект.Контрагенты', 'ДокументСсылка.Заявка', 'ДокументОбъект.Заявка', 'ПеречислениеСсылка.Состояния', 'ОпределяемыйТип.Номенклатура', 'ЗадачаСсылка.Поручение']
    .forEach((x) => assert(metaMsg.types.includes(x), 'нет ' + x + ' среди ' + metaMsg.types.join(',')));
  assert(!metaMsg.types.some((x) => /ПеречислениеОбъект|ОпределяемыйТипОбъект|\.Forms|Контрагенты\./.test(x)), 'у перечислений и определяемых типов нет объектных типов, папки не считаются');
  assert.deepStrictEqual(metaMsg.types.slice().sort((a, b) => a.localeCompare(b, 'ru')), metaMsg.types, 'список отсортирован');
  ok('метаданные: типы ссылок и объектов по именам файлов папок конфигурации (Справочники, Документы, Перечисления, Определяемые типы…)');
  const procs = await until(() => panel.posted.find((m) => m.type === 'procs'));
  assert.deepStrictEqual(procs.procs, ['ПриОткрытии', 'Служебная']); assert.strictEqual(procs.hasModule, true);
  ok('процедуры модуля формы переданы');
  const dict = await until(() => panel.posted.find((m) => m.type === 'dictionary'));
  assert(dict.kinds && dict.kinds.InputField && dict.files === 1, 'словарь из формы конфигурации');
  assert(fs.readdirSync(path.join(root, '.storage')).some((f) => /^dict-.*\.json$/.test(f)));
  ok('словарь свойств построен по выгрузке и закэширован');

  // apply: matching version → document changes, ack with the new version
  const doc = vs._docs.get(formFile);
  const text = doc.getText();
  const at = text.indexOf('<Width>12</Width>') + '<Width>'.length;
  panel.posted.length = 0;
  panel.send({ type: 'apply', baseVersion: 1, requestId: 7, edits: [{ start: at, end: at + 2, text: '33' }] });
  const ack = await until(() => panel.posted.find((m) => m.type === 'ack'));
  assert.strictEqual(ack.ok, true); assert.strictEqual(ack.requestId, 7); assert.strictEqual(ack.version, 2);
  assert(doc.getText().includes('<Width>33</Width>') && !doc.getText().includes('<Width>12</Width>'));
  assert(!panel.posted.some((m) => m.type === 'load'), 'своя правка не вызывает перезагрузку webview');
  assert(panel.posted.some((m) => m.type === 'dirty' && m.dirty === true));
  ok('apply: правка применена, ack с версией, без эха load, dirty=true');

  // apply with a stale version: nothing is written, webview is resynchronised
  panel.posted.length = 0;
  panel.send({ type: 'apply', baseVersion: 1, requestId: 8, edits: [{ start: 0, end: 1, text: 'X' }] });
  const reload = await until(() => panel.posted.find((m) => m.type === 'load'));
  assert.strictEqual(reload.version, 2); assert(!doc.getText().startsWith('X'));
  ok('apply со старой версией отклонён, webview получает актуальный текст');

  // typing in the text editor reaches the webview
  panel.posted.length = 0;
  await vs.workspace.applyEdit(Object.assign(new vs.WorkspaceEdit(), {}), null);
  const we = new vs.WorkspaceEdit(); we.insert(doc.uri, new vs.Position(0, 0), '');
  we.replace(doc.uri, new vs.Range(doc.positionAt(at), doc.positionAt(at + 2)), '44');
  await vs.workspace.applyEdit(we);
  const sync = await until(() => panel.posted.find((m) => m.type === 'load'));
  assert(sync.xml.includes('<Width>44</Width>'));
  ok('правка в текстовом редакторе → webview перечитывает форму');

  // handlers: existing → no change to the module; missing → stub appended once
  panel.send({ type: 'openHandler', handler: 'ПриОткрытии', stub: '&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\nКонецПроцедуры\n' });
  await until(() => vs._log.shown.some((e) => e.document.uri.fsPath === modulePath));
  const mdoc = vs._docs.get(modulePath);
  assert.strictEqual((mdoc.getText().match(/Процедура ПриОткрытии/g) || []).length, 1);
  ok('openHandler: существующая процедура открывается без дублирования');
  const stub = '&НаКлиенте\nПроцедура НомерПриИзменении(Элемент)\n\t\n\t// Вставить содержимое обработчика.\n\t\nКонецПроцедуры\n';
  panel.send({ type: 'openHandler', handler: 'НомерПриИзменении', stub });
  await until(() => /Процедура НомерПриИзменении/.test(mdoc.getText()));
  panel.send({ type: 'openHandler', handler: 'НомерПриИзменении', stub });
  await wait(150);
  assert.strictEqual((mdoc.getText().match(/Процедура НомерПриИзменении/g) || []).length, 1);
  assert(mdoc.getText().includes('КонецФункции\n\n&НаКлиенте'), 'пустая строка перед новой процедурой');
  assert(vs._log.revealed.length >= 2);
  ok('openHandler: отсутствующая процедура создаётся один раз, курсор на ней');

  // module absent: created
  fs.unlinkSync(modulePath); vs._docs.delete(modulePath);
  panel.send({ type: 'openHandler', handler: 'ПриОткрытии', stub: '&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\nКонецПроцедуры\n' });
  await until(() => fs.existsSync(modulePath));
  await until(() => vs._docs.has(modulePath) && /Процедура ПриОткрытии/.test(vs._docs.get(modulePath).getText()));
  ok('openHandler: нет Module.bsl — файл создаётся вместе с процедурой');

  // reveal + diagnostics + save
  panel.send({ type: 'revealXml', line: 12 });
  await until(() => vs._log.shown.some((e) => e.selection && e.document === doc && e.selection.start.line === 11));
  panel.send({ type: 'problems', list: [{ severity: 'error', message: 'X', line: 5, code: 'c1' }, { severity: 'warning', message: 'Y', line: 9999 }] });
  const diags = vs._log.diagnostics.get(formFile);
  assert.strictEqual(diags.length, 2); assert.strictEqual(diags[0].severity, 0); assert(diags[1].range.start.line < doc.lineCount);
  ok('revealXml ставит курсор на строку; problems → диагностики (строка за пределами зажимается)');
  panel.send({ type: 'save' });
  await until(() => doc.isDirty === false);
  panel.send({ type: 'undo' });
  await until(() => vs._log.executed.includes('undo'));
  ok('save и undo выполняются в документе');

  panel.dispose();
  assert.strictEqual(vs._log.diagnostics.has(formFile), false);
  ok('закрытие панели снимает диагностики');

  // placement settings and maximise
  assert.strictEqual(panel.column, vs.ViewColumn.Active, 'по умолчанию — вкладка в основной области');
  assert(vs._log.shown.filter((e) => e.opts && e.opts.viewColumn).every((e) => e.opts.viewColumn === panel.viewColumn), 'XML и модуль открываются в группе формы');
  vs.workspace._config.openIn = 'beside';
  await vs._commands.get('onecFormsStudio.open')(vs.Uri.file(formFile));
  const p2 = vs._log.panels[1];
  assert.strictEqual(p2.column, vs.ViewColumn.Beside, 'openIn=beside → отдельная колонка');
  vs._log.shown.length = 0;
  p2.send({ type: 'revealXml', line: 3 });
  await until(() => vs._log.shown.length);
  assert.strictEqual(vs._log.shown[0].opts.viewColumn, vs.ViewColumn.One, 'в режиме beside XML — в первой колонке');
  p2.send({ type: 'maximize' });
  await until(() => vs._log.executed.includes('workbench.action.toggleMaximizeEditorGroup'));
  ok('openIn: по умолчанию вкладка, beside — колонка рядом; кнопка «развернуть» (toggleMaximizeEditorGroup)');
  vs.workspace._config.maximizeOnOpen = true; vs.workspace._config.openIn = 'active';
  p2.dispose(); vs._log.executed.length = 0;
  await vs._commands.get('onecFormsStudio.open')(vs.Uri.file(formFile));
  await until(() => vs._log.executed.includes('workbench.action.toggleMaximizeEditorGroup'));
  ok('maximizeOnOpen разворачивает редактор сразу при открытии');

  // code lens over handlers in the module, jump back to the element, search in the module
  assert.strictEqual(vs.languages._lens.length, 1);
  assert.strictEqual(vs.languages._lens[0].sel.pattern, '**/Ext/Form/Module.bsl');
  assert(vs._commands.has('onecFormsStudio.revealElement'));
  const lensProvider = vs.languages._lens[0].p;
  const mdoc2 = await vs.workspace.openTextDocument(vs.Uri.file(modulePath));
  const addProc = new vs.WorkspaceEdit();
  addProc.insert(mdoc2.uri, mdoc2.positionAt(mdoc2.getText().length), '\n&НаКлиенте\nпроцедура номерприизменении(Элемент)\nКонецПроцедуры\n');
  await vs.workspace.applyEdit(addProc); // lower case on purpose: BSL does not tell the case apart
  let lenses = await lensProvider.provideCodeLenses(mdoc2);
  const titles = lenses.map((l) => l.command.title);
  assert(titles.some((x) => /Форма · ПриОткрытии/.test(x)), 'форма: ' + titles.join(' | '));
  assert(titles.some((x) => /Элемент «Номер» · ПриИзменении/.test(x)), 'элемент: ' + titles.join(' | '));
  const lensNum = lenses.find((l) => /Номер/.test(l.command.title));
  assert.strictEqual(lensNum.command.command, 'onecFormsStudio.revealElement');
  assert.deepStrictEqual(lensNum.command.arguments.slice(1), ['Номер', 'InputField']);
  assert.strictEqual(/номерприизменении/i.test(mdoc2.getText().split('\n')[lensNum.range.start.line]), true, 'линза стоит на строке процедуры (регистр не важен)');
  vs.workspace._config.codeLens = false;
  assert.deepStrictEqual(await lensProvider.provideCodeLenses(mdoc2), []);
  delete vs.workspace._config.codeLens;
  ok('CodeLens: «Форма · ПриОткрытии», «Элемент «Номер» · ПриИзменении» над нужными процедурами; отключается настройкой');

  // an extension's form: the call type is part of the lens
  const extDir = path.join(root, 'Documents', 'Заявка', 'Forms', 'ФормаРасш', 'Ext');
  fs.mkdirSync(path.join(extDir, 'Form'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'FormExt.xml'), path.join(extDir, 'Form.xml'));
  const extModule = path.join(extDir, 'Form', 'Module.bsl');
  fs.writeFileSync(extModule, '&НаКлиенте\nПроцедура Расш1_НомерПриИзмененииПосле(Элемент)\nКонецПроцедуры\n\n&НаКлиенте\nПроцедура Расш1_СформироватьОтчетПеред(Команда)\nКонецПроцедуры\n\n&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\nКонецПроцедуры\n');
  const extDoc = await vs.workspace.openTextDocument(vs.Uri.file(extModule));
  const extLenses = (await lensProvider.provideCodeLenses(extDoc)).map((l) => l.command.title);
  assert(extLenses.some((x) => /Элемент «Номер» · ПриИзменении \(После\)/.test(x)), extLenses.join(' | '));
  assert(extLenses.some((x) => /Команда «СформироватьОтчет» \(Перед\)/.test(x)), extLenses.join(' | '));
  assert(!extLenses.some((x) => /ПриОткрытии/.test(x) && !/Расш1/.test(x) && /Форма · ПриОткрытии$/.test(x)), 'процедура основы с таким же именем не привязывается к событию снимка BaseForm: ' + extLenses.join(' | '));
  ok('CodeLens формы расширения: тип вызова в подписи, обработчики из BaseForm не учитываются');

  const livePanel = vs._log.panels[vs._log.panels.length - 1];
  livePanel.posted.length = 0;
  await vs._commands.get('onecFormsStudio.revealElement')(vs.Uri.file(formFile), 'Номер', 'InputField');
  assert(livePanel.posted.some((m) => m.type === 'select' && m.name === 'Номер'));
  livePanel.dispose();
  const before = vs._log.panels.length;
  await vs._commands.get('onecFormsStudio.revealElement')(vs.Uri.file(formFile), 'СформироватьОтчет', 'Command');
  const np = vs._log.panels[before];
  assert(np, 'открыта новая панель');
  assert(!np.posted.some((m) => m.type === 'select'), 'select ждёт загрузки формы');
  np.send({ type: 'ready' });
  const sel = await until(() => np.posted.find((m) => m.type === 'select'));
  assert.deepStrictEqual([sel.name, sel.kind], ['СформироватьОтчет', 'Command']);
  assert(np.posted.findIndex((m) => m.type === 'load') < np.posted.findIndex((m) => m.type === 'select'), 'select приходит после load');
  ok('revealElement: на открытой панели — сразу; на новой — после загрузки формы');

  np.send({ type: 'findInModule', name: 'ПриОткрытии' });
  const mm = await until(() => np.posted.find((m) => m.type === 'moduleMentions'));
  assert(mm.hasModule && mm.hits.length >= 1 && mm.hits.every((x) => x.line > 0 && x.text), JSON.stringify(mm));
  vs._log.shown.length = 0;
  np.send({ type: 'openModuleAt', line: 2 });
  await until(() => vs._log.shown.length && vs._log.shown[0].selection);
  assert.strictEqual(vs._log.shown[0].selection.start.line, 1);
  ok('findInModule и openModuleAt: упоминания старого имени в модуле, переход на строку');
  np.dispose();

  // the check of every form of the configuration
  assert(vs._commands.has('onecFormsStudio.checkAllForms') && vs._commands.has('onecFormsStudio.clearCheck'));
  vs._found = [vs.Uri.file(path.join(root, 'Configuration.xml'))];
  vs._pick = 'Показать проблемы'; vs._log.executed.length = 0; vs._log.infos.length = 0;
  await vs._commands.get('onecFormsStudio.checkAllForms')();
  const checked = [...vs._log.diagnostics.keys()].filter((k) => /Form\.xml$/.test(k) && k !== formFile);
  assert(checked.length >= 1, 'диагностики по файлам форм: ' + checked.length + ' | предупреждения: ' + vs._log.warnings.slice(-3).join(' ; ') + ' | журнал: ' + vs._log.output.slice(-3).join(' ; ') + ' | ключи: ' + [...vs._log.diagnostics.keys()].join(','));
  assert(vs._log.infos.some((m) => /Проверено форм: \d+/.test(m)), vs._log.infos.join(' | '));
  assert(vs._log.output.some((l) => /Проверка форм/.test(l) && /Форм проверено/.test(l)));
  assert(vs._log.executed.includes('workbench.actions.view.problems'), 'кнопка «Показать проблемы» открывает панель');
  const anyDiag = vs._log.diagnostics.get(checked[0])[0];
  assert(anyDiag.source === '1C Forms Studio' && anyDiag.range.start.line >= 0 && anyDiag.message);
  await vs._commands.get('onecFormsStudio.clearCheck')();
  assert(![...vs._log.diagnostics.keys()].some((k) => k !== formFile && /Form\.xml$/.test(k) && vs._log.diagnostics.get(k) && vs._log.diagnostics.get(k).length), 'результаты проверки сняты');
  ok('проверка всех форм: прогресс, диагностики по файлам, сводка в журнале, кнопка «Показать проблемы», снятие результатов');
  vs._found = []; vs._pick = undefined; vs._log.warnings.length = 0;
  await vs._commands.get('onecFormsStudio.checkAllForms')();
  assert(vs._log.warnings.some((w) => /не найдена конфигурация/.test(w)));
  ok('без конфигурации в рабочей области — понятное сообщение');

  // not a form
  const other = path.join(root, 'x.xml'); fs.writeFileSync(other, '<a/>');
  await vs._commands.get('onecFormsStudio.open')(vs.Uri.file(other));
  assert(vs._log.warnings.some((w) => /не Form\.xml/.test(w)));
  ok('чужой XML отклоняется с понятным сообщением');
  console.log('HOST PASSED');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.stack || e.message); process.exit(1); });
