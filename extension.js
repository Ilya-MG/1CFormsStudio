'use strict';
/* 1C Forms Studio — host side.
 *
 * The form is drawn, parsed and edited by the shared preview core (core/*.js,
 * from BslEdit / 1C Form Viewer, MIT) running inside a webview. This file only
 * does what a webview cannot: read the configuration around the form, apply
 * the core's text edits to the open document (one undo step each) and work
 * with the form module. */

const vscode = require('vscode');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const FormContext = require('./core/form-context.js');
const Dictionary = require('./lib/dictionary.js');
const XmlText = require('./media/xmltext.js');
const FormCheck = require('./lib/formcheck.js');

const MAX_BYTES = 64 * 1024 * 1024;
const LOAD_DELAY_MS = 250;
const panels = new Map(); // document uri -> state
let diagnostics;
let checkDiagnostics;
let output; // ExtensionContext is frozen by VS Code: nothing may be attached to it

/* ---------- context of the configuration around the form ---------- */

function makeIo(storageDir) {
  const io = {
    exists: async (p) => { try { return (await fsp.stat(p)).isFile(); } catch { return false; } },
    readBytes: async (p, limit) => {
      try {
        const st = await fsp.stat(p);
        if (!st.isFile() || (limit > 0 && st.size > limit)) return null;
        return new Uint8Array(await fsp.readFile(p));
      } catch { return null; }
    },
    statMany: (ps) => Promise.all(ps.map(async (p) => {
      try { const s = await fsp.stat(p); return `${s.size}:${Math.floor(s.mtimeMs)}`; } catch { return null; }
    })),
    cacheGet: async (dir, key) => {
      if (!storageDir) return null;
      try { return await fsp.readFile(cacheFile(storageDir, dir, key), 'utf8'); } catch { return null; }
    },
    cachePut: async (dir, key, text) => {
      if (!storageDir) return;
      try {
        await fsp.mkdir(storageDir, { recursive: true });
        await fsp.writeFile(cacheFile(storageDir, dir, key), text, 'utf8');
      } catch { /* the cache is an optimisation only */ }
    },
  };
  io.existsMany = (ps) => Promise.all(ps.map((p) => io.exists(p)));
  io.readMany = (ps, limit) => Promise.all(ps.map((p) => io.readBytes(p, limit)));
  return io;
}
function cacheFile(storageDir, dir, key) {
  const h = crypto.createHash('sha1').update(String(dir) + '\0' + String(key)).digest('hex');
  return path.join(storageDir, h + '.cache');
}

