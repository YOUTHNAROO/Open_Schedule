// Only sparse page overrides are accepted. Do not let an editor inject arbitrary
// document properties, URLs, or unbounded coordinates into a colleague's grid.
type Dict = Record<string, unknown>;
function record(x: unknown): x is Dict {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function validCell(c: unknown) {
  if (!record(c)) return false;
  return Object.entries(c).every(([field, v]) => {
    switch (field) {
      case "options":
        return Array.isArray(v) && v.length <= 256 &&
          v.every((s) => typeof s === "string");
      case "link":
        return typeof v === "string" && /^https?:\/\/\S+$/i.test(v);
      case "v":
      case "note":
        return typeof v === "string" && v.length <= 50000;
      case "autoFill":
      case "autoInk":
      case "bold":
      case "italic":
      case "wrap":
      case "rotate":
      case "strike":
      case "underline":
        return typeof v === "boolean";
      case "size":
      case "decimals":
        return typeof v === "number" && v >= 0 && v <= 128;
      case "color":
      case "fill":
        return typeof v === "string" && /^#[a-f\d]{6}$/i.test(v);
      case "font":
      case "number":
      case "vertical":
      case "align":
      case "border":
        return typeof v === "string" && v.length <= 100;
      default:
        return false;
    }
  });
}
export function validSync(p: unknown) {
  if (
    !record(p) || typeof p.workspace !== "string" ||
    typeof p.client !== "string"
  ) return false;
  if (p.writes === undefined) return true;
  if (!record(p.writes) || Object.keys(p.writes).length > 32) return false;
  for (const [key, page] of Object.entries(p.writes)) {
    if (!record(page)) return false;
    const weekly = key.startsWith("week-"), tab = key.startsWith("tab-");
    const w = tab ? 200 : weekly ? 24 : 26, h = tab ? 2000 : weekly ? 27 : 200;
    for (const [field, values] of Object.entries(page)) {
      if (!record(values) || Object.keys(values).length > 50000) return false;
      let area = 0;
      for (const [k, v] of Object.entries(values)) {
        if (field === "widths" || field === "heights") {
          if (
            !/^\d{1,4}$/.test(k) || +k >= (field === "widths" ? w : h) ||
            !(v === null || typeof v === "number" && v >= 0 && v <= 5000)
          ) return false;
          continue;
        }
        const m = /^([A-Z]{1,2})([1-9]\d{0,3})$/.exec(k);
        if (!m) return false;
        const col = [...m[1]].reduce(
            (n, c) => n * 26 + c.charCodeAt(0) - 64,
            0,
          ),
          row = +m[2];
        if (col > w || row > h || weekly && (col === 1 || row === 1)) {
          return false;
        }
        if (v === null) continue;
        if (field === "merges") {
          if (
            !Array.isArray(v) || v.length !== 2 || !v.every((n) =>
              Number.isInteger(n) && n >= 1
            ) ||
            col + v[0] - 1 > w || row + v[1] - 1 > h ||
            (area += v[0] * v[1]) > 50000
          ) return false;
        } else if (field !== "cells" || !validCell(v)) return false;
      }
    }
  }
  return true;
}

type Link = { uid: string; workspace: string; client: string };
const sockets = new Map<WebSocket, Link>();
export function liveSocket(
  req: Request,
  identify: (token: string) => Promise<string | undefined>,
  sync: (uid: string, p: Dict) => Promise<Response>,
) {
  const { socket, response } = Deno.upgradeWebSocket(req);
  let busy = false;
  const timeout = setTimeout(() => socket.close(1008, "Sign in"), 10000);
  // Re-check Firebase on reconnect. The RPC checks active staff on every exchange.
  const renew = setTimeout(() => socket.close(1000, "Renew"), 120000);
  socket.onclose = () => {
    clearTimeout(timeout);
    clearTimeout(renew);
    const link = sockets.get(socket);
    sockets.delete(socket);
    if (link) {
      sync(link.uid, {
        workspace: link.workspace,
        client: link.client,
        leave: true,
      }).catch(() => {});
    }
  };
  socket.onmessage = async (e) => {
    if (busy || typeof e.data !== "string" || e.data.length > 4100000) {
      socket.close(1008);
      return;
    }
    busy = true;
    try {
      const { idToken, payload } = JSON.parse(e.data);
      if (!validSync(payload)) {
        socket.send('{"status":400}');
        return;
      }
      let link = sockets.get(socket);
      if (!link) {
        const uid = typeof idToken === "string" && await identify(idToken);
        if (!uid) {
          socket.send('{"status":401}');
          socket.close(1008);
          return;
        }
        if (socket.readyState !== WebSocket.OPEN) return;
        link = { uid, workspace: payload.workspace, client: payload.client };
        sockets.set(socket, link);
        clearTimeout(timeout);
      }
      if (
        link.workspace !== payload.workspace || link.client !== payload.client
      ) {
        socket.close(1008);
        return;
      }
      const result = await sync(link.uid, payload);
      const data = await result.json();
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify(result.ok ? data : { status: result.status }));
      if (!result.ok) {
        if (result.status === 403) socket.close(1008);
        return;
      }
      // Wake adjacent viewers immediately. Other edge isolates reconcile from
      // PostgreSQL on the next heartbeat. No peer data is forwarded directly.
      if (data.accepted || payload.moved || payload.leave) {
        for (const [other, peer] of sockets) {
          if (
            peer.workspace === link.workspace && other !== socket &&
            other.readyState === WebSocket.OPEN
          ) other.send('{"wake":true}');
        }
      }
    } catch {
      if (socket.readyState === WebSocket.OPEN) socket.close(1011);
    } finally {
      busy = false;
    }
  };
  return response;
}
