/* A page that stands in for the VS Code webview: same scripts, same markup, a mock `acquireVsCodeApi`
 * and a mock host that applies the core's text edits to a document buffer exactly as extension.js does. */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const Dictionary = require('../lib/dictionary.js');
const os = require('os');
const { pathToFileURL } = require('url');
const url = (p) => pathToFileURL(p).href;

const THEMES = {
  dark: { '--vscode-editor-background': '#1e1e1e', '--vscode-foreground': '#cccccc', '--vscode-descriptionForeground': '#9d9d9d',
    '--vscode-panel-border': 'rgba(128,128,128,.35)', '--vscode-focusBorder': '#007fd4', '--vscode-list-hoverBackground': '#2a2d2e',
    '--vscode-list-activeSelectionBackground': '#04395e', '--vscode-list-activeSelectionForeground': '#ffffff',
    '--vscode-input-background': '#3c3c3c', '--vscode-input-foreground': '#cccccc', '--vscode-input-border': '#3c3c3c',
    '--vscode-button-background': '#0e639c', '--vscode-button-foreground': '#ffffff', '--vscode-button-secondaryBackground': '#3a3d41',
    '--vscode-button-secondaryForeground': '#ffffff', '--vscode-errorForeground': '#f48771', '--vscode-editorWarning-foreground': '#cca700',
    '--vscode-font-family': "'Segoe UI', sans-serif", '--vscode-font-size': '13px' },
  light: { '--vscode-editor-background': '#ffffff', '--vscode-foreground': '#3b3b3b', '--vscode-descriptionForeground': '#717171',
    '--vscode-panel-border': 'rgba(128,128,128,.35)', '--vscode-focusBorder': '#0090f1', '--vscode-list-hoverBackground': '#e8e8e8',
    '--vscode-list-activeSelectionBackground': '#0060c0', '--vscode-list-activeSelectionForeground': '#ffffff',
    '--vscode-input-background': '#ffffff', '--vscode-input-foreground': '#3b3b3b', '--vscode-input-border': '#cecece',
    '--vscode-button-background': '#005fb8', '--vscode-button-foreground': '#ffffff', '--vscode-button-secondaryBackground': '#e5e5e5',
    '--vscode-button-secondaryForeground': '#3b3b3b', '--vscode-errorForeground': '#c72e0f', '--vscode-editorWarning-foreground': '#855f00',
    '--vscode-font-family': "'Segoe UI', sans-serif", '--vscode-font-size': '13px' },
};

function page({ theme = 'dark', xmlFile = 'FormBig.xml', procs = ['ПриОткрытии', 'НомерПриИзменении'], dictionary = true, csp = true, ctx = {} } = {}) {
  const nonce = 'testnonce123';
  const cspMeta = csp ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: data: blob:; font-src file:; style-src file: 'unsafe-inline'; script-src 'nonce-${nonce}';">` : '';
  const N = csp ? ` nonce="${nonce}"` : '';
  const xml = fs.readFileSync(path.join(__dirname, xmlFile), 'utf8');
  let dict = null;
  if (dictionary) {
    const st = Dictionary.newStats();
    ['Form.xml', 'FormBig.xml'].forEach((f) => Dictionary.scanForm(fs.readFileSync(path.join(__dirname, f), 'utf8'), st));
    dict = Dictionary.finish(st);
  }
  const core = ROOT + '/core/';
  const scripts = ['xml-util', 'doc-edits', 'proj-form-converter', 'proj-metadata-converter', 'form-preview', 'form-edit', 'form-properties', 'form-validate']
    .map((f) => `<script${N} src="${url(core + f + '.js')}"></script>`).join('\n');
  const vars = Object.entries(THEMES[theme]).map(([k, v]) => `${k}:${v}`).join(';');
  const sprite = fs.readFileSync(core + 'icons.svg', 'utf8');
  return `<!DOCTYPE html><html lang="ru" style="${vars}"><head><meta charset="UTF-8">${cspMeta}
<base href="${url(core)}">
<link rel="stylesheet" href="${url(core + 'viewer.css')}"><link rel="stylesheet" href="${url(core + 'form-preview-85.css')}">
<link rel="stylesheet" href="${url(ROOT + '/media/studio.css')}"></head>
<body class="studio-body"><div hidden>${sprite}</div><div id="studio"></div>
<script${N}>
  window.__sent = []; window.__doc = ${JSON.stringify(xml)}; window.__version = 1; window.__procs = ${JSON.stringify(procs)};
  window.__handlers = []; window.__ctx = ${JSON.stringify(ctx)}; window.__dict = ${JSON.stringify(dict)};
  let __state = {};
  window.acquireVsCodeApi = () => ({
    getState: () => __state, setState: (s) => { __state = s; },
    postMessage: (m) => {
      window.__sent.push(m);
      const reply = (r) => setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: r })), 0);
      if (m.type === 'ready' || m.type === 'reload') {
        reply({ type: 'load', xml: window.__doc, version: window.__version, context: window.__ctx, path: '/cfg/Documents/Заявка/Forms/ФормаДокумента/Ext/Form.xml', formName: 'ФормаДокумента', eol: '\\n' });
        reply({ type: 'procs', procs: window.__procs, hasModule: true });
        if (window.__dict) reply({ type: 'dictionary', kinds: window.__dict.kinds, files: window.__dict.files, root: '/cfg' });
      } else if (m.type === 'findInModule') {
        reply({ type: 'moduleMentions', name: m.name, hasModule: true, hits: window.__moduleHits || [] });
      } else if (m.type === 'rebuildDictionary') {
        if (window.__dict) reply({ type: 'dictionary', kinds: window.__dict.kinds, files: window.__dict.files, root: '/cfg' });
      } else if (m.type === 'apply') {
        if (m.baseVersion !== window.__version) { reply({ type: 'load', xml: window.__doc, version: window.__version, context: {}, formName: 'ФормаДокумента', eol: '\\n' }); return; }
        let out = window.__doc;
        [...m.edits].sort((a, b) => b.start - a.start).forEach((e) => { out = out.slice(0, e.start) + e.text + out.slice(e.end); });
        window.__doc = out; window.__version += 1;
        reply({ type: 'ack', ok: true, version: window.__version, requestId: m.requestId });
        reply({ type: 'dirty', dirty: true });
      } else if (m.type === 'openHandler') {
        window.__handlers.push(m);
        if (!window.__procs.includes(m.handler)) { window.__procs.push(m.handler); reply({ type: 'procs', procs: window.__procs, hasModule: true }); }
      }
    }
  });
</script>
${scripts}
<script${N} src="${url(ROOT + '/media/xmltext.js')}"></script>
<script${N} src="${url(ROOT + '/media/studio.js')}"></script></body></html>`;
}
/* The page written to the temp folder; returns its file URL (works on Windows as well as on Linux). */
function tempPage(name, options) {
  const file = path.join(os.tmpdir(), 'onec-forms-studio-' + name);
  fs.writeFileSync(file, page(options));
  return pathToFileURL(file).href;
}
module.exports = { page, tempPage, ROOT };