/* The name prefix of an extension ("Расш1_") — handlers added by an extension are named with it. */
function namePrefixOf(formPath) {
  try {
    const root = Dictionary.configurationRoot(formPath);
    if (!root) return '';
    const m = /<NamePrefix>([^<]*)<\/NamePrefix>/.exec(fs.readFileSync(path.join(root, 'Configuration.xml'), 'utf8'));
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

async function resolveContext(state, text) {
  try {
    const ctx = await FormContext
      .createResolver(state.io, { maxBytes: MAX_BYTES, cache: state.ctxCache })
      .resolve(state.doc.uri.fsPath, text);
    ctx.namePrefix = namePrefixOf(state.doc.uri.fsPath);
    return ctx;
  } catch (error) {
    state.output.appendLine('Контекст конфигурации не собран: ' + (error && error.stack || error));
    return {};
  }
}

/* Where the XML and the form module open. As a tab of the same group when the form is a tab there
 * (switching between form and code is then a click on a tab); otherwise in the first column. */
function codeColumn(state) {
  return state.openIn === 'active' ? (state.panel.viewColumn || vscode.ViewColumn.One) : vscode.ViewColumn.One;
}

/* ---------- form module ---------- */

function modulePathOf(formXmlPath) {
  // …/Forms/<Name>/Ext/Form.xml -> …/Forms/<Name>/Ext/Form/Module.bsl
  return path.join(path.dirname(formXmlPath), 'Form', 'Module.bsl');
}
const PROC_RE = /^[ \t]*(?:Процедура|Функция|Procedure|Function)[ \t]+([\p{L}_][\p{L}\p{N}_]*)[ \t]*\(/gimu;
function procedureNames(text) {
  const out = [];
  let m;
  PROC_RE.lastIndex = 0;
  while ((m = PROC_RE.exec(text))) out.push(m[1]);
  return out;
}
async function readModule(modulePath) {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath === modulePath);
  if (open) return open.getText();
  try { return await fsp.readFile(modulePath, 'utf8'); } catch { return null; }
}
async function sendProcedures(state) {
  const text = await readModule(state.modulePath);
  state.panel.webview.postMessage({ type: 'procs', procs: text == null ? [] : procedureNames(text), hasModule: text != null });
}

async function showModuleAt(state, line) {
  const text = await readModule(state.modulePath);
  if (text == null) { vscode.window.showWarningMessage('Модуль формы не найден: ' + state.modulePath); return; }
  const mdoc = await vscode.workspace.openTextDocument(vscode.Uri.file(state.modulePath));
  const editor = await vscode.window.showTextDocument(mdoc, { viewColumn: codeColumn(state), preserveFocus: false, preview: false });
  const pos = new vscode.Position(Math.max(0, Math.min((Number(line) || 1) - 1, mdoc.lineCount - 1)), 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
}

/* After a rename: where the old name is still written in the form module. */
async function findInModule(state, name) {
  const text = await readModule(state.modulePath);
  state.panel.webview.postMessage({ type: 'moduleMentions', name, hasModule: text != null, hits: text == null ? [] : XmlText.mentions(text, name, 40) });
}

async function openHandler(state, msg) {
  const modulePath = state.modulePath;
  const uri = vscode.Uri.file(modulePath);
  let text = await readModule(modulePath);
  if (text == null) {
    await fsp.mkdir(path.dirname(modulePath), { recursive: true });
    await fsp.writeFile(modulePath, '', 'utf8');
    text = '';
  }
  const mdoc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(mdoc, { viewColumn: codeColumn(state), preserveFocus: false, preview: false });
  const find = () => {
    const re = new RegExp('^[ \\t]*(?:Процедура|Функция|Procedure|Function)[ \\t]+' + escapeRe(msg.handler) + '[ \\t]*\\(', 'imu');
    const m = re.exec(mdoc.getText());
    return m ? mdoc.positionAt(m.index + m[0].indexOf(msg.handler)) : null;
  };
  let pos = find();
  if (!pos && msg.stub) {
    const eol = mdoc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const body = String(msg.stub).replace(/\r?\n/g, eol);
    const tail = mdoc.getText();
    const lead = tail.length === 0 ? '' : (/\r?\n\r?\n$/.test(tail) ? '' : (/\r?\n$/.test(tail) ? eol : eol + eol));
    const edit = new vscode.WorkspaceEdit();
    edit.insert(uri, mdoc.positionAt(tail.length), lead + body);
    await vscode.workspace.applyEdit(edit);
    pos = find();
  }
  if (pos) {
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  }
  sendProcedures(state);
}
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------- property dictionary (learnt from the user's own forms) ---------- */

const DICT_TTL_MS = 7 * 24 * 3600 * 1000;
const dictBuilds = new Map(); // root -> Promise

function dictCacheFile(storageDir, root) {
  return path.join(storageDir, 'dict-' + crypto.createHash('sha1').update(root).digest('hex') + '.json');
}
async function loadDictionary(state, force) {
  const formPath = state.doc.uri.fsPath;
  const root = Dictionary.configurationRoot(formPath)
    || path.resolve(path.dirname(formPath), '..', '..', '..', '..'); // …/<Kind>/<Object>/Forms/<Form>/Ext -> the kind folder's parent
  const storage = state.storageDir;
  const file = storage ? dictCacheFile(storage, root) : null;
  if (file && !force) {
    try {
      const cached = JSON.parse(await fsp.readFile(file, 'utf8'));
      if (cached && cached.kinds && Date.now() - (cached.built || 0) < DICT_TTL_MS) return { dictionary: cached, root, cached: true };
    } catch { /* build below */ }
  }
  if (!dictBuilds.has(root)) {
    const limit = vscode.workspace.getConfiguration('onecFormsStudio').get('dictionarySampleSize', 1500);
    dictBuilds.set(root, Dictionary.build(root, { limit, ms: 25000 }).then(async (d) => {
      d.built = Date.now();
      if (file) {
        try { await fsp.mkdir(storage, { recursive: true }); await fsp.writeFile(file, JSON.stringify(d), 'utf8'); } catch { /* cache only */ }
      }
      return d;
    }).finally(() => dictBuilds.delete(root)));
  }
  return { dictionary: await dictBuilds.get(root), root, cached: false };
}
async function sendDictionary(state, force) {
  try {
    const r = await loadDictionary(state, force);
    if (!r.dictionary || !r.dictionary.files) {
      state.panel.webview.postMessage({ type: 'dictionary', kinds: null, files: 0, root: r.root });
      return;
    }
    state.panel.webview.postMessage({ type: 'dictionary', kinds: r.dictionary.kinds, files: r.dictionary.files, root: r.root, cached: r.cached });
  } catch (e) {
    state.output.appendLine('Словарь свойств не построен: ' + (e && e.stack || e));
  }
}

/* ---------- metadata types for the hints ---------- */

/* The names of the objects of every configuration in the workspace, as types an attribute can have
 * ("СправочникСсылка.Контрагенты"). They come from the file names of a Configurator dump: no file is read. */
async function scanMetadataTypes(roots) {
  const types = new Set();
  for (const root of roots) {
    for (const k of XmlText.META_KINDS) {
      let entries;
      try { entries = await fsp.readdir(path.join(root, k.folder), { withFileTypes: true }); } catch { continue; }
      entries.forEach((e) => {
        if (!e.isFile() || !e.name.endsWith('.xml')) return;
        const name = e.name.slice(0, -4);
        types.add(k.refRu + '.' + name);
        if (k.objRu) types.add(k.objRu + '.' + name);
      });
    }
  }
  return Array.from(types).sort((a, b) => a.localeCompare(b, 'ru'));
}
async function sendMetadata(state, refresh) {
  try {
    if (refresh || !state.metaTypes) {
      const roots = new Set();
      const own = Dictionary.configurationRoot(state.doc.uri.fsPath);
      if (own) roots.add(own);
      const files = await vscode.workspace.findFiles('**/Configuration.xml', '{**/node_modules/**,**/.git/**}', 20);
      (files || []).forEach((u) => roots.add(path.dirname(u.fsPath)));
      state.metaTypes = await scanMetadataTypes(Array.from(roots));
    }
    state.panel.webview.postMessage({ type: 'metadata', types: state.metaTypes });
  } catch (e) {
    state.output.appendLine('Типы метаданных не прочитаны: ' + (e && e.stack || e));
  }
}

/* ---------- document sync ---------- */

/* The configuration around the form is read once per panel (and again on "reload"): resolving it is the slow
 * part, and it does not change while the form text does. The webview keeps the last context it was sent. */
async function sendLoad(state, refresh) {
  if (refresh || !state.context) {
    state.context = await resolveContext(state, state.doc.getText());
    state.contextSent = false;
  }
  const withContext = !state.contextSent;
  state.contextSent = true;
  state.panel.webview.postMessage({
    type: 'load',
    xml: state.doc.getText(),
    version: state.doc.version,
    context: withContext ? state.context : undefined,
    path: state.doc.uri.fsPath,
    formName: formName(state.doc.uri),
    eol: state.doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
  });
  sendProcedures(state);
  sendDirty(state);
  if (state.pendingSelect) {
    const sel = state.pendingSelect;
    state.pendingSelect = null;
    state.panel.webview.postMessage({ type: 'select', name: sel.name, kind: sel.kind });
  }
}

/* Typing in the XML fires an event per keystroke; the form is redrawn once the typing pauses. */
function scheduleLoad(state) {
  clearTimeout(state.loadTimer);
  state.loadTimer = setTimeout(() => sendLoad(state), LOAD_DELAY_MS);
}

function sendDirty(state) {
  state.panel.webview.postMessage({ type: 'dirty', dirty: state.doc.isDirty });
}

/* Maximise the editor group (hides the side bars and the other groups); the same command restores them. */
async function toggleMaximize(state) {
  try {
    state.panel.reveal(state.panel.viewColumn, false);
    await vscode.commands.executeCommand('workbench.action.toggleMaximizeEditorGroup');
  } catch (e) {
    vscode.window.showInformationMessage('Не удалось развернуть редактор: ' + (e && e.message || e));
  }
}

/* The webview is not a text editor, so Ctrl+Z / Ctrl+S never reach the document:
 * bring the document forward, run the command there, come back. */
async function viaDocument(state, command) {
  const column = state.panel.viewColumn;
  await vscode.window.showTextDocument(state.doc, { viewColumn: codeColumn(state), preserveFocus: false, preview: false });
  await vscode.commands.executeCommand(command);
  state.panel.reveal(column, false);
}

async function applyEdits(state, msg) {
  const doc = state.doc;
  if (msg.baseVersion !== doc.version) {
    // The document moved on (typing, undo): the webview must start from the new text.
    sendLoad(state);
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  (msg.edits || []).forEach((e) => {
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.text);
  });
  state.applying = true;
  let ok = false;
  try { ok = await vscode.workspace.applyEdit(edit); } finally { state.applying = false; }
  state.panel.webview.postMessage({ type: 'ack', ok, version: doc.version, requestId: msg.requestId });
  sendDirty(state);
  if (!ok) sendLoad(state);
}

async function revealXml(state, line) {
  const editor = await vscode.window.showTextDocument(state.doc, { viewColumn: codeColumn(state), preserveFocus: false, preview: false });
  const n = Math.max(0, (Number(line) || 1) - 1);
  const pos = new vscode.Position(Math.min(n, state.doc.lineCount - 1), 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
}

function setProblems(state, list) {
  const items = (list || []).map((p) => {
    const line = Math.min(Math.max(0, (Number(p.line) || 1) - 1), state.doc.lineCount - 1);
    const range = state.doc.lineAt(line).range;
    const d = new vscode.Diagnostic(range, p.message, p.severity === 'error' ? vscode.DiagnosticSeverity.Error
      : p.severity === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information);
    d.source = '1C Forms Studio';
    if (p.code) d.code = p.code;
    return d;
  });
  diagnostics.set(state.doc.uri, items);
}

/* ---------- code lens in the form module: from a handler back to its element ---------- */

let formEditVm; // the core's event catalogue, loaded once for the titles
function eventTitle(event) {
  if (formEditVm === undefined) {
    try {
      const vm = require('vm');
      const sb = {}; sb.window = sb; vm.createContext(sb);
      ['xml-util', 'doc-edits', 'form-edit'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, 'core', f + '.js'), 'utf8'), sb, { filename: f + '.js' }));
      formEditVm = sb.FormEdit;
    } catch { formEditVm = null; }
  }
  try { return (formEditVm && formEditVm.eventTitle(event)) || event; } catch { return event; }
}
const CALL_RU = { Before: 'Перед', After: 'После', Override: 'Вместо' };
function lensLabel(h) {
  const call = h.callType && CALL_RU[h.callType] ? ' (' + CALL_RU[h.callType] + ')' : '';
  if (h.ownerTag === 'Command') return 'Команда «' + h.owner + '»' + call;
  const ev = h.event ? eventTitle(h.event) : '';
  return (h.owner ? 'Элемент «' + h.owner + '»' + (ev ? ' · ' + ev : '') : 'Форма' + (ev ? ' · ' + ev : '')) + call;
}
async function readText(file) {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath === file);
  if (open) return open.getText();
  try { return await fsp.readFile(file, 'utf8'); } catch { return null; }
}
const PROC_LINE = /^[ \t]*(?:Процедура|Функция|Procedure|Function)[ \t]+([\p{L}_][\p{L}\p{N}_]*)[ \t]*\(/gimu;

class HandlerLenses {
  constructor(emitter) { this.onDidChangeCodeLenses = emitter.event; }
  async provideCodeLenses(document) {
    if (!vscode.workspace.getConfiguration('onecFormsStudio').get('codeLens', true)) return [];
    // …/Ext/Form/Module.bsl -> …/Ext/Form.xml
    const formPath = path.join(path.dirname(path.dirname(document.uri.fsPath)), 'Form.xml');
    const xml = await readText(formPath);
    if (!xml) return [];
    const byProc = new Map();
    XmlText.scanHandlers(xml).forEach((h) => {
      const k = h.handler.toLowerCase();
      (byProc.get(k) || byProc.set(k, []).get(k)).push(h);
    });
    if (!byProc.size) return [];
    const formUri = vscode.Uri.file(formPath);
    const lenses = [];
    const text = document.getText();
    PROC_LINE.lastIndex = 0;
    let m;
    while ((m = PROC_LINE.exec(text))) {
      const owners = byProc.get(m[1].toLowerCase());
      if (!owners) continue;
      const line = document.positionAt(m.index).line;
      const range = new vscode.Range(new vscode.Position(line, 0), new vscode.Position(line, 0));
      owners.slice(0, 3).forEach((h) => {
        lenses.push(new vscode.CodeLens(range, {
          title: '$(symbol-event) ' + lensLabel(h),
          tooltip: 'Показать в редакторе формы',
          command: 'onecFormsStudio.revealElement',
          arguments: [formUri, h.owner, h.ownerTag],
        }));
      });
    }
    return lenses;
  }
}

/* ---------- check of every form of a configuration ---------- */

async function pickRoots() {
  const active = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri.fsPath;
  const activeRoot = active ? Dictionary.configurationRoot(active) : null;
  const found = new Set();
  if (activeRoot) found.add(activeRoot);
  const files = await vscode.workspace.findFiles('**/Configuration.xml', '{**/node_modules/**,**/.git/**}', 20);
  (files || []).forEach((u) => found.add(path.dirname(u.fsPath)));
  const list = Array.from(found);
  if (list.length <= 1) return list;
  const picked = await vscode.window.showQuickPick(
    list.map((r) => ({ label: path.basename(r), description: r, root: r, picked: activeRoot ? r === activeRoot : true })),
    { canPickMany: true, title: 'Какие конфигурации проверить?' });
  return picked ? picked.map((x) => x.root) : [];
}

function toDiagnostic(p) {
  const line = Math.max(0, (p.line || 1) - 1);
  const d = new vscode.Diagnostic(new vscode.Range(new vscode.Position(line, 0), new vscode.Position(line, 400)), p.message,
    p.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
  d.source = '1C Forms Studio';
  d.code = p.code;
  return d;
}

async function checkAllForms() {
  const roots = await pickRoots();
  if (!roots.length) { vscode.window.showWarningMessage('В рабочей области не найдена конфигурация (Configuration.xml).'); return; }
  checkDiagnostics.clear();
  const results = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Проверка форм', cancellable: true }, async (progress, token) => {
    const all = [];
    for (const root of roots) {
      let last = 0;
      all.push(await FormCheck.checkAll(root, {
        isCancelled: () => token.isCancellationRequested,
        onProgress: (n, file) => {
          if (n - last < 25) return;
          last = n;
          progress.report({ message: n + ' форм · ' + path.basename(path.dirname(path.dirname(path.dirname(file)))) });
        },
      }));
      if (token.isCancellationRequested) break;
    }
    return all;
  });
  results.forEach((r) => r.items.forEach((it) => checkDiagnostics.set(vscode.Uri.file(it.file), it.problems.map(toDiagnostic))));
  const rel = (f) => { const root = roots.find((r) => f.startsWith(r)); return root ? path.relative(root, f) : f; };
  output.appendLine('— Проверка форм ' + new Date().toLocaleString() + ' —\n' + FormCheck.report(results, rel));
  const total = results.reduce((a, r) => ({ forms: a.forms + r.forms, bad: a.bad + r.withProblems, e: a.e + r.errors, w: a.w + r.warnings }), { forms: 0, bad: 0, e: 0, w: 0 });
  const msg = 'Проверено форм: ' + total.forms + '. ' + (total.bad ? 'С замечаниями: ' + total.bad + ' (ошибок ' + total.e + ', предупреждений ' + total.w + ').' : 'Замечаний нет.');
  const choice = await vscode.window.showInformationMessage(msg, ...(total.bad ? ['Показать проблемы', 'Журнал'] : ['Журнал']));
  if (choice === 'Показать проблемы') vscode.commands.executeCommand('workbench.actions.view.problems');
  else if (choice === 'Журнал') output.show(true);
}

/* ---------- panel ---------- */

function html(context, webview, nonce) {
  const core = vscode.Uri.joinPath(context.extensionUri, 'core');
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const c = (f) => webview.asWebviewUri(vscode.Uri.joinPath(core, f));
  const m = (f) => webview.asWebviewUri(vscode.Uri.joinPath(media, f));
  // a base without the trailing slash would send every relative picture to the parent folder
  const baseHref = c('').toString().replace(/\/*$/, '/');
  let sprite = '';
  try { sprite = fs.readFileSync(path.join(context.extensionPath, 'core', 'icons.svg'), 'utf8'); } catch { /* icons are optional */ }
  const scripts = ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit', 'form-properties', 'form-validate']
    .map((f) => `<script nonce="${nonce}" src="${c(f + '.js')}"></script>`).join('\n');
  return `<!DOCTYPE html>
<html lang="ru"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="${baseHref}">
<link rel="stylesheet" href="${c('viewer.css')}">
<link rel="stylesheet" href="${c('form-preview-85.css')}">
<link rel="stylesheet" href="${m('studio.css')}">
<title>1C Forms Studio</title></head>
<body class="studio-body">
<div hidden aria-hidden="true">${sprite}</div>
<div id="studio"></div>
${scripts}
<script nonce="${nonce}" src="${m('xmltext.js')}"></script>
<script nonce="${nonce}" src="${m('studio.js')}"></script>
</body></html>`;
}

function formName(uri) {
  const parts = uri.fsPath.split(/[\\/]/);
  const i = parts.lastIndexOf('Ext');
  return i > 0 ? parts[i - 1] : path.basename(uri.fsPath);
}

async function openStudio(context, uri, opts) {
  uri = uri instanceof vscode.Uri ? uri : (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri);
  if (!uri) { vscode.window.showWarningMessage('Откройте файл Form.xml.'); return; }
  // …/Forms/<Name>.xml is the form descriptor; the layout lives next to it.
  const layout = FormContext.formLayoutFor(uri.fsPath);
  if (layout && fs.existsSync(layout)) uri = vscode.Uri.file(layout);

  const key = uri.toString();
  if (panels.has(key)) {
    const st = panels.get(key);
    st.panel.reveal(undefined, false);
    if (opts && opts.select) st.panel.webview.postMessage({ type: 'select', name: opts.select.name, kind: opts.select.kind });
    return st;
  }

  const doc = await vscode.workspace.openTextDocument(uri);
  if (!/<Form\b/.test(doc.getText().slice(0, 4000))) {
    vscode.window.showWarningMessage('Это не Form.xml управляемой формы.');
    return;
  }
  const cfg = vscode.workspace.getConfiguration('onecFormsStudio');
  // "active" (default): a tab in the current editor group, the whole width; "beside": a column next to the XML
  const openIn = cfg.get('openIn', 'active') === 'beside' ? 'beside' : 'active';
  const column = openIn === 'active' ? vscode.ViewColumn.Active : vscode.ViewColumn.Beside;
  const panel = vscode.window.createWebviewPanel('onecFormsStudio', 'Форма: ' + formName(uri), column, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [context.extensionUri],
  });
  const state = {
    panel, doc, openIn, applying: false, ctxCache: {},
    io: makeIo(context.globalStorageUri && context.globalStorageUri.fsPath),
    modulePath: modulePathOf(doc.uri.fsPath),
    pendingSelect: opts && opts.select ? opts.select : null,
    storageDir: context.globalStorageUri && context.globalStorageUri.fsPath,
    output,
  };
  panels.set(key, state);
  const nonce = crypto.randomBytes(16).toString('hex');
  panel.webview.html = html(context, panel.webview, nonce);

  if (cfg.get('maximizeOnOpen', false)) setTimeout(() => toggleMaximize(state), 150);

  const subs = [];
  panel.webview.onDidReceiveMessage((msg) => {
    if (!msg) return;
    switch (msg.type) {
      case 'ready': sendLoad(state); sendDictionary(state, false); sendMetadata(state, false); break;
      case 'reload': sendLoad(state, true); sendMetadata(state, true); break;
      case 'rebuildDictionary': sendDictionary(state, true); break;
      case 'apply': applyEdits(state, msg); break;
      case 'openHandler': openHandler(state, msg).catch((e) => vscode.window.showErrorMessage(String(e && e.message || e))); break;
      case 'revealXml': revealXml(state, msg.line); break;
      case 'findInModule': findInModule(state, msg.name); break;
      case 'openModuleAt': showModuleAt(state, msg.line).catch((e) => vscode.window.showErrorMessage(String(e && e.message || e))); break;
      case 'problems': setProblems(state, msg.list); break;
      case 'maximize': toggleMaximize(state); break;
      case 'save': state.doc.save().then(() => sendDirty(state)); break;
      case 'undo': viaDocument(state, 'undo'); break;
      case 'redo': viaDocument(state, 'redo'); break;
      default: break;
    }
  }, null, subs);
  subs.push(vscode.workspace.onDidChangeTextDocument((e) => {
    const p = e.document.uri.fsPath;
    if (e.document.uri.toString() === key) {
      if (!state.applying && e.contentChanges.length) scheduleLoad(state);
      else sendDirty(state);
    } else if (p === state.modulePath) sendProcedures(state);
  }));
  subs.push(vscode.workspace.onDidSaveTextDocument((d) => {
    if (d.uri.toString() === key) sendDirty(state);
    if (d.uri.fsPath === state.modulePath) sendProcedures(state);
  }));
  panel.onDidDispose(() => {
    clearTimeout(state.loadTimer);
    subs.forEach((s) => s.dispose());
    diagnostics.delete(doc.uri);
    panels.delete(key);
  });
  return state;
}

