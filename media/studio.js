/* 1C Forms Studio — webview shell.
 * Everything about the form itself (parsing, drawing, editing, properties,
 * checks) is the shared core: FormPreview, FormEdit, FormProperties,
 * FormValidate, DocEdits. This file is the workbench around them. */
(function () {
  'use strict';
  var vscode = acquireVsCodeApi();
  var X = window.XmlText, FP = window.FormPreview, FE = window.FormEdit, FPR = window.FormProperties, FV = window.FormValidate, DE = window.DocEdits;

  var KIND_RU = {
    InputField: 'Поле ввода', CheckBoxField: 'Флажок', RadioButtonField: 'Переключатель', LabelField: 'Поле надписи',
    LabelDecoration: 'Надпись', PictureDecoration: 'Картинка', PictureField: 'Поле картинки', CalendarField: 'Календарь',
    TextDocumentField: 'Текстовый документ', SpreadSheetDocumentField: 'Табличный документ',
    FormattedDocumentField: 'Форматированный документ', ChartField: 'Диаграмма', Table: 'Таблица',
    UsualGroup: 'Группа', ColumnGroup: 'Группа колонок', Pages: 'Страницы', Page: 'Страница', Button: 'Кнопка',
    ButtonGroup: 'Группа кнопок', Popup: 'Подменю', CommandBar: 'Командная панель'
  };
  var NAME_BASE = {
    InputField: 'Поле', CheckBoxField: 'Флажок', RadioButtonField: 'Переключатель', LabelField: 'ПолеНадписи',
    LabelDecoration: 'Надпись', PictureDecoration: 'Картинка', PictureField: 'ПолеКартинки', CalendarField: 'Календарь',
    TextDocumentField: 'ТекстовыйДокумент', SpreadSheetDocumentField: 'ТабличныйДокумент',
    FormattedDocumentField: 'ФорматированныйДокумент', ChartField: 'Диаграмма', Table: 'Таблица', UsualGroup: 'Группа',
    ColumnGroup: 'ГруппаКолонок', Pages: 'Страницы', Page: 'Страница', Button: 'Кнопка', ButtonGroup: 'ГруппаКнопок',
    Popup: 'Подменю', CommandBar: 'КоманднаяПанель'
  };
  var SERVICE_TAGS = { SearchStringAddition: 1, ViewStatusAddition: 1, SearchControlAddition: 1 };
  var FIELD_KINDS = { InputField: 1, CheckBoxField: 1, RadioButtonField: 1, LabelField: 1, PictureField: 1, CalendarField: 1, Table: 1 };
  var kindTitle = function (tag) { return KIND_RU[tag] || (FP.itemKindTitle ? FP.itemKindTitle(tag) : tag); };

  var S = {
    xml: '', version: 0, ctx: {}, eol: '\n', path: '', model: null, outline: [], attrs: [], cmds: [], moveTree: [],
    sel: null, tab: 'elements', collapsed: {}, procs: {}, hasModule: false, error: '', busy: false,
    problems: [], metaTypes: [], pathsFor: null, pathsCtx: null, isExt: false, borrowed: null, extOpen: null, procsLc: {}, procsLoaded: false, mentionsData: null, rows: [], winFirst: -1, winLast: -1, previewDirty: false, firstPaint: false, perf: {}, showService: false, anchor: '', dirty: false, firstLoad: true, req: 0, toastTimer: 0, validateTimer: 0, filter: ''
  };
  var D = {}; // dom references
  var panel = null;

  // ---------- helpers ----------
  function h(tag, attrs) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') e.className = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach(function (c) {
        if (c == null || c === false) return;
        e.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
      });
    }
    return e;
  }
  function icon(name, cls) {
    var ns = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(ns, 'svg');
    s.setAttribute('class', 'ic ' + (cls || ''));
    s.setAttribute('aria-hidden', 'true');
    var u = document.createElementNS(ns, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }
  function iconFor(tag) {
    var spec;
    try { spec = FP.iconFor(tag); } catch (e) { spec = null; }
    spec = spec || { cls: 'icon-form-etc', icon: 'box' };
    if (spec.asset) return h('img', { class: 'ic img', src: spec.asset, alt: '' });
    if (spec.ch) return h('span', { class: 'ic ch ' + spec.cls }, spec.ch);
    return icon(spec.icon, spec.cls);
  }
  function btn(label, title, cls, onclick, ic) {
    return h('button', { type: 'button', class: 'tb ' + (cls || ''), title: title || label, onclick: onclick },
      ic ? icon(ic) : null, label ? h('span', { class: 'tb-l' }, label) : null);
  }
  function toast(text, isError) {
    clearTimeout(S.toastTimer);
    D.toast.textContent = text || '';
    D.toast.className = 'toast' + (isError ? ' err' : '') + (text ? ' on' : '');
    if (text) S.toastTimer = setTimeout(function () { toast(''); }, isError ? 9000 : 4000);
  }
  // BSL does not tell upper and lower case apart
  function hasProc(name) { return !!S.procsLc[String(name || '').toLowerCase()]; }
  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    return m10 === 1 && m100 !== 11 ? one : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? few : many;
  }
  function entryById(id) {
    for (var i = 0; i < S.outline.length; i++) if (S.outline[i].id === id) return S.outline[i];
    return null;
  }
  function entryByName(name) {
    for (var i = 0; i < S.outline.length; i++) if (S.outline[i].name === name) return S.outline[i];
    return null;
  }
  function allNames() {
    var set = {};
    S.outline.forEach(function (e) { set[e.name] = 1; });
    return set;
  }
  function uniqueName(base) {
    var names = allNames();
    if (!names[base]) return base;
    var n = 1;
    while (names[base + n]) n++;
    return base + n;
  }

  // ---------- document state ----------
  function parse() {
    var c = S.ctx || {};
    try {
      var r = FP.parse(S.xml, c.objectMeta || '', c.styleItems || {}, c.baseForm || '', c.commonCommands || {},
        c.commonPictures || {}, c.refMeta || {}, c.interfaceMode || 'Any');
      var model = r && r.model ? r.model : r;
      if (!model || model.error) throw new Error((model && model.error) || 'Не удалось разобрать форму.');
      S.model = model;
      S.error = '';
      S.isExt = X.isExtensionForm(S.xml);
      S.borrowed = S.isExt ? X.borrowed(S.xml) : null;
      S.outline = FP.outline(model, S.xml);
      S.attrs = FP.attributeOutline(model, S.xml);
      S.cmds = (model.commands || []).map(function (c2) {
        return { name: c2.name, id: c2.id, title: (c2.properties && c2.properties.Title) || '', action: (c2.properties && c2.properties.Action) || '' };
      });
      try { S.moveTree = FE.moveTree(S.xml); } catch (e) { S.moveTree = []; }
    } catch (e) {
      S.error = (e && e.message) || String(e);
    }
  }

  // An edit that only changes the text of an <Event> (a handler name) cannot change how the form looks.
  // The engine hands over whole changed lines; look only at what really differs.
  function narrowEdit(xml, e) {
    var a = xml.slice(e.start, e.end), b = e.text, i = 0, j = 0;
    while (i < a.length && i < b.length && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    while (j < a.length - i && j < b.length - i && a.charCodeAt(a.length - 1 - j) === b.charCodeAt(b.length - 1 - j)) j++;
    return { start: e.start + i, end: e.end - j, text: b.slice(i, b.length - j) };
  }
  function isHandlerTextEdit(xml, edit) {
    var e = narrowEdit(xml, edit);
    if (e.text.indexOf('<') >= 0 || xml.slice(e.start, e.end).indexOf('<') >= 0) return false;
    var open = xml.lastIndexOf('<Event ', e.start);
    if (open < 0) return false;
    var gt = xml.indexOf('>', open);
    if (gt < 0 || gt >= e.start || xml.slice(gt + 1, e.start).indexOf('<') >= 0) return false;
    var close = xml.indexOf('</Event>', e.end);
    return close >= 0 && xml.slice(e.end, close).indexOf('<') < 0;
  }

  function render(opts) {
    opts = opts || {};
    var t0 = performance.now();
    parse();
    var t1 = performance.now();
    D.banner.hidden = !S.error;
    D.banner.textContent = S.error ? 'Форма не разобрана: ' + S.error + ' Показано последнее удачное состояние.' : '';
    // The selection survives an edit by name; a removed element clears it.
    if (S.sel && !selectionExists()) S.sel = null;
    D.formname.textContent = S.formName || '';
    D.extBadge.hidden = !S.isExt;
    renderTree();
    renderProps();
    renderToolbarState();
    if (!opts.noPreview) schedulePreview();
    scheduleValidate();
    S.perf = S.perf || {};
    S.perf.parse = Math.round(t1 - t0); S.perf.ui = Math.round(performance.now() - t1);
  }

  // The form is the slow part to draw on big forms: the tree and the properties answer first,
  // the picture follows, and a burst of edits draws it once.
  function schedulePreview() {
    S.previewDirty = true;
    clearTimeout(S.previewTimer);
    S.previewTimer = setTimeout(drawPreview, S.firstPaint ? 40 : 0);
  }
  function drawPreview() {
    if (!S.model || !S.previewDirty) return;
    if (D.preview.offsetParent === null) return; // pane hidden: drawn when it is shown again
    S.previewDirty = false;
    var t = performance.now();
    try {
      if (!S.firstPaint) FP.resetViewState();
      D.preview.textContent = '';
      FP.render(S.model, D.preview, { onSelect: onPreviewSelect });
      decoratePreview();
      if (S.sel && S.sel.kind === 'item' && S.sel.id) { try { FP.highlight(D.preview, S.sel.id); } catch (e) { /* element gone */ } }
    } catch (e) {
      D.preview.textContent = 'Не удалось нарисовать форму: ' + ((e && e.message) || e);
    }
    S.firstPaint = true;
    S.perf = S.perf || {};
    S.perf.preview = Math.round(performance.now() - t);
  }

  function decoratePreview() {
    // Click on empty preview area selects the form itself.
    D.preview.onclick = function (ev) {
      if (ev.target === D.preview) selectForm();
    };
  }

  function selectionExists() {
    var s = S.sel;
    if (!s) return true;
    if (s.kind === 'form') return true;
    if (s.kind === 'item') return !!entryByName(s.name);
    if (s.kind === 'attr') return S.attrs.some(function (a) { return a.name === s.name; });
    if (s.kind === 'cmd') return S.cmds.some(function (c) { return c.name === s.name; });
    return false;
  }

  // ---------- host exchange ----------
  function commit(next, opts) {
    opts = opts || {};
    if (!next || next === S.xml) return false;
    if (S.busy) { toast('Предыдущая правка ещё применяется — повторите через секунду.', true); return false; }
    var edits = DE.textEdits(S.xml, next);
    if (!edits.length) return false;
    S.busy = true;
    vscode.postMessage({ type: 'apply', edits: edits, baseVersion: S.version, requestId: ++S.req });
    var visual = edits.some(function (e) { return !isHandlerTextEdit(S.xml, e); });
    S.xml = next;
    if (opts.select) S.sel = opts.select;
    render({ noPreview: !visual });
    return true;
  }
  function run(fn, okMessage, select) {
    var out;
    try { out = fn(S.xml); } catch (e) { toast((e && e.message) || String(e), true); return false; }
    if (!out || !out.xml || out.xml === S.xml) return false;
    var done = commit(out.xml, { select: select });
    if (done && okMessage) toast(okMessage);
    return done;
  }

  window.addEventListener('message', function (ev) {
    var m = ev.data || {};
    if (m.type === 'load') {
      S.busy = false;
      // the context comes with the first load and after "reload"; between them the webview keeps the last one
      var changed = m.xml !== S.xml || !!m.context;
      S.xml = m.xml; S.version = m.version; if (m.context) S.ctx = m.context; S.eol = m.eol || '\n'; S.path = m.path || '';
      S.formName = m.formName || S.formName;
      if (changed || !S.model) render();
    } else if (m.type === 'ack') {
      S.busy = false;
      S.version = m.version;
      if (!m.ok) toast('Правку не удалось применить — форма перечитана из файла.', true);
    } else if (m.type === 'procs') {
      var set = {}, lc = {};
      (m.procs || []).forEach(function (p) { set[p] = 1; lc[p.toLowerCase()] = 1; });
      S.procs = set; S.procsLc = lc; S.hasModule = !!m.hasModule; S.procsLoaded = true;
      if (panel) panel.refresh();
      if (S.model) { if (S.tab === 'cmds') renderTree(); scheduleValidate(); }
    } else if (m.type === 'moduleMentions') {
      if (S.mentionsData && S.mentionsData.name === m.name) { S.mentionsData.module = m.hits || []; S.mentionsData.hasModule = !!m.hasModule; renderMentions(); }
    } else if (m.type === 'select') {
      selectByName(m.name, m.kind);
    } else if (m.type === 'metadata') {
      S.metaTypes = m.types || [];
      refreshTypeHints();
    } else if (m.type === 'dictionary') {
      S.dictFiles = m.files || 0;
      if (m.kinds) {
        // Designer-style Russian captions where the core knows them
        Object.keys(m.kinds).forEach(function (k) {
          var props = m.kinds[k].props || {};
          Object.keys(props).forEach(function (t) {
            var ru = '';
            try { ru = FP.propertyTitle(t); } catch (e) { ru = ''; }
            if (/[А-Яа-яЁё]/.test(ru)) props[t].ru = ru;
          });
        });
      }
      window.FormItemProperties = m.kinds ? { kinds: m.kinds } : undefined;
      D.dictFull.textContent = m.kinds ? 'Словарь: ' + m.files + ' ' + plural(m.files, 'форма', 'формы', 'форм') : 'Словарь: нет';
      D.dictShort.textContent = m.kinds ? 'Слов. ' + m.files : 'Слов. —';
      D.dict.title = m.kinds
        ? 'Порядок и значения свойств выведены из форм вашей конфигурации (просмотрено: ' + m.files + '; ' + (m.root || '') + '). Нажмите, чтобы перестроить.'
        : 'Формы конфигурации не найдены — в палитре только заданные свойства. Нажмите, чтобы повторить.';
      D.dict.classList.toggle('off', !m.kinds);
      if (m.kinds) { try { S.moveTree = FE.moveTree(S.xml); } catch (e) { /* keep */ } renderProps(); if (panel && S.sel) showProps(); }
    } else if (m.type === 'dirty') {
      S.dirty = !!m.dirty;
      D.dirty.hidden = !S.dirty;
    } else if (m.type === 'name') {
      S.formName = m.name; if (D.formname) D.formname.textContent = m.name;
    }
  });

  // ---------- selection ----------
  function selectForm() {
    S.sel = { kind: 'form', name: '' };
    afterSelect();
  }
  function selectEntry(e) {
    S.sel = { kind: 'item', name: e.name, id: e.id };
    S.anchor = e.name;
    try { FP.highlight(D.preview, e.id); } catch (x) { /* not drawn */ }
    afterSelect();
  }
  function onPreviewSelect(selected) {
    if (!selected || !selected.id) return;
    var e = entryById(selected.id);
    if (!e) return;
    if (S.tab !== 'elements') setTab('elements');
    selectEntry(e);
    if (S.mode === 'narrow') setPane('props'); // one pane at a time: a click on the form means "show me its properties"
  }
  function afterSelect() {
    renderTree();
    revealSelectedRow();
    showProps();
    renderToolbarState();
    var nm = S.sel ? (S.sel.kind === 'form' ? 'Форма' : S.sel.name) : '';
    if (D.swProps) D.swProps.textContent = 'Свойства' + (nm ? ' · ' + nm : '');
  }

  // ---------- tabs ----------
  var TABS = [['elements', 'Элементы'], ['attrs', 'Реквизиты'], ['cmds', 'Команды']];
  function setTab(id) {
    S.tab = id;
    Array.prototype.forEach.call(D.tabs.children, function (b) { b.setAttribute('aria-selected', b.dataset.tab === id ? 'true' : 'false'); });
    D.toolbar.hidden = id !== 'elements';
    D.toolbar2.hidden = id === 'elements';
    D.adddlg.hidden = true;
    D.memberdlg.hidden = true;
    renderToolbarState();
    renderTree();
  }

  // ---------- tree ----------
  // Rows have a fixed height so that only the visible ones (and a margin) are in the DOM:
  // a 1500-element form is as light as a 30-element one.
  var ROW_H = 24, VIRT_MIN = 150, OVERSCAN = 25;
  function buildRows() {
    var rows = [];
    if (S.tab === 'elements') {
      rows.push({ k: 'form' });
      var skip = -1;
      var q = S.filter.toLowerCase();
      S.outline.forEach(function (e) {
        if (skip >= 0 && e.depth > skip) return;
        skip = -1;
        if (!S.showService && SERVICE_TAGS[e.tag]) return;
        if (q && (e.name + ' ' + e.title).toLowerCase().indexOf(q) < 0) return;
        rows.push({ k: 'item', e: e });
        if (!q && e.hasChildren && S.collapsed[e.id]) skip = e.depth;
      });
    } else if (S.tab === 'attrs') {
      S.attrs.forEach(function (a) { rows.push({ k: 'attr', a: a }); });
    } else {
      S.cmds.forEach(function (c) { rows.push({ k: 'cmd', c: c }); });
    }
    return rows;
  }
  function makeRow(r) {
    if (r.k === 'form') return formRow();
    if (r.k === 'item') return itemRow(r.e);
    if (r.k === 'attr') return simpleRow('attr', r.a.name, r.a.typeName || '', 'Attribute', r.a.name);
    return simpleRow('cmd', r.c.name, r.c.title && r.c.title !== r.c.name ? r.c.title : '', 'Command', r.c.name, r.c.action);
  }
  function renderTree() {
    S.rows = buildRows();
    D.treeSpacer.style.height = (S.rows.length * ROW_H) + 'px';
    D.treeEmpty.hidden = S.rows.length > 0;
    D.treeEmpty.textContent = S.tab === 'attrs' ? 'У формы нет реквизитов.' : S.tab === 'cmds' ? 'У формы нет команд.' : '';
    drawTreeWindow(true);
  }
  function drawTreeWindow(force) {
    var n = S.rows.length, first = 0, last = n;
    if (n > VIRT_MIN) {
      var top = D.tree.scrollTop, vh = D.tree.clientHeight || 600;
      first = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN);
      last = Math.min(n, Math.ceil((top + vh) / ROW_H) + OVERSCAN);
    }
    if (!force && first === S.winFirst && last === S.winLast) return;
    S.winFirst = first; S.winLast = last;
    // a row that is being dragged must stay in the document until the drop, or the browser drops the drag
    if (drag && drag.node && drag.node.isConnected) D.dragHolder.appendChild(drag.node);
    D.treeWin.textContent = '';
    var frag = document.createDocumentFragment();
    for (var i = first; i < last; i++) frag.appendChild(makeRow(S.rows[i]));
    D.treeWin.appendChild(frag);
    D.treeWin.style.transform = 'translateY(' + (first * ROW_H) + 'px)';
  }
  var treeRaf = 0;
  function onTreeScroll() {
    if (treeRaf) return;
    treeRaf = requestAnimationFrame(function () { treeRaf = 0; drawTreeWindow(false); });
  }
  // make the selected row visible, opening the groups above it
  function revealSelectedRow() {
    var s = S.sel;
    if (!s || s.kind === 'form') return;
    if (s.kind === 'item') {
      var byName = {};
      S.moveTree.forEach(function (x) { byName[x.name] = x; });
      var opened = false;
      for (var n = byName[s.name] && byName[byName[s.name].container], guard = 0; n && guard < 100; n = byName[n.container], guard++) {
        var en = entryByName(n.name);
        if (en && S.collapsed[en.id]) { S.collapsed[en.id] = false; opened = true; }
      }
      if (opened) renderTree();
    }
    var idx = -1;
    for (var i = 0; i < S.rows.length; i++) {
      var r = S.rows[i];
      if ((s.kind === 'item' && r.k === 'item' && r.e.name === s.name) || (s.kind === 'attr' && r.k === 'attr' && r.a.name === s.name)
        || (s.kind === 'cmd' && r.k === 'cmd' && r.c.name === s.name)) { idx = i; break; }
    }
    if (idx < 0) return;
    var y = idx * ROW_H, top = D.tree.scrollTop, vh = D.tree.clientHeight || 400;
    if (y < top + ROW_H) D.tree.scrollTop = Math.max(0, y - ROW_H * 2);
    else if (y + ROW_H > top + vh - ROW_H) D.tree.scrollTop = y - vh + ROW_H * 3;
    drawTreeWindow(false);
  }
  function isSelected(kind, name) { return !!S.sel && S.sel.kind === kind && S.sel.name === name; }

  function formRow() {
    return h('div', { class: 'row form' + (S.sel && S.sel.kind === 'form' ? ' sel' : ''), onclick: selectForm },
      h('span', { class: 'tw' }), icon('window', 'icon-form-etc'), h('span', { class: 'nm' }, 'Форма'),
      h('span', { class: 'ti' }, S.formName || ''));
  }
  function simpleRow(kind, name, sub, tag, propName, action) {
    var row = h('div', { class: 'row' + (isSelected(kind, name) ? ' sel' : ''), tabindex: '-1',
      onclick: function () { S.sel = { kind: kind, name: name }; afterSelect(); } },
      h('span', { class: 'tw' }), iconFor(tag), h('span', { class: 'nm' }, name), sub ? h('span', { class: 'ti' }, sub) : null);
    if (kind === 'cmd' && action) {
      row.appendChild(h('button', { type: 'button', class: 'go', title: 'Перейти к процедуре «' + action + '»',
        onclick: function (ev) { ev.stopPropagation(); openProc(action, '', ''); } }, hasProc(action) ? '→' : '+'));
    }
    return row;
  }

  var drag = null; // { name, kind }
  var drop = null;
  function itemRow(e) {
    var movable = S.moveTree.some(function (x) { return x.name === e.name; });
    var row = h('div', {
      class: 'row' + (isSelected('item', e.name) ? ' sel' : ''), 'data-id': e.id, draggable: movable ? 'true' : null,
      style: null, title: kindTitle(e.tag) + (e.typeName && e.typeName !== kindTitle(e.tag) ? ' · ' + e.typeName : '') + ' · строка ' + e.line,
      onclick: function () { selectEntry(e); },
      ondblclick: function () { vscode.postMessage({ type: 'revealXml', line: e.line }); }
    });
    row.style.paddingLeft = (6 + e.depth * 16) + 'px';
    var tw = h('span', { class: 'tw' }, e.hasChildren ? (S.collapsed[e.id] ? '▸' : '▾') : '');
    if (e.hasChildren) tw.addEventListener('click', function (ev) {
      ev.stopPropagation();
      S.collapsed[e.id] = !S.collapsed[e.id];
      renderTree();
    });
    row.appendChild(tw);
    row.appendChild(iconFor(e.tag));
    row.appendChild(h('span', { class: 'nm' }, e.name));
    var sub = e.title || e.dataPath || kindTitle(e.tag);
    if (sub) row.appendChild(h('span', { class: 'ti' }, sub));

    row.addEventListener('dragstart', function (ev) {
      drag = { name: e.name, kind: e.tag, node: row };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', e.name);
    });
    row.addEventListener('dragend', function () { drag = null; clearDrop(); D.dragHolder.textContent = ''; });
    row.addEventListener('dragover', function (ev) {
      if (!drag || drag.name === e.name) return;
      var zone = zoneFor(row, ev, e);
      clearDrop();
      if (!zone) return;
      ev.preventDefault();
      row.classList.add('d-' + zone);
      drop = { row: row, zone: zone, entry: e };
    });
    row.addEventListener('dragleave', clearDrop);
    row.addEventListener('drop', function (ev) {
      ev.preventDefault();
      if (!drag || !drop) return;
      var mv = drag, d = drop;
      clearDrop(); drag = null; D.dragHolder.textContent = '';
      var p = { element: mv.name };
      if (d.zone === 'inside') p.into = d.entry.name;
      else if (d.zone === 'before') p.before = d.entry.name;
      else p.after = d.entry.name;
      run(function (x) { return FE.moveElement(x, p); }, '', { kind: 'item', name: mv.name });
    });
    return row;
  }
  function clearDrop() {
    if (drop && drop.row) drop.row.classList.remove('d-before', 'd-after', 'd-inside');
    drop = null;
  }
  // Where would the dragged element go: the engine's own rule, asked while the pointer moves.
  function zoneFor(row, ev, e) {
    var r = row.getBoundingClientRect();
    var y = r.height ? (ev.clientY - r.top) / r.height : 0.5;
    var target = S.moveTree.filter(function (x) { return x.name === e.name; })[0];
    var inside = canContain(e.tag, drag.kind) && !isInside(drag.name, e.name);
    var beside = !!target && canContain(target.containerKind, drag.kind) && !isInside(drag.name, e.name);
    if (inside && y > 0.3 && y < 0.7) return 'inside';
    if (beside) return y < 0.5 ? 'before' : 'after';
    return inside ? 'inside' : null;
  }
  function canContain(containerKind, kind) {
    try { return !!FE.canContain(containerKind, kind); } catch (e) { return false; }
  }
  // true when `name` is `ancestor` or lies below it
  function isInside(ancestor, name) {
    var byName = {};
    S.moveTree.forEach(function (x) { byName[x.name] = x; });
    for (var n = byName[name], guard = 0; n && guard < 200; guard++) {
      if (n.container === ancestor) return true;
      n = byName[n.container];
    }
    return false;
  }

  // ---------- toolbar ----------
  function selectedItem() { return S.sel && S.sel.kind === 'item' ? entryByName(S.sel.name) : null; }
  function selectedMove() {
    var e = selectedItem();
    return e ? S.moveTree.filter(function (x) { return x.name === e.name; })[0] || null : null;
  }
  function moveBy(dir) {
    var me = selectedMove();
    if (!me) { toast('Этот элемент не переносится.', true); return; }
    var sibs = S.moveTree.filter(function (x) { return x.container === me.container; }).sort(function (a, b) { return a.index - b.index; });
    var i = sibs.map(function (x) { return x.name; }).indexOf(me.name);
    if (dir === 'up') {
      if (i <= 0) { toast('Элемент уже первый в группе.'); return; }
      run(function (x) { return FE.moveElement(x, { element: me.name, before: sibs[i - 1].name }); });
    } else if (dir === 'down') {
      if (i >= sibs.length - 1) { toast('Элемент уже последний в группе.'); return; }
      run(function (x) { return FE.moveElement(x, { element: me.name, after: sibs[i + 1].name }); });
    } else if (dir === 'in') {
      if (i <= 0) { toast('Нет предыдущего элемента, в который можно вложить.', true); return; }
      run(function (x) { return FE.moveElement(x, { element: me.name, into: sibs[i - 1].name }); });
    } else if (dir === 'out') {
      if (me.container === 'Form') { toast('Элемент уже на верхнем уровне.'); return; }
      run(function (x) { return FE.moveElement(x, { element: me.name, after: me.container }); });
    }
  }
  var deleteArmed = null;
  function deleteSelected(force) {
    var e = selectedItem();
    if (!e) return;
    var out;
    try { out = FE.removeElement(S.xml, { element: e.name, force: !!force }); } catch (err) {
      var msg = (err && err.message) || String(err);
      if (/force=true/.test(msg)) { showConfirm(msg.replace(/\s*Уберите ссылки или передайте force=true\.?/, ''), function () { deleteSelected(true); }); return; }
      toast(msg, true);
      return;
    }
    S.sel = null;
    commit(out.xml);
    toast('Удалено: ' + e.name + '. Отменить — кнопка «Отменить» вверху.');
  }
  function showConfirm(text, onForce) {
    D.confirm.textContent = '';
    D.confirm.appendChild(h('div', { class: 'cf-t' }, text));
    D.confirm.appendChild(h('div', { class: 'cf-a' },
      btn('Удалить вместе со ссылками', '', 'danger', function () { D.confirm.hidden = true; onForce(); }),
      btn('Отмена', '', '', function () { D.confirm.hidden = true; })));
    D.confirm.hidden = false;
  }
  function renderToolbarState() {
    var e = selectedItem();
    var me = selectedMove();
    Array.prototype.forEach.call(D.toolbar.querySelectorAll('[data-need]'), function (b) {
      var need = b.getAttribute('data-need');
      b.disabled = need === 'item' ? !e : need === 'move' ? !me : need === 'member' ? !(S.sel && (S.sel.kind === 'attr' || S.sel.kind === 'cmd')) : false;
    });
    Array.prototype.forEach.call(D.toolbar2.querySelectorAll('[data-need]'), function (b) {
      var need = b.getAttribute('data-need');
      b.disabled = need === 'member' ? !(S.sel && S.sel.kind === S.tab.replace('attrs', 'attr').replace('cmds', 'cmd')) : need === 'attr' ? !(S.sel && S.sel.kind === 'attr') : false;
    });
    D.save.disabled = false;
  }

  // ---------- add element ----------
  function buildAddDialog() {
    D.addKind = h('select', { onchange: onKindChange });
    Object.keys(KIND_RU).forEach(function (k) { D.addKind.appendChild(h('option', { value: k }, KIND_RU[k])); });
    D.addName = h('input', { type: 'text', spellcheck: 'false' });
    D.addWhere = h('select');
    D.addTitle = h('input', { type: 'text', placeholder: 'не обязательно' });
    D.addPath = h('input', { type: 'text', list: 'dl-paths', spellcheck: 'false' });
    D.addPathLb = h('label', null, 'Путь к данным');
    D.dlPaths = h('datalist', { id: 'dl-paths' });
    D.dlDataPaths = h('datalist', { id: 'dl-datapaths' });
    document.body.appendChild(D.dlDataPaths);
    var dlg = h('div', { class: 'adddlg-in' },
      h('label', null, 'Вид'), D.addKind,
      h('label', null, 'Имя'), D.addName,
      h('label', null, 'Куда'), D.addWhere,
      h('label', null, 'Заголовок'), D.addTitle,
      D.addPathLb, D.addPath, D.dlPaths,
      h('div', { class: 'dlg-a' }, btn('Добавить', '', 'pri', doAdd), btn('Закрыть', '', '', function () { D.adddlg.hidden = true; })));
    D.adddlg.appendChild(dlg);
  }
  function openAddDialog() {
    D.adddlg.hidden = !D.adddlg.hidden;
    if (D.adddlg.hidden) return;
    var e = selectedItem();
    // a sensible default kind next to the selection
    if (!D.addKind.dataset.touched) D.addKind.value = e && /Group|Pages|Page$/.test(e.tag) ? 'InputField' : 'InputField';
    onKindChange();
    D.addName.focus();
    D.addName.select();
  }
  function onKindChange() {
    var kind = D.addKind.value;
    D.addName.value = uniqueName(NAME_BASE[kind] || kind);
    // placement options the engine would accept
    var e = selectedItem();
    var me = selectedMove();
    D.addWhere.textContent = '';
    if (e && canContain(e.tag, kind)) D.addWhere.appendChild(h('option', { value: 'into' }, 'Внутрь «' + e.name + '»'));
    if (e && me && canContain(me.containerKind, kind)) {
      D.addWhere.appendChild(h('option', { value: 'after' }, 'После «' + e.name + '»'));
      D.addWhere.appendChild(h('option', { value: 'before' }, 'Перед «' + e.name + '»'));
    }
    if (canContain('Form', kind)) D.addWhere.appendChild(h('option', { value: 'form' }, 'В конец формы'));
    if (!D.addWhere.children.length) D.addWhere.appendChild(h('option', { value: '' }, 'Сюда добавить нельзя'));
    var isCmd = kind === 'Button';
    D.addPath.setAttribute('list', 'dl-paths');
    D.addPathLb.textContent = isCmd ? 'Команда' : 'Путь к данным';
    D.addPath.disabled = !(FIELD_KINDS[kind] || isCmd);
    D.addPath.placeholder = isCmd ? 'Form.Command.Имя' : FIELD_KINDS[kind] ? 'Объект.Реквизит' : '—';
    D.dlPaths.textContent = '';
    if (isCmd) {
      S.cmds.forEach(function (c) { D.dlPaths.appendChild(h('option', { value: 'Form.Command.' + c.name })); });
      D.dlPaths.appendChild(h('option', { value: 'Form.StandardCommand.Write' }));
      D.dlPaths.appendChild(h('option', { value: 'Form.StandardCommand.Close' }));
    } else {
      ensurePathHints();
      D.addPath.setAttribute('list', 'dl-datapaths');
    }
  }
  function doAdd() {
    var kind = D.addKind.value, name = D.addName.value.trim(), where = D.addWhere.value;
    if (!where) { toast('Сюда этот вид элемента добавить нельзя.', true); return; }
    var e = selectedItem();
    var p = { element: name, kind: kind };
    if (where === 'into') p.into = e.name;
    else if (where === 'after') p.after = e.name;
    else if (where === 'before') p.before = e.name;
    else if (where === 'form') p.into = 'Form';
    var props = {};
    if (D.addTitle.value.trim()) props.Title = D.addTitle.value.trim();
    if (!D.addPath.disabled && D.addPath.value.trim()) props[kind === 'Button' ? 'CommandName' : 'DataPath'] = D.addPath.value.trim();
    var out;
    try {
      out = FE.addElement(S.xml, p);
      if (Object.keys(props).length) out = { xml: FE.setProperties(out.xml, { element: name, properties: props }).xml };
    } catch (err) { toast((err && err.message) || String(err), true); return; }
    if (commit(out.xml, { select: { kind: 'item', name: name } })) {
      toast('Добавлено: ' + name);
      onKindChange();
    }
  }


  // ---------- rename ----------
  function startRename() {
    var cur = S.sel;
    if (!cur || cur.kind === 'form') return;
    revealSelectedRow();
    var row = D.treeWin.querySelector('.row.sel');
    var nm = row && row.querySelector('.nm');
    if (!nm) return;
    var old = cur.name;
    var input = h('input', { type: 'text', class: 'rename', value: old, spellcheck: 'false', 'aria-label': 'Новое имя' });
    nm.replaceWith(input);
    input.focus(); input.select();
    var done = false;
    function finish(apply) {
      if (done) return;
      done = true;
      var v = input.value.trim();
      if (apply && v && v !== old) doRename(cur, v); else renderTree();
    }
    input.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    input.addEventListener('click', function (ev) { ev.stopPropagation(); });
    input.addEventListener('blur', function () { finish(true); });
  }
  function doRename(cur, newName) {
    var old = cur.name, res;
    try {
      if (cur.kind === 'item') { var en = entryByName(old); res = X.renameItem(S.xml, { name: old, newName: newName, line: en ? en.line : 0 }); }
      else if (cur.kind === 'attr') res = X.renameAttribute(S.xml, { name: old, newName: newName });
      else res = X.renameCommand(S.xml, { name: old, newName: newName });
    } catch (err) { toast((err && err.message) || String(err), true); renderTree(); return; }
    var next = cur.kind === 'item' ? { kind: 'item', name: newName, id: cur.id } : { kind: cur.kind, name: newName };
    if (!commit(res.xml, { select: next })) { renderTree(); return; }
    toast('Переименовано: ' + old + ' → ' + newName + (res.references ? ' · исправлено ссылок: ' + res.references : '') + '. Проверьте оставшиеся упоминания.');
    showMentions(old, X.mentions(res.xml, old, 40));
    vscode.postMessage({ type: 'findInModule', name: old });
  }
  function showMentions(name, formHits) {
    S.mentionsData = { name: name, form: formHits, module: null, hasModule: false };
    renderMentions();
  }
  function renderMentions() {
    var d = S.mentionsData;
    D.mentions.textContent = '';
    if (!d) { D.mentions.hidden = true; return; }
    D.mentions.hidden = false;
    var total = d.form.length + (d.module ? d.module.length : 0);
    D.mentions.appendChild(h('div', { class: 'mn-h' },
      h('span', null, 'Старое имя «' + d.name + '» ещё встречается: ' + total + (d.module === null ? ' (ищу в модуле…)' : '')),
      h('button', { type: 'button', class: 'tb mn-x', title: 'Закрыть', onclick: function () { S.mentionsData = null; renderMentions(); } }, icon('x'))));
    d.form.forEach(function (x) {
      D.mentions.appendChild(h('div', { class: 'mn', onclick: function () { vscode.postMessage({ type: 'revealXml', line: x.line }); } },
        h('span', { class: 'mn-w' }, 'Form.xml:' + x.line), h('span', { class: 'mn-t' }, x.text)));
    });
    (d.module || []).forEach(function (x) {
      D.mentions.appendChild(h('div', { class: 'mn', onclick: function () { vscode.postMessage({ type: 'openModuleAt', line: x.line }); } },
        h('span', { class: 'mn-w' }, 'Module.bsl:' + x.line), h('span', { class: 'mn-t' }, x.text)));
    });
    if (!total && d.module !== null) D.mentions.appendChild(h('div', { class: 'empty' }, d.hasModule ? 'Других упоминаний не найдено — ни в форме, ни в модуле.' : 'В форме других упоминаний нет (модуль формы не найден).'));
  }
  // jump from the module to an element of the form
  function selectByName(name, kind) {
    if (kind === 'Command') {
      setTab('cmds'); S.sel = { kind: 'cmd', name: name }; afterSelect();
      return;
    }
    if (!name) { setTab('elements'); selectForm(); return; }
    var e = entryByName(name);
    if (!e) { toast('Элемент «' + name + '» не найден в форме.', true); return; }
    if (S.tab !== 'elements') setTab('elements');
    selectEntry(e);
    revealSelectedRow();
    if (S.mode === 'narrow') setPane('props');
  }

  // ---------- attributes and commands ----------
  function selectedMember() {
    var s = S.sel;
    if (!s) return null;
    if (s.kind === 'attr') { var a = S.attrs.filter(function (x) { return x.name === s.name; })[0]; return a ? { kind: 'attr', name: a.name, line: a.line, typeName: a.typeName } : null; }
    if (s.kind === 'cmd') { var c = S.cmds.filter(function (x) { return x.name === s.name; })[0]; return c ? { kind: 'cmd', name: c.name, line: lineOfMember('Command', c.name) } : null; }
    return null;
  }
  function lineOfMember(tag, name) {
    var re = new RegExp('<' + tag + '\\s+name="' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"');
    var lines = S.xml.split('\n');
    for (var i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
    return 1;
  }
  function buildMemberDialog() {
    D.mName = h('input', { type: 'text', spellcheck: 'false' });
    D.mType = h('input', { type: 'text', list: 'dl-types', spellcheck: 'false', placeholder: 'Строка(100), Число(15,2), Булево, Дата, СправочникСсылка.Имя, ТаблицаЗначений' });
    D.mTitle = h('input', { type: 'text', placeholder: 'не обязательно' });
    D.mAction = h('input', { type: 'text', spellcheck: 'false', placeholder: 'имя процедуры, не обязательно' });
    D.mTypeLb = h('label', null, 'Тип');
    D.mTypeRow = [D.mTypeLb, D.mType];
    D.mActLb = h('label', null, 'Действие');
    D.dlTypes = h('datalist', { id: 'dl-types' });
    var types = D.dlTypes;
    refreshTypeHints();
    D.memberdlg.appendChild(h('div', { class: 'adddlg-in' },
      h('label', null, 'Имя'), D.mName, D.mTypeLb, D.mType, D.mActLb, D.mAction, h('label', null, 'Заголовок'), D.mTitle, types,
      h('div', { class: 'dlg-a' }, btn('Добавить', '', 'pri', doAddMember), btn('Закрыть', '', '', function () { D.memberdlg.hidden = true; }))));
  }
  var PRIMITIVE_TYPES = ['Строка(100)', 'Число(15,2)', 'Булево', 'Дата', 'ДатаВремя', 'ТаблицаЗначений', 'ДеревоЗначений', 'СписокЗначений'];
  function refreshTypeHints() {
    if (!D.dlTypes) return;
    D.dlTypes.textContent = '';
    PRIMITIVE_TYPES.concat(S.metaTypes).forEach(function (v) { D.dlTypes.appendChild(h('option', { value: v })); });
  }
  var TYPE_RU = { 'ТаблицаЗначений': 'ValueTable', 'ДеревоЗначений': 'ValueTree', 'СписокЗначений': 'ValueList',
    'СправочникСсылка': 'CatalogRef', 'ДокументСсылка': 'DocumentRef', 'ПеречислениеСсылка': 'EnumRef',
    'СправочникОбъект': 'CatalogObject', 'ДокументОбъект': 'DocumentObject', 'ПланВидовХарактеристикСсылка': 'ChartOfCharacteristicTypesRef' };
  var typeSpelling = X.typeSpelling;
  function openMemberDialog() {
    D.memberdlg.hidden = !D.memberdlg.hidden;
    if (D.memberdlg.hidden) return;
    var isAttr = S.tab === 'attrs';
    D.mTypeLb.hidden = D.mType.hidden = !isAttr;
    D.mActLb.hidden = D.mAction.hidden = isAttr;
    D.mName.value = isAttr ? uniqueMember('Реквизит') : uniqueMember('Команда');
    D.mType.value = ''; D.mAction.value = ''; D.mTitle.value = '';
    D.mName.focus(); D.mName.select();
  }
  function uniqueMember(base) {
    var used = {};
    (S.tab === 'attrs' ? S.attrs : S.cmds).forEach(function (m) { used[m.name] = 1; });
    var n = base, i = 1;
    while (used[n]) n = base + (i++);
    return n;
  }
  function doAddMember() {
    var isAttr = S.tab === 'attrs';
    var name = D.mName.value.trim();
    var p = { name: name };
    if (D.mTitle.value.trim()) p.title = D.mTitle.value.trim();
    var out;
    try {
      if (isAttr) {
        if (!D.mType.value.trim()) { toast('Укажите тип реквизита.', true); return; }
        p.type = typeSpelling(D.mType.value);
        out = FE.setAttribute(S.xml, p);
      } else {
        if (D.mAction.value.trim()) p.action = D.mAction.value.trim();
        out = FE.setCommand(S.xml, p);
      }
    } catch (err) { toast((err && err.message) || String(err), true); return; }
    if (commit(out.xml, { select: { kind: isAttr ? 'attr' : 'cmd', name: name } })) {
      toast((isAttr ? 'Реквизит добавлен: ' : 'Команда добавлена: ') + name);
      D.memberdlg.hidden = true;
    }
  }
  function deleteMember(force) {
    var m = selectedMember();
    if (!m) return;
    var out;
    try {
      out = m.kind === 'attr' ? FE.setAttribute(S.xml, { name: m.name, remove: true, force: !!force })
        : FE.setCommand(S.xml, { name: m.name, remove: true, force: !!force });
    } catch (err) {
      var msg = (err && err.message) || String(err);
      if (/force=true/.test(msg)) { showConfirm(msg.replace(/\s*Уберите ссылки или передайте force=true\.?/, ''), function () { deleteMember(true); }); return; }
      toast(msg, true);
      return;
    }
    S.sel = null;
    commit(out.xml);
    toast('Удалено: ' + m.name);
  }
  // "Place on form": a field for the selected attribute, next to what was last selected among the elements.
  function placeOnForm() {
    var m = selectedMember();
    if (!m || m.kind !== 'attr') return;
    var t = String(m.typeName || '');
    var kind = /таблиц|дерево|ValueTable|ValueTree/i.test(t) ? 'Table' : /булево|boolean/i.test(t) ? 'CheckBoxField' : 'InputField';
    var name = uniqueName(m.name); // an item may carry the name of its attribute
    var anchor = S.anchor ? entryByName(S.anchor) : null;
    var mv = anchor ? S.moveTree.filter(function (x) { return x.name === anchor.name; })[0] : null;
    var where = { into: 'Form' };
    if (anchor && canContain(anchor.tag, kind)) where = { into: anchor.name };
    else if (anchor && mv && canContain(mv.containerKind, kind)) where = { after: anchor.name };
    var out;
    try {
      out = FE.addElement(S.xml, Object.assign({ element: name, kind: kind }, where));
      out = FE.setProperties(out.xml, { element: name, properties: { DataPath: m.name } });
    } catch (err) { toast((err && err.message) || String(err), true); return; }
    S.tab = 'elements';
    setTab('elements');
    if (commit(out.xml, { select: { kind: 'item', name: name } })) toast('Элемент «' + name + '» добавлен на форму.');
  }

  // ---------- extension forms: Before / After / Override ----------
  var CALL_RU = { Before: 'Перед', After: 'После', Override: 'Вместо' };
  var CALL_HINT = {
    Before: 'выполняется до типового обработчика; типовой код тоже выполняется',
    After: 'выполняется после типового обработчика; типовой код тоже выполняется',
    Override: 'выполняется вместо типового обработчика; типовой код не выполняется'
  };
  // what the selection stands for, when it is something the extension borrowed
  function extOwner() {
    if (!S.isExt || !S.sel || !S.borrowed) return null;
    var cur = S.sel;
    if (cur.kind === 'form') return { kind: 'Form', name: '' };
    if (cur.kind === 'cmd') return S.borrowed.commands[cur.name] ? { kind: 'Command', name: cur.name } : null;
    if (cur.kind === 'item') {
      var e = entryByName(cur.name);
      return e && S.borrowed.items[cur.name] ? { kind: e.tag, name: cur.name } : null;
    }
    return null;
  }
  function defaultHandlerName(owner, event, callType) {
    var prefix = (S.ctx && S.ctx.namePrefix) || '';
    var base = owner.kind === 'Command' ? owner.name : FE.handlerName(owner.name || 'Form', event);
    return prefix + base + CALL_RU[callType];
  }
  function commitCall(owner, event, callType, handler, thenOpen) {
    var done = run(function (x) {
      return { xml: owner.kind === 'Command'
        ? X.setActionCall(x, { command: owner.name, callType: callType, handler: handler }, FE)
        : X.setEventCall(x, { owner: owner.name, event: event, callType: callType, handler: handler }, FE) };
    });
    if (done && handler && thenOpen) openProc(handler, owner.kind, event);
    return done;
  }
  function callEditor(owner, event, callType, handler) {
    var def = defaultHandlerName(owner, event, callType);
    var input = h('input', { type: 'text', class: 'fp-prop-input', value: handler || '', placeholder: def, spellcheck: 'false', 'aria-label': 'Имя процедуры' });
    var box = h('div', { class: 'ext-editor' }, h('div', { class: 'ext-ed-h' }, CALL_RU[callType] + ' — ' + CALL_HINT[callType]));
    var row = h('div', { class: 'fp-prop-value fp-event-value' }, input);
    if (handler) {
      input.addEventListener('change', function () { commitCall(owner, event, callType, input.value.trim(), false); });
      row.appendChild(h('button', { type: 'button', class: 'fp-event-go', title: hasProc(handler) ? 'Перейти к процедуре' : 'Создать процедуру в модуле',
        onclick: function () { openProc(handler, owner.kind, event); } }, hasProc(handler) ? '→' : '+'));
      row.appendChild(h('button', { type: 'button', class: 'fp-event-go ext-x', title: 'Убрать этот обработчик',
        onclick: function () { S.extOpen = null; commitCall(owner, event, callType, '', false); } }, '×'));
    } else {
      row.appendChild(h('button', { type: 'button', class: 'fp-event-go', title: 'Назначить обработчик и создать процедуру в модуле',
        onclick: function () { commitCall(owner, event, callType, input.value.trim() || def, true); } }, '+'));
      setTimeout(function () { try { input.focus(); } catch (e) { /* detached */ } }, 0);
    }
    box.appendChild(row);
    return box;
  }
  function callRow(owner, event, title, tip, calls) {
    var assigned = {};
    calls.forEach(function (c) { assigned[c.callType] = c.handler; });
    var any = Object.keys(assigned).some(function (k) { return assigned[k]; });
    var chips = h('div', { class: 'ext-chips' }, ['Before', 'After', 'Override'].map(function (ct) {
      var key = owner.kind + ':' + owner.name + ':' + event + ':' + ct;
      var open = S.extOpen === key;
      return h('button', { type: 'button', class: 'ext-chip' + (assigned[ct] ? ' on' : '') + (open ? ' open' : ''), 'aria-pressed': String(open),
        title: assigned[ct] ? CALL_RU[ct] + ': ' + assigned[ct] : 'Задать обработчик «' + CALL_RU[ct] + '»',
        onclick: function () { S.extOpen = open ? null : key; renderProps(); } }, CALL_RU[ct]);
    }));
    var wrap = h('div', { class: 'ext-ev' });
    wrap.appendChild(h('div', { class: 'fp-prop' + (any ? ' fp-prop-set' : '') }, h('div', { class: 'fp-prop-name', title: tip }, title), chips));
    ['Before', 'After', 'Override'].forEach(function (ct) {
      if (S.extOpen === owner.kind + ':' + owner.name + ':' + event + ':' + ct) wrap.appendChild(callEditor(owner, event, ct, assigned[ct] || ''));
    });
    return wrap;
  }
  function buildExtEvents(owner) {
    var box = h('div', { class: 'ext-events' });
    box.appendChild(h('div', { class: 'fp-props-section' }, 'События расширения'));
    box.appendChild(h('div', { class: 'ext-hint' }, 'Заимствованный элемент: у события можно задать обработчик «Перед», «После» или «Вместо» типового.'));
    var cmdName = owner.kind === 'Command' ? owner.name : '';
    if (owner.kind !== 'Command') {
      var calls = X.readEventCalls(S.xml, owner.name);
      var evs = [];
      try { evs = FE.eventsFor(owner.kind); } catch (e) { evs = []; }
      // events that already have a handler first, the rest in the platform's order
      var used = function (ev) { return calls.some(function (c) { return c.event === ev.name && c.handler; }); };
      evs = evs.filter(used).concat(evs.filter(function (ev) { return !used(ev); }));
      evs.forEach(function (ev) {
        box.appendChild(callRow(owner, ev.name, ev.title, ev.name + (ev.directive ? ' · ' + ev.directive : ''), calls.filter(function (c) { return c.event === ev.name; })));
      });
      // a button runs a command of the form: its action has call types too
      try {
        var rd = FE.readEvents(S.xml, owner.name);
        if (rd && rd.command && rd.command.exists && S.borrowed.commands[rd.command.name]) cmdName = rd.command.name;
      } catch (e) { /* no command */ }
    }
    if (cmdName) {
      var co = { kind: 'Command', name: cmdName };
      box.appendChild(callRow(co, '', 'Действие команды ' + cmdName, 'У кнопки нет своих событий: она выполняет команду формы.', X.readActionCalls(S.xml, cmdName)));
    }
    return box;
  }
  // The panel draws its own "События" block; for borrowed things it is replaced by the one with call types.
  function enhanceEvents(list) {
    if (S.enhancing || list.querySelector('.ext-events')) return;
    var owner = extOwner();
    if (!owner) return;
    var head = Array.prototype.filter.call(list.children, function (c) { return c.classList.contains('fp-props-section') && c.textContent === 'События'; })[0];
    S.enhancing = true;
    try {
      if (head) { while (head.nextSibling) list.removeChild(head.nextSibling); list.removeChild(head); }
      else if (owner.kind !== 'Command') return;
      list.appendChild(buildExtEvents(owner));
    } finally { S.enhancing = false; }
  }

  // ---------- data path hints ----------
  // The paths a field can be bound to: attributes of the form, the columns of its tables and, below the main
  // attribute, the attributes and tabular sections of the object it holds (from the descriptor next to the form).
  function ensurePathHints() {
    if (S.pathsFor === S.xml && S.pathsCtx === S.ctx) return;
    S.pathsFor = S.xml; S.pathsCtx = S.ctx;
    var meta = null;
    try { meta = S.ctx && S.ctx.objectMeta ? X.objectPaths(S.ctx.objectMeta) : null; } catch (e) { meta = null; }
    var list = [];
    try { list = X.dataPaths(X.formAttributes(S.xml), meta); } catch (e) { list = []; }
    D.dlDataPaths.textContent = '';
    list.forEach(function (v) { D.dlDataPaths.appendChild(h('option', { value: v })); });
  }
  // the panel draws its own inputs: bind the "Путь к данным" one to the list
  function hintPaths(list) {
    var rows = list.querySelectorAll('.fp-prop');
    for (var i = 0; i < rows.length; i++) {
      var nm = rows[i].querySelector('.fp-prop-name');
      if (!nm || nm.textContent !== 'Путь к данным') continue;
      var input = rows[i].querySelector('input[type=text], input:not([type])');
      if (input && !input.hasAttribute('list')) { ensurePathHints(); input.setAttribute('list', 'dl-datapaths'); }
    }
  }

  // ---------- properties ----------
  function buildProps() {
    panel = FPR.panel(document, {
      xml: function () { return S.xml; },
      apply: function (edits, next) { commit(next); },
      onError: function (m) { toast(m, true); },
      handlers: {
        exists: function (name) { return hasProc(name); },
        open: function (element, kind, event, handler) {
          // assign the handler first when the event had none, then open or create the procedure
          var current = null;
          try {
            var ev = FE.readEvents(S.xml, element);
            (ev.events || []).forEach(function (x) { if (x.name === event) current = x.handler; });
          } catch (e) { /* fall through */ }
          if (current !== handler) {
            if (!run(function (x) { return FE.setEvent(x, { element: element, event: event, handler: handler }); })) return;
          }
          openProc(handler, kind, event);
        },
        openCommand: function (action) { openProc(action, 'Command', ''); }
      }
    });
    D.propsHost.appendChild(panel.element);
    var plist = panel.element.querySelector('.fp-props-list');
    if (plist && window.MutationObserver) new MutationObserver(function () { hintPaths(plist); enhanceEvents(plist); }).observe(plist, { childList: true });
  }
  function openProc(handler, kind, event) {
    if (!handler) return;
    var stub = '';
    try { stub = FE.handlerStub(kind || 'Command', event, handler, S.eol); } catch (e) { stub = ''; }
    vscode.postMessage({ type: 'openHandler', handler: handler, stub: stub });
  }
  function showProps() {
    var s = S.sel;
    if (!panel) return;
    if (!s) { panel.show(null); return; }
    panel.show(panelName(s));
  }
  // An attribute or a command may share its name with an item: the panel must be told which one is meant.
  function panelName(s) {
    if (s.kind === 'form') return '';
    if (s.kind === 'attr') return 'Attribute:' + s.name;
    if (s.kind === 'cmd') return 'Command:' + s.name;
    return s.name;
  }
  function renderProps() {
    if (!panel) return;
    var s = S.sel;
    if (!s) { panel.show(null); return; }
    panel.show(panelName(s));
  }

  // ---------- validation ----------
  function scheduleValidate() {
    clearTimeout(S.validateTimer);
    S.validateTimer = setTimeout(validate, 350);
  }
  function validate() {
    if (!S.model || S.error) return;
    var v;
    try { v = FV.validateForm(S.xml, { path: S.path }); } catch (e) { return; }
    var list = [];
    function add(arr, sev) {
      (arr || []).forEach(function (x) {
        var en = x.element ? entryByName(x.element) : null;
        list.push({ severity: sev, code: x.code, message: x.message, element: x.element || '', line: en ? en.line : 1 });
      });
    }
    add(v.errors, 'error'); add(v.warnings, 'warning'); add(v.info, 'info');
    if (S.procsLoaded) {
      X.scanHandlers(S.xml).forEach(function (hd) {
        if (hasProc(hd.handler)) return;
        var ev = hd.event ? (FE.eventTitle(hd.event) || hd.event) : '';
        var ctRu = hd.callType ? ', ' + CALL_RU[hd.callType].toLowerCase() : '';
        var who = hd.ownerTag === 'Command' ? 'команда «' + hd.owner + '»' + ctRu : (hd.owner ? hd.owner + (ev ? ', ' + ev : '') + ctRu : (ev ? 'форма, ' + ev : 'форма') + ctRu);
        list.push({ severity: 'warning', code: 'handler-missing', element: hd.owner || '', line: hd.line,
          message: 'Обработчик «' + hd.handler + '» (' + who + ') не найден в модуле формы.',
          fix: { handler: hd.handler, kind: hd.ownerTag, event: hd.event } });
      });
    }
    S.problems = list;
    var e = list.filter(function (x) { return x.severity === 'error'; }).length;
    var w = list.filter(function (x) { return x.severity === 'warning'; }).length;
    D.chipE.textContent = String(e); D.chipW.textContent = String(w);
    D.chipE.parentNode.className = 'chip' + (e ? ' bad' : '');
    D.chipW.parentNode.className = 'chip' + (w ? ' warn' : '');
    renderProblems();
    vscode.postMessage({ type: 'problems', list: list.filter(function (x) { return x.severity !== 'info'; }) });
  }
  function renderProblems() {
    D.problems.textContent = '';
    if (!S.problems.length) { D.problems.appendChild(h('div', { class: 'empty' }, 'Замечаний нет.')); return; }
    S.problems.forEach(function (p) {
      var row = h('div', { class: 'pb ' + p.severity, title: p.code || '' },
        h('span', { class: 'pb-s' }, p.severity === 'error' ? '●' : p.severity === 'warning' ? '▲' : 'i'),
        h('span', { class: 'pb-m' }, p.message),
        p.element ? h('span', { class: 'pb-e' }, p.element) : null,
        p.fix ? h('button', { type: 'button', class: 'tb pb-fix', title: 'Создать процедуру в модуле формы',
          onclick: function (ev) { ev.stopPropagation(); openProc(p.fix.handler, p.fix.kind, p.fix.event); } }, 'Создать') : null);
      row.addEventListener('click', function () {
        var en = p.element ? entryByName(p.element) : null;
        if (en) { setTab('elements'); selectEntry(en); }
        vscode.postMessage({ type: 'revealXml', line: p.line });
      });
      D.problems.appendChild(row);
    });
  }

  // ---------- layout ----------
  // Icons the shared sprite does not have (same stroke style as the rest).
  function injectSymbols() {
    if (document.getElementById('i-max')) return;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">'
      + '<symbol id="i-max" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></symbol>'
      + '<symbol id="i-pane-left" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></symbol>'
      + '<symbol id="i-pane-right" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></symbol>'
      + '</svg>';
    var d = document.createElement('div'); d.hidden = true; d.innerHTML = svg; document.body.appendChild(d);
  }
  function saveState(patch) {
    var st = (vscode.getState && vscode.getState()) || {};
    Object.keys(patch).forEach(function (k) { st[k] = patch[k]; });
    vscode.setState && vscode.setState(st);
  }

  function build() {
    var root = document.getElementById('studio');
    D.root = root;
    root.className = 'studio';
    injectSymbols();
    var saved = (vscode.getState && vscode.getState()) || {};
    S.hide = saved.hide || { tree: false, props: false };
    S.pane = saved.pane || 'tree';
    S.mode = 'wide';

    D.tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(function (t) {
      return h('button', { type: 'button', role: 'tab', class: 'tab', 'data-tab': t[0], 'aria-selected': t[0] === S.tab ? 'true' : 'false',
        onclick: function () { setTab(t[0]); } }, t[1]);
    }));
    D.toolbar = h('div', { class: 'toolbar' },
      btn('', 'Добавить элемент', 'pri', openAddDialog, 'plus'),
      btn('', 'Вверх (Alt+↑)', '', function () { moveBy('up'); }, 'arrow-up'),
      btn('', 'Вниз (Alt+↓)', '', function () { moveBy('down'); }, 'arrow-down'),
      btn('', 'Вложить в предыдущий элемент', '', function () { moveBy('in'); }, 'arrow-right'),
      btn('', 'Вынести на уровень выше', '', function () { moveBy('out'); }, 'arrow-left'),
      btn('', 'Удалить (Delete)', 'danger', function () { deleteSelected(false); }, 'x'),
      btn('', 'Показать в XML (двойной щелчок)', '', function () { var e = selectedItem(); vscode.postMessage({ type: 'revealXml', line: e ? e.line : 1 }); }, 'code'),
      btn('', 'Переименовать (F2)', '', startRename, 'pencil'),
      D.svc = btn('', 'Показать служебные элементы таблиц (строка поиска, состояние просмотра)', '', function () {
        S.showService = !S.showService; D.svc.classList.toggle('on', S.showService); renderTree();
      }, 'eye'));
    var kids = D.toolbar.children;
    [1, 2, 3, 4, 5, 6, 7].forEach(function (i) { kids[i].setAttribute('data-need', i <= 4 ? 'move' : 'item'); });
    D.toolbar2 = h('div', { class: 'toolbar', hidden: true },
      btn('', 'Добавить', 'pri', openMemberDialog, 'plus'),
      btn('', 'Удалить', 'danger', function () { deleteMember(false); }, 'x'),
      btn('', 'Переименовать (F2)', '', startRename, 'pencil'),
      btn('Разместить на форме', 'Создать элемент формы для выбранного реквизита', '', placeOnForm, 'forms'),
      btn('', 'Показать в XML', '', function () { var m = selectedMember(); if (m) vscode.postMessage({ type: 'revealXml', line: m.line }); }, 'code'));
    Array.prototype.forEach.call(D.toolbar2.children, function (b, i) { b.setAttribute('data-need', i === 3 ? 'attr' : 'member'); });
    D.toolbar2.children[0].removeAttribute('data-need');
    D.memberdlg = h('div', { class: 'adddlg', hidden: true });
    D.adddlg = h('div', { class: 'adddlg', hidden: true });
    D.confirm = h('div', { class: 'confirm', hidden: true });
    D.filter = h('input', { type: 'search', class: 'filter', placeholder: 'Поиск элемента', oninput: function () { S.filter = D.filter.value; renderTree(); } });
    D.treeWin = h('div', { class: 'tree-win' });
    D.treeSpacer = h('div', { class: 'tree-spacer' }, D.treeWin);
    D.treeEmpty = h('div', { class: 'empty', hidden: true });
    D.dragHolder = h('div', { class: 'drag-holder' });
    D.tree = h('div', { class: 'tree', tabindex: '0', onkeydown: onTreeKey, onscroll: onTreeScroll }, D.treeSpacer, D.treeEmpty, D.dragHolder);
    var left = h('section', { class: 'pane pane-tree', 'data-pane': 'tree' }, D.tabs, D.toolbar, D.toolbar2, D.filter, D.adddlg, D.memberdlg, D.confirm, D.tree);

    // header across the whole workbench
    D.formname = h('span', { class: 'fname' });
    D.dirty = h('span', { class: 'dirty', title: 'Есть несохранённые изменения', hidden: true }, '●');
    D.extBadge = h('span', { class: 'ext-badge', hidden: true, title: 'Форма заимствована расширением: у обработчиков заимствованных элементов можно выбрать «Перед», «После» или «Вместо»; заимствованное нельзя переименовать.' }, 'Расширение');
    D.chipE = h('b', null, '0'); D.chipW = h('b', null, '0');
    D.dictFull = h('span', { class: 'dl-full' }, 'Словарь: …');
    D.dictShort = h('span', { class: 'dl-short' }, 'Слов.');
    D.dict = h('button', { type: 'button', class: 'chip off', title: 'Словарь свойств строится по формам вашей конфигурации',
      onclick: function () { D.dictFull.textContent = 'Словарь: строится…'; D.dictShort.textContent = '…'; vscode.postMessage({ type: 'rebuildDictionary' }); } }, D.dictFull, D.dictShort);
    D.save = btn('Сохранить', 'Сохранить файл (Ctrl+S)', '', function () { vscode.postMessage({ type: 'save' }); }, 'save');
    D.btnTree = btn('', 'Показать или скрыть дерево элементов', 'toggle tb-pane', function () { togglePane('tree'); }, 'pane-left');
    D.btnProps = btn('', 'Показать или скрыть свойства', 'toggle tb-pane', function () { togglePane('props'); }, 'pane-right');
    D.btnMax = btn('', 'Развернуть редактор на всё окно VS Code (повторное нажатие возвращает обратно)', 'toggle', function () { vscode.postMessage({ type: 'maximize' }); }, 'max');
    D.chipProblems = h('button', { type: 'button', class: 'chip', title: 'Замечания проверки формы', onclick: function () {
      if (S.mode === 'narrow' && S.pane !== 'preview') { setPane('preview'); D.problems.hidden = false; return; }
      D.problems.hidden = !D.problems.hidden;
    } }, h('span', null, '● '), D.chipE, h('span', null, '  ▲ '), D.chipW);
    var top = h('header', { class: 'topbar' },
      h('span', { class: 'fl' }, D.formname, D.dirty, D.extBadge),
      btn('Отменить', 'Отменить последнюю правку', '', function () { vscode.postMessage({ type: 'undo' }); }, 'arrow-back-up'),
      btn('Повторить', 'Повторить', '', function () { vscode.postMessage({ type: 'redo' }); }, 'arrow-forward-up'),
      D.save,
      btn('', 'Перечитать форму и контекст конфигурации', '', function () { vscode.postMessage({ type: 'reload' }); }, 'refresh'),
      D.dict, D.chipProblems, D.btnTree, D.btnProps, D.btnMax);
    D.swTree = h('button', { type: 'button', role: 'tab', 'data-pane': 'tree', onclick: function () { setPane('tree'); } }, 'Дерево');
    D.swPreview = h('button', { type: 'button', role: 'tab', 'data-pane': 'preview', onclick: function () { setPane('preview'); } }, 'Форма');
    D.swProps = h('button', { type: 'button', role: 'tab', 'data-pane': 'props', onclick: function () { setPane('props'); } }, 'Свойства');
    D.paneswitch = h('nav', { class: 'paneswitch', role: 'tablist', hidden: true }, D.swTree, D.swPreview, D.swProps);
    D.toast = h('div', { class: 'toast' });
    D.banner = h('div', { class: 'banner', hidden: true });

    D.preview = h('div', { class: 'preview-inner' }); // the core owns this node's className
    D.previewWrap = h('div', { class: 'preview-host' }, D.preview);
    D.mentions = h('div', { class: 'mentions', hidden: true });
    D.problems = h('div', { class: 'problems', hidden: true });
    var mid = h('section', { class: 'pane pane-preview', 'data-pane': 'preview' }, D.previewWrap, D.mentions, D.problems);

    D.propsHost = h('div', { class: 'props-host' });
    var right = h('section', { class: 'pane pane-props', 'data-pane': 'props' }, h('div', { class: 'pane-h' }, 'Свойства'), D.propsHost);

    var s1 = h('div', { class: 'split s1', 'data-var': '--w-tree', 'data-dir': '1', 'data-axis': 'x' });
    var s2 = h('div', { class: 'split s2', 'data-var': '--w-props', 'data-dir': '-1', 'data-axis': 'x' });
    var s3 = h('div', { class: 'split s3', 'data-var': '--h-props', 'data-dir': '-1', 'data-axis': 'y' });
    var colLeft = h('div', { class: 'col-left' }, left, s3, right);
    D.grid = h('div', { class: 'grid' }, colLeft, s1, mid, s2);
    // `right` lives in the left column in the medium layout and is placed by CSS order elsewhere
    root.appendChild(top); root.appendChild(D.paneswitch); root.appendChild(D.banner); root.appendChild(D.toast); root.appendChild(D.grid);
    buildAddDialog();
    buildMemberDialog();
    buildProps();
    wireSplitters(root, [s1, s2, s3]);
    setTab(S.tab);
    watchLayout();
  }

  // ---------- adaptive layout ----------
  // wide: tree | form | properties;  medium: (tree over properties) | form;  narrow: one pane at a time.
  var WIDE_MIN = 1150, MEDIUM_MIN = 720, COMPACT_BELOW = 980;
  function applyLayout() {
    var w = D.root.getBoundingClientRect().width || window.innerWidth;
    var mode = w >= WIDE_MIN ? 'wide' : w >= MEDIUM_MIN ? 'medium' : 'narrow';
    var cl = D.root.classList;
    var changed = S.mode !== mode;
    ['wide', 'medium', 'narrow'].forEach(function (m) { cl.toggle('mode-' + m, m === mode); });
    cl.toggle('compact', w < COMPACT_BELOW);
    cl.toggle('hide-tree', !!S.hide.tree && mode !== 'narrow');
    cl.toggle('hide-props', !!S.hide.props && mode !== 'narrow');
    ['tree', 'preview', 'props'].forEach(function (p) { cl.toggle('show-' + p, S.pane === p); });
    S.mode = mode;
    D.paneswitch.hidden = mode !== 'narrow';
    D.swTree.setAttribute('aria-selected', S.pane === 'tree'); D.swPreview.setAttribute('aria-selected', S.pane === 'preview'); D.swProps.setAttribute('aria-selected', S.pane === 'props');
    D.btnTree.classList.toggle('on', !S.hide.tree); D.btnProps.classList.toggle('on', !S.hide.props);
    D.btnTree.setAttribute('aria-pressed', String(!S.hide.tree)); D.btnProps.setAttribute('aria-pressed', String(!S.hide.props));
    if (S.previewDirty) schedulePreview();
    scheduleReflow();
  }
  var reflowTimer = 0;
  function scheduleReflow() {
    cancelAnimationFrame(reflowTimer);
    reflowTimer = requestAnimationFrame(function () {
      try { if (FP.reflow && D.preview && D.preview.offsetParent !== null) FP.reflow(D.preview); } catch (e) { /* the core re-fits on its own as a fallback */ }
    });
  }
  function watchLayout() {
    if (window.ResizeObserver) {
      var raf = 0;
      new ResizeObserver(function () { cancelAnimationFrame(raf); raf = requestAnimationFrame(applyLayout); }).observe(D.root);
    }
    window.addEventListener('resize', applyLayout);
    applyLayout();
  }
  function togglePane(which) {
    S.hide[which] = !S.hide[which];
    saveState({ hide: S.hide });
    applyLayout();
  }
  function setPane(p) {
    S.pane = p;
    saveState({ pane: p });
    applyLayout();
  }
  function onTreeKey(ev) {
    if (ev.key === 'F2') { ev.preventDefault(); startRename(); return; }
    if (S.tab !== 'elements') return;
    if (ev.key === 'Delete') { ev.preventDefault(); deleteSelected(false); }
    else if (ev.altKey && ev.key === 'ArrowUp') { ev.preventDefault(); moveBy('up'); }
    else if (ev.altKey && ev.key === 'ArrowDown') { ev.preventDefault(); moveBy('down'); }
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      var items = S.rows.filter(function (r) { return r.k === 'item'; });
      var cur = -1;
      if (S.sel && S.sel.kind === 'item') items.forEach(function (r, i) { if (r.e.name === S.sel.name) cur = i; });
      var next = items[Math.min(items.length - 1, Math.max(0, cur + (ev.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { ev.preventDefault(); selectEntry(next.e); revealSelectedRow(); }
    }
  }
  function wireSplitters(root, list) {
    var saved = (vscode.getState && vscode.getState()) || {};
    ['--w-tree', '--w-props', '--h-props'].forEach(function (v) { if (saved[v]) root.style.setProperty(v, saved[v] + 'px'); });
    list.forEach(function (sp) {
      sp.addEventListener('pointerdown', function (ev) {
        ev.preventDefault(); // otherwise the browser starts a text drag and cancels the pointer
        var v = sp.getAttribute('data-var'), dir = Number(sp.getAttribute('data-dir')), y = sp.getAttribute('data-axis') === 'y';
        var start = y ? ev.clientY : ev.clientX;
        var target = v === '--h-props' ? root.querySelector('.pane-props') : v === '--w-tree' ? root.querySelector('.pane-tree') : root.querySelector('.pane-props');
        var rect = target.getBoundingClientRect();
        var from = y ? rect.height : rect.width;
        sp.setPointerCapture(ev.pointerId);
        function mv(e) {
          var d = ((y ? e.clientY : e.clientX) - start) * dir;
          var lo = y ? 120 : 180, hi = y ? Math.max(160, root.getBoundingClientRect().height - 200) : 640;
          root.style.setProperty(v, Math.max(lo, Math.min(hi, from + d)) + 'px');
          scheduleReflow();
        }
        function up(e) {
          sp.releasePointerCapture(e.pointerId);
          sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up);
          var patch = {}; patch[v] = parseFloat(root.style.getPropertyValue(v));
          saveState(patch);
        }
        sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up);
      });
    });
  }

  build();
  vscode.postMessage({ type: 'ready' });
  window.__studio = { S: S, D: D, commit: commit, selectEntry: selectEntry, setTab: setTab, moveBy: moveBy, deleteSelected: deleteSelected };
})();
