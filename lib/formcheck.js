'use strict';
/* Check of every form of a configuration: the core's structural validation plus the handlers a form names
 * but its module does not define. No VS Code API in here, so it runs under the tests as it is. */

const vm = require('vm');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const XmlText = require('../media/xmltext.js');
const Dictionary = require('./dictionary.js');

let validator;
function loadValidator() {
  if (validator) return validator;
  const sandbox = {};
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  ['xml-util', 'form-validate'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'core', f + '.js'), 'utf8'), sandbox, { filename: f + '.js' }));
  validator = sandbox.FormValidate;
  return validator;
}

const nameOf = (n) => { const m = /(?:^|\s)name\s*=\s*"([^"]*)"/.exec(n.attrs); return m ? m[1] : null; };
const hasId = (n) => /(?:^|\s)id\s*=/.test(n.attrs);
const CALL_RU = { Before: 'перед', After: 'после', Override: 'вместо' };

/* One form. `moduleText` is the text of its Module.bsl, or null when there is none. */
function checkForm(xml, moduleText, filePath) {
  const problems = [];
  const tree = XmlText.parseTree(xml);
  const lineOf = XmlText.lineIndex(xml);
  const firstLine = Object.create(null);
  const space = { item: Object.create(null), attr: Object.create(null), cmd: Object.create(null) };
  tree.nodes.forEach((n) => {
    if (n.inBase) return;
    const nm = nameOf(n);
    if (nm == null || !hasId(n)) return;
    if (!(nm in firstLine)) firstLine[nm] = lineOf(n.start);
    if (space[n.space]) space[n.space][nm] = 1;
  });

  try {
    const v = loadValidator().validateForm(xml, { path: filePath });
    [['error', v.errors], ['warning', v.warnings]].forEach(([severity, list]) => (list || []).forEach((x) => {
      problems.push({ severity, code: x.code || 'validate', message: x.message, element: x.element || '', line: (x.element && firstLine[x.element]) || 1 });
    }));
  } catch (e) {
    problems.push({ severity: 'error', code: 'invalid-xml', message: String(e && e.message || e), element: '', line: 1 });
  }

  const defined = Object.create(null);
  if (moduleText != null) XmlText.procedureNames(moduleText).forEach((p) => { defined[p.toLowerCase()] = 1; });
  XmlText.scanHandlers(xml).forEach((h) => {
    if (defined[h.handler.toLowerCase()]) return;
    const who = h.ownerTag === 'Command' ? 'команда «' + h.owner + '»' : (h.owner ? h.owner : 'форма') + (h.event ? ', ' + h.event : '');
    problems.push({
      severity: 'warning', code: 'handler-missing', element: h.owner, line: h.line,
      message: 'Обработчик «' + h.handler + '» (' + who + (h.callType ? ', ' + CALL_RU[h.callType] : '') + ') не найден в ' + (moduleText == null ? 'модуле формы: Module.bsl отсутствует.' : 'модуле формы.'),
    });
  });

  const shared = Object.keys(space.item).filter((n) => space.attr[n] || space.cmd[n]).length;
  return { problems, shared };
}

/* Every form under `root`. opts: { isCancelled(), onProgress(count, file), limit } */
async function checkAll(root, opts) {
  opts = opts || {};
  const t0 = Date.now();
  const result = { root, forms: 0, withProblems: 0, errors: 0, warnings: 0, missingHandlers: 0, sharedNameForms: 0, items: [], cancelled: false, truncated: false, ms: 0 };
  for await (const file of Dictionary.findForms(root, Infinity)) {
    if (opts.isCancelled && opts.isCancelled()) { result.cancelled = true; break; }
    if (opts.limit && result.forms >= opts.limit) { result.truncated = true; break; }
    let xml;
    try {
      const st = await fsp.stat(file);
      if (st.size > 16 * 1024 * 1024) continue;
      xml = await fsp.readFile(file, 'utf8');
    } catch { continue; }
    if (!/<Form[\s>]/.test(xml.slice(0, 4000))) continue;
    let moduleText = null;
    try { moduleText = await fsp.readFile(path.join(path.dirname(file), 'Form', 'Module.bsl'), 'utf8'); } catch { /* no module */ }
    const r = checkForm(xml, moduleText, file);
    result.forms++;
    if (r.shared) result.sharedNameForms++;
    if (r.problems.length) {
      result.withProblems++;
      r.problems.forEach((p) => {
        if (p.severity === 'error') result.errors++; else result.warnings++;
        if (p.code === 'handler-missing') result.missingHandlers++;
      });
      result.items.push({ file, problems: r.problems });
    }
    if (opts.onProgress) opts.onProgress(result.forms, file);
    if (result.forms % 20 === 0) await new Promise((res) => setImmediate(res)); // let the editor breathe
  }
  result.ms = Date.now() - t0;
  return result;
}

/* A short report for the output channel: totals and the forms with the most trouble. */
function report(results, rel) {
  const lines = [];
  results.forEach((r) => {
    lines.push(`Конфигурация: ${r.root}`);
    lines.push(`  Форм проверено: ${r.forms}${r.cancelled ? ' (прервано)' : ''}${r.truncated ? ' (ограничено)' : ''} за ${(r.ms / 1000).toFixed(1)} с`);
    lines.push(`  С замечаниями: ${r.withProblems}; ошибок: ${r.errors}; предупреждений: ${r.warnings} (из них обработчиков без процедуры: ${r.missingHandlers})`);
    lines.push(`  Формы, где элемент назван как реквизит или команда (допустимо): ${r.sharedNameForms}`);
    r.items.slice().sort((a, b) => weight(b) - weight(a)).slice(0, 25).forEach((it) => {
      const e = it.problems.filter((p) => p.severity === 'error').length;
      lines.push(`    ${rel(it.file)} — ошибок ${e}, предупреждений ${it.problems.length - e}`);
    });
  });
  return lines.join('\n');
}
const weight = (it) => it.problems.reduce((s, p) => s + (p.severity === 'error' ? 100 : 1), 0);

module.exports = { checkForm, checkAll, report };
