import { liveSocket, validSync } from "./live.ts";
// The scheduling app signs in with Firebase. Never trust an actor, role or
// supervisor supplied by a browser. Only the server can execute the RPC.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, content-type, apikey, x-client-info",
  "Cache-Control": "no-store",
};
const fail = (status: number) =>
  Response.json({ error: "요청을 처리하지 못했습니다." }, {
    status,
    headers: cors,
  });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  try {
    const apiKey = Deno.env.get("FIREBASE_API_KEY");
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
      Deno.env.get("SERVICE_ROLE_KEY");
    if (!apiKey || !url || !key) return fail(503);
    async function identify(idToken: string) {
      const result = await fetch(
        "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
          encodeURIComponent(apiKey!),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        },
      );
      if (!result.ok) return undefined;
      const account = (await result.json()).users?.[0];
      if (!account?.localId || account.disabled) return undefined;
      return account.localId as string;
    }
    async function invoke(uid: string, action: string, payload: unknown) {
      const live = action === "sync";
      if (live && !validSync(payload)) return fail(400);
      const response = await fetch(
        url + "/rest/v1/rpc/" + (live ? "staff_sheet_sync" : "staff_schedule"),
        {
          method: "POST",
          headers: {
            apikey: key!,
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            p_uid: uid,
            ...(live ? {} : { p_action: action }),
            p_payload: payload || {},
          }),
        },
      );
      const data = await response.json();
      if (!response.ok) return fail(data.code === "42501" ? 403 : 409);
      return Response.json(data, { headers: cors });
    }
    if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
      return liveSocket(req, identify, (uid, p) => invoke(uid, "sync", p));
    }
    if (req.method !== "POST") return fail(405);
    const { idToken, action, payload } = await req.json();
    if (
      typeof idToken !== "string" || !idToken ||
      ![
        "state",
        "sync",
        "layout",
        "workbookRead",
        "workbookPublish",
        "assign",
        "staffAccess",
        "submit",
        "approve",
        "reject",
        "cancel",
        "discussions",
        "comment",
        "resolve",
        "reopen",
      ].includes(
        action,
      )
    ) return fail(400);
    const uid = await identify(idToken);
    if (!uid) return fail(401);
    return await invoke(uid, action, payload);
  } catch {
    return fail(500);
  }
});
