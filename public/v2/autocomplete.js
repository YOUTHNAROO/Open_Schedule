import { ALL_ROOMS } from './schedule.js';

const headings = new Set(['시간', ...ALL_ROOMS]);
const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const normalize = (value) => value.normalize('NFC').toLowerCase().replace(/\s+/g, '');
const chosung = (text) =>
  text.replace(/[가-힣]/g, (ch) => initials[Math.floor((ch.charCodeAt(0) - 0xac00) / 588)]);
const functions = [
  'SUM',
  'AVERAGE',
  'COUNT',
  'MAX',
  'MIN',
  'IF',
  'COUNTA',
  'COUNTIF',
  'SUMIF',
  'ROUND',
  'ABS',
  'AND',
  'OR',
  'LEN',
  'LEFT',
  'RIGHT',
  'TRIM',
];

// Build only for the current edit. Neither the list nor its contents are
// written to a suggestion history shared by different users or workbooks.
export function buildCandidates(book, address, reference) {
  const col = address.match(/^[A-Z]+/)[0];
  const seen = new Map();
  function add(sheet, active, background = false) {
    for (const [key, cell] of Object.entries(sheet.cells)) {
      if (!cell.v || cell.strike || (active && key === address)) continue;
      const value = cell.v.trim();
      if (value.length > 140 || !/\p{L}/u.test(value) || /^[=+\-@]/.test(value)) continue;
      if (headings.has(value) || /^\d{4}년\s*\d+월/.test(value) || /^\d{1,2}월\s*\d+일/.test(value)) continue;
      const text = normalize(value);
      const item = seen.get(text) || { value, text, initials: chosung(text), same: 0, local: 0, count: 0 };
      if (!background) {
        if (key.match(/^[A-Z]+/)[0] === col) item.same++;
        if (active) item.local++;
      }
      item.count++;
      seen.set(text, item);
    }
  }
  add(book.sheets[book.index], true);
  book.sheets.forEach((s, i) => {
    if (i !== book.index) add(s, false);
  });
  if (reference) add(reference, false, true);
  return [...seen.values()];
}

export function suggest(value, items) {
  if (/^=[A-Za-z]+$/.test(value)) {
    const token = value.slice(1).toUpperCase();
    return functions
      .filter((name) => name.startsWith(token))
      .slice(0, 5)
      .map((name) => ({ value: '=' + name + '()', formula: true }));
  }
  const q = normalize(value);
  if (!q || /^[=+\-@]/.test(q) || !/\p{L}/u.test(q) || q.length > 140) return [];
  const initialSearch = /^[ㄱ-ㅎ]+$/.test(q);
  const hits = [];
  for (const item of items) {
    const at = (initialSearch ? item.initials : item.text).indexOf(q);
    if (at === -1 || q === item.text || (at > 0 && q.length === 1)) continue;
    hits.push({ ...item, prefix: at === 0 });
  }
  return hits
    .sort(
      (a, b) =>
        b.prefix - a.prefix ||
        b.same - a.same ||
        b.local - a.local ||
        b.count - a.count ||
        a.text.length - b.text.length,
    )
    .slice(0, 5);
}

