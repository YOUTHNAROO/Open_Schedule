// Patch only dirty workbook parts. Rebuilding hundreds of thousands of
// merges in a workbook model drops some blank-cell notes and rich text.
import { addr, coords, blank, calculate } from './model.js';
import { withDelta } from './archive.js';
import { exportFile } from './workbook.js';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships';
const MEDIA = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const first = (node, name) => node.getElementsByTagName(name)[0];
const all = (node, name) => Array.from(node.getElementsByTagName(name));
const attr = (node, name) => node?.getAttribute(name);
function parse(bytes) {
  const doc = new DOMParser().parseFromString(fflate.strFromU8(bytes), 'application/xml');
  if (first(doc, 'parsererror')) throw Error('통합 문서 구조를 확인하세요.');
  return doc;
}
const encode = (node) => fflate.strToU8(new XMLSerializer().serializeToString(node));
function node(parent, name, attrs = {}, before = null) {
  const el = parent.ownerDocument.createElementNS(parent.namespaceURI, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.insertBefore(el, before);
  return el;
}
function ensure(doc, tag, after) {
  const found = first(doc, tag);
  if (found) return found;
  const pivot = after.map((t) => first(doc, t)).find(Boolean);
  return node(doc.documentElement, tag, {}, pivot?.nextSibling || doc.documentElement.firstChild);
}
function counted(parent) {
  parent.setAttribute('count', parent.children.length);
}
function styleMapper(dest, src) {
  const next = new Map();
  function map(tag, id) {
    const key = tag + ':' + id;
    if (next.has(key)) return next.get(key);
    const group = first(dest, tag),
      copy = first(src, tag).children[id].cloneNode(true);
    if (tag === 'cellXfs') {
      for (const kind of ['font', 'border', 'fill']) {
        const n = +attr(copy, kind + 'Id');
        if (n) copy.setAttribute(kind + 'Id', map(kind + 's', n));
      }
      const num = +attr(copy, 'numFmtId');
      if (num >= 164) {
        const formats = ensure(dest, 'numFmts', []);
        const fmt = all(src, 'numFmt').find((f) => +attr(f, 'numFmtId') === num);
        if (fmt) {
          const code = attr(fmt, 'formatCode'),
            items = [...formats.children];
          const existing = items.find((f) => attr(f, 'formatCode') === code);
          const numFmtId = existing
            ? attr(existing, 'numFmtId')
            : Math.max(163, ...items.map((f) => +attr(f, 'numFmtId'))) + 1;
          if (!existing) node(formats, 'numFmt', { numFmtId, formatCode: code });
          counted(formats);
          copy.setAttribute('numFmtId', numFmtId);
        }
      }
    }
    const mapped = group.children.length;
    group.append(copy);
    counted(group);
    next.set(key, mapped);
    return mapped;
  }
  return (id) => (id ? map('cellXfs', id) : 0);
}
function updateCells(doc, patch, base, diff, mapStyle) {
  const data = first(doc, 'sheetData');
  const rows = new Map(all(data, 'row').map((r) => [+attr(r, 'r'), r]));
  const rowFor = (y) => {
    const r = y + 1;
    if (!rows.has(r))
      rows.set(
        r,
        node(
          data,
          'row',
          { r },
          [...data.children].find((n) => +attr(n, 'r') > r),
        ),
      );
    return rows.get(r);
  };
  const generated = new Map(all(patch, 'c').map((c) => [attr(c, 'r'), c]));
  const cells = new Map(all(data, 'c').map((c) => [attr(c, 'r'), c]));
  for (const [key, c] of Object.entries(diff.cells || {})) {
    const [x, y] = coords(key),
      prior = base.cells[key] || {};
    if (!c) {
      cells.get(key)?.remove();
      continue;
    }
    const row = rowFor(y);
    const target =
      cells.get(key) ||
      node(
        row,
        'c',
        { r: key },
        [...row.children].find((n) => n.localName === 'c' && coords(attr(n, 'r'))[0] > x),
      );
    if (c.v !== prior.v) {
      target.replaceChildren();
      target.removeAttribute('t');
      if (c.v?.startsWith('=')) node(target, 'f').textContent = c.v.slice(1);
      else if (c.v != null && c.v !== '') {
        if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(c.v)) node(target, 'v').textContent = c.v;
        else {
          target.setAttribute('t', 'inlineStr');
          const t = node(node(target, 'is'), 't');
          t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
          t.textContent = c.v;
        }
      }
    }
    const fields = new Set([...Object.keys(c), ...Object.keys(prior)]);
    if ([...fields].some((k) => !['v', 'note', 'link', 'options'].includes(k) && c[k] !== prior[k]))
      target.setAttribute('s', mapStyle(+attr(generated.get(key), 's')));
  }
  for (const [y, height] of Object.entries(diff.heights || {})) {
    const row = rowFor(+y);
    if (!height) {
      row.removeAttribute('ht');
      row.removeAttribute('customHeight');
    } else {
      row.setAttribute('ht', height * 0.75);
      row.setAttribute('customHeight', '1');
    }
  }
  for (const [x, width] of Object.entries(diff.widths || {})) {
    const n = +x + 1;
    const group = first(doc, 'cols') || node(doc.documentElement, 'cols', {}, data);
    const existing = [...group.children].find((c) => +attr(c, 'min') <= n && +attr(c, 'max') >= n);
    if (existing) {
      const lo = +attr(existing, 'min'),
        hi = +attr(existing, 'max');
      if (lo < n) {
        const part = existing.cloneNode();
        part.setAttribute('max', n - 1);
        existing.before(part);
      }
      if (hi > n) {
        const part = existing.cloneNode();
        part.setAttribute('min', n + 1);
        existing.after(part);
      }
      existing.remove();
    }
    if (width)
      node(
        group,
        'col',
        { min: n, max: n, width: width / 8, customWidth: 1 },
        [...group.children].find((c) => +attr(c, 'min') > n),
      );
  }
  if (diff.merges) {
    const group = ensure(doc, 'mergeCells', ['autoFilter', 'sheetData']);
    for (const m of [...group.children])
      if (Object.hasOwn(diff.merges, attr(m, 'ref').split(':')[0])) m.remove();
    for (const [key, span] of Object.entries(diff.merges)) {
      if (!span) continue;
      const [x, y] = coords(key);
      node(group, 'mergeCell', { ref: key + ':' + addr(x + span[0] - 1, y + span[1] - 1) });
    }
    if (group.children.length) counted(group);
    else group.remove();
  }
  // An obsolete dimension can hide appended cells in other spreadsheet apps.
  first(doc, 'dimension')?.remove();
}

