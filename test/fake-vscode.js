/* Just enough of the `vscode` API for extension.js to run in Node. */
const fs = require('fs'), path = require('path');
class Position { constructor(l, c) { this.line = l; this.character = c; } }
class Range { constructor(a, b) { this.start = a; this.end = b; } }
class Selection extends Range {}
class Uri {
  constructor(p) { this.fsPath = p; this.scheme = 'file'; }
  toString() { return 'file://' + this.fsPath; }
  static file(p) { return new Uri(p); }
  static joinPath(b, ...s) { return new Uri(path.join(b.fsPath, ...s)); }
}
function mkDoc(file) {
  const doc = {
    uri: Uri.file(file), version: 1, isDirty: false, eol: 1, _text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
    getText() { return this._text; },
    positionAt(o) { const before = this._text.slice(0, o).split(/\r?\n/); return new Position(before.length - 1, before[before.length - 1].length); },
    offsetAt(p) { const lines = this._text.split(/\r?\n/); let o = 0; for (let i = 0; i < p.line; i++) o += lines[i].length + (this._text.includes('\r\n') ? 2 : 1); return o + p.character; },
    get lineCount() { return this._text.split(/\r?\n/).length; },
    lineAt(n) { const l = this._text.split(/\r?\n/)[n] || ''; return { range: new Range(new Position(n, 0), new Position(n, l.length)), text: l }; },
    save: async () => { fs.writeFileSync(file, doc._text); doc.isDirty = false; return true; },
  };
  return doc;
}
class EventEmitter { constructor() { this.l = []; this.event = (fn) => { this.l.push(fn); return { dispose() {} }; }; } fire(v) { this.l.forEach((fn) => fn(v)); } dispose() {} }
class CodeLens { constructor(range, command) { this.range = range; this.command = command; } }
class WorkspaceEdit {
  constructor() { this.ops = []; }
  replace(uri, range, text) { this.ops.push({ uri, range, text }); }
  insert(uri, pos, text) { this.ops.push({ uri, range: new Range(pos, pos), text }); }
}
const vs = module.exports = {
  Position, Range, Selection, Uri, WorkspaceEdit, EventEmitter, CodeLens,
  EndOfLine: { LF: 1, CRLF: 2 }, ViewColumn: { Active: -1, One: 1, Beside: -2 }, TextEditorRevealType: { InCenter: 2, InCenterIfOutsideViewport: 3 },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
  Diagnostic: class { constructor(range, message, severity) { this.range = range; this.message = message; this.severity = severity; } },
  ProgressLocation: { Notification: 15 },
  _log: { output: [], quickPicks: [], shown: [], warnings: [], infos: [], diagnostics: new Map(), executed: [], panels: [], revealed: [] },
  _docs: new Map(), _changeListeners: [], _saveListeners: [], _commands: new Map(),
  workspace: {
    get textDocuments() { return [...vs._docs.values()]; },
    openTextDocument: async (uri) => { const k = uri.fsPath; if (!vs._docs.has(k)) vs._docs.set(k, mkDoc(k)); return vs._docs.get(k); },
    applyEdit: async (edit) => {
      const byDoc = new Map();
      edit.ops.forEach((o) => { const d = vs._docs.get(o.uri.fsPath); (byDoc.get(d) || byDoc.set(d, []).get(d)).push(o); });
      byDoc.forEach((ops, d) => {
        const offs = ops.map((o) => ({ s: d.offsetAt(o.range.start), e: d.offsetAt(o.range.end), t: o.text })).sort((a, b) => b.s - a.s);
        offs.forEach((x) => { d._text = d._text.slice(0, x.s) + x.t + d._text.slice(x.e); });
        d.version++; d.isDirty = true;
        vs._changeListeners.forEach((f) => f({ document: d, contentChanges: ops.map(() => ({})) }));
      });
      return true;
    },
    _config: {},
    findFiles: async () => vs._found || [],
    getConfiguration: () => ({ get: (k, def) => (k in vs.workspace._config ? vs.workspace._config[k] : def) }),
    onDidChangeTextDocument: (f) => { vs._changeListeners.push(f); return { dispose() { vs._changeListeners.splice(vs._changeListeners.indexOf(f), 1); } }; },
    onDidSaveTextDocument: (f) => { vs._saveListeners.push(f); return { dispose() {} }; },
  },
  window: {
    createOutputChannel: () => ({ appendLine(l) { vs._log.output.push(l); }, show() { vs._log.outputShown = true; }, dispose() {} }),
    withProgress: async (opts, task) => task({ report() {} }, { isCancellationRequested: false }),
    showQuickPick: async (items) => { vs._log.quickPicks.push(items); return vs._quickPick ? vs._quickPick(items) : undefined; },
    showWarningMessage: (m) => vs._log.warnings.push(m), showInformationMessage: (m) => { vs._log.infos.push(m); return Promise.resolve(vs._pick); },
    showErrorMessage: (m) => vs._log.warnings.push('ERR ' + m),
    showTextDocument: async (doc, opts) => { const ed = { document: doc, opts, selection: null, revealRange(r) { vs._log.revealed.push(r); } }; vs._log.shown.push(ed); return ed; },
    activeTextEditor: null,
    createWebviewPanel: (id, title, column) => {
      const disposers = [];
      const panel = {
        title, column, viewColumn: 2, posted: [], _handlers: [],
        webview: {
          html: '', cspSource: 'vscode-resource:', asWebviewUri: (u) => ({ toString: () => 'vscode-webview://x' + u.fsPath.split(path.sep).join('/') }),
          postMessage: (m) => { panel.posted.push(m); return Promise.resolve(true); },
          onDidReceiveMessage: (f) => { panel._handlers.push(f); },
        },
        reveal() {}, onDidDispose: (f) => disposers.push(f), dispose() { disposers.forEach((f) => f()); },
        send: (m) => panel._handlers.forEach((f) => f(m)),
      };
      vs._log.panels.push(panel);
      return panel;
    },
  },
  languages: { _lens: [], registerCodeLensProvider: (sel, p) => { vs.languages._lens.push({ sel, p }); return { dispose() {} }; }, createDiagnosticCollection: () => { const mine = new Set(); return { set: (u, d) => { mine.add(u.fsPath); vs._log.diagnostics.set(u.fsPath, d); }, delete: (u) => { mine.delete(u.fsPath); vs._log.diagnostics.delete(u.fsPath); }, clear: () => { mine.forEach((k) => vs._log.diagnostics.delete(k)); mine.clear(); }, dispose() {} }; } },
  commands: { registerCommand: (n, f) => { vs._commands.set(n, f); return { dispose() {} }; }, executeCommand: async (n) => { vs._log.executed.push(n); } },
};
