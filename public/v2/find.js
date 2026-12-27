import { findMatches } from './ranges.js';
const make = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
export function installFind({ grid, focusGrid, sheet, read, go, selection, replace }) {
  const panel = make('section', null, 'quick-find');
  panel.hidden = true;
  panel.setAttribute('aria-label', '시트에서 찾기');
  const top = make('div'),
    bottom = make('div'),
    options = make('div', null, 'find-options');
  const input = make('input'),
    to = make('input'),
    status = make('span');
  input.placeholder = '시트에서 찾기';
  input.ariaLabel = '검색어';
  to.placeholder = '바꿀 내용';
  to.ariaLabel = '바꿀 내용';
  status.setAttribute('role', 'status');
  function button(text, title, click) {
    const b = make('button', text);
    b.title = title;
    b.ariaLabel = title;
    b.onclick = click;
    return b;
  }
  function option(title) {
    const label = make('label'),
      input = make('input');
    input.type = 'checkbox';
    input.onchange = () => refresh(true);
    label.append(input, title);
    options.append(label);
    return input;
  }
  const caseSensitive = option('대소문자 구분'),
    exact = option('셀 전체 일치'),
    formulas = option('수식 검색'),
    limited = option('선택 범위');
  let hits = [],
    index = -1,
    savedRange,
    activeSheet;
  const settings = () => ({
    term: input.value,
    caseSensitive: caseSensitive.checked,
    exact: exact.checked,
    formulas: formulas.checked,
    rect: limited.checked ? savedRange : null,
  });
  function clear() {
    grid
      .querySelectorAll('.find-hit,.find-current')
      .forEach((td) => td.classList.remove('find-hit', 'find-current'));
  }
  function move(step, focus = true) {
    if (!hits.length) return;
    grid.querySelector('.find-current')?.classList.remove('find-current');
    index = (index + step + hits.length) % hits.length;
    const { td, k } = hits[index];
    td?.classList.add('find-current');
    status.textContent = index + 1 + ' / ' + hits.length;
    const field = document.activeElement === to ? to : input;
    if (focus) {
      go(k);
      field.focus({ preventScroll: true });
    }
  }
  function refresh(focus = false) {
    if (panel.hidden) return;
    if (activeSheet !== sheet()) {
      activeSheet = sheet();
      limited.checked = false;
      savedRange = [...selection()];
    }
    clear();
    const table = grid.querySelector('tbody');
    hits = findMatches(sheet(), read(), settings()).map((hit) => {
      const td = table.rows[hit.y]?.cells[hit.x + 1];
      td?.classList.add('find-hit');
      return { ...hit, td };
    });
    status.textContent = input.value ? '0 / 0' : '';
    if (focus || index < 0 || index >= hits.length) index = 0;
    move(0, focus);
  }
  function close() {
    clear();
    panel.hidden = true;
    hits = [];
    index = -1;
    focusGrid();
  }
  function expand(show) {
    bottom.hidden = options.hidden = !show;
    more.ariaExpanded = String(show);
    more.textContent = show ? '−' : '⋯';
  }
  function open(replaceMode = false) {
    if (panel.hidden) {
      savedRange = [...selection()];
      activeSheet = sheet();
      limited.checked = false;
    }
    panel.hidden = false;
    expand(replaceMode);
    input.focus();
    input.select();
    refresh();
  }
  function apply(all) {
    if (!hits.length) return;
    const current = hits[index];
    const changed = replace(all ? hits : [current], settings(), to.value);
    if (changed) {
      refresh();
      if (!all && hits.length) {
        const next = hits.findIndex((t) => t.y > current.y || (t.y === current.y && t.x > current.x));
        index = next < 0 ? 0 : next;
        move(0);
      }
    }
    to.focus();
  }
  const more = button('⋯', '찾기 및 바꾸기 옵션', () => expand(bottom.hidden));
  top.append(
    input,
    status,
    button('↑', '이전 결과', () => move(-1)),
    button('↓', '다음 결과', () => move(1)),
    more,
    button('×', '찾기 닫기', close),
  );
  bottom.append(
    to,
    button('바꾸기', '현재 항목 바꾸기', () => apply(false)),
    button('모두 바꾸기', '모두 바꾸기', () => apply(true)),
  );
  panel.append(top, bottom, options);
  document.body.append(panel);
  input.oninput = () => refresh(true);
  panel.onmousedown = (e) => {
    if (e.target.closest('button')) e.preventDefault();
  };
  return {
    open,
    refresh,
    move,
    close,
    get visible() {
      return !panel.hidden;
    },
    contains: (e) => panel.contains(e.target),
    key(e) {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
        e.preventDefault();
        if (e.target === to) apply(false);
        else move(e.shiftKey ? -1 : 1);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        input.select();
      }
    },
  };
}

export function findInWorkbook(
  { modal, body, dialog, pages, openPage, go, includeHidden = false },
  query = '',
) {
  modal('전체 시트 검색');
  const form = make('form'),
    field = make('input'),
    search = make('button', '검색', 'primary');
  const info = make('p'),
    group = make('div', null, 'workbook-results');
  field.placeholder = '수업명, 담당자, 메모';
  field.ariaLabel = '전체 시트 검색어';
  field.value = query;
  form.className = 'workbook-search';
  form.append(field, search);
  const hidden = make('input'),
    label = make('label', null, 'include-hidden');
  hidden.type = 'checkbox';
  hidden.checked = includeHidden;
  label.append(hidden, ' 숨김 탭 포함');
  if (pages.some((p) => p.hidden)) label.hidden = false;
  else label.hidden = true;
  body.append(form, label, info, group);
  let token = 0;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const term = field.value.toLowerCase().trim();
    if (!term) return;
    const run = ++token;
    const targets = pages.filter((p) => hidden.checked || !p.hidden);
    group.replaceChildren();
    let count = 0,
      matched = 0,
      skipped = 0;
    for (const [n, p] of targets.entries()) {
      if (!dialog.open || !group.isConnected || run !== token) return;
      info.textContent = n + 1 + ' / ' + targets.length + '개 시트 검색 중 · ' + count + '개 셀';
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!dialog.open || run !== token) return;
      try {
        const current = p.load();
        const hits = [];
        for (const [k, c] of Object.entries(current.cells)) {
          const text = String(c.v ?? '');
          const note = String(c.note ?? '');
          if (text.toLowerCase().includes(term) || note.toLowerCase().includes(term))
            hits.push([k, text + (note ? '  ·  메모  ' + note : '')]);
        }
        if (!hits.length) continue;
        count += hits.length;
        matched++;
        const row = make('details'),
          summary = make('summary', p.name + ' · ' + hits.length + '개');
        row.open = matched === 1;
        row.append(summary);
        let shown = 0;
        function render() {
          for (const [k, text] of hits.slice(shown, shown + 40)) {
            const item = make('button', k + '   ' + text.replaceAll('\n', ' '));
            item.onclick = () => {
              dialog.close();
              openPage(p);
              go(k);
            };
            row.append(item);
          }
          shown += 40;
          if (shown < hits.length) {
            const more = make('button', '다음 결과 더보기');
            more.onclick = () => {
              more.remove();
              render();
            };
            row.append(more);
          }
        }
        render();
        group.append(row);
      } catch {
        skipped++;
      }
    }
    info.textContent =
      matched +
      '개 시트에서 ' +
      count +
      '개 셀을 찾았습니다.' +
      (skipped ? ' 읽지 못한 시트 ' + skipped + '개' : '');
  };
  field.focus();
  if (query) form.requestSubmit();
}