function updateMetadata(files, types, doc, tab, base, current, diff, generated, i) {
  const relPath = tab.path.replace(/([^/]+)$/, '_rels/$1.rels');
  const rel = files[relPath]
    ? parse(files[relPath])
    : document.implementation.createDocument(PACKAGE, 'Relationships');
  function link(type, target, external = false) {
    const id = 'rV2_' + crypto.randomUUID().replaceAll('-', '');
    node(rel.documentElement, 'Relationship', {
      Id: id,
      Type: REL + '/' + type,
      Target: target,
      ...(external ? { TargetMode: 'External' } : {}),
    });
    return id;
  }
  const changed = (key, k) =>
    JSON.stringify(base.cells[key]?.[k]) !== JSON.stringify(current.cells[key]?.[k]);
  const keys = Object.keys(diff.cells || {});
  for (const key of keys) {
    const c = current.cells[key];
    if (changed(key, 'options')) {
      const rules = ensure(doc, 'dataValidations', ['conditionalFormatting', 'mergeCells', 'sheetData']);
      for (const r of [...rules.children]) if (attr(r, 'sqref') === key) r.remove();
      if (c?.options?.length)
        node(
          node(rules, 'dataValidation', { type: 'list', sqref: key, allowBlank: 1 }),
          'formula1',
        ).textContent = '"' + c.options.join(',') + '"';
      if (rules.children.length) counted(rules);
      else rules.remove();
    }
    if (changed(key, 'link')) {
      const links = ensure(doc, 'hyperlinks', [
        'dataValidations',
        'conditionalFormatting',
        'mergeCells',
        'sheetData',
      ]);
      for (const l of [...links.children]) if (attr(l, 'ref') === key) l.remove();
      if (c?.link)
        node(links, 'hyperlink', { ref: key }).setAttributeNS(REL, 'r:id', link('hyperlink', c.link, true));
      if (!links.children.length) links.remove();
    }
  }
  if (keys.some((k) => changed(k, 'note'))) {
    const file = 'xl/comments' + i + '.xml',
      vml = 'xl/drawings/vmlDrawing' + i + '.vml';
    const commentRel = [...rel.documentElement.children].find((n) => attr(n, 'Type').endsWith('/comments'));
    const drawingRel = [...rel.documentElement.children].find((n) => attr(n, 'Type').endsWith('/vmlDrawing'));
    const resolved = (n) => new URL(attr(n, 'Target'), 'https://local.invalid/' + tab.path).pathname.slice(1);
    const notePath = commentRel ? resolved(commentRel) : 'xl/commentsV2_' + tab.i + '.xml';
    const drawPath = drawingRel ? resolved(drawingRel) : 'xl/drawings/vmlV2_' + tab.i + '.vml';
    if (generated[file]) {
      files[notePath] = generated[file];
      files[drawPath] = generated[vml];
      if (!commentRel) {
        link('comments', '/' + notePath);
        if (!all(types, 'Override').some((t) => attr(t, 'PartName') === '/' + notePath))
          node(types.documentElement, 'Override', {
            PartName: '/' + notePath,
            ContentType: MEDIA + 'comments+xml',
          });
      }
      if (!drawingRel) {
        const rid = link('vmlDrawing', '/' + drawPath);
        node(doc.documentElement, 'legacyDrawing').setAttributeNS(REL, 'r:id', rid);
        if (!all(types, 'Default').some((t) => attr(t, 'Extension') === 'vml'))
          node(types.documentElement, 'Default', {
            Extension: 'vml',
            ContentType: 'application/vnd.openxmlformats-officedocument.vmlDrawing',
          });
      }
    } else if (commentRel) {
      const notes = parse(files[notePath]);
      first(notes, 'commentList').replaceChildren();
      files[notePath] = encode(notes);
      if (drawingRel && files[drawPath]) {
        const drawing = parse(files[drawPath]);
        for (const shape of Array.from(drawing.getElementsByTagNameNS('*', 'shape')))
          if (shape.getElementsByTagNameNS('*', 'ClientData')[0]?.getAttribute('ObjectType') === 'Note')
            shape.remove();
        files[drawPath] = encode(drawing);
      }
    }
  }
  if (rel.documentElement.children.length) files[relPath] = encode(rel);
}

