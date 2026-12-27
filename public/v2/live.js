import { SharedDraft } from './live-model.js';
import { connect } from './live-transport.js';
import { liveView } from './live-view.js';

async function roomKey(archive) {
  if (!archive) return 'schedule';
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', archive.bytes));
  return 'xlsx-' + Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('');
}
function cacheName(room, staff) {
  return 'open-schedule-v2:pending:' + staff + ':' + room;
}

export function collaboration(hooks) {
  const { session, notice, location: where, reload, archive, identity, occupied } = hooks;
  const offline = session.offline;
  const resumeKey = () =>
    'open-schedule-v2:sharing:' +
    (offline ? 'trial:' + window.location.pathname : session.initial.actor) +
    (archive() ? ':archive-' + archive().signature : '');
  let visible = true;
  let current,
    joining = false,
    timer,
    queued = false,
    dragging = false;
  const view = liveView({ ...hooks, show, leave, resolve, offline });
  function update() {
    const d = current?.draft;
    const conflict = !!Object.keys(d?.conflicts || {}).length;
    const message =
      current?.error ||
      (conflict
        ? '충돌 검토 필요'
        : d?.dirty
          ? '공동 저장 중…'
          : offline
            ? '이 기기에서 공유 중'
            : '공동 문서에 저장됨');
    view.update({
      active: !!current,
      busy: joining,
      peers: current?.peers,
      message,
      failed: !!current?.error,
      conflict,
    });
  }
  function show() {
    if (!current) {
      if (!where().page) return notice('월별 또는 주간 시간표를 먼저 여세요.');
      return view.invite(start, !!archive(), !!archive()?.version);
    }
    const open =
      hooks.bundled || !archive()
        ? () => {
            const url = new URL(window.location.href);
            url.hash = 'shared=' + encodeURIComponent(where().page);
            window.open(url, '_blank', 'noopener');
          }
        : null;
    view.roster(current.draft, open);
  }
  function journal() {
    if (!current) return;
    const { draft, key } = current;
    try {
      if (!draft.dirty) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(draft.recovery()));
    } catch {
      notice('기기 저장 공간이 부족합니다. 공동 저장 완료 전에는 창을 닫지 마세요.');
    }
  }
  function schedule(delay = 60) {
    if (!current) return;
    if (current.busy) {
      queued = true;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(exchange, delay);
  }
  function payload(state) {
    const cursor = where();
    const token = JSON.stringify([cursor, identity().uid]);
    return {
      workspace: state.workspace,
      client: state.client,
      since: state.draft.revision,
      cursor,
      away: !visible,
      moved: state.last !== token,
    };
  }
  async function start() {
    if (joining || current) return;
    joining = true;
    update();
    const shell = document.getElementById('layout');
    shell.inert = true;
    let state;
    try {
      const workspace = await roomKey(archive());
      state = {
        workspace,
        client: crypto.randomUUID(),
        draft: new SharedDraft(),
        peers: [],
        key: cacheName(workspace, offline ? 'demo' : session.initial.actor),
      };
      state.transport = connect({ session, workspace, wake: () => schedule(10), identity });
      let result;
      try {
        result = await state.transport.send(payload(state));
      } catch (e) {
        if (offline || state.transport.interval < 2000) throw e;
        result = await state.transport.send(payload(state));
      }
      if (!result.pages || !Number.isInteger(result.rev)) throw Error();
      try {
        const recovery = JSON.parse(sessionStorage.getItem(state.key));
        if (recovery) Object.assign(state.draft, recovery);
      } catch {}
      state.draft.receive(result, {});
      state.peers = result.peers;
      current = state;
      shell.inert = false;
      reload(true);
      journal();
      schedule(100);
    } catch (e) {
      current = null;
      state?.transport.close();
      notice(
        offline
          ? e.message || '공동 편집을 시작하지 못했습니다.'
          : '공동 편집 서버에 연결할 수 없습니다. 개인 초안을 유지합니다.',
      );
    } finally {
      shell.inert = false;
      joining = false;
      update();
    }
  }
  function leave() {
    if (!current) return;
    if (current.draft.dirty) return notice('공동 저장이 완료된 뒤 개인 초안으로 돌아가세요.');
    const state = current;
    current = null;
    try {
      sessionStorage.removeItem(resumeKey());
    } catch {}
    clearTimeout(timer);
    if (state.busy) state.transport.close();
    else
      state.transport
        .send({ ...payload(state), leave: true })
        .catch(() => {})
        .finally(() => state.transport.close());
    reload(true);
    update();
  }
  async function exchange() {
    if (!current || current.busy || !hooks.grid.isConnected) return;
    const state = current,
      { draft, transport } = state;
    state.busy = true;
    queued = false;
    let delay = transport.interval;
    const req = payload(state);
    const sent = draft.writes();
    if (Object.keys(sent).length) req.writes = sent;
    const cursorToken = JSON.stringify([req.cursor, identity().uid]);
    try {
      const result = await transport.send(req);
      if (state !== current) return;
      if (!result.pages || !Number.isInteger(result.rev)) throw Error();
      state.peers = result.peers;
      state.last = cursorToken;
      state.error = '';
      // Do not move the caret, close a dropdown, or overwrite an IME composition.
      // Continue sharing cursors while the unapplied revision remains on the server.
      if (
        result.accepted ||
        (!dragging && (!occupied() || (!draft.dirty && hooks.canPatch(result.pages, draft.base))))
      ) {
        const had = Object.keys(draft.conflicts).length;
        const changed = draft.receive(result, sent);
        if (changed.length) reload(false, changed);
        if (Object.keys(draft.conflicts).length > had)
          notice('같은 칸이 수정되었습니다. 충돌 확인에서 두 내용을 비교하세요.');
        if (changed.length || req.writes) journal();
        if (Object.keys(draft.writes()).length) delay = 60;
      }
      state.failures = 0;
      if (document.hidden || !visible) delay = 3500;
    } catch {
      state.failures = (state.failures || 0) + 1;
      state.error = draft.dirty ? '미전송 · 재연결 중' : '재연결 중';
      if (state.failures > 2) state.peers = [];
      delay = Math.min(8000, 500 * 2 ** state.failures);
    } finally {
      state.busy = false;
      if (state === current) {
        update();
        schedule(queued ? 75 : delay);
      }
    }
  }
  function resolve(id, mine, version) {
    if (!current) return;
    const { draft } = current;
    if (version !== draft.revision || !draft.conflicts[id]) return show();
    draft.resolve(id, mine);
    if (!mine) reload(false, [id]);
    journal();
    update();
    schedule(0);
  }
  function stage(changes) {
    if (!current) return;
    for (const [id, value] of Object.entries(changes)) current.draft.stage(id, structuredClone(value));
    journal();
    update();
    schedule(25);
  }
  function selection() {
    if (!current) return;
    view.redraw();
    if (payload(current).moved) {
      try {
        if (!archive() || hooks.bundled || archive().version)
          sessionStorage.setItem(resumeKey(), where().page);
      } catch {}
      schedule();
    }
  }
  window.addEventListener('focus', () => schedule(10));
  window.addEventListener('online', () => schedule(10));
  window.addEventListener('pointerdown', () => (dragging = true), true);
  for (const name of ['pointerup', 'pointercancel', 'blur'])
    window.addEventListener(
      name,
      () => {
        dragging = false;
      },
      true,
    );
  document.addEventListener('visibilitychange', () => schedule(10));
  document.addEventListener('change', () => schedule());
  for (const name of ['focusin', 'focusout'])
    document.addEventListener(name, () => queueMicrotask(selection));
  window.addEventListener('beforeunload', (e) => {
    if (current?.draft.dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (!current || e.persisted) return;
    clearTimeout(timer);
    const state = current;
    current = null;
    if (offline && !state.busy) state.transport.send({ ...payload(state), leave: true }).catch(() => {});
    else state.transport.close();
  });
  update();
  function resume() {
    let page;
    try {
      page = sessionStorage.getItem(resumeKey());
    } catch {}
    if (!page || !where().page) return;
    const params = new URLSearchParams(window.location.search);
    // The staff home always adds its calendar week, even while viewing an
    // auxiliary tab. Only an explicit standalone week link overrides resume.
    if (!params.has('week') || (archive()?.version && params.get('surface') === 'staff'))
      hooks.follow({ page, range: page.startsWith('week-') ? 'B2' : 'A1' });
    start();
  }
  return {
    setVisible(next) {
      visible = next;
      schedule(0);
    },
    stage,
    start,
    resume,
    selection,
    update,
    get active() {
      return !!current;
    },
    get pages() {
      return Object.keys({ ...current?.draft.base, ...current?.draft.local });
    },
    read: (id) => current?.draft.read(id),
  };
}
