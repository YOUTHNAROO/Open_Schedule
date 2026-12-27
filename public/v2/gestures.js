import { addr, bounds } from './model.js';
import { toggleReference } from './ranges.js';

// Keep the spreadsheet editor focused during a drag. The grid's built-in
// handle only copies text and does not know about our formula and merge model.
export function installGestures({ grid, bar, selection, sheet, extend, dismiss }) {
  let active = null;
  const box = document.createElement('div');
  box.className = 'range-outline';
  box.hidden = true;
  document.body.append(box);
  function cellAt(target) {
    const cell = target?.closest('td[data-x][data-y]');
    if (!cell || !grid.contains(cell)) return;
    return [+cell.dataset.x, +cell.dataset.y];
  }
  function outline(rect) {
    const [x, y, r, b] = rect;
    const a = grid.querySelector('td[data-x="' + x + '"][data-y="' + y + '"]');
    const d = grid.querySelector('td[data-x="' + r + '"][data-y="' + b + '"]');
    if (!a || !d) return;
    const start = a.getBoundingClientRect(),
      end = d.getBoundingClientRect(),
      clip = grid.getBoundingClientRect();
    const left = Math.max(clip.left, start.left),
      top = Math.max(clip.top, start.top);
    Object.assign(box.style, {
      left: left + 'px',
      top: top + 'px',
      width: Math.max(0, Math.min(clip.right, Math.max(end.right, start.right)) - left) + 'px',
      height: Math.max(0, Math.min(clip.bottom, Math.max(end.bottom, start.bottom)) - top) + 'px',
    });
    box.hidden = false;
  }
  function update(pos) {
    const [x, y] = pos;
    if (active.field) {
      const [u, v] = active.from;
      const rect = [Math.min(u, x), Math.min(v, y), Math.max(u, x), Math.max(v, y)];
      const start = addr(rect[0], rect[1]),
        end = addr(rect[2], rect[3]);
      const text = start === end ? start : start + ':' + end;
      const { field, prefix, suffix } = active;
      field.value = prefix + text + suffix;
      bar.value = field.value;
      const caret = prefix.length + text.length;
      field.setSelectionRange(caret, caret);
      outline(rect);
      return;
    }
    const [l, t, r, b] = active.from;
    const distanceX = Math.max(l - x, x - r, 0),
      distanceY = Math.max(t - y, y - b, 0);
    active.vertical = distanceY >= distanceX;
    if (!distanceX && !distanceY) {
      box.hidden = true;
      active.target = null;
      return;
    }
    active.target = active.vertical
      ? y > b
        ? [l, b + 1, r, y]
        : [l, y, r, t - 1]
      : x > r
        ? [r + 1, t, x, b]
        : [x, t, l - 1, b];
    const [left, top, right, bottom] = active.target;
    active.all = [Math.min(left, l), Math.min(top, t), Math.max(right, r), Math.max(bottom, b)];
    outline(active.all);
  }
  function cancel(restore = false) {
    if (restore && active?.field) {
      active.field.value = active.original;
      bar.value = active.original;
    }
    active = null;
    box.hidden = true;
  }
  window.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 0 || !grid.contains(e.target)) return;
      if (e.target.closest('.jss_corner')) {
        active = { from: [...selection()] };
      } else {
        const field = document.activeElement;
        const pos = cellAt(e.target);
        if (
          !pos ||
          !(field === bar || field.matches('td.editor textarea')) ||
          field.contains(e.target) ||
          !field.value.startsWith('=')
        )
          return;
        const prefix = field.value.slice(0, field.selectionStart),
          suffix = field.value.slice(field.selectionEnd);
        if (!/[=,(+\-*/^:<>;&]\s*$/.test(prefix) && field.selectionStart === field.selectionEnd) return;
        active = { field, from: pos, prefix, suffix, original: field.value };
        update(pos);
      }
      dismiss();
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener(
    'mousemove',
    (e) => {
      if (!active) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const surface = grid.querySelector('.jss_content');
      const rect = surface.getBoundingClientRect();
      const { clientX: x, clientY: y } = e;
      if (x > rect.right - 10 || x < rect.left + 10) surface.scrollLeft += x > rect.right - 10 ? 30 : -30;
      if (y > rect.bottom - 10 || y < rect.top + 10) surface.scrollTop += y > rect.bottom - 10 ? 24 : -24;
      const pos = cellAt(
        document.elementFromPoint(
          Math.max(rect.left + 50, Math.min(x, rect.right - 15)),
          Math.max(rect.top + 30, Math.min(y, rect.bottom - 14)),
        ),
      );
      if (!pos) return;
      const k = addr(...pos);
      const span = sheet().merges[k];
      if (span && !active.field) {
        const [, , right, bottom] = bounds(k, span);
        if (pos[0] > active.from[2]) pos[0] = right;
        if (pos[1] > active.from[3]) pos[1] = bottom;
      }
      update(pos);
    },
    true,
  );
  window.addEventListener(
    'mouseup',
    (e) => {
      if (!active) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const drag = active;
      cancel();
      if (drag.target) extend(drag, !e.ctrlKey && !e.metaKey);
    },
    true,
  );
  window.addEventListener('blur', () => cancel(true));
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && active) {
        cancel(true);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key !== 'F4' || e.isComposing) return;
      const field = e.target;
      if (field !== bar && !field.matches('td.editor textarea')) return;
      const ref = toggleReference(field.value, field.selectionEnd);
      if (!ref) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      field.setRangeText(ref.value, ref.start, ref.end, 'end');
      bar.value = field.value;
    },
    true,
  );
}
