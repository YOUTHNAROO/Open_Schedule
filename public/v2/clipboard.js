import { addr, coords, asTSV } from './model.js';

export function transpose(source) {
  const cells = {},
    merges = {};
  const flip = (k) => {
    const [x, y] = coords(k);
    return addr(source.x + y - source.y, source.y + x - source.x);
  };
  for (const [k, c] of Object.entries(source.cells)) cells[flip(k)] = c;
  for (const [k, [w, h]] of Object.entries(source.merges)) merges[flip(k)] = [h, w];
  return { ...source, width: source.height, height: source.width, cells, merges };
}

function hex(text) {
  const rgb = text?.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  if (!rgb) return;
  return (
    '#' +
    rgb
      .slice(1)
      .map((n) => (+n).toString(16).padStart(2, '0'))
      .join('')
  );
}

// Parse in an inert template. Only plain strings, layout and a finite set of
// inline styles enter the model. No external nodes, event handlers or links.
export function fromTable(html) {
  if (!html || html.length > 5_000_000) return;
  const template = document.createElement('template');
  template.innerHTML = html;
  const table = template.content.querySelector('table');
  if (!table || !table.rows.length) return;
  const cells = {},
    merges = {},
    skip = new Set();
  let width = 0,
    height = table.rows.length;
  for (const [y, row] of [...table.rows].entries()) {
    let x = 0;
    for (const td of row.cells) {
      while (skip.has(addr(x, y))) x++;
      const w = td.colSpan || 1,
        h = td.rowSpan || 1;
      width = Math.max(width, x + w);
      height = Math.max(height, y + h);
      if (width > 200 || width * height > 50000) return;
      const key = addr(x, y);
      if (w > 1 || h > 1) {
        merges[key] = [w, h];
        for (let j = y; j < y + h; j++)
          for (let i = x; i < x + w; i++) if (i !== x || j !== y) skip.add(addr(i, j));
      }
      for (const br of td.querySelectorAll('br')) br.replaceWith('\n');
      const v = td.textContent.replaceAll('\u00a0', ' '),
        st = td.style;
      const c = { v: v.startsWith('=') ? "'" + v : v };
      if (hex(st.color)) c.color = hex(st.color);
      if (hex(st.backgroundColor)) c.fill = hex(st.backgroundColor);
      if (st.fontWeight === 'bold' || +st.fontWeight >= 600) c.bold = true;
      if (st.fontStyle === 'italic') c.italic = true;
      if (st.textDecoration.includes('underline')) c.underline = true;
      if (st.textDecoration.includes('line-through')) c.strike = true;
      if (['left', 'center', 'right'].includes(st.textAlign)) c.align = st.textAlign;
      if (st.fontSize.endsWith('pt')) c.size = Math.min(72, parseFloat(st.fontSize));
      if (v.includes('\n')) c.wrap = true;
      cells[key] = c;
      x += w;
    }
  }
  if (!width) return;
  const text = asTSV({ cells }, [0, 0, width - 1, height - 1]);
  return { x: 0, y: 0, width, height, text, values: text, cells, merges };
}

export function toTable(source) {
  const table = document.createElement('table'),
    covered = new Set();
  const { x, y, width, height } = source;
  for (let j = y; j < y + height; j++) {
    const row = table.insertRow();
    for (let i = x; i < x + width; i++) {
      const key = addr(i, j);
      if (covered.has(key)) continue;
      const td = row.insertCell(),
        c = source.cells[key] || {};
      td.textContent = source.display[key]?.v || '';
      Object.assign(td.style, {
        whiteSpace: 'pre-wrap',
        color: c.color || '',
        backgroundColor: c.fill || '',
        fontWeight: c.bold ? 'bold' : '',
        fontStyle: c.italic ? 'italic' : '',
        textAlign: c.align || '',
        textDecoration: [c.underline ? 'underline' : '', c.strike ? 'line-through' : ''].join(' ').trim(),
        fontSize: c.size ? c.size + 'pt' : '',
      });
      const span = source.merges[key];
      if (span) {
        td.colSpan = span[0];
        td.rowSpan = span[1];
        for (let v = j; v < j + span[1]; v++) for (let u = i; u < i + span[0]; u++) covered.add(addr(u, v));
      }
    }
  }
  return table.outerHTML;
}
