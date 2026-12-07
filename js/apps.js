/* Apps shell: registry + routing (#/app/<name>), sidebar section, notifications, shared UI helpers */
(function () {
  const { h, icon, esc } = UI;
  const reg = {}, order = [];
  let cleanup = null, current = null;
  const Apps = { reg };

  Apps.register = (name, def) => { reg[name] = def; order.push(name); };
  Apps.go = (name, arg) => { location.hash = "#/app/" + name + (arg ? "/" + encodeURIComponent(arg) : ""); };
  const closeSliders = () => document.querySelectorAll("#layer .slider").forEach(el => el.remove());
  Apps.render = (name, arg) => {
    const v = document.getElementById("view");
    closeSliders();
    if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
    current = name; document.body.dataset.app = name;
    v.innerHTML = "";
    const def = reg[name];
    if (!def) { v.append(h("div", { class: "big-empty" }, h("div", { text: "🧩" }), "Unknown app")); return; }
    // access roles (js/access.js): apps my role can't view show a friendly notice instead
    if (name !== "home" && name !== "settings" && Apps.can && !Apps.can(name, "view")) { // personal settings are for everyone; workspace sections lock themselves
      v.append(Apps.Access?.denied ? Apps.Access.denied(def) : h("div", { class: "big-empty acc-denied" }, h("div", { text: "🔒" }), `You don't have access to ${def.title}. Ask an admin.`));
      document.title = def.title + " · Lumen"; renderNav(); return;
    }
    // tools an admin switched off in Settings → Tools
    if (!toolOn(name)) {
      const admin = Apps.isAdmin ? Apps.isAdmin() : true;
      v.append(h("div", { class: "tool-off" }, h("div", { class: "tool-off-card glass" },
        h("div", { class: "tool-off-ic", text: def.icon || "🧩" }),
        h("h2", { text: `${def.title} is switched off` }),
        h("p", { text: admin ? "This tool is switched off for the whole workspace. You can turn it back on in Settings → Tools." : "This tool is switched off for the whole workspace. Ask an admin if you need it." }),
        h("div", { class: "tool-off-acts" }, admin ? h("button", { class: "btn primary", text: "Turn it on in Settings", onclick: () => Apps.go("settings", "tools") }) : null,
          h("button", { class: "btn", text: "Go home", onclick: () => App.go("home") })))));
      document.title = def.title + " · Lumen"; renderNav(); return;
    }
    const root = h("div", { class: "app app-" + name });
    v.append(root);
    v.classList.remove("enter"); void v.offsetWidth; v.classList.add("enter");
    cleanup = def.render(root, arg ? decodeURIComponent(arg) : "") || null;
    const banner = def.noBanner ? null : soloBanner(); if (banner) root.prepend(banner);
    document.title = def.title + " · Lumen";
    renderNav();
  };
  Apps.leave = () => { closeSliders(); delete document.body.dataset.app; if (cleanup) { try { cleanup(); } catch {} cleanup = null; } current = null; renderNav(); };
  Apps.current = () => current;

  /* Posts, chats and tasks only reach people in the same workspace: say so when nobody else is here. */
  function soloBanner() {
    const ws = window.Cloud?.ws;
    if (ws && (ws.members || []).length > 1) return null;
    const btn = h("button", { class: "btn primary" });
    let text;
    if (ws) {
      text = `👥 Only you are in “${ws.name}”, so nobody else sees what you post here. Invite teammates by email to work together.`;
      btn.textContent = "Invite people"; btn.onclick = () => Cloud.share(btn);
    } else {
      text = window.Cloud?.workspaces?.length
        ? "💻 You're in your private workspace on this device. Switch to a shared workspace to see your team's posts, chats and tasks."
        : "💻 You're in your private workspace on this device. Create a shared workspace and invite people to collaborate.";
      btn.textContent = window.Cloud?.workspaces?.length ? "Switch workspace" : "Share with friends";
      btn.onclick = () => window.Cloud?.workspaces?.length ? document.getElementById("wsSwitch").click() : window.Cloud?.share(btn);
    }
    return h("div", { class: "app-banner glass" }, h("span", { text }), btn);
  }

  /* ---------- sidebar section ---------- */
  const badges = {};
  Apps.badge = (name, n) => { badges[name] = n; const el = document.querySelector(`.app-nav [data-app="${name}"] .count`); if (el) el.textContent = n ? n : ""; };
  // is an app switched on for the workspace? (home and settings always are)
  const toolOn = n => n === "home" || n === "settings" || !window.Prefs || Prefs.tool(n);
  Apps.toolOn = toolOn;
  // sidebar apps in my order (Settings → Sidebar menu), without the ones I hid, switched-off tools and apps my level can't open
  Apps.menuApps = () => {
    const m = (window.Prefs && window.Data ? Prefs.me().menu : null) || {}, pos = new Map((m.order || []).map((n, i) => [n, i]));
    return order.filter(n => !reg[n].hidden).sort((a, b) => (pos.has(a) ? pos.get(a) : 1e3 + order.indexOf(a)) - (pos.has(b) ? pos.get(b) : 1e3 + order.indexOf(b)));
  };
  let navSig = "";
  function renderNav(force) {
    let box = document.getElementById("appNav");
    if (!box) {
      const sec = h("div", { class: "sb-section" }, h("div", { class: "sb-label", text: "Apps" }), box = h("div", { class: "tree app-nav", id: "appNav" }));
      document.querySelector(".sb-scroll").prepend(sec);
    }
    let hidden = [];
    try { hidden = window.Prefs && window.Data ? Prefs.me().menu.hidden || [] : []; } catch {}
    const list = Apps.menuApps().filter(n => !hidden.includes(n) && toolOn(n) && !(Apps.can && !Apps.can(n, "view"))); // hide apps my role can't view
    const sig = list.join(",") + "|" + current;
    if (force === "if-changed" && sig === navSig && box.children.length) return;
    navSig = sig;
    box.innerHTML = "";
    list.forEach(n => {
      const d = reg[n];
      box.append(h("div", { class: "tree-row" + (current === n ? " active" : ""), dataset: { app: n }, onclick: () => { Apps.go(n); if (innerWidth < 760) App.toggleSidebar(false); } },
        h("span", { class: "p-icon", text: d.icon }), h("span", { class: "p-title", text: d.title }), h("span", { class: "count", text: badges[n] || "" })));
    });
  }
  Apps.renderNav = renderNav;

  /* ---------- notifications bell ---------- */
  function initBell() {
    const bell = h("button", { class: "icon-btn bell", id: "bellBtn", title: "Notifications", html: `<svg class="ico" viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><span class="dot"></span>` });
    document.querySelector(".tb-right").prepend(bell);
    const readKey = () => "lumen-chat-read-" + (window.Cloud?.ws?.id || "local");
    const chatRead = () => { try { return JSON.parse(localStorage.getItem(readKey())) || {}; } catch { return {}; } };
    let mine = [], todo = [], box = null;

    /* things still waiting for you: they stay until you act (read the chat, finish the task) */
    function attention() {
      const me = Data.me().key, out = [], r = chatRead(), byCh = {};
      Data.list("chat").forEach(m => {
        if (m.by === me || !m.channel || (m.at || 0) <= (r[m.channel] || 0)) return;
        if (m.deleted || !canSeeChat(m.channel, me)) return;
        if (!m.channel.startsWith("dm:") && m.channel !== "general" && !Data.get("channels", m.channel)) return; // channel was deleted
        (byCh[m.channel] ||= []).push(m);
      });
      Object.entries(byCh).forEach(([ch, ms]) => {
        ms.sort((a, b) => b.at - a.at);
        const last = ms[0], who = Data.person(last.by), dm = ch.startsWith("dm:"), n = ms.length > 99 ? "99+" : ms.length, s = ms.length === 1 ? "" : "s";
        const chName = window.ChatAccess?.title ? ChatAccess.title(ch) : "#" + ((Data.list("channels").find(c => c.id === ch) || {}).name || ch);
        out.push({ kind: "chat", ch, at: last.at, person: who, title: dm ? `${n} unread message${s} from ${who.name}` : `${n} new message${s} in ${chName}`,
          sub: last.kind === "sys" ? String(last.text || "") : (dm ? "" : who.name + ": ") + (last.kind === "call" ? "📹 Video call" : String(last.text || "") || ((last.files || []).length ? "📎 " + last.files.map(f => f.name).join(", ") : "")), link: "#/app/chat/" + encodeURIComponent(ch) });
      });
      out.sort((a, b) => b.at - a.at);
      const day = today();
      liveTasks().filter(t => t.status !== "done" && t.status !== "review" && t.deadline && t.deadline <= day && isMyTask(t, me))
        .sort((a, b) => a.deadline.localeCompare(b.deadline))
        .forEach(t => out.push({ kind: "task", id: t.id, icon: t.deadline < day ? "⏰" : "✅", late: t.deadline < day, title: t.title || "Untitled task",
          sub: t.deadline < day ? "Overdue · was due " + fmtDate(t.deadline) : "Due today", link: "#/app/tasks/" + t.id }));
      return out;
    }
    function count() {
      todo = attention();
      const n = todo.length + mine.filter(x => !x.read).length;
      bell.querySelector(".dot").textContent = n > 9 ? "9+" : n || "";
      bell.classList.toggle("has", n > 0);
      bell.title = n ? `Notifications (${n})` : "Notifications";
      if (box?.isConnected) fill();
    }
    let offs = [];
    const watch = () => {
      offs.forEach(f => f());
      offs = [
        Data.on("notifications", all => { const me = Data.me().key; mine = all.filter(x => x.to === me).sort((a, b) => b.at - a.at); count(); }),
        Data.on("chat", count), Data.on("tasks", count), Data.on("channels", count), Data.on("feed", () => { if (box?.isConnected) fill(); }),
      ];
    };
    addEventListener("lumen-chat-read", count);
    addEventListener("storage", e => { if (e.key?.startsWith("lumen-chat-read-")) count(); }); // read in another tab
    setInterval(count, 60000); // a new day turns tasks "due today"
    Apps.rewatch = () => { watch(); Apps.onWorkspace.forEach(fn => fn()); };
    watch();

    function markAllRead() {
      mine.filter(x => !x.read).forEach(x => Data.update("notifications", x.id, { read: true }));
      const r = chatRead(); todo.filter(x => x.kind === "chat").forEach(x => { r[x.ch] = Date.now(); });
      try { localStorage.setItem(readKey(), JSON.stringify(r)); } catch {}
      dispatchEvent(new Event("lumen-chat-read"));
    }
    // older notifications have no preview saved: find the comment they were about
    function preview(n) {
      if (n.body) return n.body;
      if (!/commented on/.test(n.text || "")) return "";
      const near = c => c && c.by === n.by && Math.abs((c.at || 0) - (n.at || 0)) < 20000;
      const col = (n.link || "").startsWith("#/app/tasks/") ? Data.list("tasks").filter(t => "#/app/tasks/" + t.id === n.link) : Data.list("feed");
      for (const item of col) { const c = (item.comments || []).find(near); if (c) return c.text; }
      return "";
    }
    function fill() {
      const go = link => { UI.closePops(); if (link) location.hash = link; };
      const attn = todo.map(x => h("div", { class: "mi notif attn" + (x.late ? " late" : ""), role: "button", tabindex: 0, onclick: () => go(x.link), onkeydown: e => { if (e.key === "Enter") go(x.link); } },
        x.person ? avatar(x.person, 26) : h("span", { class: "nt-lead", text: x.icon }),
        h("span", { class: "nt" }, h("span", { class: "nt-t", text: x.title }), h("small", { text: x.sub })),
        x.kind === "task" ? h("button", { class: "nt-done", title: "Mark done", "aria-label": "Mark task done", html: "✓", onclick: e => { e.stopPropagation(); const tk = Data.get("tasks", x.id); if (tk && Apps.Tasks?.setStatus) Apps.Tasks.setStatus(tk, "done"); else Data.update("tasks", x.id, { status: "done", completedAt: Date.now() }); UI.toast("✅ Task done"); } }) : null));
      const recent = mine.slice(0, 20).map(n => h("button", { class: "mi notif" + (n.read ? "" : " unread"), onclick: () => { Data.update("notifications", n.id, { read: true }); go(n.link); } },
        avatar(Data.person(n.by), 26), h("span", { class: "nt" }, h("span", { html: n.text }), preview(n) ? h("span", { class: "nt-body", text: preview(n) }) : null, h("small", { text: UI.timeAgo(n.at) }))));
      const anyUnread = mine.some(n => !n.read) || todo.some(x => x.kind === "chat");
      box.replaceChildren(
        h("div", { class: "menu-sec", style: { display: "flex", justifyContent: "space-between" } }, "Notifications",
          anyUnread ? h("a", { style: { cursor: "pointer", textTransform: "none", color: "var(--accent)" }, text: "Mark all read", onclick: markAllRead }) : null),
        ...(attn.length ? [h("div", { class: "nt-group", text: "Needs your attention" }), ...attn] : []),
        ...(recent.length ? [attn.length ? h("div", { class: "nt-group", text: "Recent" }) : null, ...recent] : []),
        ...(!attn.length && !recent.length ? [h("div", { class: "menu-empty", text: "You're all caught up ✨" })] : []),
        window.Notify && Notify.perm() === "default" ? h("div", { class: "nt-bell-ask" }, h("span", { text: "🔔 Get notified on this device, even in the background" }),
          h("button", { class: "btn primary", text: "Turn on", onclick: () => { UI.closePops(); Notify.enable(); } })) : null);
    }
    bell.onclick = () => {
      count();
      box = h("div", { class: "nt-panel" }); fill();
      UI.popover(bell, box, { align: "end" });
    };
  }
  Apps.onWorkspace = new Set();

  /* ---------- shared helpers ---------- */
  function avatar(p, size = 24) {
    p = p || {}; const s = size + "px";
    const el = h("span", { class: "avatar", title: p.name || "", style: { width: s, height: s, fontSize: Math.round(size * .42) + "px" } });
    const up = p.avatar === "img" ? uploadedOf(p) : "";
    if (up) { el.append(h("img", { src: up, alt: "" })); el.classList.add("upload"); }
    else if (window.Avatars?.has(p.avatar)) { el.innerHTML = Avatars.svg(p.avatar); el.firstChild.setAttribute("width", size); el.firstChild.setAttribute("height", size); el.classList.add("preset"); }
    else if (p.photo && p.avatar !== "letter" && p.avatar !== "img") el.append(h("img", { src: p.photo, alt: "", referrerpolicy: "no-referrer" }));
    else { el.textContent = (p.name || "?").trim()[0]?.toUpperCase() || "?"; el.style.background = colorFor(p.key || p.name || "?"); }
    if (p.online) el.classList.add("online");
    return el;
  }
  // the uploaded photo for someone: passed in, else from their profile, else (me) from this device
  function uploadedOf(p) {
    if (p.avatarImg) return p.avatarImg;
    try {
      const prof = p.key && window.Data ? Data.get("people", p.key) : null;
      if (prof?.avatarImg) return prof.avatarImg;
      if (window.Data && p.key && p.key === Data.me().key) return Store.local.settings.avatarImg || "";
    } catch {}
    return "";
  }
  /* the original of my uploaded photo and how it was framed, kept in this browser (IndexedDB, so it doesn't fill
     localStorage): { blob, crop: { zoom, nx, ny }, sig } where sig ties it to the photo it produced */
  const photoDB = () => new Promise((ok, no) => { const r = indexedDB.open("lumen-photos", 1); r.onupgradeneeded = () => r.result.createObjectStore("src"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  async function photoSrc(key, val) {
    try {
      const db = await photoDB();
      return await new Promise((ok, no) => {
        const tx = db.transaction("src", val === undefined ? "readonly" : "readwrite"), st = tx.objectStore("src");
        const r = val === undefined ? st.get(key) : val === null ? st.delete(key) : st.put(val, key);
        r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
      });
    } catch { return undefined; }
  }
  const photoSig = data => String(data || "").slice(-80);
  const meKey = () => { try { return Data.me().key || "me"; } catch { return "me"; } };
  // shrink very large originals before keeping them (the crop never needs more than this)
  async function keepable(blob, img) {
    const MAX = 1600, big = Math.max(img.naturalWidth, img.naturalHeight);
    if (big <= MAX && blob.size < 3 * 1024 * 1024) return blob;
    const s = Math.min(1, MAX / big), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || blob), "image/jpeg", .9));
  }
  /* the original in the cloud: users/{uid}/private/avatar = { src (JPEG data URL, under 900 KB), crop, sig, at }.
     Only the signed-in person can read or write it (firestore.rules), so it follows them to every device. */
  const cloudRef = () => { const C = window.Cloud; return C?.user && C.fs?.fb && C.fs.db ? C.fs.fb.doc(C.fs.db, "users", C.user.uid, "private", "avatar") : null; };
  async function cloudSrc(val) {
    const ref = cloudRef(); if (!ref) return undefined;
    const fb = Cloud.fs.fb;
    try {
      if (val === undefined) { const s = await fb.getDoc(ref); return s.exists() ? s.data() : null; }
      await fb.setDoc(ref, val, { merge: true }); return true;
    } catch (e) { console.warn("photo original", e.code || e); return undefined; }
  }
  // a JPEG data URL small enough for one cloud record
  async function cloudData(blob) {
    const url = URL.createObjectURL(blob), img = new Image();
    try { await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; }); } finally { URL.revokeObjectURL(url); }
    let max = 1200, q = .85, data = "";
    for (let i = 0; i < 6; i++) {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      data = c.toDataURL("image/jpeg", q);
      if (data.length < 900000) return data;
      q = Math.max(.6, q - .1); max = Math.round(max * .85);
    }
    return data.length < 1000000 ? data : "";
  }
  const dataBlob = async data => (await fetch(data)).blob();
  /* remember the original + framing: in this browser (whole file) and in the cloud (copy small enough for one record).
     srcChanged false = only the framing changed, so the cloud copy of the photo isn't uploaded again */
  async function keepOriginal(blob, crop, sig, srcChanged) {
    await photoSrc(meKey(), { blob, crop, sig, at: Date.now() });
    if (!srcChanged) return cloudSrc({ crop, sig, at: Date.now() });
    const src = await cloudData(blob).catch(() => "");
    if (src) return cloudSrc({ src, crop, sig, at: Date.now() });
  }

  /* change the framing of my photo again: from the original (this browser, else the cloud), else from the photo itself */
  async function adjustPhoto(current) {
    current = current || uploadedOf(Data.me());
    if (!current) return cropPhoto();
    const sig = photoSig(current);
    const rec = await photoSrc(meKey());
    if (rec && rec.blob && rec.sig === sig) return cropPhoto(rec.blob, { start: rec.crop, adjust: true, sameSrc: true });
    const cl = await cloudSrc();
    if (cl && cl.src && cl.sig === sig) {
      const blob = await dataBlob(cl.src);
      await photoSrc(meKey(), { blob, crop: cl.crop, sig, at: Date.now() }); // keep it in this browser too
      return cropPhoto(blob, { start: cl.crop, adjust: true, sameSrc: true });
    }
    const blob = await (await fetch(current)).blob();
    return cropPhoto(new File([blob], "photo.jpg", { type: blob.type || "image/jpeg" }), { adjust: true, fromCrop: true });
  }

  /* upload a photo (passport style): pick a file, then drag and zoom it into a circle; returns a 320 × 320 JPEG data URL or null */
  async function cropPhoto(file, copts = {}) {
    if (!file) { const fs = await pickFiles(false); file = fs && fs[0]; if (!file) return null; }
    if (!/^image\//.test(file.type)) { UI.toast("Choose a photo (JPG, PNG, WebP or HEIC)"); return null; }
    if (file.size > 15 * 1024 * 1024) { UI.toast("That photo is too big (over 15 MB)"); return null; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    try { await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; }); }
    catch { URL.revokeObjectURL(url); UI.toast("Couldn't open that photo. Try a JPG or PNG."); return null; }
    return new Promise(resolve => {
      const VIEW = Math.min(280, innerWidth - 80), OUT = 320;
      const base = Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight); // smallest zoom that still fills the circle
      let zoom = 1, x = 0, y = 0, done = false; // x, y: offset of the photo's centre from the view's centre (px)
      // reopening: put the photo back where it was (stored as fractions of the shown photo, so it survives a different view size)
      if (copts.start) { zoom = Math.max(1, Math.min(4, +copts.start.zoom || 1)); const w = img.naturalWidth * base * zoom, hh = img.naturalHeight * base * zoom; x = (+copts.start.nx || 0) * w; y = (+copts.start.ny || 0) * hh; }
      const pic = h("img", { src: url, alt: "", draggable: false, class: "ph-img" });
      const view = h("div", { class: "ph-view", style: { width: VIEW + "px", height: VIEW + "px" } }, pic, h("div", { class: "ph-ring" }));
      const slider = h("input", { type: "range", min: 1, max: 4, step: .01, value: zoom, class: "ph-zoom", "aria-label": "Zoom" });
      const clamp = () => {
        const w = img.naturalWidth * base * zoom, hgt = img.naturalHeight * base * zoom, mx = Math.max(0, (w - VIEW) / 2), my = Math.max(0, (hgt - VIEW) / 2);
        x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
      };
      const paint = () => { clamp(); const s = base * zoom; pic.style.width = img.naturalWidth * s + "px"; pic.style.height = img.naturalHeight * s + "px"; pic.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`; };
      slider.oninput = () => { zoom = +slider.value; paint(); };
      view.addEventListener("wheel", e => { e.preventDefault(); zoom = Math.max(1, Math.min(4, zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); slider.value = zoom; paint(); }, { passive: false });
      let drag = null;
      view.addEventListener("pointerdown", e => { drag = { sx: e.clientX, sy: e.clientY, x, y }; view.setPointerCapture(e.pointerId); view.classList.add("grab"); });
      view.addEventListener("pointermove", e => { if (!drag) return; x = drag.x + e.clientX - drag.sx; y = drag.y + e.clientY - drag.sy; paint(); });
      const end = () => { drag = null; view.classList.remove("grab"); };
      view.addEventListener("pointerup", end); view.addEventListener("pointercancel", end);
      const save = h("button", { type: "button", class: "btn primary", text: "Use this photo" });
      const m = UI.modal(copts.adjust ? "Adjust your photo" : "Your photo", h("div", { class: "ph-crop" },
        h("p", { class: "ph-sub", text: copts.fromCrop ? "Drag to move and zoom in. (The original of this photo isn't saved, so you can only zoom in further. Upload it again to zoom out.)" : "Drag to move and zoom in so your face fills the circle, like a passport photo." }),
        view, h("div", { class: "ph-zrow" }, h("span", { text: "−" }), slider, h("span", { text: "+" })),
        h("div", { class: "f-actions" }, h("button", { type: "button", class: "btn", text: copts.adjust ? "Upload a different photo" : "Choose another photo", onclick: async () => { done = true; m.close(); URL.revokeObjectURL(url); resolve(await cropPhoto()); } }),
          h("span", { style: { display: "flex", gap: "8px" } }, h("button", { type: "button", class: "btn", text: "Cancel", onclick: () => m.close() }), save))),
        { className: "ph-modal", onClose: () => { if (!done) { URL.revokeObjectURL(url); resolve(null); } } });
      m.el.style.width = Math.min(420, innerWidth - 24) + "px";
      save.onclick = () => {
        const c = document.createElement("canvas"); c.width = c.height = OUT;
        const g = c.getContext("2d"), s = base * zoom * (OUT / VIEW);
        g.fillStyle = "#fff"; g.fillRect(0, 0, OUT, OUT);
        g.imageSmoothingQuality = "high";
        g.drawImage(img, OUT / 2 + x * (OUT / VIEW) - img.naturalWidth * s / 2, OUT / 2 + y * (OUT / VIEW) - img.naturalHeight * s / 2, img.naturalWidth * s, img.naturalHeight * s);
        const data = c.toDataURL("image/jpeg", .86);
        done = true; m.close();
        // keep the original and the framing so the crop can be changed later (not when re-cropping a crop: that original is gone)
        if (!copts.fromCrop) {
          const w = img.naturalWidth * base * zoom, hh = img.naturalHeight * base * zoom, crop = { zoom, nx: x / w, ny: y / hh };
          keepable(file, img).then(blob => keepOriginal(blob, crop, photoSig(data), !copts.sameSrc)).catch(e => console.warn("photo original", e));
        }
        URL.revokeObjectURL(url); resolve(data);
      };
      paint();
    });
  }
  const PALETTE = ["#7c5cff", "#3b82f6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6"];
  function colorFor(s) { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[x % PALETTE.length]; }

  function personPicker(anchor, onPick, opts = {}) {
    const inp = h("input", { class: "menu-input", placeholder: "Search people…" }), list = h("div");
    const draw = () => {
      list.innerHTML = ""; const q = inp.value.toLowerCase();
      if (opts.allowNone) list.append(h("button", { class: "mi compact", onclick: () => { api.close(); onPick(null); } }, h("span", { class: "mi-ic", text: "∅" }), "Nobody"));
      Data.people().filter(p => (p.name + p.email).toLowerCase().includes(q)).forEach(p => list.append(h("button", { class: "mi compact", onclick: () => { api.close(); onPick(p); } },
        avatar(p, 22), h("span", { class: "mi-t", text: p.name + (p.key === Data.me().key ? " (you)" : "") }), h("span", { class: "mi-k", text: p.title || "" }))));
    };
    inp.addEventListener("input", draw); draw();
    const api = UI.popover(anchor, h("div", { style: { width: "260px" } }, inp, list));
    setTimeout(() => inp.focus(), 30);
  }

  /* pick several people: selected = array of person keys; onChange(keys) runs on every tick */
  function peoplePicker(anchor, selected, onChange, opts = {}) {
    const sel = new Set(selected || []);
    const inp = h("input", { class: "menu-input", placeholder: opts.placeholder || "Search people…" }), list = h("div", { class: "pp-list" });
    const draw = () => {
      list.innerHTML = ""; const q = inp.value.toLowerCase();
      Data.people().filter(p => !(opts.exclude || []).includes(p.key) && (p.name + p.email).toLowerCase().includes(q)).forEach(p => {
        const on = sel.has(p.key);
        list.append(h("button", { class: "mi compact" + (on ? " on" : ""), onclick: () => { on ? sel.delete(p.key) : sel.add(p.key); onChange([...sel]); draw(); } },
          h("span", { class: "pp-check", text: on ? "✓" : "" }), avatar(p, 22), h("span", { class: "mi-t", text: p.name + (p.key === Data.me().key ? " (you)" : "") }), h("span", { class: "mi-k", text: p.title || "" })));
      });
      if (!list.children.length) list.append(h("div", { class: "menu-empty", text: "Nobody found" }));
    };
    inp.addEventListener("input", draw); draw();
    const api = UI.popover(anchor, h("div", { style: { width: "280px" } }, inp, list));
    setTimeout(() => inp.focus(), 30);
    return api;
  }
  // a row of small avatars for a list of person keys
  function avatars(keys, size = 22, max = 5) {
    keys = (keys || []).filter(Boolean);
    const el = h("span", { class: "av-stack" }, ...keys.slice(0, max).map(k => avatar(Data.person(k), size)));
    if (keys.length > max) el.append(h("span", { class: "av-more", text: "+" + (keys.length - max) }));
    return el;
  }

  /* ---------- shared views of tasks, chats and events (phase 1 fields) ---------- */
  // real tasks: not templates, not in the recycle bin
  const liveTasks = () => Data.list("tasks").filter(t => {
    if (t.deleted || t.kind === "template") return false;
    // tasks of a secret workgroup I'm not in stay hidden unless I'm involved in the task
    const p = t.project && window.Apps?.Groups?.canSee && Data.get("projects", t.project);
    if (p && !Apps.Groups.canSee(p)) { const me = Data.me().key; return t.assignee === me || t.by === me || (t.participants || []).includes(me) || (t.observers || []).includes(me); }
    return true;
  });
  // tasks I'm responsible for: assignee, co-assignee (participant), or unassigned ones I created
  const isMyTask = (t, me = Data.me().key) => t.assignee === me || (t.participants || []).includes(me) || (!t.assignee && t.by === me);
  // chats I'm allowed to see: DMs only for the two people, private groups only for members
  function canSeeChat(ch, me = Data.me().key) {
    if (!ch) return false;
    if (window.ChatAccess?.canSee) return ChatAccess.canSee(ch, me);
    if (ch.startsWith("dm:")) return ch.slice(3).split("|").includes(me);
    const c = Data.get("channels", ch);
    return !c?.private || (c.members || []).includes(me);
  }
  // event occurrences between two dates, as the Calendar shows them (recurring, privacy, declined)
  function eventsBetween(from, to, opts = {}) {
    if (window.CalendarAPI?.occurrences) return CalendarAPI.occurrences(from, to, opts);
    const me = Data.me().key;
    return Data.list("events").filter(e => e.kind !== "room" && (e.calendar !== "personal" || (e.owner || e.by) === me || (e.attendees || {})[me]))
      .flatMap(e => { const end = e.end || e.date; return e.date <= to && end >= from ? [{ ev: e, date: e.date < from ? from : e.date, start: e.start || "", finish: e.finish || "", allDay: !e.start, declined: (e.attendees || {})[me] === "no" }] : []; })
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }

  /* ---------- file attachments (stored like Drive files, outside Drive's folders) ---------- */
  const MAX_FILE = 700 * 1024;
  const fileSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : n > 1024 ? Math.round(n / 1024) + " KB" : (n || 0) + " B";
  function pickFiles(multiple = true) {
    return new Promise(res => {
      const i = h("input", { type: "file", style: { display: "none" } }); i.multiple = multiple;
      i.onchange = () => { res([...i.files]); i.remove(); };
      document.body.append(i); i.click();
    });
  }
  // upload File objects; returns [{ id, name, type, size }] to keep on a task / message / post
  async function attach(files) {
    const out = [];
    for (const f of files || []) {
      if (f.size > MAX_FILE) {
        // big files go to Cloudflare R2 (js/r2.js) when the site has it
        if (!(window.R2 && await R2.enabled()) || !window.Cloud?.ws) { UI.toast(`“${f.name}” is ${fileSize(f.size)}. Files can be up to 700 KB here; share bigger ones as a link.`); continue; }
        if (f.size > R2.MAX) { UI.toast(`“${f.name}” is over 2 GB`); continue; }
        try {
          UI.toast(`Uploading “${f.name}”…`);
          const up = await R2.upload(f);
          const id = await Data.add("files", { name: f.name, type: f.type || "application/octet-stream", size: f.size, r2: up.r2, folder: "__attachments" });
          out.push({ id, name: f.name, type: f.type || "", size: f.size });
        } catch (e) { UI.toast(`Couldn't upload “${f.name}”: ${e.message}`); }
        continue;
      }
      const data = await new Promise(r => { const rd = new FileReader(); rd.onload = () => r(rd.result); rd.readAsDataURL(f); });
      const id = await Data.add("files", { name: f.name, type: f.type || "application/octet-stream", size: f.size, data, folder: "__attachments" });
      out.push({ id, name: f.name, type: f.type || "", size: f.size });
    }
    return out;
  }
  function openFile(att) {
    const f = Data.get("files", att.id);
    if (!f) return UI.toast("That file is no longer available");
    if (f.type === "link") return window.open(f.url, "_blank", "noopener");
    if (f.r2 && window.R2) { // big file: open or download through a signed link
      const view = /^(image|video|audio)\/|pdf|^text\//.test(f.type);
      const w = view ? window.open("about:blank", "_blank") : null;
      R2.url(f.r2, { download: !view, name: f.name }).then(u => { if (w) w.location = u; else { const a = h("a", { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); } })
        .catch(e => { w?.close(); UI.toast("Couldn't open the file: " + e.message); });
      return;
    }
    fetch(f.data).then(r => r.blob()).then(b => {
      const u = URL.createObjectURL(b);
      if (/^(image|video|audio)\/|pdf|^text\//.test(f.type)) window.open(u, "_blank", "noopener");
      else { const a = h("a", { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    });
  }
  // a clickable chip for an attachment; images show a small preview
  function fileChip(att, onRemove) {
    const f = Data.get("files", att.id), img = f && /^image\//.test(f.type) && (f.data || f.r2);
    const ic = /pdf/.test(att.type) ? "📕" : /sheet|excel|csv/.test(att.type) ? "📊" : /word|document/.test(att.type) ? "📄" : /zip/.test(att.type) ? "🗜️" : "📎";
    return h("span", { class: "file-chip" + (img ? " img" : ""), title: att.name, onclick: e => { if (!e.target.closest(".fc-x")) openFile(att); } },
      img ? (f.data ? h("img", { src: f.data, alt: "" }) : (i => { R2?.url(f.r2).then(u => (i.src = u)).catch(() => {}); return i; })(h("img", { alt: "" }))) : h("span", { class: "fc-ic", text: ic }),
      h("span", { class: "fc-n", text: att.name }), h("small", { text: fileSize(att.size) }),
      onRemove ? h("button", { class: "fc-x", type: "button", title: "Remove", text: "×", onclick: e => { e.stopPropagation(); onRemove(att); } }) : null);
  }

  /* ---------- @mentions ---------- */
  const handleOf = p => (p.first || p.fullName || p.name || "").split(" ")[0].toLowerCase(); // @firstname, whatever the name format
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // person keys mentioned as @firstname in a text
  function mentioned(text) {
    const t = String(text || "").toLowerCase();
    return Data.people().filter(p => handleOf(p) && new RegExp("@" + reEsc(handleOf(p)) + "(?![\\w.-])").test(t)).map(p => p.key);
  }
  // typing "@" in an input/textarea suggests teammates
  function mentionAssist(input) {
    let pop = null;
    const close = () => { if (pop) { pop.close?.(); pop = null; } };
    input.addEventListener("input", () => {
      const pos = input.selectionStart, before = input.value.slice(0, pos), m = before.match(/(^|\s)@([\w.-]*)$/);
      if (!m) return close();
      const q = m[2].toLowerCase(), ppl = Data.people().filter(p => p.key !== Data.me().key && (p.name + " " + p.email).toLowerCase().includes(q)).slice(0, 6);
      close(); if (!ppl.length) return;
      pop = UI.popover(input, h("div", { style: { width: "240px" } }, ...ppl.map(p => h("button", { class: "mi compact", onmousedown: e => {
        e.preventDefault();
        const start = pos - m[2].length - 1, ins = "@" + handleOf(p) + " ";
        input.value = input.value.slice(0, start) + ins + input.value.slice(pos);
        input.selectionStart = input.selectionEnd = start + ins.length; close(); input.focus(); input.dispatchEvent(new Event("input"));
      } }, avatar(p, 20), h("span", { class: "mi-t", text: p.name })))), { align: "start" });
    });
    input.addEventListener("blur", () => setTimeout(close, 150));
    input.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  }

  /* form modal: fields = [{ key, label, type: text|textarea|select|date|time|number|person|people|color|checkbox, options, placeholder }] */
  function form(title, fields, values = {}, opts = {}) {
    return new Promise(resolve => {
      const v = { ...values }; let done = false;
      const rows = fields.map(f => {
        let ctl;
        if (f.type === "textarea") { ctl = h("textarea", { class: "menu-input f-ta", rows: f.rows || 4, placeholder: f.placeholder || "" }); ctl.value = v[f.key] || ""; ctl.oninput = () => (v[f.key] = ctl.value); }
        else if (f.type === "select") {
          const first = Array.isArray(f.options[0]) ? f.options[0][0] : f.options[0];
          ctl = h("select", { class: "menu-input" }, ...f.options.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return h("option", { value: val, selected: String(v[f.key] ?? first) === String(val) }, lab); }));
          if (v[f.key] == null) v[f.key] = ctl.value; ctl.onchange = () => (v[f.key] = ctl.value);
        }
        else if (f.type === "person") {
          ctl = h("button", { class: "menu-input f-person", type: "button" });
          const paint = () => { ctl.innerHTML = ""; const p = v[f.key] ? Data.person(v[f.key]) : null; ctl.append(p ? avatar(p, 20) : "", h("span", { text: p ? p.name : "Choose someone…" })); };
          ctl.onclick = () => personPicker(ctl, p => { v[f.key] = p ? p.key : ""; paint(); }, { allowNone: true }); paint();
        }
        else if (f.type === "people") {
          ctl = h("button", { class: "menu-input f-person", type: "button" });
          if (!Array.isArray(v[f.key])) v[f.key] = [];
          const paint = () => { ctl.innerHTML = ""; const ks = v[f.key]; ctl.append(ks.length ? avatars(ks, 20) : "", h("span", { text: ks.length ? ks.map(k => Data.person(k).name.split(" ")[0]).join(", ") : (f.placeholder || "Choose people…") })); };
          ctl.onclick = () => peoplePicker(ctl, v[f.key], ks => { v[f.key] = ks; paint(); }); paint();
        }
        else if (f.type === "color") { ctl = h("div", { class: "accents" }, ...PALETTE.map(c => h("button", { type: "button", class: v[f.key] === c ? "on" : "", style: { background: c, color: c }, onclick: e => { v[f.key] = c; ctl.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === e.currentTarget)); } }))); if (!v[f.key]) v[f.key] = PALETTE[0], ctl.firstChild.classList.add("on"); }
        else if (f.type === "avatar") {
          const imgKey = f.key + "Img";
          if (v[imgKey] == null) v[imgKey] = (f.person && uploadedOf(f.person)) || "";
          const opts = [["img", v[imgKey] ? "Your photo" : "Upload photo"], ...(f.photo ? [["", "Google photo"]] : []), ["letter", "Initial"], ...Avatars.PRESETS.map(a => [a.id, a.name])];
          if (v[f.key] == null) v[f.key] = "";
          const tile = (id, label) => id === "img" && !v[imgKey]
            ? h("span", { class: "avatar av-up", style: { width: "44px", height: "44px" }, html: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>' })
            : avatar({ ...(f.person || {}), avatar: id, avatarImg: id === "img" ? v[imgKey] : "", photo: id === "" ? f.photo : "" }, 44);
          ctl = h("div", { class: "av-grid" }, ...opts.map(([id, label]) => {
            const select = () => { v[f.key] = id; ctl.querySelectorAll(".av-opt").forEach(x => x.classList.toggle("on", x.dataset.id === id)); };
            const b = h("button", { type: "button", class: "av-opt" + (id === "img" ? " av-opt-up" : "") + ((v[f.key] || "") === id ? " on" : ""), title: label, dataset: { id }, onclick: async () => {
              // the photo tile: upload (or replace) a photo; picking it again when one is there just selects it
              if (id === "img") {
                const setPhoto = data => { v[imgKey] = data; b.replaceChildren(tile("img"), h("small", { text: "Your photo" }), h("span", { class: "av-chg", text: "Edit" })); select(); };
                if (!v[imgKey]) { const data = await cropPhoto(); if (data) setPhoto(data); return; }
                if (v[f.key] === "img") { // already chosen: change the crop, or swap the photo
                  return UI.menu(b, [
                    { label: "Adjust crop…", icon: "text", onClick: async () => { const data = await adjustPhoto(v[imgKey]); if (data) setPhoto(data); } },
                    { label: "Upload a different photo…", icon: "plus", onClick: async () => { const data = await cropPhoto(); if (data) setPhoto(data); } },
                  ]);
                }
              }
              select();
            } }, tile(id), h("small", { text: label }), id === "img" && v[imgKey] ? h("span", { class: "av-chg", text: "Edit" }) : null);
            return b;
          }));
        }
        else if (f.type === "checkbox") { ctl = h("input", { type: "checkbox", checked: !!v[f.key] }); ctl.onchange = () => (v[f.key] = ctl.checked); }
        else { ctl = h("input", { class: "menu-input", type: f.type || "text", placeholder: f.placeholder || "", value: v[f.key] ?? "" }); ctl.oninput = () => (v[f.key] = f.type === "number" ? (ctl.value === "" ? "" : +ctl.value) : ctl.value); }
        return h("label", { class: "f-row" + (f.half ? " half" : "") }, h("span", { text: f.label }), ctl);
      });
      const save = h("button", { class: "btn primary", text: opts.ok || "Save" });
      const m = UI.modal(title, h("form", { class: "f-grid", onsubmit: e => { e.preventDefault(); save.click(); } }, ...rows,
        h("div", { class: "f-actions" }, opts.onDelete ? h("button", { type: "button", class: "btn danger", text: "Delete", onclick: async () => { if (await UI.confirm("Delete this permanently?")) { done = true; m.close(); opts.onDelete(); resolve(null); } } }) : h("span"),
          h("span", { style: { display: "flex", gap: "8px" } }, h("button", { type: "button", class: "btn", text: "Cancel", onclick: () => m.close() }), save))), { onClose: () => !done && resolve(null) });
      save.onclick = () => {
        const miss = fields.find(f => f.required && !String(v[f.key] ?? "").trim());
        if (miss) return UI.toast(`${miss.label} is required`);
        done = true; m.close(); resolve(v);
      };
      m.el.style.width = (opts.width || 520) + "px";
      setTimeout(() => m.el.querySelector("input:not([type=checkbox]),textarea")?.focus(), 60);
    });
  }

  /* side panel (Bitrix-style slider) */
  function panel(title, body, actions = []) {
    UI.closePops();
    const el = h("div", { class: "peek glass-strong slider" },
      h("div", { class: "peek-top" }, h("div", { class: "slider-title", text: title }), ...actions, h("button", { class: "icon-btn", title: "Close", html: icon("x"), onclick: () => api.close() })),
      h("div", { class: "peek-body" }, body));
    const onKey = e => { if (e.key === "Escape" && !document.querySelector("#layer .pop, #layer .backdrop")) api.close(); };
    const onOut = e => { if (!el.contains(e.target) && !e.target.closest(".pop,.backdrop,.toast")) api.close(); };
    const api = { el, close() { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onOut, true); el.classList.add("closing"); setTimeout(() => el.remove(), 280); api.onClose?.(); } };
    document.addEventListener("keydown", onKey); setTimeout(() => document.addEventListener("mousedown", onOut, true));
    document.getElementById("layer").append(el);
    return api;
  }

  function header(title, iconTxt, sub, ...right) {
    return h("div", { class: "app-head" }, h("div", { class: "app-title" }, h("span", { class: "app-ic", text: iconTxt }), h("div", null, h("h1", { text: title }), sub ? h("div", { class: "app-sub", text: sub }) : null)), h("div", { class: "app-actions" }, ...right));
  }
  function tabs(items, active, onChange) {
    const el = h("div", { class: "app-tabs" });
    items.forEach(([k, l]) => el.append(h("button", { class: k === active ? "on" : "", text: l, onclick: e => { el.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === e.currentTarget)); onChange(k); } })));
    return el;
  }
  // dates are "YYYY-MM-DD" in the viewer's local time zone (toISOString would shift them to UTC)
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = () => iso(new Date());
  const addDays = (d, n) => { const x = new Date(d + "T00:00"); x.setDate(x.getDate() + n); return iso(x); };
  /* dates and times follow Settings → Language & region (my device override first, then the workspace) */
  const region = () => { try { return window.Prefs ? Prefs.region() : {}; } catch { return {}; } };
  const pad2 = n => String(n).padStart(2, "0");
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // date parts of a timestamp in the chosen time zone
  function zoned(ms, tz) {
    const d = new Date(ms);
    if (!tz) return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes() };
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
      return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute };
    } catch { return zoned(ms, ""); }
  }
  // "YYYY-MM-DD" (or a Date / ms timestamp) → short date in the chosen format; the year shows when it isn't this year (always for numeric formats)
  function fmtDate(d, opts = {}) {
    if (d == null || d === "") return "";
    let y, m, day;
    if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) && d.length <= 10) [y, m, day] = d.split("-").map(Number);
    else { const ms = d instanceof Date ? d.getTime() : typeof d === "number" ? d : Date.parse(d); if (isNaN(ms)) return String(d); ({ y, m, d: day } = zoned(ms, region().timezone)); }
    const f = region().dateFormat || "auto", thisYear = y === new Date().getFullYear() && !opts.year;
    if (f === "dmy") return thisYear ? `${day} ${MON[m - 1]}` : `${day} ${MON[m - 1]} ${y}`;
    if (f === "mdy_num") return `${pad2(m)}/${pad2(day)}/${y}`;
    if (f === "dmy_num") return `${pad2(day)}/${pad2(m)}/${y}`;
    if (f === "iso") return `${y}-${pad2(m)}-${pad2(day)}`;
    return new Date(y, m - 1, day).toLocaleDateString(undefined, thisYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
  }
  // "HH:MM" (wall clock), a Date or a ms timestamp → "9:30 AM" or "09:30"
  function fmtTime(t) {
    if (t == null || t === "") return "";
    let hh, mm;
    if (typeof t === "string" && /^\d{1,2}:\d{2}/.test(t)) [hh, mm] = t.split(":").map(Number);
    else { const ms = t instanceof Date ? t.getTime() : +t; if (isNaN(ms)) return String(t); ({ h: hh, mi: mm } = zoned(ms, region().timezone)); }
    if (region().time24) return `${pad2(hh)}:${pad2(mm)}`;
    return `${hh % 12 || 12}:${pad2(mm)} ${hh < 12 ? "AM" : "PM"}`;
  }
  // a Date or ms timestamp → "21 Nov, 9:30 AM"
  function fmtDateTime(t) {
    if (t == null || t === "") return "";
    const ms = t instanceof Date ? t.getTime() : typeof t === "number" ? t : Date.parse(t);
    if (isNaN(ms)) return String(t);
    return fmtDate(ms) + ", " + fmtTime(ms);
  }
  const currency = () => { try { const c = window.Prefs && Prefs.get("region.currency"); if (c) return c; } catch {} return localStorage.getItem("lumen-currency") || (Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Calcutta" || Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Kolkata" ? "INR" : "USD"); };
  const money = n => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: currency(), maximumFractionDigits: 0 }).format(+n || 0); } catch { return (+n || 0).toLocaleString(); } };
  const empty = (ic, text, btn) => h("div", { class: "app-empty" }, h("div", { class: "ae-ic", text: ic }), h("div", { text }), btn || null);

  async function chooseAvatar(opts = {}) {
    const me = Data.me();
    if (opts.required) { // everyone has an avatar: this one can't be skipped (closing it just asks again)
      let v = null;
      while (!v) {
        v = await form("Pick your avatar 👋", [{ key: "avatar", label: "Everyone in Lumen has one. It's shown next to your name in chat, comments, tasks and the team directory. You can change it anytime in Settings.", type: "avatar", photo: me.photo, person: me }],
          { avatar: me.avatar || (me.photo ? "" : Avatars.PRESETS[0].id) }, { ok: "Use this avatar" });
        if (!v) UI.toast("Please pick an avatar to continue");
      }
      Data.setAvatar(v.avatar, v.avatarImg); UI.toast("✨ Looking good!"); return;
    }
    const v = await form("Choose your avatar", [{ key: "avatar", label: "Shown next to your name in chat, comments, tasks and the team directory", type: "avatar", photo: me.photo, person: me }], { avatar: me.avatar || "" }, { ok: "Use this avatar", width: 560 });
    if (v) { Data.setAvatar(v.avatar, v.avatarImg); UI.toast("✨ Avatar updated"); }
  }

  /* every person needs an avatar: accounts made before this rule get a default one (they can change it), new accounts must pick */
  const AVATAR_RULE_SINCE = Date.parse("2026-11-22T00:00:00Z");
  const defaultAvatar = key => { let x = 0; for (const c of String(key)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return Avatars.PRESETS[x % Avatars.PRESETS.length].id; };
  let avatarCheck = 0;
  async function ensureAvatar() {
    const run = ++avatarCheck;
    if (!window.Cloud?.ws || !Cloud.user || window.Onboarding?.active || !window.Avatars) return;
    // wait until my profile has loaded from the server (or a few seconds)
    const me = Data.me().key;
    for (let i = 0; i < 16 && !Data.get("people", me); i++) await new Promise(r => setTimeout(r, 250));
    if (run !== avatarCheck || !Cloud.ws || document.querySelector(".ob")) return;
    const s = Store.local.settings, prof = Data.get("people", me) || {};
    if (s.avatarChosen && prof.avatarChosen) return;
    const cur = s.avatar ?? prof.avatar;
    if (s.avatarChosen || prof.avatarChosen || (cur && (Avatars.has(cur) || cur === "letter" || cur === "img"))) return Data.setAvatar(cur ?? defaultAvatar(me)); // chosen before: just remember it
    const created = Date.parse(Cloud.user.metadata?.creationTime || "") || 0;
    if (created && created < AVATAR_RULE_SINCE) { Data.setAvatar(defaultAvatar(me)); UI.toast("🎨 We gave you an avatar. Change it anytime in Settings → Your profile."); return; }
    chooseAvatar({ required: true });
  }
  Apps.onWorkspace.add(() => setTimeout(ensureAvatar, 1200));
  Apps.ensureAvatar = ensureAvatar;

  /* Settings → Your profile → Adjust photo: re-crop and save straight away */
  async function adjustMyPhoto() {
    const data = await adjustPhoto(); if (!data) return false;
    Data.setAvatar("img", data); UI.toast("📷 Photo updated"); return true;
  }
  Object.assign(Apps, { chooseAvatar, cropPhoto, adjustPhoto, adjustMyPhoto, avatar, avatars, colorFor, personPicker, peoplePicker, form, panel, header, tabs, iso, today, addDays, fmtDate, fmtTime, fmtDateTime, money, currency, empty,
    pickFiles, attach, openFile, fileChip, fileSize, mentioned, mentionAssist, handleOf, liveTasks, isMyTask, canSeeChat, eventsBetween });

  Apps.init = () => {
    renderNav(); initBell();
    // settings changed (tools on/off) or my profile changed (menu order): refresh the sidebar, and the open app if its tool was switched on/off
    const onSettings = () => {
      renderNav("if-changed");
      const cur = current, v = document.getElementById("view");
      if (!cur || !reg[cur] || v.querySelector(".acc-denied")) return;
      if (toolOn(cur) === !!v.querySelector(".tool-off")) dispatchEvent(new HashChangeEvent("hashchange")); // shown state no longer matches the switch
    };
    const watch = () => { Data.on("settings", onSettings); Data.on("people", () => renderNav("if-changed")); };
    watch();
  };
  window.Apps = Apps;
})();
