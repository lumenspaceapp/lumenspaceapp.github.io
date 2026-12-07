/* Business setup: tailor a workspace to the company. Read the company website (through the Lumen worker, worker/src/site.js),
   guess the kind of business from its words, and switch on just the apps that business needs (Settings → Tools).
   Used by the setup wizard (js/onboarding.js) and by Settings → Tools → "Set up for my business" for existing workspaces.
   Saves settings/workspace: tools (apps on / off) and business { type, website, name, at }, plus the brand colour / logo if chosen. */
(function () {
  const { h } = UI;
  // apps every business keeps: they are the core of the workspace
  const CORE = ["tasks", "groups", "chat", "feed", "calendar", "drive", "company"];
  // the optional apps a profile can switch on or off
  const OPTIONAL = ["crm", "marketing", "booking", "inventory", "sign", "kb", "boards", "automation", "analytics"];
  const NAMES = { crm: "CRM", marketing: "Marketing", booking: "Booking", inventory: "Inventory", sign: "e-Signature", kb: "Knowledge base", boards: "Boards", automation: "Automation", analytics: "Analytics" };

  // key: [label, icon, short description, optional apps to keep on, words that point to it]
  const PROFILES = {
    agency: ["Agency / marketing / creative", "🎨", "Clients, campaigns, content and approvals", ["crm", "marketing", "sign", "kb", "boards", "automation", "analytics"],
      ["agency", "marketing agency", "digital marketing", "branding", "creative", "design studio", "social media", "seo", "advertising", "ads", "ad campaigns", "campaigns", "content", "influencer", "video production", "videos", "web design", "websites", "website design", "performance marketing", "media", "our work", "case studies", "portfolio", "our clients", "grow your business", "leads", "reels", "logo design"]],
    software: ["Software / IT / SaaS", "💻", "Product work, sprints, customers and docs", ["crm", "kb", "boards", "automation", "analytics", "sign", "marketing"],
      ["software", "saas", "platform", "api", "developers", "developer", "cloud", "it services", "web development", "app development", "mobile app", "startup", "technology", "ai", "devops", "integrations", "integration", "dashboard", "free trial", "start free", "sign up", "pricing plans", "per month"]],
    retail: ["Retail / e-commerce / consumer brand", "🛍️", "Products, stock, orders and promotions", ["crm", "inventory", "marketing", "analytics", "automation", "sign"],
      ["shop now", "add to cart", "buy now", "order now", "our products", "new arrivals", "best sellers", "bestsellers", "collection", "free shipping", "cash on delivery", "in stock", "out of stock", "sale", "snacks", "protein bar", "food products", "fashion", "apparel", "cosmetics", "skincare", "fmcg", "d2c", "retail", "shop", "online store"]],
    manufacturing: ["Manufacturing / wholesale / distribution", "🏭", "Stock, orders, dealers and contracts", ["crm", "inventory", "sign", "analytics", "automation"],
      ["manufacturer", "manufacturing", "factory", "industrial", "wholesale", "distributor", "distribution", "supplier", "exporter", "export", "bulk", "b2b", "machinery", "oem", "plant", "production", "dealers", "trading"]],
    food: ["Restaurant / café / food service", "🍽️", "Reservations, menu stock and promotions", ["booking", "inventory", "marketing", "analytics", "crm"],
      ["restaurant", "cafe", "café", "bakery", "menu", "dine", "dining", "cuisine", "reserve a table", "reservation", "takeaway", "catering", "chef", "kitchen", "bar", "food delivery"]],
    services: ["Consulting / professional services", "💼", "Clients, proposals, contracts and meetings", ["crm", "sign", "kb", "booking", "analytics", "automation"],
      ["consulting", "consultant", "advisory", "law", "lawyer", "legal", "accounting", "accountant", "chartered", "tax", "finance", "financial", "audit", "insurance", "recruitment", "staffing", "hr services", "agency services", "solutions", "services", "book a call", "schedule a call"]],
    health: ["Clinic / salon / fitness / wellness", "🩺", "Appointments, clients and reminders", ["booking", "crm", "marketing", "kb"],
      ["clinic", "hospital", "doctor", "dental", "dentist", "health", "healthcare", "physio", "therapy", "salon", "spa", "beauty", "wellness", "fitness", "gym", "yoga", "appointment", "book an appointment", "patients"]],
    education: ["School / coaching / training", "🎓", "Classes, admissions and learning material", ["booking", "kb", "boards", "marketing", "crm"],
      ["school", "academy", "institute", "coaching", "classes", "course", "courses", "training", "learn", "students", "admission", "admissions", "tuition", "education", "university", "college", "workshop", "certification"]],
    realestate: ["Real estate / property", "🏠", "Listings, leads, site visits and agreements", ["crm", "marketing", "sign", "booking", "analytics"],
      ["real estate", "property", "properties", "apartment", "apartments", "flats", "villa", "plots", "builder", "developers", "realty", "rent", "lease", "site visit", "bhk", "commercial space"]],
    hospitality: ["Hotel / travel / events", "🏨", "Bookings, guests and promotions", ["booking", "crm", "marketing", "analytics", "inventory"],
      ["hotel", "resort", "stay", "rooms", "travel", "tour", "tours", "holiday", "trip", "booking", "events", "wedding", "venue", "banquet", "homestay"]],
    nonprofit: ["Non-profit / NGO / community", "🤝", "Donors, volunteers, campaigns and docs", ["crm", "marketing", "kb", "boards"],
      ["ngo", "non-profit", "nonprofit", "charity", "foundation", "donate", "donation", "volunteer", "volunteers", "community", "trust", "society", "cause"]],
    general: ["Something else / all apps", "✨", "Keep every app switched on", OPTIONAL, []],
  };
  const LD_HINTS = { Restaurant: "food", FoodEstablishment: "food", Store: "retail", OnlineStore: "retail", MedicalClinic: "health", Physician: "health", Dentist: "health",
    HealthAndBeautyBusiness: "health", SportsActivityLocation: "health", EducationalOrganization: "education", School: "education", Course: "education", RealEstateAgent: "realestate",
    Hotel: "hospitality", LodgingBusiness: "hospitality", TravelAgency: "hospitality", NGO: "nonprofit", SoftwareApplication: "software", WebApplication: "software", LegalService: "services",
    AccountingService: "services", ProfessionalService: "services", FinancialService: "services" };

  /* guess the business from the website's words: returns [{ key, score }] best first */
  function detect(site) {
    const strong = [site.title, site.siteName, site.description, site.keywords, ...(site.headings || [])].join(" ").toLowerCase();
    const weak = [(site.nav || []).join(" "), site.text || ""].join(" ").toLowerCase();
    const count = (hay, w) => { const re = new RegExp("(^|[^a-z])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z]|$)", "g"); return (hay.match(re) || []).length; };
    const scores = Object.entries(PROFILES).filter(([k]) => k !== "general").map(([key, p]) => {
      let s = 0;
      p[4].forEach(w => { const a = count(strong, w), b = count(weak, w); s += (a ? 4 : 0) + (b ? 1 + Math.min(2, Math.floor(b / 4)) : 0); });
      // structured data: each type counts once (service packages are often marked up as products / offers, so those don't count)
      [...new Set(site.ldTypes || [])].forEach(t => { if (LD_HINTS[t] === key) s += 8; });
      if (key === "retail" && site.signals?.cart) s += 8;
      if ((key === "health" || key === "food" || key === "hospitality") && site.signals?.booking) s += 3;
      return { key, score: s };
    }).sort((a, b) => b.score - a.score);
    return scores;
  }
  const appsFor = key => [...(PROFILES[key] || PROFILES.general)[3]];

  /* call the worker */
  async function readSite(url) {
    const base = (window.LUMEN_API_URL || window.LUMI_AI_URL || "").replace(/\/+$/, "");
    if (!base) throw new Error("Website reading isn't set up on this site yet. Pick your business type below instead.");
    if (!window.Cloud?.user) throw new Error("Sign in first");
    const token = await Cloud.user.getIdToken();
    const res = await fetch(base + "/site", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.message || "Couldn't read that website (" + res.status + ")");
    return j;
  }

  /* save to the open workspace: apps on / off (the rest of each app's settings kept), business info, brand */
  async function apply(choice) {
    const cur = (window.Prefs ? Prefs.ws().tools : {}) || {}, on = new Set(choice.apps);
    const tools = { ...cur };
    [...CORE, ...OPTIONAL].forEach(app => { const c = cur[app] || {}; tools[app] = { ...c, on: CORE.includes(app) || on.has(app), features: { ...(c.features || {}) } }; });
    const patch = { tools, business: { type: choice.type, website: choice.website || "", name: choice.name || "", at: Date.now() } };
    if (choice.brand) {
      const b = (window.Prefs ? Prefs.ws().brand : {}) || {};
      patch.brand = { ...b, ...(choice.brand.accent ? { accent: choice.brand.accent } : {}), ...(choice.brand.logo ? { logo: { url: choice.brand.logo, name: "Website logo" } } : {}) };
    }
    await Prefs.set(patch);
  }

  /* the picker: website box + "Read website" + business type + app chips.
     state: { website, type, apps:[], brand:{ accent, logo, use }, site } — filled in as the person goes; onChange(state) after each change */
  function picker(state, onChange = () => {}) {
    state.type = state.type || "general"; state.apps = state.apps || appsFor(state.type); state.brand = state.brand || {};
    const root = h("div", { class: "biz" });
    const url = h("input", { class: "menu-input biz-url", type: "url", placeholder: "yourcompany.com", value: state.website || "", autocomplete: "url" });
    const go = h("button", { class: "btn primary", type: "button", text: "Read website" });
    const msg = h("div", { class: "biz-msg" });
    const typeSel = h("select", { class: "menu-input biz-type" }, ...Object.entries(PROFILES).map(([k, p]) => h("option", { value: k, selected: k === state.type }, p[1] + " " + p[0])));
    const chips = h("div", { class: "biz-apps" });
    const brandBox = h("div", { class: "biz-brand" });
    const changed = () => onChange(state);
    const paintApps = () => chips.replaceChildren(...OPTIONAL.map(app => {
      const on = state.apps.includes(app), d = Apps.reg?.[app];
      return h("button", { type: "button", class: "biz-app" + (on ? " on" : ""), "aria-pressed": on ? "true" : "false", onclick: () => {
        state.apps = on ? state.apps.filter(x => x !== app) : [...state.apps, app]; paintApps(); changed();
      } }, h("span", { text: d?.icon || "•" }), h("span", { text: NAMES[app] || d?.title || app }), h("span", { class: "biz-tick", text: on ? "✓" : "" }));
    }));
    const paintBrand = () => {
      const b = state.brand, s = state.site;
      if (!s || (!s.themeColor && !s.icon)) return brandBox.replaceChildren();
      const cb = h("input", { type: "checkbox", checked: !!b.use, onchange: e => { b.use = e.target.checked; changed(); } });
      brandBox.replaceChildren(h("label", { class: "biz-brand-row" }, cb,
        s.icon ? h("img", { src: s.icon, alt: "", referrerpolicy: "no-referrer", onerror: e => e.target.remove() }) : null,
        s.themeColor ? h("span", { class: "biz-swatch", style: { background: s.themeColor } }) : null,
        h("span", { text: `Use ${s.siteName || s.host}'s ${[s.icon && "logo", s.themeColor && "colour"].filter(Boolean).join(" and ")} for the workspace` })));
    };
    typeSel.onchange = () => { state.type = typeSel.value; state.apps = appsFor(state.type); paintApps(); changed(); };
    async function read() {
      const v = url.value.trim(); if (!v) { url.focus(); return; }
      state.website = v; go.disabled = true; go.textContent = "Reading…"; msg.className = "biz-msg"; msg.textContent = "Looking at your website…";
      try {
        const s = await readSite(v); state.site = s; state.website = s.url; state.name = s.siteName || s.title || "";
        const best = detect(s), top = best[0];
        // a clear winner only; a close call keeps every app on
        state.type = top && top.score >= 6 && top.score >= (best[1]?.score || 0) * 1.25 ? top.key : "general"; state.apps = appsFor(state.type);
        state.brand = { accent: s.themeColor || "", logo: s.icon || "", use: !!(s.themeColor || s.icon) };
        typeSel.value = state.type; paintApps(); paintBrand();
        const p = PROFILES[state.type];
        msg.className = "biz-msg ok";
        msg.textContent = state.type === "general" ? `Read ${s.host}. We couldn't tell the type of business for sure, so every app stays on. Pick a type below to narrow it down.`
          : `${s.siteName || s.host} looks like ${p[1]} ${p[0].toLowerCase()}. We picked the apps below. Change anything you like.`;
        changed();
      } catch (e) { msg.className = "biz-msg bad"; msg.textContent = e.message; }
      finally { go.disabled = false; go.textContent = "Read website"; }
    }
    go.onclick = read; url.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); read(); } });
    url.addEventListener("input", () => { state.website = url.value.trim(); });
    paintApps(); paintBrand();
    root.append(h("div", { class: "biz-row" }, url, go), msg,
      h("label", { class: "biz-l", text: "Type of business" }), typeSel,
      h("label", { class: "biz-l", text: "Apps to include (Tasks, Workgroups, Chat, Feed, Calendar, Drive and Company & HR are always on)" }), chips, brandBox);
    root.read = read;
    return root;
  }

  /* existing workspaces: once, nudge the owner / admins to set it up (dismissed per workspace on this device) */
  function nudge() {
    try {
      const ws = window.Cloud?.ws; if (!ws || !window.Prefs || !(Apps.isAdmin && Apps.isAdmin()) || document.querySelector(".biz-nudge") || window.Onboarding?.active) return;
      if (!Data.get("settings", "workspace") || Prefs.ws().business) return;
      const key = "lumen-biz-nudge-" + ws.id; if (localStorage.getItem(key)) return;
      const close = () => { localStorage.setItem(key, String(Date.now())); el.remove(); };
      const el = h("div", { class: "nt-ask glass-strong biz-nudge" },
        h("span", { class: "nt-ico", text: "🏢" }),
        h("div", { class: "nt-txt" }, h("b", { text: "Set up Lumen for your business" }), h("span", { text: "Add your company website and we'll keep just the apps you need (for example, no Inventory if you don't sell products)." })),
        h("div", { class: "nt-ask-btns" }, h("button", { class: "btn", text: "Not now", onclick: close }),
          h("button", { class: "btn primary", text: "Set up", onclick: () => { close(); location.hash = "#/app/settings/tools"; } })));
      document.body.append(el);
    } catch (e) { console.warn(e); }
  }
  Apps.onWorkspace?.add(() => setTimeout(nudge, 8000));

  window.Business = { PROFILES, CORE, OPTIONAL, NAMES, detect, appsFor, readSite, apply, picker };
})();
