/* Large files in Cloudflare R2 (binding FILES, bucket "lumen-files"), for files too big to keep in the database.
   Keys: ws/<workspaceId>/<random>/<file name>. Only members of that workspace can upload, get a link or delete.
     GET  /files/status                         { enabled } (no sign-in)
     POST /files/start    { ws, name, type, size }  → { key, mode: "single" | "multi", uploadId?, partSize? }
     PUT  /files/put?key=                       body = the whole file (≤ 90 MB)
     PUT  /files/part?key=&uploadId=&n=         body = one part (multipart, files over 90 MB)
     POST /files/complete { key, uploadId, parts: [{ partNumber, etag }] }
     POST /files/abort    { key, uploadId }
     POST /files/url      { key, download?, name? } → { url, expires }   a signed link, valid 6 hours
     POST /files/delete   { key }
     GET  /files/get?k=&e=&s=[&dl=&n=]          the file itself (signed link; supports Range for video / audio seeking)
   Signing key: secret FILES_SIGNING_KEY. Uploads, links and deletes need the Firebase ID token (Authorization: Bearer). */
import { fsCall, fromDoc, ApiError } from "./api.js";

export const MAX_FILE = 2 * 1024 ** 3;          // 2 GB per file
const SINGLE_MAX = 90 * 1024 * 1024, PART = 50 * 1024 * 1024, LINK_TTL = 6 * 3600;
const member = new Map(); // uid|ws -> { ok, at }

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmac(env, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.FILES_SIGNING_KEY || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}
const same = (a, b) => { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };
const safeName = n => String(n || "file").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 140) || "file";
const wsOfKey = key => (String(key).match(/^ws\/([A-Za-z0-9_-]{1,64})\/[A-Za-z0-9-]{8,40}\/[^/]{1,160}$/) || [])[1] || "";

async function isMember(env, user, ws) {
  const k = user.sub + "|" + ws, hit = member.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.ok;
  let ok = false;
  try { const d = fromDoc(await fsCall(env, "GET", `workspaces/${encodeURIComponent(ws)}`)); ok = (d.members || []).map(m => String(m).toLowerCase()).includes(String(user.email || "").toLowerCase()); }
  catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
  member.set(k, { ok, at: Date.now() });
  return ok;
}

export async function handleFiles(req, env, user, json, cors) {
  const url = new URL(req.url), p = url.pathname;
  if (!env.FILES || !env.FILES_SIGNING_KEY) return json(503, { error: "files_not_configured" });

  // ---- the file itself (signed link; works in <img>, <video>, downloads) ----
  if (p === "/files/get" && (req.method === "GET" || req.method === "HEAD")) {
    const k = url.searchParams.get("k") || "", e = +url.searchParams.get("e") || 0, s = url.searchParams.get("s") || "";
    const dl = url.searchParams.get("dl") === "1", n = url.searchParams.get("n") || "";
    if (!k || e < Date.now() / 1000 || !same(s, await hmac(env, `${k}|${e}|${dl ? 1 : 0}|${n}`))) return new Response("Link expired or not valid", { status: 403, headers: { "Access-Control-Allow-Origin": "*" } });
    const range = req.headers.get("Range");
    const obj = await env.FILES.get(k, range ? { range: req.headers } : {});
    if (!obj) return new Response("Not found", { status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
    const h = new Headers({ "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges", "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
    obj.writeHttpMetadata(h); h.set("ETag", obj.httpEtag);
    const name = n || k.split("/").pop();
    h.set("Content-Disposition", `${dl ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`);
    if (range && obj.range) {
      const { offset = 0, length = obj.size - offset } = obj.range;
      h.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${obj.size}`); h.set("Content-Length", String(length));
      return new Response(req.method === "HEAD" ? null : obj.body, { status: 206, headers: h });
    }
    h.set("Content-Length", String(obj.size));
    return new Response(req.method === "HEAD" ? null : obj.body, { status: 200, headers: h });
  }

  // everything else needs a signed-in member
  if (!user) return json(401, { error: "sign_in_required" });
  const need = async ws => { if (!ws || !(await isMember(env, user, ws))) throw new ApiError(403, "not_allowed", "You're not a member of that workspace."); };
  try {
    if (p === "/files/start" && req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      const ws = String(b.ws || ""), size = +b.size || 0;
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(ws)) return json(400, { error: "bad_request" });
      if (size <= 0 || size > MAX_FILE) return json(413, { error: "too_big", message: "Files can be up to 2 GB." });
      await need(ws);
      const key = `ws/${ws}/${crypto.randomUUID()}/${safeName(b.name)}`, type = String(b.type || "application/octet-stream").slice(0, 120);
      if (size <= SINGLE_MAX) return json(200, { key, mode: "single" });
      const up = await env.FILES.createMultipartUpload(key, { httpMetadata: { contentType: type } });
      return json(200, { key, mode: "multi", uploadId: up.uploadId, partSize: PART });
    }
    if (p === "/files/put" && req.method === "PUT") {
      const key = url.searchParams.get("key") || ""; await need(wsOfKey(key));
      const len = +req.headers.get("Content-Length") || 0;
      if (!len || len > SINGLE_MAX) return json(413, { error: "too_big" });
      await env.FILES.put(key, req.body, { httpMetadata: { contentType: req.headers.get("Content-Type") || "application/octet-stream" } });
      return json(200, { ok: true, key, size: len });
    }
    if (p === "/files/part" && req.method === "PUT") {
      const key = url.searchParams.get("key") || "", id = url.searchParams.get("uploadId") || "", n = +url.searchParams.get("n") || 0;
      await need(wsOfKey(key));
      if (!id || n < 1 || n > 10000) return json(400, { error: "bad_request" });
      const part = await env.FILES.resumeMultipartUpload(key, id).uploadPart(n, req.body);
      return json(200, { partNumber: part.partNumber, etag: part.etag });
    }
    if (p === "/files/complete" && req.method === "POST") {
      const b = await req.json().catch(() => ({})); await need(wsOfKey(b.key));
      const obj = await env.FILES.resumeMultipartUpload(b.key, String(b.uploadId || "")).complete((b.parts || []).map(x => ({ partNumber: +x.partNumber, etag: String(x.etag) })));
      return json(200, { ok: true, key: b.key, size: obj.size });
    }
    if (p === "/files/abort" && req.method === "POST") {
      const b = await req.json().catch(() => ({})); await need(wsOfKey(b.key));
      await env.FILES.resumeMultipartUpload(b.key, String(b.uploadId || "")).abort().catch(() => {});
      return json(200, { ok: true });
    }
    if (p === "/files/url" && req.method === "POST") {
      const b = await req.json().catch(() => ({})), key = String(b.key || ""); await need(wsOfKey(key));
      const dl = b.download ? 1 : 0, n = b.name ? safeName(b.name) : "", e = Math.floor(Date.now() / 1000) + LINK_TTL;
      const s = await hmac(env, `${key}|${e}|${dl}|${n}`);
      const q = new URLSearchParams({ k: key, e: String(e), s, ...(dl ? { dl: "1" } : {}), ...(n ? { n } : {}) });
      return json(200, { url: `${url.origin}/files/get?${q}`, expires: e * 1000 });
    }
    if (p === "/files/delete" && req.method === "POST") {
      const b = await req.json().catch(() => ({})); await need(wsOfKey(b.key));
      await env.FILES.delete(String(b.key));
      return json(200, { ok: true });
    }
    return json(404, { error: "not_found" });
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.code, message: e.message });
    console.error(e); return json(500, { error: "server_error" });
  }
}
