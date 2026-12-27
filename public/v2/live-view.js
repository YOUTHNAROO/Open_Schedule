import { coords } from './model.js';
const palette = ['#1769c1', '#9737b6', '#b4470d', '#146858', '#ad2565', '#4749be', '#815718'];
export function colour(id) {
  let n = 0;
  for (const c of id) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  return palette[n % palette.length];
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function button(label, action, cls) {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = action;
  return b;
}
function badge(person) {
  const b = el('span', 'peer-badge', [...person.name.trim()][0] || '직');
  b.style.setProperty('--peer', colour(person.uid));
  b.title = person.name + ' · ' + person.range + (person.editing ? ' 편집 중' : ' 선택');
  return b;
}
export function liveView({
  grid,
  dialog,
  modal,
  body,
  location,
  cellAt,
  pageName,
  follow,
  identity,
  show,
  leave,
  resolve,
  offline,
}) {
  const control = button('', show);
  control.id = 'live-toggle';
  document.getElementById('heading').after(control);
  const status = document.getElementById('save-status');
  const layer = el('div', 'peer-layer');
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  let peers = [],
    frame,
    last = '',
    panel;
  function draw() {
    frame = null;
    layer.replaceChildren();
    const view = grid.querySelector('.jss_content');
    if (!view || !peers.length) return;
    const area = view.getBoundingClientRect();
    const here = location().page;
    const offsets = new Map();
    for (const p of peers) {
      if (p.page !== here) continue;
      const [start, end = start] = p.range.split(':');
      const a = cellAt(...coords(start)),
        b = cellAt(...coords(end));
      if (!a || !b) continue;
      const first = a.getBoundingClientRect(),
        final = b.getBoundingClientRect();
      const x = Math.max(area.left, first.left),
        y = Math.max(area.top, first.top);
      const right = Math.min(area.right, Math.max(first.right, final.right));
      const bottom = Math.min(area.bottom, Math.max(first.bottom, final.bottom));
      if (right - x < 4 || bottom - y < 4) continue;
      const rect = el('div', 'peer-outline' + (p.editing ? ' editing' : ''));
      rect.dataset.peerRange = p.range;
      rect.style.setProperty('--peer', colour(p.uid));
      Object.assign(rect.style, {
        left: x + 'px',
        top: y + 'px',
        width: right - x + 'px',
        height: bottom - y + 'px',
      });
      const label = el('span', 'peer-label', p.name + (p.editing ? ' · 편집 중' : ''));
      const offset = offsets.get(start) || 0;
      offsets.set(start, offset + 1);
      if (y - area.top < 24 + offset * 22) label.style.top = 'calc(100% + ' + offset * 22 + 'px)';
      else label.style.bottom = 'calc(100% + ' + offset * 22 + 'px)';
      if (area.right - x < 154) label.style.right = '-2px';
      else label.style.left = '-2px';
      rect.append(label);
      layer.append(rect);
    }
  }
  function redraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  grid.addEventListener('scroll', redraw, true);
  new ResizeObserver(redraw).observe(grid);
  window.addEventListener('resize', redraw);
  function renderRoster() {
    if (!panel?.isConnected || !dialog.open) return;
    const people = [{ ...identity(), ...location() }, ...peers];
    panel.replaceChildren();
    for (const [i, person] of people.entries()) {
      const title = person.name + (i === 0 ? ' (나)' : '');
      const row = button(
        '',
        () => {
          dialog.close();
          follow(person);
        },
        'peer-jump',
      );
      row.disabled = !i;
      const text = el('span');
      text.append(
        el('strong', null, title),
        el(
          'small',
          null,
          pageName(person.page) + ' · ' + person.range + (person.editing ? ' 편집 중' : ' 선택'),
        ),
      );
      row.append(badge(person), text);
      if (i) row.append(el('small', null, '이동'));
      panel.append(row);
    }
  }
  function update({ active, busy, peers: list = [], message, failed = false, conflict = false }) {
    peers = list;
    if (active) {
      status.textContent = message;
      status.classList.toggle('failed', failed || conflict);
    }
    const signature = JSON.stringify([active, busy, list, failed, conflict, message]);
    if (signature !== last) {
      last = signature;
      const count = peers.length + 1;
      control.disabled = busy;
      control.className = conflict ? 'warning' : active ? 'sharing' : '';
      control.replaceChildren();
      const text = busy
        ? '연결 중…'
        : conflict
          ? '충돌 확인'
          : active
            ? '공동 편집 ' + count + '명'
            : '공동 편집';
      if (active && !conflict) {
        const stack = el('span', 'peer-stack');
        for (const p of peers.slice(0, 3)) stack.append(badge(p));
        control.append(stack);
      }
      control.append(el('span', 'live-title', text));
      control.ariaLabel = text;
      control.title = active
        ? [
            message,
            ...peers.map(
              (p) => p.name + ' · ' + pageName(p.page) + ' ' + p.range + (p.editing ? ' 편집 중' : ''),
            ),
          ].join('\n')
        : '직원과 함께 편집';
      renderRoster();
    }
    redraw();
  }
  function roster(draft, backup) {
    modal('공동 편집');
    const conflicts = Object.entries(draft.conflicts);
    if (conflicts.length) {
      const [id, entries] = conflicts[0];
      const version = draft.revision;
      body.append(el('b', null, pageName(id) + ' · 겹친 변경 확인'));
      body.append(
        el('p', null, '같은 칸에 다른 변경이 있습니다. 이 시트에서 겹친 항목에 적용할 내용을 선택하세요.'),
      );
      const list = el('div', 'live-conflicts');
      for (const { field, k } of entries) {
        const read = (sheet) => {
          const value = sheet?.[field]?.[k];
          if (value === undefined) return '원본 유지';
          if (value === null) return '삭제';
          if (field === 'cells') {
            const summary = [
              value.v,
              value.note && '메모 · ' + value.note,
              value.bold && '굵게',
              value.fill && '배경 ' + value.fill,
              value.options?.join(', '),
            ].filter(Boolean);
            return summary.join(' · ') || '서식 변경';
          }
          return String(value);
        };
        const row = el('article');
        const title = { cells: '셀', merges: '병합', heights: '행 높이', widths: '열 너비' }[field];
        row.append(
          el('b', null, title + ' ' + k),
          el('p', null, '내 변경  ' + read(draft.local[id])),
          el('p', null, '공동 문서  ' + read(draft.base[id])),
        );
        list.append(row);
      }
      const actions = el('div', 'actions');
      const decide = (mine) => {
        dialog.close();
        resolve(id, mine, version);
      };
      actions.append(
        button('내 변경 적용', () => decide(true)),
        button('공동 문서 유지', () => decide(false), 'primary'),
      );
      body.append(list, actions);
      return;
    }
    body.append(
      el(
        'p',
        'live-info',
        offline
          ? '이 브라우저에서 같은 파일을 연 탭끼리 편집합니다.'
          : '직원을 선택하면 현재 작업 중인 셀로 이동합니다.',
      ),
    );
    panel = el('div', 'peer-roster');
    body.append(panel);
    renderRoster();
    const actions = el('div', 'actions');
    if (offline && backup)
      actions.append(
        button(
          '다른 직원으로 새 탭 열기',
          () => {
            dialog.close();
            backup();
          },
          'primary',
        ),
      );
    actions.append(
      button('개인 초안으로 돌아가기', () => {
        dialog.close();
        leave();
      }),
    );
    body.append(actions);
  }
  function invite(start, hasFile, sharedSource) {
    modal(offline ? '공동 편집 체험' : '직원 공동 편집');
    const info = offline
      ? '같은 브라우저의 두 탭에서 함께 편집할 수 있습니다. 체험 내용은 이 기기에만 저장됩니다.'
      : '공동 시간표에서 확정한 셀 변경과 선택 위치를 활성 직원에게 공유합니다. 실제 예약은 신청과 승인이 필요합니다.';
    body.append(
      el('p', null, info),
      el(
        'p',
        'live-info',
        (sharedSource
          ? '현재 공용 원본을 연 직원과 연결됩니다. '
          : hasFile
            ? '같은 원본 파일을 연 직원끼리 연결됩니다. 원본 파일은 전송하지 않습니다. '
            : '') + '기존 개인 초안은 따로 보관하며 공동 문서에 자동으로 올리지 않습니다.',
      ),
    );
    const actions = el('div', 'actions');
    actions.append(
      button('취소', () => dialog.close()),
      button(
        '공동 편집 시작',
        () => {
          dialog.close();
          start();
        },
        'primary',
      ),
    );
    body.append(actions);
  }
  return { update, roster, invite, redraw };
}
