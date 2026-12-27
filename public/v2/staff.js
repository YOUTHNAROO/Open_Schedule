import { ALL_ROOMS } from './schedule.js';
import { managersFor, canReview, expandBookings } from './requests.js';
const make = (tag, label, cls) => {
  const node = document.createElement(tag);
  if (label != null) node.textContent = label;
  if (cls) node.className = cls;
  return node;
};
const control = (title, click, cls) => {
  const b = make('button', title, cls);
  b.type = 'button';
  b.onclick = click;
  return b;
};
const field = (title, checked) => {
  const label = make('label', null, 'staff-check');
  const input = make('input');
  input.type = 'checkbox';
  input.checked = checked;
  label.append(input, make('span', title));
  return label;
};
const status = { pending: '승인 대기', approved: '승인', cancelled: '취소', rejected: '반려' };

export function setupStaff(session, getBlock, updateMarkers) {
  let state = session.initial,
    busy = false;
  const panel = make('dialog', null, 'staff-dialog');
  panel.id = 'staffDialog';
  const content = make('section');
  const feedback = make('div', null, 'staff-error');
  feedback.setAttribute('role', 'alert');
  const controls = make('div', null, 'staff-actions');
  const isEditor = !!getBlock;
  document.body.append(panel);
  function display(title, intro) {
    const head = make('div', null, 'staff-head');
    head.append(
      make('strong', title),
      control('닫기', () => panel.close()),
    );
    feedback.textContent = '';
    content.replaceChildren();
    panel.replaceChildren(head, make('p', intro), feedback, content);
    if (!panel.open) panel.showModal();
    panel.scrollTop = 0;
  }
  async function execute(action, payload, done) {
    if (busy) return;
    busy = true;
    panel.setAttribute('aria-busy', 'true');
    try {
      state = await session.call(action, payload);
      refresh();
      if (panel.open) done?.();
    } catch (e) {
      feedback.textContent = e.message;
    } finally {
      busy = false;
      panel.removeAttribute('aria-busy');
    }
  }
  function assignments() {
    display(
      '교실 담당자 설정',
      '교실별로 한 명 이상 지정할 수 있습니다. 변경하면 대기 중인 신청도 새 담당자가 처리합니다.',
    );
    const select = make('select');
    select.ariaLabel = '담당 교실';
    for (const room of ALL_ROOMS) select.append(new Option(room, room));
    const group = make('div', null, 'staff-list');
    const update = () => {
      const ids = managersFor(state, select.value);
      group.replaceChildren();
      for (const [id, name] of Object.entries(state.people)) {
        const label = field(name, ids.includes(id));
        label.firstChild.value = id;
        group.append(label);
      }
    };
    select.onchange = update;
    update();
    const save = control(
      '담당자 저장',
      () => {
        const staff = [...group.querySelectorAll('input:checked')].map((c) => c.value);
        execute('assign', { room: select.value, staff }, () => {
          update();
          feedback.textContent = select.value + ' 담당자 ' + staff.length + '명을 저장했습니다.';
        });
      },
      'primary',
    );
    content.append(select, group, save);
    if (Array.isArray(state.staffAccess)) content.append(control('직원 시트 권한 관리', access));
  }
  function access() {
    display(
      '직원 시트 권한 관리',
      '직원 본인과 가입 아이디를 확인한 뒤 허용하세요. 공용 원본 전체와 숨김 시트, 메모, 공동 편집 내용에 접근할 수 있습니다.',
    );
    const group = make('div', null, 'staff-list');
    for (const person of state.staffAccess) {
      const row = make('article');
      const id = person.name + ' (' + (person.username || person.id) + ')';
      const label = person.enabled ? '권한 해제' : '접근 허용';
      row.append(
        make('span', id),
        control(label, () => {
          if (confirm(id + ' · ' + label + '하시겠습니까?'))
            execute('staffAccess', { id: person.id, enabled: !person.enabled }, access);
        }),
      );
      group.append(row);
    }
    if (!group.childElementCount) group.append(make('p', '관리자 외에 등록된 활성 직원이 없습니다.'));
    content.append(group, control('교실 담당자 설정으로 돌아가기', assignments));
  }
  function inbox(message = '') {
    display(
      '신청 · 승인함',
      message ||
        '내가 신청한 일정과 담당 교실의 신청을 확인합니다. 같은 시간에 여러 명이 신청해도 확정은 한 건입니다.',
    );
    const group = make('div', null, 'staff-list');
    const waiting = state.requests.filter((r) => canReview(state, r));
    const mine = state.requests.filter((r) => r.applicant_id === state.actor);
    const history = state.requests.filter((r) => r.status !== 'pending' && r.applicant_id !== state.actor);
    const tabs = make('div', null, 'staff-tabs');
    const show = (items, tab) => {
      for (const c of tabs.children) c.classList.toggle('active', c === tab);
      group.replaceChildren();
      if (!items.length) group.append(make('p', '해당하는 신청이 없습니다.'));
      for (const r of items) {
        const row = make('article');
        const main = make('div');
        const overlap =
          items === waiting
            ? waiting.filter((t) => t.room === r.room && t.on_date === r.on_date && t.hour === r.hour).length
            : 0;
        main.append(
          make(
            'small',
            r.on_date + '  ' + r.hour + '  ·  ' + r.room + (overlap > 1 ? '  ·  ' + overlap + '건 경합' : ''),
          ),
          make('b', r.title),
          make('span', r.applicant + (r.teacher ? '  ·  ' + r.teacher : '') + '  ·  ' + status[r.status]),
        );
        row.append(main);
        const decide = (action, label, cls) =>
          control(
            label,
            () => {
              if (
                action === 'approve' &&
                !session.offline &&
                !confirm(
                  r.on_date + ' ' + r.hour + ' ' + r.room + '\n' + r.title + ' 예약을 확정하시겠습니까?',
                )
              )
                return;
              execute(action, { id: r.id }, () => inbox(label + ' 처리했습니다.'));
            },
            cls,
          );
        if (items === waiting) {
          row.append(decide('reject', '반려'), decide('approve', '승인', 'primary'));
        } else if (items === mine && r.status === 'pending') row.append(decide('cancel', '신청 취소'));
        group.append(row);
      }
    };
    for (const [label, items] of [
      ['승인 대기', waiting],
      ['내 신청', mine],
      ['처리 내역', history],
    ]) {
      const tab = control(label + ' ' + items.length, () => show(items, tab));
      tabs.append(tab);
    }
    tabs.append(control('새로고침', () => execute('state', {}, () => inbox())));
    content.append(tabs, group);
    show(waiting.length ? waiting : mine, tabs.children[waiting.length ? 0 : 1]);
  }
  function apply(comment = false) {
    let block;
    try {
      block = getBlock(comment);
    } catch (e) {
      display('예약 신청', e.message);
      return;
    }
    const managers = managersFor(state, block.room);
    display(
      block.room + ' 예약 신청',
      managers.length
        ? '담당 직원  ·  ' + managers.map((id) => state.people[id]).join(', ')
        : '지정된 담당자가 없습니다. 관리자에게 교실 배정을 요청하세요.',
    );
    const text = make('textarea');
    text.ariaLabel = '신청 내용';
    text.placeholder = '수업명 (담당자) 또는 날짜와 시간을 함께 입력';
    text.rows = 3;
    text.value = comment ? '' : block.text;
    const desc = make(
      'small',
      (comment ? '기존 셀은 그대로 둡니다. ' : '') +
        (block.date ||
          '날짜가 없으면 매주 ' +
            { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' }[block.dayId] +
            '요일') +
        ' · ' +
        (block.interval || block.fallbackHours.join(', ')) +
        ' 선택 · 포함된 시간은 1시간 단위로 신청합니다.',
    );
    const group = make('div', null, 'staff-list');
    const submit = control(
      '신청하기',
      () => {
        const items = entries.filter((_, i) => group.children[i].firstChild.checked);
        if (!items.length) return;
        execute('submit', { items }, () => inbox(items.length + '건을 담당 직원에게 신청했습니다.'));
      },
      'primary',
    );
    let entries = [];
    const count = () => {
      const n = group.querySelectorAll('input:checked').length;
      submit.textContent = n + '건 신청하기';
      submit.disabled = !managers.length || !n || n > 256;
    };
    text.oninput = () => {
      feedback.textContent = '';
      group.replaceChildren();
      entries = [];
      try {
        entries = expandBookings(block, text.value);
        for (const r of entries)
          group.append(
            field(
              r.date + '  ' + r.hour + '  ·  ' + r.title + (r.teacher ? ' (' + r.teacher + ')' : ''),
              true,
            ),
          );
        if (!entries.length && text.value) feedback.textContent = '신청할 날짜와 일정을 확인하세요.';
      } catch (e) {
        feedback.textContent = e.message;
      }
      count();
    };
    group.onchange = count;
    content.append(text, desc, group, submit);
    text.oninput();
    if (!text.value) text.focus();
  }
  const open = (callback) => {
    if (busy) return;
    display('직원 시간표', '정보를 확인하고 있습니다.');
    execute('state', {}, callback);
  };
  function refresh() {
    updateMarkers?.(state.requests);
    const total = state.requests.filter((r) => canReview(state, r)).length;
    controls.replaceChildren();
    if (session.offline) {
      const picker = make('select');
      picker.ariaLabel = '체험 계정';
      for (const [id, name] of Object.entries(state.people))
        picker.append(new Option('체험 · ' + name, id, false, state.actor === id));
      picker.onchange = () => execute('switch', { id: picker.value });
      controls.append(picker);
    } else controls.append(make('small', state.name + ' · 직원'));
    if (isEditor)
      controls.append(control('신청 · 승인함' + (total ? ' (' + total + ')' : ''), () => open(inbox)));
    if (state.admin) controls.append(control('교실 담당자 설정', () => open(assignments)));
  }
  if (isEditor) {
    const appbar = document.getElementById('appbar');
    const responsive = matchMedia('(max-width: 930px)');
    function place() {
      if (responsive.matches || window.parent !== window)
        document.getElementById('monthbar').before(controls);
      else appbar.lastElementChild.before(controls);
    }
    place();
    responsive.addEventListener('change', place);
    if (!session.offline && window.parent === window) {
      const home = make('a', '예약 홈');
      home.href = '../?view=classic';
      appbar.querySelector('strong').after(home);
    }
    const submit = control('예약 신청', () => open(apply), 'staff-apply');
    document.getElementById('platform-title').append(submit);
    if (!session.offline) {
      const update = () => {
        if (!panel.open && !document.hidden && !busy) execute('state', {});
      };
      window.addEventListener('focus', update);
      setInterval(update, 60000);
    }
  } else {
    document.body.append(controls);
    assignments();
  }
  refresh();
  return {
    identity: () => ({ uid: state.actor, name: state.name || state.people?.[state.actor] || '직원' }),
    review: () => open(apply),
    comment: () => open(() => apply(true)),
  };
}