export function attachCompletion({ formulaBar, grid, makeCandidates, commit, preference }) {
  const list = document.createElement('div');
  list.id = 'completions';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  list.ariaLabel = '자동완성 후보';
  document.body.append(list);
  let target,
    items,
    choices = [],
    index = -1,
    enabled = true;
  try {
    enabled = localStorage.getItem(preference) !== 'off';
  } catch {}
  const editable = (node) =>
    node === formulaBar ||
    (node instanceof HTMLTextAreaElement && grid.contains(node) && node.closest('td.editor'));
  function close() {
    if (target) {
      target.setAttribute('aria-expanded', 'false');
      target.removeAttribute('aria-activedescendant');
    }
    target = null;
    items = null;
    choices = [];
    list.hidden = true;
    list.replaceChildren();
  }
  function mark(i) {
    index = i;
    for (const [n, opt] of [...list.children].entries()) opt.setAttribute('aria-selected', String(n === i));
    if (i >= 0) {
      target.setAttribute('aria-activedescendant', list.children[i].id);
      list.children[i].scrollIntoView({ block: 'nearest' });
    } else target.removeAttribute('aria-activedescendant');
  }
  function accept(i) {
    const field = target,
      choice = choices[i];
    if (!field || !choice) return;
    close();
    field.value = choice.value;
    formulaBar.value = choice.value;
    if (choice.formula) {
      const pos = choice.value.length - 1;
      field.setSelectionRange(pos, pos);
    } else commit(field);
  }
  function show(field) {
    if (
      !enabled ||
      field.readOnly ||
      document.activeElement !== field ||
      !field.value.trim() ||
      field.selectionStart !== field.value.length ||
      field.selectionStart !== field.selectionEnd
    )
      return close();
    if (target !== field) close();
    target = field;
    choices = suggest(field.value, field.value.startsWith('=') ? [] : (items ??= makeCandidates()));
    if (!choices.length) return close();
    field.setAttribute('aria-autocomplete', 'list');
    field.setAttribute('aria-controls', list.id);
    field.setAttribute('aria-expanded', 'true');
    list.replaceChildren();
    for (const [i, item] of choices.entries()) {
      const opt = document.createElement('div');
      opt.id = 'completion-' + i;
      opt.setAttribute('role', 'option');
      opt.title = item.value;
      const label = document.createElement('span');
      label.textContent = item.value.replace(/\s*\n\s*/g, ' · ');
      const hint = document.createElement('small');
      hint.textContent = i === 0 ? 'Tab' : item.formula ? '함수' : item.same ? '같은 열' : '';
      opt.append(label, hint);
      opt.onclick = () => accept(i);
      list.append(opt);
    }
    list.hidden = false;
    const rect = field.getBoundingClientRect();
    const viewport = window.visualViewport;
    const bottom = (viewport?.offsetTop || 0) + (viewport?.height || innerHeight);
    const above = rect.top - (viewport?.offsetTop || 0);
    const below = bottom - rect.bottom;
    const up = below < 200 && above > below;
    list.style.maxHeight = Math.max(40, Math.min(204, (up ? above : below) - 10)) + 'px';
    list.style.left = Math.max(5, Math.min(rect.left, innerWidth - list.offsetWidth - 6)) + 'px';
    list.style.top = (up ? rect.top - list.offsetHeight - 4 : rect.bottom + 4) + 'px';
    mark(-1);
  }
  // Keep the cell editor focused when clicking an option. Jspreadsheet
  // normally commits the partial value on any mousedown outside the grid.
  document.addEventListener(
    'mousedown',
    (event) => {
      if (list.contains(event.target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (target) close();
    },
    true,
  );
  document.addEventListener('input', (event) => {
    if (!editable(event.target)) return;
    if (['insertFromPaste', 'insertFromDrop', 'historyUndo', 'historyRedo'].includes(event.inputType))
      return close();
    show(event.target);
  });
  document.addEventListener('compositionend', (event) => {
    if (editable(event.target)) queueMicrotask(() => show(event.target));
  });
  document.addEventListener('focusout', (e) => {
    if (e.target === target) close();
  });
  document.addEventListener(
    'scroll',
    (e) => {
      if (target && e.target !== target && e.target !== list) close();
    },
    true,
  );
  window.addEventListener('resize', close);
  function keydown(e) {
    if (!target || e.target !== target || e.isComposing || e.keyCode === 229) return false;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    if (e.key === 'ArrowDown') mark((index + 1) % choices.length);
    else if (e.key === 'ArrowUp') mark(index <= 0 ? choices.length - 1 : index - 1);
    else if (e.key === 'Tab' || (e.key === 'Enter' && index >= 0)) accept(Math.max(0, index));
    else if (e.key === 'Escape') close();
    else {
      if (['ArrowLeft', 'ArrowRight', 'Enter', 'Home', 'End'].includes(e.key)) close();
      return false;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  }
  return {
    close,
    keydown,
    get enabled() {
      return enabled;
    },
    toggle() {
      close();
      enabled = !enabled;
      try {
        localStorage.setItem(preference, enabled ? 'on' : 'off');
      } catch {}
      return enabled;
    },
  };
}
