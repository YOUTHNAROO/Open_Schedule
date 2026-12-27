const element = (tag, label, cls) => {
  const e = document.createElement(tag);
  if (label) e.textContent = label;
  if (cls) e.className = cls;
  return e;
};
const button = (label, click, cls) => {
  const e = element('button', label, cls);
  e.type = 'button';
  e.onclick = click;
  return e;
};

export function createDiscussion({ session, grid, dialog, body, modal, go, context, first, notice }) {
  let key,
    threads = [],
    version = 0;
  function mark() {
    for (const td of grid.querySelectorAll('[data-discussion]')) td.removeAttribute('data-discussion');
    for (const thread of threads) {
      if (thread.resolved) continue;
      const cell = context().cell(thread.address);
      if (cell) cell.dataset.discussion = String(thread.messages.length);
    }
    const badge = document.getElementById('discussion-count');
    if (badge) {
      const count = threads.filter((t) => !t.resolved).length;
      badge.textContent = count ? '댓글 ' + count : '댓글';
      badge.classList.toggle('has-comments', count > 0);
    }
  }
  async function call(action = 'discussions', address, message) {
    const rev = ++version;
    const result = await session.call(action, { sheet: key, address, message });
    if (version !== rev) return false;
    threads = result.threads || [];
    mark();
    return true;
  }
  function paint() {
    const current = context().key;
    if (key !== current) {
      key = current;
      threads = [];
      version++;
      if (key) call().catch(() => {});
    }
    mark();
  }
  async function open(list = false, address = first()) {
    if (!key) return notice('월별 또는 주간 시간표에서 댓글을 사용할 수 있습니다.');
    modal(list ? '시트 댓글' : '댓글 · ' + address, '댓글을 불러오는 중입니다.');
    const view = element('section', null, 'sheet-discussion');
    try {
      if (!(await call()) || !dialog.open) return;
    } catch (e) {
      body.textContent = e.message;
      return;
    }
    body.replaceChildren(view);
    if (list) {
      const rows = element('div', null, 'thread-list');
      const all = element('input');
      all.type = 'checkbox';
      const label = element('label');
      label.append(all, ' 해결된 댓글 포함');
      function show() {
        rows.replaceChildren();
        for (const t of threads) {
          if (t.resolved && !all.checked) continue;
          const msg = t.messages.at(-1);
          const jump = button('', () => {
            dialog.close();
            go(t.address);
            open(false, t.address);
          });
          jump.append(
            element('b', t.address + ' · ' + msg.name + (t.resolved ? ' · 해결됨' : '')),
            element('span', msg.text),
          );
          rows.append(jump);
        }
        if (!rows.children.length) rows.append(element('p', '현재 시트에 열린 댓글이 없습니다.'));
      }
      all.onchange = show;
      show();
      view.append(
        label,
        rows,
        button('선택 셀에 댓글 추가', () => open(false, address), 'primary'),
      );
      return;
    }
    const thread = threads.find((t) => t.address === address);
    const field = element('textarea');
    field.placeholder = thread ? '답글 입력' : '댓글 입력';
    field.ariaLabel = field.placeholder;
    field.rows = 3;
    field.maxLength = 2000;
    const log = element('div', null, 'thread-list');
    for (const entry of thread?.messages || []) {
      const msg = element('article');
      msg.append(
        element('b', entry.name),
        element(
          'small',
          new Date(entry.at).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }),
        ),
        element('p', entry.text),
      );
      log.append(msg);
    }
    const feedback = element(
      'p',
      session.offline
        ? '체험용 댓글은 이 기기에만 저장됩니다.'
        : '댓글은 직원에게 공개됩니다. 예약은 별도로 신청하세요.',
      'discussion-info',
    );
    const actions = element('div', null, 'actions');
    let busy = false;
    const send = async (action) => {
      if (busy || (action === 'comment' && !field.value.trim())) return;
      busy = true;
      try {
        if ((await call(action, address, field.value.trim())) && dialog.open) dialog.close();
      } catch (e) {
        feedback.textContent = e.message;
        busy = false;
      }
    };
    actions.append(button('시트 댓글', () => open(true)));
    if (thread)
      actions.append(
        button(thread.resolved ? '다시 열기' : '해결', () => send(thread.resolved ? 'reopen' : 'resolve')),
      );
    const submit = button(thread ? '답글 등록' : '댓글 등록', () => send('comment'), 'primary');
    submit.disabled = true;
    field.oninput = () => (submit.disabled = !field.value.trim());
    field.onkeydown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        send('comment');
      }
    };
    actions.append(submit);
    view.append(log, feedback, field, actions);
    log.scrollTop = log.scrollHeight;
    field.focus();
  }
  if (!session.offline) {
    const refresh = () => {
      if (key && !document.hidden && !dialog.open) call().catch(() => {});
    };
    window.addEventListener('focus', refresh);
    setInterval(refresh, 60000);
  }
  return { open, paint };
}
