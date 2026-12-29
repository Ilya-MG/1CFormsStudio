/* Text-level helpers for Form.xml (Configurator dump): renaming with its references, the list of
 * event handlers, mentions of a name. Everything works on the text and returns edits at exact
 * positions, so BOM, line endings, tabs and attribute order stay untouched.
 * One file for the webview, the extension host and the tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XmlText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  var NAME_RE = /^[\p{L}_][\p{L}\p{N}_]*$/u;
  /* Service nodes that carry the name of their element as a prefix. */
  var SPACE_OF = { Attributes: 'attr', Commands: 'cmd', BaseForm: 'base' };
  var COMPANIONS = { ContextMenu: 1, ExtendedTooltip: 1, AutoCommandBar: 1, SearchStringAddition: 1, ViewStatusAddition: 1, SearchControlAddition: 1 };

  function parseTree(xml) {
    var re = new RegExp(TOKEN.source, 'g');
    var nodes = [], stack = [], rootNode = null, m;
    while ((m = re.exec(xml))) {
      if (m[2] === undefined) continue;
      if (m[1]) { // closing tag
        var n = stack.pop();
        if (n) { n.closeStart = m.index; n.end = m.index + m[0].length; }
        continue;
      }
      var node = {
        tag: m[2], start: m.index, attrsStart: m.index + 1 + m[2].length, attrs: m[3],
        openEnd: m.index + m[0].length, self: !!m[4], parent: stack[stack.length - 1] || null, kids: [], closeStart: -1, end: -1
      };
      // names live in three spaces: items (with service nodes), attributes (with columns), commands
      node.space = !node.parent ? 'item' : node.parent === rootNode ? (SPACE_OF[node.tag] || 'item') : node.parent.space;
      if (node.parent) node.parent.kids.push(node); else if (!rootNode) rootNode = node;
      nodes.push(node);
      if (node.self) { node.closeStart = node.openEnd; node.end = node.openEnd; } else stack.push(node);
    }
    // An extension form carries a snapshot of the form it borrows in <BaseForm>: it is never edited,
    // and its names, ids and handlers are not the extension's own.
    if (rootNode) rootNode.kids.forEach(function (k) { if (k.tag === 'BaseForm') mark(k); });
    function mark(node) { node.inBase = true; node.kids.forEach(mark); }
    return { nodes: nodes, root: rootNode };
  }
  function attr(node, name) {
    var m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*"([^"]*)"').exec(node.attrs);
    if (!m) return null;
    var valueEnd = node.attrsStart + m.index + m[0].length - 1;
    return { value: m[1], start: valueEnd - m[1].length, end: valueEnd };
  }
  var attrValue = function (node, name) { var a = attr(node, name); return a ? a.value : null; };
  function text(xml, node) { return node.self ? '' : xml.slice(node.openEnd, node.closeStart); }
  var isLeaf = function (node) { return node.kids.length === 0 && !node.self; };

  function lineIndex(xml) {
    var starts = [0];
    for (var i = xml.indexOf('\n'); i >= 0; i = xml.indexOf('\n', i + 1)) starts.push(i + 1);
    return function (offset) {
      var lo = 0, hi = starts.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
      return lo + 1;
    };
  }
  function applyEdits(xml, edits) {
    return edits.slice().sort(function (a, b) { return b.start - a.start; })
      .reduce(function (acc, e) { return acc.slice(0, e.start) + e.text + acc.slice(e.end); }, xml);
  }
  function names(tree, space) {
    var map = Object.create(null);
    tree.nodes.forEach(function (n) {
      if (n.inBase || n.space !== space) return;
      var nm = attrValue(n, 'name');
      if (nm != null && attr(n, 'id')) map[nm] = (map[nm] || 0) + 1;
    });
    return map;
  }
  var isExtensionForm = function (xml) { return /<BaseForm[\s>]/.test(xml); };
  // What the extension borrowed: names present in the snapshot of the base form.
  function borrowedOf(tree) {
    var b = { items: Object.create(null), commands: Object.create(null), attrs: Object.create(null) };
    tree.nodes.forEach(function (n) {
      if (!n.inBase) return;
      var nm = attrValue(n, 'name');
      if (nm == null || !attr(n, 'id')) return;
      if (n.parent && n.parent.tag === 'ChildItems') b.items[nm] = 1;
      else if (n.tag === 'Command' && n.parent && n.parent.tag === 'Commands') b.commands[nm] = 1;
      else if (n.tag === 'Attribute' && n.parent && n.parent.tag === 'Attributes') b.attrs[nm] = 1;
    });
    return b;
  }
  function borrowed(xml) { return borrowedOf(parseTree(xml)); }
  function refuseBorrowed(set, name, what) {
    if (set[name]) throw new Error(what + ' «' + name + '» заимствован из основной формы — в расширении его нельзя переименовать.');
  }
  var SPACE_RU = { item: 'элемент', attr: 'реквизит или колонка', cmd: 'команда' };
  function checkName(newName, taken, releasing, space) {
    if (!NAME_RE.test(newName)) throw new Error('Имя «' + newName + '» не годится: нужны буквы, цифры и «_», не с цифры.');
    if (taken[newName] && !(releasing && releasing[newName])) throw new Error('В форме уже есть ' + SPACE_RU[space || 'item'] + ' «' + newName + '».');
  }
  function one(cands, what, name) {
    if (cands.length !== 1) throw new Error('Не удалось однозначно найти ' + what + ' «' + name + '» в XML' + (cands.length ? ' (' + cands.length + ' совпадения).' : '.'));
    return cands[0];
  }

  /* ---------- rename ---------- */

  // opts: { name, newName, line? } — `line` tells apart equal names (e.g. a table and its attribute)
  function renameItem(xml, opts) {
    var tree = parseTree(xml);
    var lineOf = lineIndex(xml);
    var cands = tree.nodes.filter(function (n) {
      return !n.inBase && attrValue(n, 'name') === opts.name && attr(n, 'id') && n.parent && (n.parent.tag === 'ChildItems' || (n.parent === tree.root && n.tag === 'AutoCommandBar'));
    });
    if (opts.line) { var byLine = cands.filter(function (n) { return lineOf(n.start) === opts.line; }); if (byLine.length) cands = byLine; }
    var node = one(cands, 'элемент', opts.name);
    refuseBorrowed(borrowedOf(tree).items, opts.name, 'Элемент');
    var taken = names(tree, 'item'), releasing = Object.create(null), edits = [], renamed = [];
    var plan = [{ node: node, from: opts.name, to: opts.newName }];
    node.kids.forEach(function (k) {
      var kn = attrValue(k, 'name');
      if (kn && COMPANIONS[k.tag] && kn.indexOf(opts.name) === 0) plan.push({ node: k, from: kn, to: opts.newName + kn.slice(opts.name.length), companion: true });
    });
    plan.forEach(function (p) { releasing[p.from] = 1; });
    plan.forEach(function (p) { checkName(p.to, taken, releasing, 'item'); });
    plan.forEach(function (p) {
      var a = attr(p.node, 'name');
      edits.push({ start: a.start, end: a.end, text: p.to });
      renamed.push(p.from + ' → ' + p.to);
      if (p.companion) {
        p.node.kids.forEach(function (src) {
          if (src.tag !== 'AdditionSource') return;
          src.kids.forEach(function (it) { if (it.tag === 'Item' && isLeaf(it) && text(xml, it) === opts.name) edits.push({ start: it.openEnd, end: it.closeStart, text: opts.newName }); });
        });
      }
    });
    return { xml: applyEdits(xml, edits), edits: edits, renamed: renamed };
  }

  // A reference to an attribute is a data path that starts with its name.
  function startsWithSegment(value, name) { return value === name || value.indexOf(name + '.') === 0; }

  function renameAttribute(xml, opts) {
    var tree = parseTree(xml);
    var node = one(tree.nodes.filter(function (n) { return !n.inBase && n.tag === 'Attribute' && n.parent && n.parent.tag === 'Attributes' && attrValue(n, 'name') === opts.name; }), 'реквизит', opts.name);
    refuseBorrowed(borrowedOf(tree).attrs, opts.name, 'Реквизит');
    var taken = names(tree, 'attr');
    var rel = Object.create(null); rel[opts.name] = 1;
    checkName(opts.newName, taken, rel, 'attr');
    var a = attr(node, 'name');
    var edits = [{ start: a.start, end: a.end, text: opts.newName }];
    var refs = 0;
    tree.nodes.forEach(function (n) {
      if (n.inBase || !isLeaf(n)) return;
      var isPath = /DataPath$/.test(n.tag) || (n.tag === 'Field' && n.parent && n.parent.tag === 'UseAlways');
      if (!isPath) return;
      var v = text(xml, n).trim();
      if (!startsWithSegment(v, opts.name)) return;
      var from = n.openEnd + text(xml, n).indexOf(v);
      edits.push({ start: from, end: from + opts.name.length, text: opts.newName });
      refs++;
    });
    return { xml: applyEdits(xml, edits), edits: edits, renamed: [opts.name + ' → ' + opts.newName], references: refs };
  }

  function renameCommand(xml, opts) {
    var tree = parseTree(xml);
    var node = one(tree.nodes.filter(function (n) { return !n.inBase && n.tag === 'Command' && n.parent && n.parent.tag === 'Commands' && attrValue(n, 'name') === opts.name; }), 'команду', opts.name);
    refuseBorrowed(borrowedOf(tree).commands, opts.name, 'Команда');
    var taken = names(tree, 'cmd');
    var rel = Object.create(null); rel[opts.name] = 1;
    checkName(opts.newName, taken, rel, 'cmd');
    var a = attr(node, 'name');
    var edits = [{ start: a.start, end: a.end, text: opts.newName }];
    var refs = 0, full = 'Form.Command.' + opts.name;
    tree.nodes.forEach(function (n) {
      if (n.inBase || !isLeaf(n) || n.tag !== 'CommandName' || text(xml, n).trim() !== full) return;
      var from = n.openEnd + text(xml, n).indexOf(full) + 'Form.Command.'.length;
      edits.push({ start: from, end: from + opts.name.length, text: opts.newName });
      refs++;
    });
    return { xml: applyEdits(xml, edits), edits: edits, renamed: [opts.name + ' → ' + opts.newName], references: refs };
  }

  /* Places where `name` is still written after a rename: whatever the rules above could not decide
   * for the user (conditional appearance, choice parameters, ...). */
  function baseFormLines(xml) {
    var a = xml.search(/<BaseForm[\s>]/);
    if (a < 0) return null;
    var b = xml.lastIndexOf('</BaseForm>');
    var upTo = function (off) { return xml.slice(0, off).split('\n').length; };
    return { from: upTo(a), to: b < 0 ? Infinity : upTo(b) };
  }
  function mentions(xml, name, limit) {
    var skip = baseFormLines(xml);
    var re = new RegExp('(?<![\\p{L}\\p{N}_])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_])', 'u');
    var out = [];
    var lines = xml.split('\n');
    for (var i = 0; i < lines.length && out.length < (limit || 40); i++) {
      if (skip && i + 1 >= skip.from && i + 1 <= skip.to) continue;
      if (re.test(lines[i])) out.push({ line: i + 1, text: lines[i].trim().slice(0, 140) });
    }
    return out;
  }

  /* ---------- handlers ---------- */

  // Every handler the form names: events of the form and of its items, and the actions of its commands.
  function scanHandlers(xml) {
    var tree = parseTree(xml);
    var lineOf = lineIndex(xml);
    var out = [];
    tree.nodes.forEach(function (n) {
      if (n.inBase) return;
      if (n.tag === 'Event' && isLeaf(n)) {
        var h = text(xml, n).trim();
        if (!h) return;
        var owner = n.parent && n.parent.tag === 'Events' ? n.parent.parent : null;
        var ownerName = owner ? attrValue(owner, 'name') : null;
        out.push({
          handler: h, event: attrValue(n, 'name') || '', owner: ownerName || '', ownerTag: ownerName ? owner.tag : 'Form',
          line: lineOf(n.start), callType: attrValue(n, 'callType') || ''
        });
      } else if (n.tag === 'Action' && isLeaf(n) && n.parent && n.parent.tag === 'Command' && n.parent.parent && n.parent.parent.tag === 'Commands') {
        var a = text(xml, n).trim();
        if (a) out.push({ handler: a, event: '', owner: attrValue(n.parent, 'name') || '', ownerTag: 'Command', line: lineOf(n.start), callType: attrValue(n, 'callType') || '' });
      }
    });
    return out;
  }

  /* ---------- call types of an extension form: Before / After / Override ---------- */

  var CALL_TYPES = ['Before', 'After', 'Override'];
  var IDENT_RE = /^[A-Za-zА-Яа-яЁё_][0-9A-Za-zА-Яа-яЁё_]*$/;
  var eolOf = function (xml) { return xml.indexOf('\r\n') >= 0 ? '\r\n' : '\n'; };
  var lineStartOf = function (xml, off) { return xml.lastIndexOf('\n', off - 1) + 1; };
  var lineEndOf = function (xml, off) { var i = xml.indexOf('\n', off); return i < 0 ? xml.length : i + 1; };
  var indentOf = function (xml, node) { return /^[ \t]*/.exec(xml.slice(lineStartOf(xml, node.start), node.start))[0]; };
  function removeLine(xml, node) { return xml.slice(0, lineStartOf(xml, node.start)) + xml.slice(lineEndOf(xml, node.end)); }
  function insertAfter(xml, sibling, source) {
    var at = lineEndOf(xml, sibling.end);
    return xml.slice(0, at) + indentOf(xml, sibling) + source + eolOf(xml) + xml.slice(at);
  }
  var esc = function (v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  function checkCall(callType, handler) {
    if (callType && CALL_TYPES.indexOf(callType) < 0) throw new Error('Неизвестный тип вызова «' + callType + '».');
    if (handler && !IDENT_RE.test(handler)) throw new Error('Имя обработчика должно быть идентификатором.');
  }
  function ownerNode(tree, owner) {
    if (!owner) return tree.root;
    return tree.nodes.filter(function (n) { return !n.inBase && attrValue(n, 'name') === owner && n.parent && n.parent.tag === 'ChildItems'; })[0] || null;
  }

  // The handlers of one owner, call type by call type: events of the form (owner '') or of an item.
  function readEventCalls(xml, owner) {
    var tree = parseTree(xml), node = ownerNode(tree, owner), out = [];
    if (!node) return out;
    node.kids.forEach(function (ev) {
      if (ev.tag !== 'Events') return;
      ev.kids.forEach(function (e) {
        if (e.tag === 'Event' && isLeaf(e)) out.push({ event: attrValue(e, 'name') || '', callType: attrValue(e, 'callType') || '', handler: text(xml, e).trim() });
      });
    });
    return out;
  }
  function readActionCalls(xml, command) {
    var tree = parseTree(xml), out = [];
    tree.nodes.forEach(function (n) {
      if (n.inBase || n.tag !== 'Command' || attrValue(n, 'name') !== command || !n.parent || n.parent.tag !== 'Commands') return;
      n.kids.forEach(function (a) { if (a.tag === 'Action' && isLeaf(a)) out.push({ callType: attrValue(a, 'callType') || '', handler: text(xml, a).trim() }); });
    });
    return out;
  }

  /* o: { owner, event, callType, handler }. An empty handler removes that variant. `core` is the form editor
   * (FormEdit): it knows where an <Events> block of an element goes when there is none yet. */
  function setEventCall(xml, o, core) {
    checkCall(o.callType, o.handler);
    var tree = parseTree(xml), node = ownerNode(tree, o.owner);
    if (!node) throw new Error('В форме нет элемента «' + o.owner + '».');
    var handler = String(o.handler || '').trim();
    var ev = node.kids.filter(function (k) { return k.tag === 'Events'; })[0] || null;
    var events = ev ? ev.kids.filter(function (k) { return k.tag === 'Event'; }) : [];
    var mine = events.filter(function (k) { return attrValue(k, 'name') === o.event && (attrValue(k, 'callType') || '') === (o.callType || ''); })[0];
    if (mine) {
      if (!handler) return events.length === 1 ? removeLine(xml, ev) : removeLine(xml, mine);
      if (text(xml, mine).trim() === handler) return xml;
      return xml.slice(0, mine.openEnd) + esc(handler) + xml.slice(mine.closeStart);
    }
    if (!handler) return xml;
    if (events.length) return insertAfter(xml, events[events.length - 1], '<Event name="' + o.event + '"' + (o.callType ? ' callType="' + o.callType + '"' : '') + '>' + esc(handler) + '</Event>');
    if (!core || !core.setEvent) throw new Error('Нет редактора формы, чтобы создать блок событий.');
    var created = core.setEvent(xml, { element: o.owner || 'Form', event: o.event, handler: handler }).xml;
    if (!o.callType) return created;
    var t2 = parseTree(created), n2 = ownerNode(t2, o.owner);
    var ev2 = n2 && n2.kids.filter(function (k) { return k.tag === 'Events'; })[0];
    var made = ev2 && ev2.kids.filter(function (k) { return k.tag === 'Event' && attrValue(k, 'name') === o.event && !attr(k, 'callType'); })[0];
    if (!made) throw new Error('Не удалось пометить тип вызова у созданного обработчика.');
    var at = attr(made, 'name').end + 1;
    return created.slice(0, at) + ' callType="' + o.callType + '"' + created.slice(at);
  }

  /* o: { command, callType, handler } — the action of a form command, one per call type. */
  function setActionCall(xml, o, core) {
    checkCall(o.callType, o.handler);
    var tree = parseTree(xml);
    var cmd = tree.nodes.filter(function (n) { return !n.inBase && n.tag === 'Command' && attrValue(n, 'name') === o.command && n.parent && n.parent.tag === 'Commands'; })[0];
    if (!cmd) throw new Error('В форме нет команды «' + o.command + '».');
    var handler = String(o.handler || '').trim();
    var actions = cmd.kids.filter(function (k) { return k.tag === 'Action'; });
    var mine = actions.filter(function (k) { return (attrValue(k, 'callType') || '') === (o.callType || ''); })[0];
    if (mine) {
      if (!handler) return removeLine(xml, mine);
      if (text(xml, mine).trim() === handler) return xml;
      return xml.slice(0, mine.openEnd) + esc(handler) + xml.slice(mine.closeStart);
    }
    if (!handler) return xml;
    if (actions.length) return insertAfter(xml, actions[actions.length - 1], '<Action' + (o.callType ? ' callType="' + o.callType + '"' : '') + '>' + esc(handler) + '</Action>');
    if (!core || !core.setCommand) throw new Error('Нет редактора формы, чтобы создать действие команды.');
    var created = core.setCommand(xml, { name: o.command, action: handler }).xml;
    if (!o.callType) return created;
    var t2 = parseTree(created);
    var c2 = t2.nodes.filter(function (n) { return !n.inBase && n.tag === 'Command' && attrValue(n, 'name') === o.command && n.parent && n.parent.tag === 'Commands'; })[0];
    var act = c2 && c2.kids.filter(function (k) { return k.tag === 'Action' && !attr(k, 'callType'); })[0];
    if (!act) throw new Error('Не удалось пометить тип вызова у созданного действия.');
    var pos = act.start + 1 + 'Action'.length;
    return created.slice(0, pos) + ' callType="' + o.callType + '"' + created.slice(pos);
  }

  /* ---------- metadata: types of attributes and data paths ---------- */

  // folder of a Configurator dump, the type of a reference to its objects and of the object itself (Russian name, XML name)
  var META_KINDS = [
    { folder: 'Catalogs', refRu: 'СправочникСсылка', ref: 'CatalogRef', objRu: 'СправочникОбъект', obj: 'CatalogObject', kind: 'Catalog' },
    { folder: 'Documents', refRu: 'ДокументСсылка', ref: 'DocumentRef', objRu: 'ДокументОбъект', obj: 'DocumentObject', kind: 'Document' },
    { folder: 'Enums', refRu: 'ПеречислениеСсылка', ref: 'EnumRef', kind: 'Enum' },
    { folder: 'ChartsOfCharacteristicTypes', refRu: 'ПланВидовХарактеристикСсылка', ref: 'ChartOfCharacteristicTypesRef', objRu: 'ПланВидовХарактеристикОбъект', obj: 'ChartOfCharacteristicTypesObject', kind: 'ChartOfCharacteristicTypes' },
    { folder: 'ChartsOfAccounts', refRu: 'ПланСчетовСсылка', ref: 'ChartOfAccountsRef', objRu: 'ПланСчетовОбъект', obj: 'ChartOfAccountsObject', kind: 'ChartOfAccounts' },
    { folder: 'ChartsOfCalculationTypes', refRu: 'ПланВидовРасчетаСсылка', ref: 'ChartOfCalculationTypesRef', objRu: 'ПланВидовРасчетаОбъект', obj: 'ChartOfCalculationTypesObject', kind: 'ChartOfCalculationTypes' },
    { folder: 'ExchangePlans', refRu: 'ПланОбменаСсылка', ref: 'ExchangePlanRef', objRu: 'ПланОбменаОбъект', obj: 'ExchangePlanObject', kind: 'ExchangePlan' },
    { folder: 'BusinessProcesses', refRu: 'БизнесПроцессСсылка', ref: 'BusinessProcessRef', objRu: 'БизнесПроцессОбъект', obj: 'BusinessProcessObject', kind: 'BusinessProcess' },
    { folder: 'Tasks', refRu: 'ЗадачаСсылка', ref: 'TaskRef', objRu: 'ЗадачаОбъект', obj: 'TaskObject', kind: 'Task' },
    { folder: 'DefinedTypes', refRu: 'ОпределяемыйТип', ref: 'DefinedType', kind: 'DefinedType' }
  ];
  // "СправочникСсылка.Контрагенты|ТаблицаЗначений" -> what the form editor accepts
  var TYPE_WORDS = { 'ТаблицаЗначений': 'ValueTable', 'ДеревоЗначений': 'ValueTree', 'СписокЗначений': 'ValueList' };
  function typeSpelling(t) {
    var map = {};
    META_KINDS.forEach(function (k) { map[k.refRu] = k.ref; if (k.objRu) map[k.objRu] = k.obj; });
    return String(t || '').split('|').map(function (part) {
      part = part.trim();
      if (TYPE_WORDS[part]) return TYPE_WORDS[part];
      var m = /^([\p{L}]+)\.(.+)$/u.exec(part);
      return m && map[m[1]] ? map[m[1]] + '.' + m[2] : part;
    }).join('|');
  }

  var STANDARD = {
    Document: ['Ref', 'DeletionMark', 'Date', 'Number', 'Posted'],
    Catalog: ['Ref', 'DeletionMark', 'Code', 'Description'],
    ChartOfCharacteristicTypes: ['Ref', 'DeletionMark', 'Code', 'Description', 'Parent', 'IsFolder', 'ValueType'],
    ChartOfAccounts: ['Ref', 'DeletionMark', 'Code', 'Description', 'Parent', 'Type', 'OffBalance'],
    ChartOfCalculationTypes: ['Ref', 'DeletionMark', 'Code', 'Description'],
    ExchangePlan: ['Ref', 'DeletionMark', 'Code', 'Description', 'ThisNode', 'SentNo', 'ReceivedNo'],
    BusinessProcess: ['Ref', 'DeletionMark', 'Date', 'Number', 'Started', 'Completed', 'HeadTask'],
    Task: ['Ref', 'DeletionMark', 'Date', 'Number', 'Description', 'Executed', 'BusinessProcess']
  };
  function propName(xml, node) {
    var props = node.kids.filter(function (k) { return k.tag === 'Properties'; })[0];
    var nm = props && props.kids.filter(function (k) { return k.tag === 'Name'; })[0];
    return nm ? text(xml, nm).trim() : '';
  }
  // The descriptor of an object (Documents/Заявка.xml): its kind, standard attributes, attributes and tabular sections.
  function objectPaths(metaXml) {
    var tree = parseTree(metaXml || ''), root = tree.root;
    var obj = root && root.kids[0];
    if (!obj) return null;
    var kind = obj.tag, standard = (STANDARD[kind] || ['Ref', 'DeletionMark']).slice();
    var props = obj.kids.filter(function (k) { return k.tag === 'Properties'; })[0];
    var propText = function (tag) { var n = props && props.kids.filter(function (k) { return k.tag === tag; })[0]; return n ? text(metaXml, n).trim() : ''; };
    if (kind === 'Catalog') {
      if (propText('Hierarchical') === 'true') { standard.push('Parent'); if (propText('HierarchyType') === 'HierarchyFoldersAndItems') standard.push('IsFolder'); }
      var owners = props && props.kids.filter(function (k) { return k.tag === 'Owners'; })[0];
      if (owners && owners.kids.length) standard.push('Owner');
    }
    var out = { kind: kind, name: propName(metaXml, obj), standard: standard, attrs: [], tabular: [] };
    var child = obj.kids.filter(function (k) { return k.tag === 'ChildObjects'; })[0];
    (child ? child.kids : []).forEach(function (k) {
      if (k.tag === 'Attribute') out.attrs.push(propName(metaXml, k));
      else if (k.tag === 'TabularSection') {
        var inner = k.kids.filter(function (x) { return x.tag === 'ChildObjects'; })[0];
        out.tabular.push({ name: propName(metaXml, k), attrs: (inner ? inner.kids : []).filter(function (x) { return x.tag === 'Attribute'; }).map(function (x) { return propName(metaXml, x); }) });
      }
    });
    return out;
  }
  // The attributes of a form with their type, main flag and the columns of table attributes.
  function formAttributes(xml) {
    var tree = parseTree(xml), out = [];
    tree.nodes.forEach(function (n) {
      if (n.inBase || n.tag !== 'Attribute' || !n.parent || n.parent.tag !== 'Attributes') return;
      var typeNode = n.kids.filter(function (k) { return k.tag === 'Type'; })[0];
      var t = typeNode ? typeNode.kids.map(function (k) { return text(xml, k).trim(); }).filter(Boolean)[0] || '' : '';
      var main = n.kids.some(function (k) { return k.tag === 'MainAttribute' && text(xml, k).trim() === 'true'; });
      var cols = n.kids.filter(function (k) { return k.tag === 'Columns'; })[0];
      out.push({ name: attrValue(n, 'name'), type: t, main: main, columns: (cols ? cols.kids : []).filter(function (c) { return c.tag === 'Column'; }).map(function (c) { return attrValue(c, 'name'); }) });
    });
    return out;
  }
  // Everything a DataPath can sensibly be on this form.
  function dataPaths(attrs, meta) {
    var out = [], seen = Object.create(null);
    var add = function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } };
    attrs.forEach(function (a) {
      add(a.name);
      a.columns.forEach(function (c) { add(a.name + '.' + c); });
      if (a.main && meta) {
        meta.standard.concat(meta.attrs).forEach(function (f) { add(a.name + '.' + f); });
        meta.tabular.forEach(function (t) { add(a.name + '.' + t.name); t.attrs.forEach(function (c) { add(a.name + '.' + t.name + '.' + c); }); });
      }
    });
    return out;
  }

  function procedureNames(src) {
    var out = [], re = /^[ \t]*(?:Процедура|Функция|Procedure|Function)[ \t]+([\p{L}_][\p{L}\p{N}_]*)[ \t]*\(/gimu, m;
    while ((m = re.exec(src))) out.push(m[1]);
    return out;
  }

  return {
    NAME_RE: NAME_RE, parseTree: parseTree, applyEdits: applyEdits, lineIndex: lineIndex,
    renameItem: renameItem, renameAttribute: renameAttribute, renameCommand: renameCommand,
    mentions: mentions, scanHandlers: scanHandlers, procedureNames: procedureNames,
    META_KINDS: META_KINDS, typeSpelling: typeSpelling, objectPaths: objectPaths, formAttributes: formAttributes, dataPaths: dataPaths,
    isExtensionForm: isExtensionForm, borrowed: borrowed, CALL_TYPES: CALL_TYPES,
    readEventCalls: readEventCalls, readActionCalls: readActionCalls, setEventCall: setEventCall, setActionCall: setActionCall
  };
});
