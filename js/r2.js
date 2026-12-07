/* R2: big files (over the 700 KB that fit in the database) go to Cloudflare R2 through the Lumen worker (worker/src/files.js).
   A file record then keeps `r2: "<key>"` instead of `data`. Links to view or download are signed and last 6 hours.
     R2.enabled()                   → Promise<bool>   (worker set up with a bucket)
     R2.upload(file, { onProgress }) → Promise<{ r2, name, type, size }>   (files up to 2 GB; over 90 MB go up in 50 MB parts)
     R2.url(key, { download, name }) → Promise<signed URL>   (cached until shortly before it expires)
     R2.remove(key)                  → Promise
   SMALL = the size up to which files stay in the database (they work offline and need no worker). */
(function () {
  const SMALL = 700 * 1024, MAX = 2 * 1024 ** 3, SINGLE = 90 * 1024 * 1024;
  const base = () => (window.LUMEN_API_URL || window.LUMI_AI_URL || "").replace(/\/+$/, "");
  let enabledP = null;
  function enabled() {
    if (!base()) return Promise.resolve(false);
    return enabledP ||= fetch(base() + "/files/status").then(r => r.ok ? r.json() : {}).then(j => !!j.enabled).catch(() => (enabledP = null, false));
  }
  const auth = async () => ({ Authorization: "Bearer " + await Cloud.user.getIdToken() });
  async function call(path, body) {
    const res = await fetch(base() + path, { method: "POST", headers: { ...(await auth()), "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.message || "Upload service error (" + res.status + ")");
    return j;
  }
  // PUT with upload progress (fetch can't report it)
  function put(path, blob, type, onProg) {
    return auth().then(hd => new Promise((ok, no) => {
      const x = new XMLHttpRequest();
      x.open("PUT", base() + path);
      x.setRequestHeader("Authorization", hd.Authorization); if (type) x.setRequestHeader("Content-Type", type);
      x.upload.onprogress = e => { if (e.lengthComputable) onProg?.(e.loaded); };
      x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 ? ok(j) : no(new Error(j.message || "Upload failed (" + x.status + ")")); };
      x.onerror = () => no(new Error("Network error while uploading"));
      x.send(blob);
    }));
  }

  async function upload(file, { onProgress } = {}) {
    if (!window.Cloud?.ws || !window.Cloud?.user) throw new Error("Big files need a shared workspace");
    if (!(await enabled())) throw new Error("Big file uploads aren't set up on this site yet");
    if (file.size > MAX) throw new Error(`“${file.name}” is over 2 GB`);
    const type = file.type || "application/octet-stream";
    const st = await call("/files/start", { ws: Cloud.ws.id, name: file.name, type, size: file.size });
    const prog = n => onProgress?.(Math.min(1, n / file.size));
    if (st.mode === "single") {
      await put("/files/put?key=" + encodeURIComponent(st.key), file, type, prog);
    } else {
      const parts = [], size = st.partSize || 50 * 1024 * 1024;
      try {
        for (let n = 1, off = 0; off < file.size; n++, off += size) {
          const done = off;
          const r = await put(`/files/part?key=${encodeURIComponent(st.key)}&uploadId=${encodeURIComponent(st.uploadId)}&n=${n}`, file.slice(off, off + size), "", b => prog(done + b));
          parts.push({ partNumber: r.partNumber, etag: r.etag });
        }
        await call("/files/complete", { key: st.key, uploadId: st.uploadId, parts });
      } catch (e) { call("/files/abort", { key: st.key, uploadId: st.uploadId }).catch(() => {}); throw e; }
    }
    onProgress?.(1);
    return { r2: st.key, name: file.name, type, size: file.size };
  }

  const links = new Map(); // key|download|name -> { url, expires }
  async function url(key, { download = false, name = "" } = {}) {
    const k = key + "|" + (download ? 1 : 0) + "|" + name, hit = links.get(k);
    if (hit && hit.expires - Date.now() > 10 * 60000) return hit.url;
    const j = await call("/files/url", { key, download, name });
    links.set(k, { url: j.url, expires: j.expires });
    return j.url;
  }
  const remove = key => call("/files/delete", { key }).catch(e => console.warn("delete big file", e));

  // R2.on: known after the first check (for the quick size checks in upload buttons)
  const R2 = window.R2 = { SMALL, MAX, SINGLE, on: false, enabled, upload, url, remove,
    limit: () => (R2.on && window.Cloud?.ws ? MAX : SMALL), limitText: () => (R2.on && window.Cloud?.ws ? "2 GB" : "700 KB") };
  setTimeout(() => enabled().then(v => (R2.on = v)), 1500);
  // a file record removed for good: delete its stored file too, unless another record (a version) still points at it
  const hookIn = () => window.Data?.hooks ? Data.hooks.add((kind, col, after, before) => {
    if (kind === "remove" && col === "files" && before?.r2 && !Data.list("files").some(x => x.r2 === before.r2)) remove(before.r2);
  }) : setTimeout(hookIn, 200);
  hookIn();
})();
