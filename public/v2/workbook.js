import { restoreWeekly } from './schedule.js';
import { blank, addr, coords, bounds, numeric, setCell } from './model.js';

export const MAX_CELLS = 45000;
const hex = (argb) => (/^[\da-f]{8}$/i.test(argb || '') ? '#' + argb.slice(2) : undefined);
const rgb = (color) => 'FF' + color.slice(1).toUpperCase();
const fonts = [
  'Arial',
  'Roboto',
  'Verdana',
  'Georgia',
  'Courier New',
  'Times New Roman',
  '맑은 고딕',
  '굴림',
];
export { fonts };
export async function loadFile(file, ExcelJS, restore = false) {
  if (file.size > 10 * 1024 * 1024) throw Error('10MB 이하의 시간표 파일을 선택하세요.');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheets = [];
  for (const ws of book.worksheets) {
    if (ws.state !== 'visible') continue;
    const sheet = blank(ws.name);
    sheet.rows = Math.max(ws.rowCount, 100);
    sheet.cols = Math.max(ws.columnCount, 26);
    if (sheet.rows * sheet.cols > MAX_CELLS || sheet.cols > 200 || sheets.length >= 36)
      throw Error('시트 크기를 줄여 주세요. 시트당 최대 45,000칸, 200열, 파일당 36개 탭입니다.');
    ws.columns?.forEach((col, x) => {
      if (col.width) sheet.widths[x] = Math.min(500, Math.max(34, Math.round(col.width * 7)));
    });
    ws.eachRow((row, r) => {
      if (row.height) sheet.heights[r - 1] = Math.max(21, Math.min(400, Math.round((row.height * 4) / 3)));
      row.eachCell({ includeEmpty: true }, (c, i) => {
        if (c.isMerged && c.master !== c) return;
        const f = c.font || {},
          a = c.alignment || {};
        const value =
          c.value instanceof Date ? c.value.toISOString().slice(0, 10) : c.formula ? '=' + c.formula : c.text;
        const rule = c.dataValidation,
          expr = rule?.formulae?.[0];
        const options =
          rule?.type === 'list' && /^"[^"]*"$/.test(expr || '') ? expr.slice(1, -1).split(',') : null;
        setCell(sheet, addr(i - 1, r - 1), {
          options,
          v: String(value ?? ''),
          link: /^https?:\/\//i.test(c.hyperlink || '') ? c.hyperlink : undefined,
          bold: f.bold,
          italic: f.italic,
          underline: !!f.underline,
          strike: f.strike,
          color: hex(f.color?.argb),
          fill: hex(c.fill?.fgColor?.argb),
          size: f.size ? Math.max(6, Math.min(f.size, 96)) : undefined,
          font: fonts.includes(f.name) ? f.name : undefined,
          wrap: a.wrapText,
          align: a.horizontal,
          vertical: a.vertical === 'middle' ? 'middle' : a.vertical,
          border: c.border?.bottom?.style ? 'all' : null,
          note: typeof c.note === 'string' ? c.note : c.note?.texts?.map((t) => t.text).join(''),
          number: c.numFmt?.includes('%') ? 'percent' : c.numFmt?.includes('₩') ? 'won' : undefined,
        });
      });
    });
    for (const span of ws.model.merges || []) {
      const [a, b] = span.split(':'),
        [x, y] = coords(a),
        [r, d] = coords(b);
      if (d >= sheet.rows || r >= sheet.cols) throw Error('잘못된 병합 범위입니다.');
      sheet.merges[a] = [r - x + 1, d - y + 1];
    }
    sheets.push(sheet);
  }
  if (!sheets.length) throw Error('열 수 있는 시트가 없습니다.');
  const weekly = restore && restoreWeekly(sheets, book.subject);
  if (weekly) return weekly;
  return { title: file.name.replace(/\.xlsx$/i, ''), sheets, index: 0 };
}
export async function exportFile(doc, ExcelJS, read) {
  const book = new ExcelJS.Workbook();
  if (doc.week) book.subject = 'Open Schedule v2 ' + doc.week;
  book.calcProperties.fullCalcOnLoad = true;
  for (const sheet of doc.sheets) {
    const ws = book.addWorksheet(sheet.name);
    ws.properties.defaultColWidth = 14.3;
    for (const [x, w] of Object.entries(sheet.widths)) ws.getColumn(Number(x) + 1).width = w / 7;
    for (const [y, h] of Object.entries(sheet.heights)) ws.getRow(Number(y) + 1).height = (h * 3) / 4;
    for (const [key, c] of Object.entries(sheet.cells)) {
      const cell = ws.getCell(key);
      cell.value = c.v?.startsWith('=')
        ? { formula: c.v.slice(1), result: read(sheet, ...coords(key)) }
        : numeric(c.v ?? '');
      cell.font = {
        name: c.font || (doc.week ? 'Roboto' : 'Arial'),
        size: c.size || (doc.week ? 10 : 11),
        bold: c.bold,
        italic: c.italic,
        underline: c.underline,
        strike: c.strike,
        ...(c.color ? { color: { argb: rgb(c.color) } } : {}),
      };
      if (c.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rgb(c.fill) } };
      if (c.border)
        cell.border = Object.fromEntries(
          (c.border === 'all' ? ['left', 'top', 'right', 'bottom'] : [c.border]).map((s) => [
            s,
            { style: 'thin' },
          ]),
        );
      cell.alignment = { horizontal: c.align, vertical: c.vertical || 'bottom', wrapText: c.wrap };
      if (c.note) cell.note = c.note;
      if (c.options?.length)
        cell.dataValidation = { type: 'list', allowBlank: true, formulae: ['"' + c.options.join(',') + '"'] };
      if (c.link) cell.value = { text: c.v, hyperlink: c.link };
      if (c.number || c.decimals != null) {
        const places = c.decimals ?? (c.number === 'percent' ? 2 : 0);
        cell.numFmt =
          (c.number === 'won' ? '"₩"' : '') +
          '#,##0' +
          (places ? '.' + '0'.repeat(places) : '') +
          (c.number === 'percent' ? '%' : '');
      }
    }
    for (const [key, span] of Object.entries(sheet.merges)) {
      const [x, y, r, b] = bounds(key, span);
      ws.mergeCells(y + 1, x + 1, b + 1, r + 1);
    }
  }
  return book.xlsx.writeBuffer();
}
