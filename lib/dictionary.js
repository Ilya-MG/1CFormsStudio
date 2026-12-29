'use strict';
/* Property dictionary built from the user's own forms.
 *
 * The core can offer every property of an element, in schema order and with
 * allowed values, only when it has a dictionary (FormItemProperties). The
 * platform-derived one is not distributable, so it is learnt here from the
 * Configurator dump the form belongs to: which child tags each element kind
 * carries, in which order, and which values they take. Nothing is shipped;
 * nothing is invented — a property the corpus has never seen is simply not offered
 * (and is still shown, read and edited when a form carries it). */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const STRUCTURE = new Set(['ChildItems', 'Events', 'ContextMenu', 'ExtendedTooltip', 'AutoCommandBar', 'SearchStringAddition',
  'ViewStatusAddition', 'SearchControlAddition', 'AdditionSource', 'Columns', 'ColumnGroup']);
/* Spellings that are stable platform vocabulary, so a value missing from a small corpus is not refused. */
const SEED_ENUMS = {
  'UsualGroup.Group': ['Vertical', 'Horizontal', 'HorizontalIfPossible', 'AlwaysHorizontal', 'AlwaysVertical'],
  'UsualGroup.Representation': ['None', 'NormalSeparation', 'WeakSeparation', 'StrongSeparation'],
  'UsualGroup.Behavior': ['Usual', 'Collapsible', 'PopUp'],
  'Table.Representation': ['List', 'Tree', 'HierarchicalList'],
  'Button.Type': ['UsualButton', 'CommandBarButton', 'Hyperlink', 'CommandBarHyperlink'],
};
const SEED_ANY = { TitleLocation: ['Auto', 'None', 'Left', 'Top', 'Bottom', 'Right'] };
const FREE_TEXT = /(Path|Name|Action|Source|Ref|Picture|Format|Mask|Hint|Text|Parameters?|Link|Items)$/;

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;

function newStats() { return { kinds: Object.create(null), files: 0 }; }
function kindStats(stats, kind) {
  return stats.kinds[kind] || (stats.kinds[kind] = { n: 0, seqs: new Map(), tags: Object.create(null) });
}
const hasAttr = (attrs, name) => new RegExp('(?:^|\\s)' + name + '\\s*=').test(attrs);

function scanForm(text, stats) {
  stats.files++;
  const stack = [];
  const isItem = (f, g) => f && g && g.tag === 'ChildItems' && hasAttr(f.attrs, 'name') && hasAttr(f.attrs, 'id');
  function closed(frame) {
    const parent = stack[stack.length - 1];
    const grand = stack[stack.length - 2];
    if (parent) { parent.hasElem = true; parent.kids.push(frame.tag); }
    if (isItem(frame, parent)) {
      const ks = kindStats(stats, frame.tag);
      ks.n++;
      const key = Array.from(new Set(frame.kids)).join(' ');
      ks.seqs.set(key, (ks.seqs.get(key) || 0) + 1);
    }
    if (isItem(parent, grand)) {
      const ks = kindStats(stats, parent.tag);
      const t = ks.tags[frame.tag] || (ks.tags[frame.tag] = { n: 0, named: false, leaf: 0, ml: 0, complex: 0, values: new Map() });
      t.n++;
      if (hasAttr(frame.attrs, 'name')) t.named = true;
      if (!frame.hasElem) {
        t.leaf++;
        const v = frame.text.trim();
        t.values.set(v, (t.values.get(v) || 0) + 1);
      } else if (frame.kids.indexOf('v8:item') >= 0) t.ml++;
      else t.complex++;
    }
  }
  TOKEN.lastIndex = 0;
  let m;
  while ((m = TOKEN.exec(text))) {
    if (m[2] === undefined) {
      if (m[5] !== undefined && stack.length) stack[stack.length - 1].text += m[5];
      continue;
    }
    if (m[1]) { // closing
      const frame = stack.pop();
      if (frame) closed(frame);
    } else if (m[4]) { // self-closing
      closed({ tag: m[2], attrs: m[3], kids: [], hasElem: false, text: '' });
    } else {
      stack.push({ tag: m[2], attrs: m[3], kids: [], hasElem: false, text: '' });
    }
  }
}

/* One total order consistent with every observed sequence. Tags that never meet
 * keep the position their average rank suggests. */
