// A demo is intentionally confined to this browser and workbook. Use the same
// optimistic revision protocol as the server, serialized by a browser lock.
function practice(workspace, wake, identity) {
  const key = 'open-schedule-v2:rehearsal:' + location.pathname + ':' + workspace;
  const peersKey = key + ':peers';
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(key) : null;
  if (channel) channel.onmessage = wake;
  function change(payload) {
    const now = Date.now(),
      me = identity();
    const peers = JSON.parse(localStorage.getItem(peersKey) || '{}');
    for (const [sid, p] of Object.entries(peers)) if (now - p.time > 15000) delete peers[sid];
    if (payload.leave || payload.away) delete peers[payload.client];
    else
      peers[payload.client] = {
        ...me,
        ...payload.cursor,
        client: payload.client,
        time: now,
        movedAt: payload.moved ? now : (peers[payload.client]?.movedAt ?? now),
      };
    localStorage.setItem(peersKey, JSON.stringify(peers));
    const state = JSON.parse(localStorage.getItem(key) || '{"rev":0,"pages":{}}');
    const accepted = payload.since === state.rev && !!Object.keys(payload.writes || {}).length;
    if (accepted) {
      state.rev++;
      for (const [id, body] of Object.entries(payload.writes)) state.pages[id] = { body, rev: state.rev };
      localStorage.setItem(key, JSON.stringify(state));
    }
    const pages = {};
    if (!payload.leave)
      for (const [id, p] of Object.entries(state.pages)) if (p.rev > payload.since) pages[id] = p.body;
    if (accepted || payload.moved || payload.leave) channel?.postMessage('changed');
    const latest = new Map();
    for (const p of Object.values(peers)) {
      if (p.uid !== me.uid && (!latest.has(p.uid) || latest.get(p.uid).movedAt < p.movedAt))
        latest.set(p.uid, p);
    }
    return { rev: state.rev, pages, peers: [...latest.values()], accepted };
  }
  return {
    send(p) {
      if (!navigator.locks)
        throw Error('다른 탭과 안전하게 연결할 수 없습니다. 최신 Chrome에서 열어 주세요.');
      return navigator.locks.request(key, () => change(p));
    },
    close() {
      channel?.close();
    },
    interval: 950,
  };
}

export function connect({ session, workspace, wake, identity }) {
  if (session.offline) return practice(workspace, wake, identity);
  const endpoint = new URL(window.ENV.SUPABASE_URL + '/functions/v1/staff-schedule');
  endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
  let socket,
    request,
    disabledUntil = 0,
    closed = false;
  function fail(ws) {
    if (ws !== socket) return;
    socket = null;
    ws.close();
    if (request) {
      request.reject(Error('공동 편집 연결을 다시 시도합니다.'));
      disabledUntil = Date.now() + 15000;
    }
  }
  const transport = {
    get interval() {
      return Date.now() < disabledUntil ? 2400 : 850;
    },
    async send(payload) {
      if (closed) throw Error('연결 종료');
      if (Date.now() < disabledUntil) return session.call('sync', payload);
      const fresh = socket?.readyState !== WebSocket.OPEN;
      const idToken = fresh ? await session.token() : undefined;
      if (closed) throw Error('연결 종료');
      return new Promise((resolve, reject) => {
        let ws = socket;
        if (fresh) {
          try {
            ws = new WebSocket(endpoint);
          } catch (e) {
            disabledUntil = Date.now() + 15000;
            reject(e);
            return;
          }
        }
        socket = ws;
        const timer = setTimeout(() => fail(ws), 11000);
        function finish(fn, data) {
          clearTimeout(timer);
          request = null;
          fn(data);
        }
        request = { resolve: (data) => finish(resolve, data), reject: (error) => finish(reject, error) };
        if (fresh) {
          ws.onerror = ws.onclose = () => fail(ws);
          ws.onmessage = (e) => {
            if (ws !== socket) return;
            const data = JSON.parse(e.data);
            if (data.wake) return wake();
            if (data.status === 401 || data.status === 403) {
              session.deny();
              closed = true;
              fail(ws);
              return;
            }
            if (data.status || data.actor !== session.initial.actor || !data.staff) {
              request?.reject(Error('공동 편집 저장에 실패했습니다.'));
              return;
            }
            request?.resolve(data);
          };
        }
        const send = () => {
          if (socket === ws) ws.send(JSON.stringify({ idToken, payload }));
        };
        if (fresh) ws.onopen = send;
        else send();
      });
    },
    close() {
      closed = true;
      if (socket) fail(socket);
    },
  };
  return transport;
}
