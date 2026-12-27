import { addr, bounds } from './model.js';
import { toggleReference } from './ranges.js';

// The library positions its handle in viewport pixels inside a zoomed grid.
// Convert back to local pixels, including when the bottom cell is merged.
export function positionHandle(ws, rect, zoom, schedule) {
  if (!ws?.corner) return;
  const handle = ws.corner,
    surface = ws.content;
  const end = ws.records[rect[3]]?.[rect[2]]?.element;
  const td = end?.offsetWidth ? end : ws.table.querySelector('tbody td.highlight-right.highlight-bottom');
  if (!td) return;
  const box = td.getBoundingClientRect(),
    area = surface.getBoundingClientRect();
  const scale = zoom / 100;
  handle.style.setProperty('--handle-x', (box.right - area.left) / scale + surface.scrollLeft + 'px');
  handle.style.setProperty('--handle-y', (box.bottom - area.top) / scale + surface.scrollTop + 'px');
  handle.style.setProperty('--handle-size', (schedule ? 10 : 8) / scale + 'px');
  handle.title = schedule
    ? '활동을 아래로 끌어 시간 늘리기 · Ctrl 또는 ⌘를 누르면 복사'
    : '드래그하여 자동 채우기';
}

// Keep the spreadsheet editor focused during a drag. The grid's built-in
// handle only copies text and does not know about our formula and merge model.
export function installGestures({ grid, bar, selection, sheet, commit, preview, extend, dismiss }) {
  let active = null;
  const box = document.createElement('div');
  box.className = 'range-outline';
  box.hidden = true;
  const hint = document.createElement('div');
  hint.className = 'time-hint';
  hint.hidden = true;
  document.body.append(box, hint);

  function showTime(plan, error) {
    box.style.backgroundColor = plan?.fill ? plan.fill + '77' : '';
    hint.hidden = !plan && !error;
    box.classList.toggle('blocked', !!error);
    if (hint.hidden) return;
    hint.classList.toggle('blocked', !!error);
    hint.textContent = error || plan.room + '  ·  ' + plan.label;
    const edge = box.getBoundingClientRect();
    const left =
      edge.right + 10 + hint.offsetWidth < innerWidth
        ? edge.right + 10
        : Math.max(8, edge.left - hint.offsetWidth - 10);
    hint.style.left = left + 'px';
    hint.style.top =
      Math.max(8, Math.min(edge.bottom - hint.offsetHeight, innerHeight - hint.offsetHeight - 8)) + 'px';
  }
  function cellAt(target) {
    const cell = target?.closest('td[data-x][data-y]');
    if (!cell || !grid.contains(cell)) return;
    return [+cell.dataset.x, +cell.dataset.y];
  }
  function outline(rect, endCell) {
    const [x, y, r, b] = rect;
    const a = grid.querySelector('td[data-x="' + x + '"][data-y="' + y + '"]');
    const d = endCell || grid.querySelector('td[data-x="' + r + '"][data-y="' + b + '"]');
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
  function update(pos, auto = true, endCell) {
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
      showTime();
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
    outline(active.all, active.vertical && l === r && y > b && x === l ? endCell : null);
    try {
      showTime(auto && preview(active));
    } catch (err) {
      showTime(null, err.message);
    }
  }
  function cancel(restore = false) {
    if (restore && active?.field) {
      active.field.value = active.original;
      bar.value = active.original;
    }
    clearTimeout(active?.timer);
    if (active?.expanded) active.expanded.style.removeProperty('height');
    active = null;
    box.hidden = true;
    showTime();
  }
  function begin(point) {
    // Keep the grid still if the drag itself commits the expanded formula bar.
    const expanded = document.activeElement === bar && bar.closest('#formula');
    if (expanded) expanded.style.height = expanded.getBoundingClientRect().height + 'px';
    commit();
    active = { from: [...selection()], origin: point.clientX, top: point.clientY, source: sheet(), expanded };
  }
  window.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 0 || !grid.contains(e.target)) return;
      if (e.target.closest('.jss_corner')) {
        begin(e);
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
  function move(x, y, auto) {
    if (!active) return;
    clearTimeout(active.timer);
    if (!active.field && active.source !== sheet()) return cancel();
    if (!active.field && Math.hypot(x - active.origin, y - active.top) < 6) {
      active.target = null;
      box.hidden = true;
      showTime();
      return;
    }
    const surface = grid.querySelector('.jss_content');
    const rect = surface.getBoundingClientRect();
    const left = surface.scrollLeft,
      top = surface.scrollTop;
    if (x > rect.right - 10 || x < rect.left + 10) surface.scrollLeft += x > rect.right - 10 ? 30 : -30;
    if (y > rect.bottom - 10 || y < rect.top + 10) surface.scrollTop += y > rect.bottom - 10 ? 24 : -24;
    if (left !== surface.scrollLeft || top !== surface.scrollTop)
      active.timer = setTimeout(() => move(x, y, auto), 85);
    // The pointer starts on the border between two columns. Allow a slight
    // sideways drift while dragging straight down from the handle.
    if (!active.field) {
      const dx = Math.abs(x - active.origin),
        dy = Math.abs(y - active.top);
      if (dx < 12 && dy > dx) x = active.origin - 9;
      else if (dy < 8 && dx > dy) y = active.top - 6;
    }
    const element = document.elementFromPoint(
      Math.max(rect.left + 50, Math.min(x, rect.right - 15)),
      Math.max(rect.top + 30, Math.min(y, rect.bottom - 14)),
    );
    const pos = cellAt(element);
    if (!pos) return;
    const k = addr(...pos);
    const span = sheet().merges[k];
    if (span && !active.field) {
      const [, , right, bottom] = bounds(k, span);
      if (pos[0] > active.from[2]) pos[0] = right;
      if (pos[1] > active.from[3]) pos[1] = bottom;
    }
    update(pos, auto, element.closest('td[data-x]'));
  }
  function stop(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function finish(e) {
    if (!active) return;
    stop(e);
    const drag = active;
    cancel();
    if (drag.target && drag.source === sheet()) extend(drag, !e.ctrlKey && !e.metaKey);
  }
  window.addEventListener(
    'mousemove',
    (e) => {
      if (!active) return;
      stop(e);
      move(e.clientX, e.clientY, !e.ctrlKey && !e.metaKey);
    },
    true,
  );
  window.addEventListener('mouseup', finish, true);
  const touch = { capture: true, passive: false };
  grid.addEventListener(
    'touchstart',
    (e) => {
      if (!e.target.closest('.jss_corner') || e.touches.length !== 1) return;
      stop(e);
      dismiss();
      begin(e.touches[0]);
    },
    touch,
  );
  grid.addEventListener(
    'touchmove',
    (e) => {
      if (!active) return;
      if (e.touches.length !== 1) return cancel();
      stop(e);
      move(e.touches[0].clientX, e.touches[0].clientY, true);
    },
    touch,
  );
  grid.addEventListener('touchend', finish, touch);
  grid.addEventListener('touchcancel', () => cancel(), true);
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