export async function saveArchive(archive, changes, ExcelJS, Parser) {
  if (!changes.length) return archive.bytes;
  let total = 0;
  const files = fflate.unzipSync(archive.bytes, {
    filter(part) {
      total += part.originalSize;
      if (total > 120 * 1024 * 1024) throw Error('파일이 너무 큽니다.');
      return true;
    },
  });
  const styles = parse(files['xl/styles.xml']),
    types = parse(files['[Content_Types].xml']);
  const workbook = parse(files['xl/workbook.xml']),
    relations = parse(files['xl/_rels/workbook.xml.rels']);
  const sheets = [];
  for (const { tab, diff } of changes) {
    const base = tab.new ? blank(tab.name) : archive.readTab(tab.i);
    const current = withDelta(base, diff),
      patch = blank(tab.name);
    for (const [k, c] of Object.entries(diff.cells || {})) if (c) patch.cells[k] = c;
    for (const [k, c] of Object.entries(current.cells)) if (c.note) patch.cells[k] = c;
    sheets.push(patch);
  }
  const bytes = await exportFile({ sheets }, ExcelJS, calculate(sheets, Parser));
  const generated = fflate.unzipSync(new Uint8Array(bytes));
  const mapStyle = styleMapper(styles, parse(generated['xl/styles.xml']));
  for (const [n, { tab, diff }] of changes.entries()) {
    const i = n + 1;
    const base = tab.new ? blank(tab.name) : archive.readTab(tab.i),
      current = withDelta(base, diff);
    if (tab.new) {
      const sheetId = 1 + Math.max(...all(workbook, 'sheet').map((n) => +attr(n, 'sheetId')));
      const id = 'rV2_' + sheetId;
      node(first(workbook, 'sheets'), 'sheet', { name: tab.name, sheetId }).setAttributeNS(REL, 'r:id', id);
      node(relations.documentElement, 'Relationship', {
        Id: id,
        Type: REL + '/worksheet',
        Target: '/' + tab.path,
      });
      node(types.documentElement, 'Override', {
        PartName: '/' + tab.path,
        ContentType: MEDIA + 'worksheet+xml',
      });
      files[tab.path] = fflate.strToU8(
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' +
          REL +
          '"><sheetData/></worksheet>',
      );
    }
    const doc = parse(files[tab.path]),
      patch = parse(generated['xl/worksheets/sheet' + i + '.xml']);
    updateCells(doc, patch, base, diff, mapStyle);
    updateMetadata(files, types, doc, tab, base, current, diff, generated, i);
    files[tab.path] = encode(doc);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  files['xl/styles.xml'] = encode(styles);
  files['[Content_Types].xml'] = encode(types);
  files['xl/workbook.xml'] = encode(workbook);
  files['xl/_rels/workbook.xml.rels'] = encode(relations);
  return fflate.zipSync(files, { level: 5 });
}
