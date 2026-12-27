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
  if (req.method !== "POST") return fail(405);
  try {
    const apiKey = Deno.env.get("FIREBASE_API_KEY");
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
      Deno.env.get("SERVICE_ROLE_KEY");
    if (!apiKey || !url || !key) return fail(503);
    const { idToken, action, payload } = await req.json();
    if (
      typeof idToken !== "string" || !idToken ||
      ![
        "state",
        "assign",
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
    const result = await fetch(
      "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
        encodeURIComponent(apiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!result.ok) return fail(401);
    const account = (await result.json()).users?.[0];
    if (!account?.localId || account.disabled) return fail(401);
    const response = await fetch(url + "/rest/v1/rpc/staff_schedule", {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_uid: account.localId,
        p_action: action,
        p_payload: payload || {},
      }),
    });
    const data = await response.json();
    if (!response.ok) return fail(data.code === "42501" ? 403 : 409);
    return Response.json(data, { headers: cors });
  } catch {
    return fail(500);
  }
});