function activate(context) {
  output = vscode.window.createOutputChannel('1C Forms Studio');
  context.subscriptions.push(output);
  try {
    register(context);
  } catch (e) {
    output.appendLine('Не удалось активировать расширение: ' + (e && e.stack || e));
    output.show(true);
    throw e;
  }
}

function register(context) {
  diagnostics = vscode.languages.createDiagnosticCollection('1c-forms-studio');
  checkDiagnostics = vscode.languages.createDiagnosticCollection('1c-forms-check');
  const lensEmitter = new vscode.EventEmitter();
  let lensTimer;
  const refreshLenses = (doc) => {
    if (!/[\\/]Ext[\\/]Form\.xml$/.test(doc.uri.fsPath)) return;
    clearTimeout(lensTimer);
    lensTimer = setTimeout(() => lensEmitter.fire(), 400);
  };
  context.subscriptions.push(checkDiagnostics,
    vscode.commands.registerCommand('onecFormsStudio.checkAllForms', () => checkAllForms().catch((e) => { output.appendLine(String(e && e.stack || e)); vscode.window.showErrorMessage('Проверка форм не выполнена: ' + (e && e.message || e)); })),
    vscode.commands.registerCommand('onecFormsStudio.clearCheck', () => checkDiagnostics.clear()),
    lensEmitter,
    vscode.languages.registerCodeLensProvider({ pattern: '**/Ext/Form/Module.bsl' }, new HandlerLenses(lensEmitter)),
    vscode.workspace.onDidChangeTextDocument((e) => refreshLenses(e.document)),
    vscode.workspace.onDidSaveTextDocument(refreshLenses));
  context.subscriptions.push(diagnostics,
    vscode.commands.registerCommand('onecFormsStudio.open', (uri) => openStudio(context, uri)),
    vscode.commands.registerCommand('onecFormsStudio.revealElement', (uri, name, kind) => openStudio(context, uri, { select: { name, kind } })),
    vscode.commands.registerCommand('onecFormsStudio.rebuildDictionary', () => {
      let n = 0;
      panels.forEach((st) => { sendDictionary(st, true); n++; });
      if (!n) vscode.window.showInformationMessage('Откройте форму в редакторе — словарь строится по её конфигурации.');
    }));
}
function deactivate() {}
module.exports = { activate, deactivate, _test: { procedureNames, modulePathOf, HandlerLenses } };
