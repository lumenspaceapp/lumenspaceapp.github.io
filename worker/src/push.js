/* POST /push  { ws, to: [email], title, body?, link?, tag?, type? }   Authorization: Bearer <Firebase ID token of the sender>
   Sends a phone / desktop push notification (Firebase Cloud Messaging) to people's registered devices, so alerts arrive
   even when Lumen is closed. Devices register themselves in pushtokens/{email} = { tokens: { id: { t, ua, at } } }
   (js/push.js; only the owner can write theirs, nobody can read them but this worker).
   Safety: the sender must be a member of the workspace and every recipient too; at most 200 recipients a call and
   300 pushes a minute per sender; texts are clipped; links must stay inside Lumen. Dead device tokens are removed. */
import { accessToken, fsCall, fromDoc, ApiError } from "./api.js";

const perSender = new Map(); // uid -> timestamps of pushes
const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const docId = email => encodeURIComponent(email);

function limited(uid, n) {
  const now = Date.now(), list = (perSender.get(uid) || []).filter(t => now - t < 60000);
  if (list.length + n > 300) { perSender.set(uid, list); return true; }
  for (let i = 0; i < n; i++) list.push(now);
  perSender.set(uid, list); return false;
}

async function sendOne(env, token, msg) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/messages:send`, {
    method: "POST", headers: { Authorization: "Bearer " + await accessToken(env), "Content-Type": "application/json" },
    body: JSON.stringify({ message: { token, webpush: { headers: { Urgency: "high", TTL: "86400" }, data: msg } } }),
  });
  if (res.ok) return "ok";
  const j = await res.json().catch(() => ({}));
  const code = j.error?.details?.find?.(d => d.errorCode)?.errorCode || j.error?.status || "";
  if (res.status === 404 || code === "UNREGISTERED" || (res.status === 400 && /INVALID_ARGUMENT/.test(code) && /token/i.test(j.error?.message || ""))) return "dead";
  console.error("fcm", res.status, code, j.error?.message);
  return "fail";
}

export async function handlePush(req, env, user, json) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return json(503, { error: "push_not_configured" });
  let body; try { body = await req.json(); } catch { return json(400, { error: "bad_json" }); }
  const ws = String(body?.ws || ""), me = String(user.email || "").toLowerCase();
  const to = [...new Set((Array.isArray(body?.to) ? body.to : []).map(e => String(e || "").trim().toLowerCase()).filter(e => e && e !== me))].slice(0, 200);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(ws) || !me || !to.length) return json(400, { error: "bad_request" });
  const link = String(body.link || ""), msg = {
    title: clip(body.title, 120) || "Lumen", body: clip(body.body, 240), link: /^#\/[\w\-./%:?=&]*$/.test(link) ? link : "",
    tag: clip(body.tag, 80), type: clip(body.type, 20), ws,
  };
  if (limited(user.sub, to.length)) return json(429, { error: "slow_down" });
  try {
    const doc = fromDoc(await fsCall(env, "GET", `workspaces/${encodeURIComponent(ws)}`));
    const members = new Set((doc.members || []).map(m => String(m).toLowerCase()));
    if (!members.has(me)) return json(403, { error: "not_allowed" });
    let sent = 0, devices = 0;
    await Promise.all(to.filter(e => members.has(e)).map(async email => {
      let rec; try { rec = fromDoc(await fsCall(env, "GET", `pushtokens/${docId(email)}`)); } catch (e) { if (e instanceof ApiError && e.status === 404) return; throw e; }
      const tokens = Object.entries(rec.tokens || {}).filter(([, v]) => v && v.t);
      const dead = [];
      await Promise.all(tokens.map(async ([id, v]) => { devices++; const r = await sendOne(env, v.t, msg); if (r === "ok") sent++; else if (r === "dead") dead.push(id); }));
      if (dead.length) { // forget devices that unsubscribed or were reset
        const keep = Object.fromEntries(tokens.filter(([id]) => !dead.includes(id)));
        const fields = { tokens: { mapValue: { fields: Object.fromEntries(Object.entries(keep).map(([id, v]) => [id, { mapValue: { fields: { t: { stringValue: v.t }, ua: { stringValue: String(v.ua || "") }, at: { integerValue: String(+v.at || 0) } } } }])) } } };
        await fsCall(env, "PATCH", `pushtokens/${docId(email)}`, { query: "updateMask.fieldPaths=tokens", body: { fields } }).catch(e => console.warn("prune", e.message));
      }
    }));
    return json(200, { ok: true, sent, devices });
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.code, message: e.message });
    console.error(e); return json(500, { error: "server_error" });
  }
}
