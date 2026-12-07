/* Onboarding wizard: asks how you'll use Lumen, then builds a tailored workspace (like Notion's setup) */
(function () {
  const { h, esc } = UI;
  const ACCENTS = ["#7c5cff", "#3b82f6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#64748b"];
  const ICONS = ["✨", "🚀", "🌱", "🧠", "📚", "🎯", "🏡", "⚡", "🎨", "💼", "🎓", "🔥"];
  const Onboarding = { active: false };
  const PAGES = () => window.FEATURES?.pages !== false;
  // the team apps shown in the preview while pages are switched off
  const APPS = [["🏠", "Home"], ["✅", "Tasks & Projects"], ["💬", "Chat"], ["📰", "Feed"], ["📅", "Calendar"], ["💼", "CRM"], ["🏢", "Company & HR"], ["📁", "Drive"], ["⚡", "Automation"]];

  /* opts: { accountStep, user, onGoogle(): Promise<"continue"|"done"|false>, build(answers): Promise } */
  function show(opts) {
    return new Promise(resolve => {
      const a = { name: (opts.user?.displayName || "").trim(), use: "personal", picks: [], wsName: "", icon: "✨",
        avatar: Store.local.settings.avatarChosen ? Store.local.settings.avatar : null /* picking one is required */, accent: Store.local.settings.accent || ACCENTS[0], theme: document.documentElement.dataset.theme || "light" };
      const stage = h("div", { class: "ob-stage" });
      const dots = h("div", { class: "ob-dots" });
      const card = h("div", { class: "ob-card glass-strong" },
        h("button", { class: "icon-btn ob-x", title: "Skip setup", html: UI.icon("x"), onclick: () => finish(null) }), dots, stage);
      const wrap = h("div", { class: "ob" }, h("div", { class: "ob-glow" }), card);
      document.getElementById("layer").append(wrap);
      // the business step needs a signed-in user (the website is read by the Lumen worker) and is for team workspaces
      const bizOn = () => !!(window.Business && window.Cloud?.user && !PAGES());
      a.biz = { type: "general" };
      const steps = [...(opts.accountStep ? [welcome] : []), useStep, ...(PAGES() ? [picksStep] : []), ...(window.Business && !PAGES() ? [bizStep] : []), styleStep];
      let at = -1, done = false;

      function finish(val) {
        if (done) return; done = true;
        if (!val) App.applySettings?.(); // undo the live theme/accent preview when skipped
        wrap.classList.add("out"); setTimeout(() => wrap.remove(), 450); resolve(val);
      }
      let lastBack = false;
      function go(i, back) {
        at = i; lastBack = !!back;
        dots.innerHTML = ""; steps.forEach((_, j) => dots.append(h("span", { class: j === at ? "on" : j < at ? "past" : "" })));
        const old = stage.firstElementChild;
        const next = h("div", { class: "ob-step" + (back ? " back" : "") }, steps[i]());
        if (old) { old.classList.add(back ? "leave-back" : "leave"); setTimeout(() => old.remove(), 320); }
        stage.append(next);
        setTimeout(() => next.querySelector("input,button.ob-primary")?.focus(), 380);
      }
      const nav = (nextLabel, onNext, canBack = true) => h("div", { class: "ob-nav" },
        canBack && at > 0 ? h("button", { class: "btn", text: "Back", onclick: () => go(at - 1, true) }) : h("span"),
        h("button", { class: "btn primary ob-primary", text: nextLabel, onclick: onNext }));

      /* step: welcome / account */
      function welcome() {
        const g = h("button", { class: "btn primary ob-primary ob-google", html: `<svg viewBox="0 0 48 48" width="18" height="18"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Continue with Google` });
        g.onclick = async () => {
          g.disabled = true; g.lastChild.textContent = " Signing in…";
          const r = await opts.onGoogle();
          if (r === "done") return finish(null);
          if (r) { a.name = a.name || Cloud.user?.displayName || ""; opts.accountStep = false; go(at + 1); }
          else { g.disabled = false; g.lastChild.textContent = " Continue with Google"; }
        };
        return [h("div", { class: "ob-logo" }, h("img", { src: "assets/logo.svg", alt: "Lumen" })),
          h("h1", { text: "Welcome to Lumen" }),
          h("p", { class: "ob-sub", text: PAGES() ? "A calm, glassy home for your notes, tasks and docs. Let's set up a workspace that fits you." : "One glassy place for your team's tasks, chat, calendar, CRM and files. Let's set up your workspace." }),
          h("div", { class: "ob-col" }, g, h("button", { class: "btn ob-ghost", text: "Use without an account", onclick: () => go(at + 1) })),
          h("p", { class: "ob-fine", text: "Signing in lets you sync across devices and invite your team. Without an account, everything stays in this browser." })];
      }

      /* step: how will you use it */
      function useStep() {
        const name = h("input", { class: "ob-input", placeholder: "Your name", value: a.name });
        name.addEventListener("input", () => (a.name = name.value));
        const cards = h("div", { class: "ob-uses" }, ...Object.entries(Templates.USES).map(([k, u]) =>
          h("button", { class: "ob-use" + (a.use === k ? " on" : ""), onclick: e => {
            if (a.use !== k) a.picks = [];
            a.use = k; cards.querySelectorAll(".ob-use").forEach(b => b.classList.toggle("on", b === e.currentTarget));
          } }, h("span", { class: "ob-use-ic", text: u.icon }), h("b", { text: u.label }), h("span", { text: u.desc }))));
        const photo = opts.user?.photoURL || window.Cloud?.user?.photoURL || "";
        const upBtn = h("button", { type: "button", class: "ob-av-up" + (a.avatar === "img" ? " on" : ""), title: "Upload your photo", onclick: async () => {
          const data = await Apps.cropPhoto(); if (!data) return;
          a.avatar = "img"; a.avatarImg = data;
          upBtn.replaceChildren(Apps.avatar({ name: a.name || "You", avatar: "img", avatarImg: data }, 36));
          avs.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === upBtn));
        } }, a.avatar === "img" && a.avatarImg ? Apps.avatar({ name: a.name || "You", avatar: "img", avatarImg: a.avatarImg }, 36)
          : h("span", { class: "ob-av-cam", html: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>' }));
        const avs = h("div", { class: "ob-avs" }, upBtn, ...[...(photo ? [""] : []), ...Avatars.PRESETS.map(x => x.id)].map(id => {
          const b = h("button", { type: "button", class: a.avatar === id ? "on" : "", title: id ? Avatars.PRESETS.find(x => x.id === id).name : "Your Google photo", onclick: () => { a.avatar = id; avs.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); } },
            Apps.avatar({ name: a.name || "You", photo: id === "" ? photo : "", avatar: id }, 36));
          return b;
        }));
        return [h("h2", { text: "How do you want to use Lumen?" }),
          h("p", { class: "ob-sub", text: PAGES() ? "This helps us suggest the right pages. You can change everything later." : "You can change everything later." }),
          cards, h("label", { class: "ob-label", text: "What should we call you?" }), name,
          h("label", { class: "ob-label", text: "Pick an avatar (required)" }), avs,
          nav("Continue", () => {
            if (a.avatar == null) { avs.classList.add("shake"); setTimeout(() => avs.classList.remove("shake"), 500); avs.scrollIntoView({ block: "center", behavior: "smooth" }); return UI.toast("Pick an avatar to continue"); }
            if (!a.picks.length) a.picks = [...Templates.USES[a.use].defaults]; go(at + 1);
          })];
      }

      /* step: your business → which apps the workspace gets */
      function bizStep() {
        if (!bizOn()) { const back = lastBack; setTimeout(() => go(back ? at - 1 : at + 1, back), 0); return [h("div")]; }
        const pk = Business.picker(a.biz, s => { if (s.name && (!a.wsName || a.wsNameAuto)) { a.wsName = s.name.slice(0, 60); a.wsNameAuto = true; } });
        return [h("h2", { text: "What does your business do?" }),
          h("p", { class: "ob-sub", text: "Add your company website and we'll set up the right apps for your kind of business. You can switch apps on or off anytime in Settings → Tools." }),
          h("label", { class: "ob-label", text: "Company website (optional)" }), pk,
          nav("Continue", async () => {
            // typed an address but didn't read it yet: read it first
            if (a.biz.website && !a.biz.site) { await pk.read(); if (!a.biz.site) return; }
            go(at + 1);
          })];
      }

      /* step: what for */
      function picksStep() {
        const u = Templates.USES[a.use];
        const grid = h("div", { class: "ob-picks" }, ...u.picks.map((k, i) => {
          const c = Templates.CATALOG[k];
          const b = h("button", { class: "ob-pick" + (a.picks.includes(k) ? " on" : ""), style: { animationDelay: i * 40 + "ms" }, onclick: () => {
            a.picks = a.picks.includes(k) ? a.picks.filter(x => x !== k) : [...a.picks, k];
            b.classList.toggle("on", a.picks.includes(k)); count.textContent = label();
          } }, h("span", { class: "ob-pick-ic", text: c.icon }), h("span", { text: c.label }), h("span", { class: "ob-check", text: "✓" }));
          return b;
        }));
        const label = () => a.picks.length ? `${a.picks.length} page${a.picks.length > 1 ? "s" : ""} will be created` : "Pick at least one";
        const count = h("div", { class: "ob-count", text: label() });
        return [h("h2", { text: "What will you use it for?" }), h("p", { class: "ob-sub", text: "Pick as many as you like. Each one becomes a ready-to-use page." }),
          grid, count, nav("Continue", () => { if (!a.picks.length) return count.classList.add("shake"), setTimeout(() => count.classList.remove("shake"), 500); go(at + 1); })];
      }

      // the apps shown in the preview: the core ones plus what the business step picked
      function previewApps() {
        if (!window.Business || !a.biz?.apps) return APPS;
        const keep = new Set([...Business.CORE, ...a.biz.apps]);
        return [["🏠", "Home"], ...[...Business.CORE, ...Business.OPTIONAL].filter(k => keep.has(k) && Apps.reg?.[k]).map(k => [Apps.reg[k].icon, Apps.reg[k].title])];
      }
      /* step: make it yours + live preview */
      function styleStep() {
        const first = (a.name || "").trim().split(" ")[0];
        if (!a.wsName) a.wsName = a.use === "team" ? "Team Workspace" : a.use === "school" ? "School" : first ? `${first}'s Workspace` : "My Workspace";
        // brand colour from the website, if they chose to use it
        if (a.biz?.brand?.use && a.biz.brand.accent && !a.accentPicked) { a.accent = a.biz.brand.accent; document.documentElement.style.setProperty("--accent", a.accent); }
        const prevName = h("b", { text: a.wsName }), prevLogo = h("span", { class: "ob-prev-logo", text: a.icon });
        const ws = h("input", { class: "ob-input", value: a.wsName });
        ws.addEventListener("input", () => { a.wsName = ws.value; prevName.textContent = ws.value || "Untitled"; });
        const icons = h("div", { class: "ob-icons" }, ...ICONS.map(ic => h("button", { class: a.icon === ic ? "on" : "", text: ic, onclick: e => {
          a.icon = ic; prevLogo.textContent = ic; icons.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === e.currentTarget)); } })));
        const accentList = a.accent && !ACCENTS.includes(a.accent) ? [a.accent, ...ACCENTS] : ACCENTS;
        const accents = h("div", { class: "accents" }, ...accentList.map(c => h("button", { class: a.accent === c ? "on" : "", style: { background: c, color: c }, onclick: e => {
          a.accent = c; a.accentPicked = true; document.documentElement.style.setProperty("--accent", c); accents.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === e.currentTarget)); } })));
        const theme = h("div", { class: "seg" }, ...[["light", "☀️ Light"], ["dark", "🌙 Dark"]].map(([v, l]) => h("button", { class: a.theme === v ? "on" : "", text: l, onclick: e => {
          a.theme = v; document.documentElement.dataset.theme = v; theme.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === e.currentTarget)); } })));
        const preview = h("div", { class: "ob-prev glass" },
          h("div", { class: "ob-prev-head" }, prevLogo, prevName),
          ...(PAGES() ? [h("div", { class: "ob-prev-row on" }, "👋 Getting Started"),
            ...a.picks.map((k, i) => h("div", { class: "ob-prev-row", style: { animationDelay: 80 + i * 60 + "ms" } }, `${Templates.CATALOG[k].icon} ${Templates.CATALOG[k].label}`))]
            : previewApps().map(([ic, t], i) => h("div", { class: "ob-prev-row" + (i ? "" : " on"), style: { animationDelay: 80 + i * 50 + "ms" } }, `${ic} ${t}`))));
        const build = h("button", { class: "btn primary ob-primary", text: "Set up my workspace ✨" });
        build.onclick = () => buildStep();
        return [h("h2", { text: "Make it yours" }),
          h("div", { class: "ob-split" },
            h("div", null,
              h("label", { class: "ob-label", text: "Workspace name" }), ws,
              h("label", { class: "ob-label", text: "Icon" }), icons,
              h("label", { class: "ob-label", text: "Accent colour" }), accents,
              h("label", { class: "ob-label", text: "Theme" }), theme),
            preview),
          h("div", { class: "ob-nav" }, h("button", { class: "btn", text: "Back", onclick: () => go(at - 1, true) }), build)];
      }

      /* final: animated build */
      async function buildStep() {
        dots.style.visibility = "hidden"; card.querySelector(".ob-x").style.display = "none";
        const items = PAGES() ? ["Creating your workspace", "Adding Getting Started", ...a.picks.map(k => "Setting up " + Templates.CATALOG[k].label), "Applying your style"]
          : ["Creating your workspace", "Setting up tasks, chat and calendar", a.biz?.type && a.biz.type !== "general" && window.Business ? "Picking apps for " + Business.PROFILES[a.biz.type][0].toLowerCase() : "Setting up CRM, HR and Drive", "Applying your style"];
        const list = h("div", { class: "ob-build" }, ...items.map(t => h("div", { class: "ob-bi" }, h("span", { class: "ob-spin" }), h("span", { text: t }))));
        const old = stage.firstElementChild; old?.classList.add("leave"); setTimeout(() => old?.remove(), 320);
        stage.append(h("div", { class: "ob-step" }, h("h2", { text: "Building your workspace…" }), list));
        const work = Promise.resolve().then(() => opts.build({ ...a, wsName: (a.wsName || "My Workspace").trim() })).catch(e => { console.error(e); UI.toast("Setup failed: " + e.message); });
        const rows = [...list.children];
        for (const r of rows) { r.classList.add("doing"); await new Promise(z => setTimeout(z, 380)); r.classList.add("done"); }
        await work;
        stage.lastElementChild.replaceChildren(h("div", { class: "ob-done" }, h("div", { class: "ob-burst", text: a.icon }), h("h2", { text: "You're all set!" }),
          h("p", { class: "ob-sub", text: PAGES() ? `“${a.wsName}” is ready with ${a.picks.length + 1} pages.` : `“${a.wsName}” is ready. Invite your team from the workspace menu.` })));
        confetti(card);
        setTimeout(() => finish(a), 1500);
      }

      requestAnimationFrame(() => go(0));
    });
  }

  function confetti(host) {
    const colors = ["#7c5cff", "#ec4899", "#f59e0b", "#10b981", "#3b82f6"];
    for (let i = 0; i < 40; i++) {
      const p = h("i", { class: "ob-conf", style: { left: 50 + (Math.random() - .5) * 20 + "%", background: colors[i % colors.length], animationDelay: Math.random() * 120 + "ms" } });
      p.style.setProperty("--dx", (Math.random() - .5) * 520 + "px");
      p.style.setProperty("--dy", -(120 + Math.random() * 260) + "px");
      p.style.setProperty("--r", Math.random() * 720 + "deg");
      host.append(p); setTimeout(() => p.remove(), 1600);
    }
  }

  // apply the chosen look to this device's settings
  function applyLook(a) {
    const s = Store.local.settings;
    s.accent = a.accent; s.theme = a.theme; s.avatar = a.avatar ?? s.avatar; if (a.avatar != null) s.avatarChosen = true; if (a.avatar === "img" && a.avatarImg) s.avatarImg = a.avatarImg; if (!Store.isCloud) { s.wsName = a.wsName; s.wsIcon = a.icon; }
    Store.save(true);
  }

  // once the new cloud workspace is open, switch its apps to match the business (Business.apply) and keep the website
  async function applyBusiness(a) {
    if (!window.Business || !a?.biz || (!a.biz.site && (!a.biz.type || a.biz.type === "general") && !a.biz.website)) return;
    for (let i = 0; i < 60 && !(window.Cloud?.ws && Cloud.fs?.ref()); i++) await new Promise(r => setTimeout(r, 250));
    if (!window.Cloud?.ws) return;
    try { await Business.apply({ type: a.biz.type, apps: a.biz.apps, website: a.biz.website, name: a.biz.name, brand: a.biz.brand?.use ? a.biz.brand : null }); }
    catch (e) { console.warn("business setup", e); }
  }

  /* First visit on this browser: offer an account, then build (cloud if signed in, else local) */
  Onboarding.firstRun = async () => {
    for (let i = 0; i < 30 && !window.Cloud; i++) await new Promise(r => setTimeout(r, 100));
    const cloudOk = !!window.Cloud?.configured;
    Onboarding.active = true;
    try {
      const res = await show({
        accountStep: cloudOk && !Cloud.user, user: window.Cloud?.user,
        onGoogle: async () => {
          if (!(await Cloud.signIn())) return false;
          for (let i = 0; i < 80 && Cloud.listedFor !== Cloud.user?.uid; i++) await new Promise(r => setTimeout(r, 100));
          await Cloud.listed;
          if (Cloud.workspaces.length) { Onboarding.active = false; Cloud.open(Cloud.workspaces[0].id); return "done"; } // returning user
          localStorage.setItem("lumen-onboarded-" + Cloud.user.uid, "1");
          return "continue";
        },
        build: async a => {
          applyLook(a);
          const st = Templates.build(a);
          if (window.Cloud?.user) { await Cloud.createFrom(a.wsName, st, a.icon); await applyBusiness(a); }
          else { Store.local.settings.wsName = a.wsName; Store.local.settings.wsIcon = a.icon; Store.importAll(JSON.stringify(st)); App.onWorkspaceChange(st.root[0]); }
        },
      });
      if (!res) Store.save(true); // skipped: keep the demo workspace
    } finally { Onboarding.active = false; }
  };

  /* Signed in for the first time with no workspaces: build them a cloud workspace */
  Onboarding.newAccount = async (user, opts = {}) => {
    if (Onboarding.active) return;
    Onboarding.active = true;
    localStorage.setItem("lumen-onboarded-" + user.uid, "1");
    try {
      const res = await show({ accountStep: false, user, build: async a => { applyLook(a); await Cloud.createFrom(a.wsName, Templates.build(a), a.icon); await applyBusiness(a); } });
      // sign-in is required and there is no device-only workspace: skipping setup still creates one
      if (!res && opts.force && !Cloud.ws) {
        const first = (user.displayName || "").trim().split(" ")[0];
        const a = { name: user.displayName || "", use: "team", picks: [...Templates.USES.team.defaults], wsName: first ? `${first}'s Workspace` : "My Workspace", icon: "✨" };
        await Cloud.createFrom(a.wsName, Templates.build(a), a.icon);
      }
    } finally { Onboarding.active = false; }
  };

  /* Manually: "Create a new workspace…" */
  Onboarding.newWorkspace = () => Onboarding.newAccount(Cloud.user).catch(console.error);

  window.Onboarding = Onboarding;
})();
