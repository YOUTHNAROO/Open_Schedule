// Only alter the screen colour. The original colours stay in the workbook.
export function visibleInk(ink, fill = '#ffffff') {
  if (!ink || ink.toLowerCase() !== fill.toLowerCase()) return ink || '';
  const [r, g, b] = fill
    .slice(1)
    .match(/../g)
    .map((n) => parseInt(n, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 135 ? '#ffffff' : '#111827';
}

// Paint styled fragments as text, never as markup. A later cell-wide format
// chosen in the editor takes precedence over that attribute on each run.
export function paintText(td, text, cell, original, runs) {
  if (!runs || text !== original.v) {
    td.textContent = text;
    return;
  }
  const fragments = runs.map((run) => {
    const part = document.createElement('span');
    part.className = 'sheet-run';
    part.textContent = run.text;
    const style = part.style;
    const inherit = (key) => cell[key] === original[key] && run[key] != null;
    if (inherit('bold')) style.fontWeight = run.bold ? 'bold' : 'normal';
    if (inherit('italic')) style.fontStyle = run.italic ? 'italic' : 'normal';
    if (inherit('size')) style.fontSize = run.size + 'pt';
    if (inherit('font')) style.fontFamily = run.font;
    if (inherit('color')) style.color = visibleInk(run.color, cell.fill);
    style.textDecoration = [
      inherit('strike') && run.strike ? 'line-through' : '',
      inherit('underline') && run.underline ? 'underline' : '',
    ]
      .join(' ')
      .trim();
    return part;
  });
  td.replaceChildren(...fragments);
}