function mergeOrder(seqs) {
  const avg = new Map();
  const before = new Map();
  const tags = new Set();
  seqs.forEach((count, key) => {
    const list = key ? key.split(' ') : [];
    list.forEach((a, i) => {
      tags.add(a);
      const r = list.length > 1 ? i / (list.length - 1) : 0.5;
      const cur = avg.get(a) || { s: 0, c: 0 };
      cur.s += r * count; cur.c += count; avg.set(a, cur);
      for (let j = i + 1; j < list.length; j++) {
        const k = a + ' ' + list[j];
        before.set(k, (before.get(k) || 0) + count);
      }
    });
  });
  const rank = (t) => { const a = avg.get(t); return a ? a.s / a.c : 0.5; };
  const preds = new Map();
  tags.forEach((t) => preds.set(t, new Set()));
  before.forEach((n, k) => {
    const [a, b] = k.split(' ');
    if (!before.has(b + ' ' + a)) preds.get(b).add(a);
  });
  const out = [];
  const left = new Set(tags);
  while (left.size) {
    let pick = null;
    left.forEach((t) => {
      const free = Array.from(preds.get(t)).every((p) => !left.has(p));
      if (free && (pick === null || rank(t) < rank(pick))) pick = t;
    });
    if (pick === null) left.forEach((t) => { if (pick === null || rank(t) < rank(pick)) pick = t; }); // contradiction: keep going
    out.push(pick);
    left.delete(pick);
  }
  return out;
}

function describe(kind, tag, t) {
  if (t.ml && !t.leaf && !t.complex) return { kind: 'localString' };
  if (t.complex || t.ml) return null; // composite values are shown, not edited
  const values = Array.from(t.values.keys());
  if (values.every((v) => v === 'true' || v === 'false')) return { kind: 'boolean' };
  if (values.every((v) => /^-?\d+(\.\d+)?$/.test(v))) return { kind: 'number' };
  const seed = SEED_ENUMS[kind + '.' + tag] || SEED_ANY[tag] || [];
  const pure = values.filter((v) => v !== '').every((v) => /^[A-Za-z][A-Za-z0-9]*$/.test(v));
  const word = FREE_TEXT.test(tag) && !seed.length;
  const merged = Array.from(new Set(seed.concat(values.filter((v) => v !== ''))));
  if (pure && !word && merged.length >= 2 && merged.length <= 24) return { kind: 'enum', values: merged };
  return { kind: 'string' };
}

function finish(stats) {
  const kinds = {};
  Object.keys(stats.kinds).forEach((kind) => {
    const ks = stats.kinds[kind];
    const props = {};
    Object.keys(ks.tags).forEach((tag) => {
      const t = ks.tags[tag];
      if (t.named || STRUCTURE.has(tag)) return;
      const d = describe(kind, tag, t);
      if (d) props[tag] = d;
    });
    kinds[kind] = { order: mergeOrder(ks.seqs), props };
  });
  return { version: 1, files: stats.files, kinds };
}

/* ---------- collecting forms from disk ---------- */
const SKIP = new Set(['node_modules', '.git', '.svn', '.vscode', 'out', 'build', 'bin', 'obj']);

function configurationRoot(formPath) {
  let dir = path.dirname(formPath);
  for (let i = 0; i < 14 && dir && dir !== path.dirname(dir); i++) {
    if (fs.existsSync(path.join(dir, 'Configuration.xml'))) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

async function* findForms(root, deadline) {
  const queue = [root];
  while (queue.length) {
    if (Date.now() > deadline) return;
    const dir = queue.shift();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) queue.push(p); }
      else if (e.name === 'Form.xml' && path.basename(dir) === 'Ext') yield p;
    }
  }
}

async function build(root, options) {
  options = options || {};
  const limit = options.limit || 1500;
  const deadline = Date.now() + (options.ms || 25000);
  const stats = newStats();
  for await (const file of findForms(root, deadline)) {
    if (stats.files >= limit) break;
    try {
      const st = await fsp.stat(file);
      if (st.size > 3 * 1024 * 1024) continue;
      scanForm(await fsp.readFile(file, 'utf8'), stats);
    } catch { /* unreadable form: skip */ }
  }
  return finish(stats);
}

module.exports = { scanForm, finish, newStats, mergeOrder, build, configurationRoot, findForms };
