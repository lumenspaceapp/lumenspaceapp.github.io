/* Data: collections for the business apps (tasks, chat, CRM…).
   Shared workspace → Firestore  workspaces/{ws}/{collection}/{id}  (live for every member)
   Private workspace → browser storage. Same API either way. */
(function () {
  const LKEY = "lumen-apps-local";
  const COLS = ["tasks", "projects", "chat", "channels", "feed", "events", "leads", "deals", "contacts", "companies", "people", "absences", "timelog", "files", "folders", "rules", "notifications",
    // phase 2: sales, CRM extras, booking, inventory, web forms
    "products", "quotes", "activities", "history", "items", "settings", "bookings", "inventory", "forms", "formsubs",
    // phase 3: HR, lists, processes, approvals
    "reports", "shifts", "meetings", "lists", "listitems", "processes", "procitems", "workflows", "wfruns",
    // phase 4: analytics, whiteboards, e-signature, marketing, knowledge base
    "dashboards", "boards", "boardels", "signdocs", "campaigns", "segments", "kbspaces", "kbarticles"];
  let local; try { local = JSON.parse(localStorage.getItem(LKEY)) || {}; } catch { local = {}; }
  const cache = {}, subs = {}, unsubs = {}, listeners = {};
  let saveT;
  const cloud = () => !!(window.Cloud?.ws && Cloud.fs);
  const saveLocal = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LKEY, JSON.stringify(local)); } catch (e) { UI.toast("Storage full: " + e.message); } }, 200); };
  const emit = col => (listeners[col] || new Set()).forEach(fn => { try { fn(list(col)); } catch (e) { console.error(e); } });

  function ensure(col) {
    if (cache[col]) return;
    cache[col] = {};
    if (cloud() && window.Apps?.canCol && !Apps.canCol(col)) return; // an app your level can't open: the database would refuse it anyway
    if (cloud()) {
      const { fb, ref } = Cloud.fs;
      let q = fb.collection(ref(), col);
      if (col === "chat" || col === "feed" || col === "notifications" || col === "timelog" || col === "history") q = fb.query(q, fb.orderBy("at", "desc"), fb.limit(400));
      unsubs[col] = fb.onSnapshot(q, snap => {
        snap.docChanges().forEach(ch => { if (ch.type === "removed") delete cache[col][ch.doc.id]; else cache[col][ch.doc.id] = { id: ch.doc.id, ...ch.doc.data() }; });
        emit(col);
      }, e => { console.warn(col, e); if (e.code === "permission-denied" && (!window.Apps?.canCol || Apps.canCol(col))) UI.toast("No permission for " + col + ". Publish the latest firestore.rules."); });
    } else Object.assign(cache[col], local[col] || {});
  }
  function list(col) { ensure(col); return Object.values(cache[col]); }

  const Data = {
    COLS,
    list,
    get(col, id) { ensure(col); return cache[col][id]; },
    on(col, fn) { ensure(col); (listeners[col] ||= new Set()).add(fn); fn(list(col)); return () => listeners[col].delete(fn); },
    uid: () => Store.uid() + Store.uid().slice(0, 4),

    async add(col, obj, id) {
      ensure(col); id = id || Data.uid();
      const rec = { ...obj, at: obj.at || Date.now(), by: obj.by || Data.me().key };
      cache[col][id] = { id, ...rec }; emit(col);
      if (cloud()) { const { fb, ref } = Cloud.fs; await fb.setDoc(fb.doc(ref(), col, id), clean(rec)).catch(err); }
      else { (local[col] ||= {})[id] = { id, ...rec }; saveLocal(); }
      Data.hook("add", col, cache[col][id], null);
      return id;
    },
    async update(col, id, patch) {
      ensure(col); const before = cache[col][id] ? { ...cache[col][id] } : null;
      cache[col][id] = { ...(cache[col][id] || { id }), ...patch }; emit(col);
      if (cloud()) { const { fb, ref } = Cloud.fs; await fb.setDoc(fb.doc(ref(), col, id), clean(patch), { merge: true }).catch(err); }
      else { (local[col] ||= {})[id] = cache[col][id]; saveLocal(); }
      Data.hook("update", col, cache[col][id], before);
    },
    // add/remove one item of an array field without overwriting what others added at the same moment (likes, comments)
    async arr(col, id, field, value, add = true) {
      ensure(col); const before = cache[col][id] ? { ...cache[col][id] } : null;
      const cur = (cache[col][id] || {})[field] || [], same = x => JSON.stringify(x) === JSON.stringify(value);
      const next = add ? (cur.some(same) ? cur : [...cur, value]) : cur.filter(x => !same(x));
      cache[col][id] = { ...(cache[col][id] || { id }), [field]: next }; emit(col);
      if (cloud()) { const { fb, ref } = Cloud.fs; await fb.setDoc(fb.doc(ref(), col, id), { [field]: add ? fb.arrayUnion(clean(value)) : fb.arrayRemove(clean(value)) }, { merge: true }).catch(err); }
      else { (local[col] ||= {})[id] = cache[col][id]; saveLocal(); }
      Data.hook("update", col, cache[col][id], before);
    },
    async remove(col, id) {
      ensure(col); const before = cache[col][id]; delete cache[col][id]; emit(col);
      if (cloud()) { const { fb, ref } = Cloud.fs; await fb.deleteDoc(fb.doc(ref(), col, id)).catch(err); }
      else { if (local[col]) delete local[col][id]; saveLocal(); }
      Data.hook("remove", col, null, before);
    },
    // called when the active workspace changes
    reset() {
      Object.values(unsubs).forEach(u => u()); for (const k in unsubs) delete unsubs[k];
      for (const k in cache) delete cache[k];
      Object.keys(listeners).forEach(col => { if (listeners[col].size) { ensure(col); emit(col); } });
    },
    hooks: new Set(),
    hook(kind, col, after, before) { Data.hooks.forEach(fn => { try { fn(kind, col, after, before); } catch (e) { console.error(e); } }); },

    /* ---------- people ---------- */
    me() {
      const u = window.Cloud?.user;
      // the chosen avatar follows the person across workspaces: this device's setting first, else their saved profile
      const s = Store.local.settings;
      if (cloud() && u) {
        const key = u.email.toLowerCase(), prof = (cache.people || {})[key] || {}, accountName = u.displayName || u.email.split("@")[0];
        // alias: a display name set by me or an admin (people/<email>.alias) wins over the Google account name
        return { key, name: prof.alias || accountName, accountName, email: key, photo: u.photoURL || "", avatar: s.avatar ?? prof.avatar ?? "", avatarImg: s.avatarImg ?? prof.avatarImg ?? "" };
      }
      const prof = (local.people || {}).me || {};
      return { key: "me", name: prof.name || s.userName || "You", email: "", photo: "", avatar: s.avatar ?? prof.avatar ?? "", avatarImg: s.avatarImg ?? prof.avatarImg ?? "" };
    },
    // a full name shown the way Settings → Employees → Name format says (John Smith / Smith John / John S. / J. Smith)
    formatName(full, f) {
      full = String(full || "").trim();
      const parts = full.split(/\s+/);
      if (parts.length < 2 || full.includes("@")) return full;
      if (!f) { f = "first_last"; try { f = ((window.Data && Data.get("settings", "workspace")) || {}).people?.nameFormat || f; } catch {} }
      const first = parts[0], last = parts.slice(1).join(" ");
      return f === "last_first" ? last + " " + first : f === "first_l" ? first + " " + last[0].toUpperCase() + "." : f === "f_last" ? first[0].toUpperCase() + ". " + last : full;
    },
    people() {
      const me = Data.me();
      const fmt = ((Data.get("settings", "workspace") || {}).people || {}).nameFormat || "first_last";
      const named = p => ({ ...p, fullName: p.name, first: String(p.name || "").trim().split(/\s+/)[0] || "", name: fmt === "first_last" ? p.name : Data.formatName(p.name, fmt) });
      if (!cloud()) { const prof = Data.get("people", "me") || {}; return [named({ ...prof, ...me, avatar: me.avatar, title: prof.title || "", dept: prof.dept || "", phone: prof.phone || "", about: prof.about || "", online: true })]; }
      const profiles = Object.fromEntries(list("people").map(p => [p.id, p]));
      const online = Object.fromEntries((Cloud.people || []).map(p => [String(p.email || "").toLowerCase(), p]));
      return (Cloud.ws.members || []).map(email => {
        const p = profiles[email] || {}, o = online[email] || {};
        const self = email === me.key;
        return named({ key: email, email, name: p.alias || p.name || o.name || email.split("@")[0], alias: p.alias || "", photo: p.photo || o.photo || "", avatar: self ? me.avatar : (p.avatar ?? o.avatar ?? ""), avatarImg: self ? me.avatarImg : (p.avatarImg || ""), title: p.title || "", dept: p.dept || "", phone: p.phone || "", about: p.about || "", birthday: p.birthday || "", joined: p.joined || "",
          online: !!o.at && Date.now() - (o.at.toMillis?.() || 0) < 70000 });
      });
    },
    person(key) { return Data.people().find(p => p.key === key) || { key, name: key === "me" ? "You" : String(key || "Someone").split("@")[0], photo: "" }; },
    // keep my profile card up to date for teammates: `name` is always the account name; `alias` (a chosen display name) is never touched here
    syncMe() {
      if (!cloud()) return;
      const me = Data.me(), ws = Cloud.ws;
      // first visit to this workspace on this device: check on the server whether I'm new here before my profile gets written
      if (!welcomed.has(ws.id + "|" + me.key)) { welcomed.add(ws.id + "|" + me.key); welcome(me).finally(() => { if (Cloud.ws?.id === ws.id) Data.syncMe(); }); return; }
      const cur = Data.get("people", me.key), name = me.accountName || me.name;
      const chosen = !!Store.local.settings.avatarChosen;
      const img = me.avatar === "img" ? me.avatarImg || "" : null; // an uploaded photo travels with the profile
      if (!cur || cur.name !== name || cur.photo !== me.photo || (cur.avatar || "") !== me.avatar || (chosen && !cur.avatarChosen) || (img !== null && (cur.avatarImg || "") !== img))
        Data.update("people", me.key, { name, photo: me.photo, email: me.email, avatar: me.avatar, ...(img !== null ? { avatarImg: img } : {}), ...(chosen ? { avatarChosen: true } : {}) });
    },
    // change my avatar: remembered on this device and saved to my profile in the current workspace
    setAvatar(id, img) {
      Store.local.settings.avatar = id; Store.local.settings.avatarChosen = true;
      if (id === "img" && img) Store.local.settings.avatarImg = img;
      Store.save(true);
      const me = Data.me();
      if (cloud()) Data.syncMe(); else Data.update("people", "me", { avatar: id, ...(id === "img" && img ? { avatarImg: img } : {}) });
      window.Cloud?.here?.(); window.Cloud?.renderAccount?.();
      if (me) dispatchEvent(new HashChangeEvent("hashchange")); // re-render the current view with the new avatar
    },
    notify(to, text, link, body) {
      if (!to || to === Data.me().key) return;
      Data.add("notifications", { to, text, link: link || "", read: false, ...(body ? { body: String(body).slice(0, 300) } : {}) });
      // and to their phone / computer when Lumen is closed (js/push.js)
      const l = link || "", ch = l.startsWith("#/app/chat/") ? decodeURIComponent(l.slice("#/app/chat/".length)) : "";
      window.Push?.send([to], { title: text, body: body || "", link: l, tag: ch ? "chat-" + ch : "" });
    },
  };
  /* a new member opens the workspace for the first time (no profile on the server yet): note when they joined and,
     if Settings → Employees says so, announce them in #general and/or the Feed. Runs once per member per workspace. */
  const welcomed = new Set();
  async function welcome(me) {
    const ws = window.Cloud?.ws, fs = window.Cloud?.fs;
    if (!ws || !fs || !fs.ref() || (ws.members || []).length < 2 || window.Apps?.role?.() === "owner") return; // the owner just created it
    try {
      const { fb, ref } = fs, wsId = ws.id;
      let snap; try { snap = await Promise.race([fb.getDocFromServer(fb.doc(ref(), "people", me.key)), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 8000))]); } catch { return; } // offline
      if (window.Cloud.ws?.id !== wsId) return;
      const prof = snap.exists() ? snap.data() : null;
      if (prof && (prof.email || prof.welcomed)) return; // been here before (my own app always saves my email)
      const now = new Date(), d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      await Data.update("people", me.key, { ...(prof?.joined ? {} : { joined: d }), welcomed: true });
      const P = window.Prefs ? Prefs.ws() : null, an = (P && P.people.announceNew) || {}, who = Data.formatName(me.name);
      if (P && (an.chat || P.comms.announceJoins)) Data.add("chat", { channel: "general", kind: "sys", text: `👋 ${who} joined the workspace. Say hello!`, reactions: {} });
      if (P && an.feed) Data.add("feed", { kind: "announce", text: `👋 Please welcome ${who}, who just joined the team!`, likes: [], comments: [], audience: { all: true }, readBy: [] });
    } catch (e) { console.warn("welcome", e); }
  }
  const clean = o => JSON.parse(JSON.stringify(o));
  const err = e => { console.error(e); UI.toast(e.code === "permission-denied" ? "You don't have access to save this here. Ask an admin." : "Couldn't save: " + (e.code || e.message)); };
  window.Data = Data;
})();
