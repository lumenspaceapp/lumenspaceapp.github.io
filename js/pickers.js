/* Pickers: Lumen's own glass dropdown, time picker and date picker, used instead of the browser's plain grey ones.
   They work on every <select>, <input type="time"> and <input type="date"> in the app with no changes to the apps:
   the real element keeps its value and gets the usual input / change events, so existing code just works.
   Phones and tablets (coarse pointers) keep the native pickers, which suit touch better.
   Opt out for one element with class "pk-native". */
(function () {
  const { h } = UI;
  const coarse = () => matchMedia("(pointer: coarse)").matches;
  let open = null; // { el, pop, onKey, close }

  /* ---------- shared popover ---------- */
  function place(pop, anchor) {
    const r = anchor.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, gap = 6;
    pop.style.minWidth = Math.max(r.width, 0) + "px";
    pop.style.left = "0px"; pop.style.top = "0px"; pop.style.maxHeight = "";
    const pr = pop.getBoundingClientRect();
    const below = vh - r.bottom - gap - 8, above = r.top - gap - 8;
    const up = pr.height > below && above > below;
    const room = Math.max(160, up ? above : below);
    if (pr.height > room) pop.style.maxHeight = room + "px";
    const hgt = Math.min(pr.height, room);
    pop.style.top = (up ? r.top - gap - hgt : r.bottom + gap) + "px";
    pop.style.left = Math.max(8, Math.min(r.left, vw - pr.width - 8)) + "px";
    pop.classList.toggle("up", up);
  }
  function close(commit = true) {
    if (!open) return;
    const o = open; open = null;
    document.removeEventListener("keydown", o.onKey, true);
    o.pop.classList.add("out"); setTimeout(() => o.pop.remove(), 140);
    o.el.classList.remove("pk-open");
    o.onClose?.(commit);
  }
  function show(el, pop, onKey, onClose) {
    close();
    pop.classList.add("pk-pop", "glass-strong");
    pop.setAttribute("data-keep-pop", ""); // clicking in it must not close a menu or popover the field sits in
    document.body.append(pop);
    place(pop, el);
    el.classList.add("pk-open");
    open = { el, pop, onKey, onClose };
    document.addEventListener("keydown", onKey, true);
  }
  // click outside, scroll elsewhere, resize: close
  document.addEventListener("mousedown", e => { if (open && !open.pop.contains(e.target) && e.target !== open.el) close(); }, true);
  addEventListener("resize", () => close());
  document.addEventListener("scroll", e => { if (open && !open.pop.contains(e.target)) close(); }, true);
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

  /* ---------- select ---------- */
  const usable = el => !el.matches(":disabled") && !el.classList.contains("pk-native") && !el.closest(".pk-native");
  function openSelect(sel) {
    const pop = h("div", { class: "pk-list", role: "listbox" });
    const items = [];
    const add = (opt, inGroup) => {
      const i = items.length;
      const b = h("button", { type: "button", class: "pk-opt" + (inGroup ? " in" : "") + (opt.selected ? " on" : ""), role: "option", "aria-selected": opt.selected ? "true" : "false", disabled: opt.disabled,
        onmouseenter: () => setActive(i, false), onclick: () => choose(i) },
        h("span", { class: "pk-opt-t", text: opt.text }), h("span", { class: "pk-check", text: opt.selected ? "✓" : "" }));
      items.push({ opt, b }); pop.append(b);
    };
    [...sel.children].forEach(c => {
      if (c.tagName === "OPTGROUP") { pop.append(h("div", { class: "pk-grp", text: c.label })); [...c.children].forEach(o => add(o, true)); }
      else if (c.tagName === "OPTION" && !c.hidden) add(c, false);
    });
    if (!items.length) return;
    let active = Math.max(0, items.findIndex(x => x.opt.selected));
    function setActive(i, scroll = true) {
      items[active]?.b.classList.remove("act"); active = i; const b = items[i]?.b; if (!b) return;
      b.classList.add("act"); if (scroll) b.scrollIntoView({ block: "nearest" });
    }
    function choose(i) {
      const it = items[i]; if (!it || it.opt.disabled) return;
      const changed = sel.selectedIndex !== it.opt.index;
      sel.selectedIndex = it.opt.index;
      close(); sel.focus({ preventScroll: true });
      if (changed) { fire(sel, "input"); fire(sel, "change"); }
    }
    const step = d => { let i = active; for (let n = 0; n < items.length; n++) { i = (i + d + items.length) % items.length; if (!items[i].opt.disabled) return setActive(i); } };
    let typed = "", typedT = 0;
    const onKey = e => {
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(); sel.focus({ preventScroll: true }); return; }
      if (e.key === "ArrowDown") { e.preventDefault(); step(1); } else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); }
      else if (e.key === "Home") { e.preventDefault(); setActive(0); } else if (e.key === "End") { e.preventDefault(); setActive(items.length - 1); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { // type to jump
        clearTimeout(typedT); typed += e.key.toLowerCase(); typedT = setTimeout(() => (typed = ""), 700);
        const i = items.findIndex(x => !x.opt.disabled && x.opt.text.trim().toLowerCase().replace(/^[^\p{L}\p{N}]+/u, "").startsWith(typed));
        if (i >= 0) setActive(i);
      }
    };
    show(sel, pop, onKey);
    setActive(active);
  }

  /* ---------- time ---------- */
  const pad = n => String(n).padStart(2, "0");
  const t24 = () => { try { return !!(window.Prefs && Prefs.region().time24); } catch { return false; } };
  function openTime(inp) {
    const h24 = t24(), [h0, m0] = (inp.value || "").split(":").map(Number), had = !!inp.value, before = inp.value;
    const now = new Date();
    let hh = had ? h0 : now.getHours(), mm = had ? m0 : Math.round(now.getMinutes() / 5) * 5 % 60;
    const pop = h("div", { class: "pk-time" });
    const cols = h("div", { class: "pk-cols" });
    const write = () => { inp.value = pad(hh) + ":" + pad(mm); fire(inp, "input"); paint(); };
    const col = (label, values, isOn, pick) => {
      const c = h("div", { class: "pk-col", "aria-label": label });
      values.forEach(([v, text]) => c.append(h("button", { type: "button", class: "pk-cell" + (isOn(v) ? " on" : ""), text, onclick: () => { pick(v); write(); } })));
      return c;
    };
    const minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), mm])].sort((a, b) => a - b);
    function paint() {
      const ap = hh >= 12 ? "PM" : "AM";
      cols.replaceChildren(
        h24 ? col("Hour", Array.from({ length: 24 }, (_, i) => [i, pad(i)]), v => v === hh, v => (hh = v))
          : col("Hour", Array.from({ length: 12 }, (_, i) => [i + 1, pad(i + 1)]), v => v === (hh % 12 || 12), v => (hh = (v % 12) + (hh >= 12 ? 12 : 0))),
        col("Minute", minutes.map(m => [m, pad(m)]), v => v === mm, v => (mm = v)),
        h24 ? null : col("AM / PM", [["AM", "AM"], ["PM", "PM"]], v => v === ap, v => { if (v === "AM" && hh >= 12) hh -= 12; if (v === "PM" && hh < 12) hh += 12; }));
      cols.querySelectorAll(".pk-col").forEach(c => { const on = c.querySelector(".on"); if (on) c.scrollTop = on.offsetTop - c.clientHeight / 2 + on.offsetHeight / 2; });
      label.textContent = h24 ? pad(hh) + ":" + pad(mm) : `${pad(hh % 12 || 12)}:${pad(mm)} ${hh >= 12 ? "PM" : "AM"}`;
    }
    const label = h("b", { class: "pk-time-now" });
    pop.append(h("div", { class: "pk-head" }, h("span", { class: "pk-ic", text: "🕒" }), label), cols,
      h("div", { class: "pk-foot" },
        h("button", { type: "button", class: "pk-link", text: "Now", onclick: () => { const d = new Date(); hh = d.getHours(); mm = d.getMinutes(); if (!minutes.includes(mm)) { minutes.push(mm); minutes.sort((a, b) => a - b); } write(); } }),
        inp.required ? null : h("button", { type: "button", class: "pk-link", text: "Clear", onclick: () => { inp.value = ""; fire(inp, "input"); close(); } }),
        h("span", { class: "grow" }),
        h("button", { type: "button", class: "btn primary pk-done", text: "Done", onclick: () => { if (!inp.value) write(); close(); inp.focus({ preventScroll: true }); } })));
    const onKey = e => { if (e.key === "Escape") { e.preventDefault(); close(); inp.focus({ preventScroll: true }); } else if (e.key === "Enter") { e.preventDefault(); if (!inp.value) write(); close(); } };
    show(inp, pop, onKey, () => { if (inp.value !== before) fire(inp, "change"); });
    paint();
  }

  /* ---------- date ---------- */
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const weekStart = () => { try { return +(window.Prefs ? Prefs.get("hours.weekStart") : 1) || 0; } catch { return 1; } };
  function openDate(inp) {
    const before = inp.value, today = iso(new Date()), min = inp.min || "", max = inp.max || "";
    let view = inp.value ? new Date(inp.value + "T00:00") : new Date(); if (isNaN(view)) view = new Date();
    view = new Date(view.getFullYear(), view.getMonth(), 1);
    const pop = h("div", { class: "pk-date" }), grid = h("div", { class: "pk-days" }), title = h("b", { class: "pk-month" });
    const ok = d => (!min || d >= min) && (!max || d <= max);
    const pick = d => { if (!ok(d)) return; inp.value = d; fire(inp, "input"); close(); inp.focus({ preventScroll: true }); };
    let focusD = inp.value || today;
    function paint() {
      title.textContent = view.toLocaleDateString(undefined, { month: "long", year: "numeric" });
      const ws = weekStart(), first = (view.getDay() - ws + 7) % 7, start = new Date(view.getFullYear(), view.getMonth(), 1 - first);
      const names = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 7 + ((i + ws) % 7)).toLocaleDateString(undefined, { weekday: "narrow" }));
      grid.replaceChildren(...names.map(n => h("span", { class: "pk-wd", text: n })),
        ...Array.from({ length: 42 }, (_, i) => {
          const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = iso(d);
          return h("button", { type: "button", class: "pk-day" + (d.getMonth() !== view.getMonth() ? " other" : "") + (k === today ? " today" : "") + (k === inp.value ? " on" : "") + (k === focusD ? " foc" : ""),
            disabled: !ok(k), text: d.getDate(), title: d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }), onclick: () => pick(k) });
        }));
    }
    const move = n => { view = new Date(view.getFullYear(), view.getMonth() + n, 1); paint(); };
    pop.append(h("div", { class: "pk-head" },
      h("button", { type: "button", class: "pk-nav", title: "Previous month", "aria-label": "Previous month", text: "‹", onclick: () => move(-1) }), title,
      h("button", { type: "button", class: "pk-nav", title: "Next month", "aria-label": "Next month", text: "›", onclick: () => move(1) })),
      grid,
      h("div", { class: "pk-foot" },
        ok(today) ? h("button", { type: "button", class: "pk-link", text: "Today", onclick: () => pick(today) }) : null,
        inp.required ? null : h("button", { type: "button", class: "pk-link", text: "Clear", onclick: () => { inp.value = ""; fire(inp, "input"); close(); } }),
        h("span", { class: "grow" })));
    const onKey = e => {
      const shift = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (e.key === "Escape") { e.preventDefault(); close(); inp.focus({ preventScroll: true }); }
      else if (shift) { e.preventDefault(); const d = new Date(focusD + "T00:00"); d.setDate(d.getDate() + shift); focusD = iso(d); view = new Date(d.getFullYear(), d.getMonth(), 1); paint(); }
      else if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); move(e.key === "PageUp" ? -1 : 1); }
      else if (e.key === "Enter") { e.preventDefault(); pick(focusD); }
    };
    show(inp, pop, onKey, () => { if (inp.value !== before) fire(inp, "change"); });
    paint();
  }

  /* ---------- wiring: every select / time / date in the app ---------- */
  const kind = el => el.tagName === "SELECT" ? (!el.multiple && !(el.size > 1) ? "select" : "") : el.tagName === "INPUT" && (el.type === "time" || el.type === "date") && !el.readOnly ? el.type : "";
  const openFor = el => (kind(el) === "select" ? openSelect : kind(el) === "time" ? openTime : openDate)(el);
  document.addEventListener("mousedown", e => {
    if (e.button !== 0 || coarse()) return;
    const el = e.target.closest?.("select, input[type=time], input[type=date]");
    if (!el || !kind(el) || !usable(el)) return;
    e.preventDefault();
    if (open?.el === el) { close(); return; }
    el.focus({ preventScroll: true });
    openFor(el);
  }, true);
  // keyboard: the keys that would open the browser's own list open ours instead
  document.addEventListener("keydown", e => {
    if (coarse() || open) return;
    const el = e.target; if (!el?.tagName || !kind(el) || !usable(el)) return;
    const k = kind(el);
    const opens = k === "select" ? (e.key === " " || e.key === "Enter" || e.key === "F4" || (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")))
      : (e.key === "F4" || (e.altKey && e.key === "ArrowDown") || e.key === " ");
    if (opens) { e.preventDefault(); openFor(el); }
  }, true);

  window.Pickers = { close, openSelect, openTime, openDate };
})();
