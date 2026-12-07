/* Push: alerts that arrive even when Lumen is closed (phone or computer), through Firebase Cloud Messaging.
   - this device: once notifications are allowed, it registers with FCM (web push key: window.PUSH_VAPID_KEY) and saves its
     token in pushtokens/{my email} (only I can write it; nobody reads it but the Lumen worker)
   - sending: Data.notify (bell items: DMs, mentions, tasks, comments…) and new group / channel chat messages ask the worker
     (POST /push) to push to the recipients' devices. Each recipient's Settings → Notifications "Desktop" switch per kind and
     do-not-disturb are respected.
   - showing: sw.js shows the push when no Lumen window is open on that device; when Lumen is open, notify.js alerts as before. */
(function () {
  const V = "10.12.2";
  const base = () => (window.LUMEN_API_URL || window.LUMI_AI_URL || "").replace(/\/+$/, "");
  const ready = () => !!(window.PUSH_VAPID_KEY && window.Cloud?.user && window.Cloud?.fs?.fb && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
  const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const TOKEN_KEY = "lumen-push-token";
  const strip = s => String(s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  const idOf = t => { let x = 0; for (const c of t) x = (x * 31 + c.charCodeAt(0)) >>> 0; return "d" + x.toString(36) + t.length.toString(36); };
  let mod = null;
  const messaging = async () => {
    mod ||= await Promise.all([import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`), import(`https://www.gstatic.com/firebasejs/${V}/firebase-messaging.js`)]);
    const [app, m] = mod;
    if (!(await m.isSupported())) return null;
    return { m, msg: m.getMessaging(app.getApp()) };
  };

  /* this device: get a push token and save it (interactive = may ask for permission; only from a click) */
  let registering = null;
  async function register(interactive) {
    if (!ready()) return false;
    if (Notification.permission !== "granted") {
      if (!interactive || Notification.permission === "denied") return false;
      if ((await Notification.requestPermission()) !== "granted") return false;
    }
    return registering ||= (async () => {
      try {
        const x = await messaging(); if (!x) return false;
        const reg = await navigator.serviceWorker.ready;
        const token = await x.m.getToken(x.msg, { vapidKey: window.PUSH_VAPID_KEY, serviceWorkerRegistration: reg });
        if (!token) return false;
        const email = Cloud.user.email.toLowerCase(), { fb, db } = Cloud.fs;
        const old = localStorage.getItem(TOKEN_KEY), sameDay = localStorage.getItem(TOKEN_KEY + "-at") > Date.now() - 864e5;
        if (old !== token || !sameDay) {
          await fb.setDoc(fb.doc(db, "pushtokens", email), { tokens: { [idOf(token)]: { t: token, ua: navigator.userAgent.slice(0, 160), at: Date.now() } }, at: Date.now() }, { merge: true });
          localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(TOKEN_KEY + "-at", String(Date.now()));
        }
        return true;
      } catch (e) { console.warn("push register", e.code || e.message || e); return false; }
      finally { registering = null; }
    })();
  }
  // turn push off for this device
  async function unregister() {
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      if (token && Cloud?.user) { const { fb, db } = Cloud.fs; await fb.setDoc(fb.doc(db, "pushtokens", Cloud.user.email.toLowerCase()), { tokens: { [idOf(token)]: fb.deleteField() } }, { merge: true }); }
      const x = await messaging(); if (x) await x.m.deleteToken(x.msg).catch(() => {});
    } catch (e) { console.warn("push off", e); }
    localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY + "-at");
  }
  const active = () => !!localStorage.getItem(TOKEN_KEY) && window.Notification?.permission === "granted";

  /* sending: which kind of alert, and does this person want it on their devices right now? */
  const LINK_TYPES = [["#/app/chat", "chat"], ["#/app/tasks", "tasks"], ["#/app/groups", "tasks"], ["#/app/feed", "feed"], ["#/app/calendar", "calendar"], ["#/app/booking", "calendar"],
    ["#/app/crm", "crm"], ["#/app/marketing", "crm"], ["#/app/company", "hr"], ["#/app/automation", "automation"], ["#/app/sign", "automation"]];
  const typeOf = (title, link) => /mentioned you/i.test(title) ? "mentions" : (LINK_TYPES.find(([p]) => link === p || String(link).startsWith(p + "/")) || [, "other"])[1];
  function wants(key, type) {
    const pr = (Data.get("people", key) || {}).prefs || {};
    const n = pr.notify || {}, ch = (n[type] || n.other || {}).desktop;
    if (ch === false) return false;
    const d = pr.dnd; if (d && d.on) { // their quiet hours (by this device's clock)
      const m = s => { const [a, b] = String(s || "0:0").split(":").map(Number); return (a || 0) * 60 + (b || 0); };
      const now = new Date(), t = now.getHours() * 60 + now.getMinutes(), f = m(d.from), e = m(d.to);
      if (f === e || (f < e ? t >= f && t < e : t >= f || t < e)) return false;
    }
    return true;
  }
  let queue = [], qT = 0;
  function send(to, n) {
    if (!base() || !window.Cloud?.user || !window.Cloud?.ws || !window.PUSH_VAPID_KEY) return;
    const title = strip(n.title).slice(0, 120), link = n.link || "", type = n.type || typeOf(title, link);
    const people = [...new Set([].concat(to || []))].filter(k => k && k !== Data.me().key && wants(k, type));
    if (!people.length) return;
    queue.push({ ws: Cloud.ws.id, to: people, title, body: strip(n.body).slice(0, 240), link, tag: n.tag || "", type });
    clearTimeout(qT); qT = setTimeout(flush, 300); // a burst of alerts goes out together
  }
  async function flush() {
    const batch = queue; queue = [];
    if (!batch.length) return;
    try {
      const token = await Cloud.user.getIdToken();
      await Promise.all(batch.map(b => fetch(base() + "/push", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(b), keepalive: true })
        .then(r => { if (!r.ok && r.status !== 503) console.warn("push", r.status); }).catch(() => {})));
    } catch (e) { console.warn("push send", e); }
  }

  // keep this device's token fresh whenever a workspace opens (only if notifications are already allowed: never asks)
  window.Apps?.onWorkspace?.add(() => setTimeout(() => register(false), 5000));

  window.Push = { register, unregister, active, send, supported, configured: () => !!window.PUSH_VAPID_KEY };
})();
