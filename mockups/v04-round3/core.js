// The page: the switches, the six choices and what every scene shares (drawings, the window, the stage it sits on).
// jobs.js and settings.js add the two parts with R3.part(). Every scene is drawn again from its state, so a choice or
// the language changes all of them at once. None of this is app code.
window.R3 = (() => {
  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const store = {
    get(k) {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, v);
      } catch {
        // Private windows and file:// can refuse storage. The page still works, it only forgets.
      }
    },
  };
  const lang = () => (root.lang === "en" ? "en" : "it");
  const T = (key, vars) => {
    let s = window.STR[lang()][key] ?? window.STR.it[key] ?? key;
    for (const [k, v] of Object.entries(vars ?? {})) s = s.replaceAll(`{${k}}`, v);
    return s;
  };
  // A text of the invented content: { it, en }, or a plain string when it is a name.
  const tx = (o) => (o == null ? "" : typeof o === "string" ? o : o[lang()]);
  const esc = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

  // The app marks the root while the keyboard moves the focus.
  addEventListener("keydown", (e) => e.key === "Tab" && root.setAttribute("data-keys", ""), true);
  addEventListener("pointerdown", () => root.toggleAttribute("data-keys", false), true);

  // ---------------------------------------------------------------- drawings, as on the design system page
  const svg = (cls, box, body, extra = "") =>
    `<svg class="${cls}" viewBox="${box}" aria-hidden="true" focusable="false" ${extra}>${body}</svg>`;
  const ic = (name, cls = "") => svg(`ic ${cls}`, "0 0 24 24", `<use href="#i-${name}"/>`);
  const logo = (n) =>
    svg(
      "logo",
      "0 0 64 64",
      `<rect width="64" height="64" rx="14" fill="var(--ink)"/><path d="M14 17h36v6H35v26h-6V23H14z" fill="var(--canvas)"/>`,
      `width="${n}" height="${n}"`,
    );
  const working = () =>
    svg(
      "wk-sprig grow-sprig",
      "0 0 24 24",
      `<path class="stem" pathLength="100" d="M12 22C12 16 11 9 12.5 3" fill="none" stroke="var(--ink)" stroke-width="1.6" stroke-linecap="round"/>
       <path class="leaf l1" d="M11.8 16C8 16 5.5 13.5 5 10C9 10 11.5 12 11.8 16Z" fill="var(--taupe)"/>
       <path class="leaf l2" d="M12 12C15.5 12 18.5 9.5 19 6C15 6 12.3 8 12 12Z" fill="var(--sprig-1)"/>
       <path class="leaf l3" d="M12.2 8C9.5 8 7.5 6 7.2 3C10.2 3 12 5 12.2 8Z" fill="var(--taupe)"/>`,
    );
  const f1 = (n) => Math.round(n * 10) / 10;
  const leaf = (x, y, deg, len, wid, cls) => {
    const r = (deg * Math.PI) / 180;
    const dx = Math.cos(r);
    const dy = Math.sin(r);
    const at = (t, s) => `${f1(x + t * len * dx - s * wid * dy)} ${f1(y + t * len * dy + s * wid * dx)}`;
    return (
      `<path class="${cls}" d="M${x} ${y}C${at(0.12, 1)} ${at(0.62, 1.05)} ${at(1, 0)}C${at(0.7, -0.75)} ${at(0.22, -0.95)} ${x} ${y}Z"/>` +
      `<path class="rib" d="M${x} ${y}L${at(0.8, 0)}"/>`
    );
  };
  const SPRIG = {
    a: [
      "0 0 120 160",
      [
        [60, 134, -152, 34, 11, "a"],
        [61, 114, -30, 38, 12, "b"],
        [63, 92, -154, 37, 12, "b"],
        [63, 72, -28, 34, 11, "a"],
        [62, 52, -150, 29, 9, "a"],
        [63, 36, -34, 24, 8, "b"],
        [64, 22, -82, 20, 7, "a"],
      ],
      "M60 158C58 125 66 90 62 50C61 38 63 28 64 21",
    ],
    c: [
      "0 0 80 100",
      [
        [40, 54, -136, 35, 12, "a"],
        [40, 54, -46, 39, 13, "b"],
        [40, 76, -22, 19, 6, "a"],
      ],
      "M40 98C41 82 38 68 40 54",
    ],
  };
  // A sprig: only where there is nothing to work on (decision 7A).
  const sprig = (name) => {
    const [box, leaves, stem] = SPRIG[name];
    return svg("sprig", box, `<path class="st" d="${stem}"/>` + leaves.map((l) => leaf(...l)).join(""));
  };
  const FILE = {
    docx: `<path d="M8 13h16M8 18h16M8 23h16M8 28h9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".75"/>`,
    xlsx: `<path d="M7.5 12.5h17v16h-17zM7.5 18h17M7.5 23h17M13.5 12.5v16M19 12.5v16" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".8"/>`,
    pptx: `<rect x="7" y="13" width="18" height="12" rx="1.5" fill="currentColor" opacity=".16"/><rect x="7" y="13" width="18" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".8"/><path d="M10.5 17.5h6M10.5 21h10M12 29.5h8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>`,
    pdf: `<path d="M8 13h8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M8 19h16M8 24h16M8 29h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".75"/><path d="M23 0h9v9z" fill="var(--canvas)"/><path d="M23 0v9h9" fill="none" stroke="var(--line)"/>`,
    none: `<path d="M8 13h16M8 18h16M8 23h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".4"/>`,
  };
  // A file mark: the drawing and a colour for each kind (decision 5B). Kinds: docx, xlsx, pptx, pdf, none.
  const fmark = (kind, cls = "") => `<span class="fmark ${kind} ${cls}">${svg("", "0 0 32 40", FILE[kind])}</span>`;
  const FACE = `<path d="M11 44C8 24 17 9 32 9s24 15 21 35c-3-9-6-15-9-18-7 4-15 5-22 4-3 3-7 8-11 14Z" fill="var(--ink)"/><circle cx="25" cy="37" r="1.9" fill="var(--ink)"/><circle cx="39" cy="37" r="1.9" fill="var(--ink)"/><path d="M32 38v6h-2.6M26 49.5c3.2 3 8.8 3 12 0" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  const avatar = (cls = "") => `<span class="avatar ${cls}">${svg("", "0 0 64 64", FACE)}</span>`;

  // ---------------------------------------------------------------- the invented content every scene shares
  const USER = "Giulia";
  const P = {
    sb: { name: "Studio Bianchi", folder: "Documenti/Studio Bianchi" },
    ff: { name: "Ferrari & Figli", folder: "Documenti/Ferrari e Figli" },
    am: { name: { it: "Amministrazione", en: "Accounts" }, folder: { it: "Documenti/Amministrazione", en: "Documents/Accounts" } },
  };
  const RECENT = [
    { st: "need", it: "Aggiorna la proposta con i nuovi prezzi", en: "Update the proposal with the new prices" },
    { st: "run", it: "Scrivi l'offerta per il corso di ottobre", en: "Write the offer for the October course" },
    { st: "need", it: "Scrivi una proposta per Ferrari & Figli dagli appunti", en: "Write a proposal for Ferrari & Figli from the notes" },
    { st: "check", it: "Prepara il listino prezzi 2027", en: "Prepare the 2027 price list" },
    { st: "done", it: "Correggi il contratto di fornitura", en: "Fix the supply contract" },
  ];

  // ---------------------------------------------------------------- state: the six choices
  const REC = { 1: "a", 2: "b", 3: "a", 4: "a", 5: "a", 6: "a" };
  const N = [1, 2, 3, 4, 5, 6];
  const S = { c: Object.fromEntries(N.map((n) => [n, store.get(`r3-c${n}`) || REC[n]])) };
  for (const n of N) root.dataset[`c${n}`] = S.c[n];
  const parts = [];
  // ?only=jobs or ?only=settings draws one part alone, to work on it while the other is unfinished.
  const only = new URLSearchParams(location.search).get("only");
  /**
   * A part of the page: id names it, mount() writes its section once, render() draws its scenes from the state, and
   * chosen(n, v), if given, hears a choice change before the scenes are drawn again.
   */
  const part = (p) => (!only || only === p.id) && parts.push(p);

  // ---------------------------------------------------------------- the window every scene sits in
  const navRow = (icon, key, on, dot) =>
    `<button type="button" class="row${on ? " on" : ""}">${ic(icon)}<span class="truncate">${T(key)}</span>${dot ? `<span class="end"><span class="dot"></span><span class="sr">${T("ui.waiting")}</span></span>` : ""}</button>`;
  const recentRow = (t) =>
    `<button type="button" class="row dim"><span class="truncate">${esc(tx(t))}</span><span class="end">${
      t.st === "need" ? `<span class="dot"></span>` : t.st === "check" ? `<span class="dot ring"></span>` : ""
    }</span></button>`;
  const lights = () => `<span class="lights"><i></i><i></i><i></i></span>`;
  /** The app's sidebar. nav: the row that is on (jobs, settings or none). jobsDot: a job waits for the user. */
  function sidebar(o = {}) {
    const collapse = `<button type="button" class="iconbtn" aria-label="${T("ui.collapse")}" title="${T("ui.collapse")}">${ic("layout-leftbar-close")}</button>`;
    return `
      <aside class="side">
        <div class="chrome">${lights()}<span class="grow"></span>${collapse}</div>
        <div class="brandrow"><span class="brand">${logo(24)}<span>Tost Work</span></span></div>
        <label class="search quiet">${ic("search")}<input class="field" type="search" placeholder="${T("ui.search")}" aria-label="${T("ui.search")}"></label>
        <nav>
          ${navRow("edit", "ui.newTask", false)}
          ${navRow("folder", "ui.projects", false)}
          ${navRow("magic-2", "ui.skills", false)}
          ${navRow("calendar", "ui.jobs", o.nav === "jobs", o.jobsDot)}
          ${navRow("task", "ui.board", false)}
        </nav>
        <h4>${T("ui.recent")}</h4>
        <div class="recent">${RECENT.map(recentRow).join("")}</div>
        <div class="me">
          <button type="button" class="row" data-act="profile">${avatar()}<span>${USER}</span></button>
          <button type="button" class="iconbtn lg${o.nav === "settings" ? " on" : ""}" data-act="settings" aria-label="${T("ui.settings")}" title="${T("ui.settings")}">${ic("settings-3")}</button>
        </div>
      </aside>`;
  }
  /**
   * One window of the app, as on the Mac. o: w, h, nav (the sidebar row that is on), side (other HTML in place of the
   * sidebar), bar (what the top bar holds, or false for no bar), body (the page under the bar), over (what lies over
   * the whole window on a scrim, such as a dialog).
   */
  function win(o) {
    const bar = o.bar === false ? "" : `<div class="topbar">${o.bar ?? ""}</div>`;
    return `
      <div class="osw ${o.cls ?? ""}" style="width:${o.w}px;height:${o.h}px">
        <div class="win">
          ${o.side ?? sidebar(o)}
          <div class="main">${bar}${o.body ?? ""}</div>
        </div>
        ${o.over ? `<div class="over">${o.over}</div>` : ""}
      </div>`;
  }
  // A stage scales its scene to the room it has, and lets it scroll sideways below a size that can still be read.
  const stage = (w, inner, cls = "") =>
    `<div class="stage ${cls}" tabindex="0" role="group" aria-label="${T("pg.scroll")}" data-w="${w}"><div class="fit" style="--w:${w}">${inner}</div></div>`;
  const MIN = 0.6;
  function fitAll() {
    for (const st of $$(".stage[data-w]")) {
      const cs = getComputedStyle(st);
      // The stage is as wide as its scene, so the room is what its parent has.
      const room = st.parentElement.clientWidth - Number.parseFloat(cs.paddingLeft) - Number.parseFloat(cs.paddingRight);
      const k = Math.min(1, Math.max(MIN, room / Number(st.dataset.w)));
      $(".fit", st).style.setProperty("--k", String(Math.floor(k * 1000) / 1000));
    }
  }

  // ---------------------------------------------------------------- the choices
  const press = (group, value) => {
    if (!group) return;
    for (const b of $$("button[data-v]", group)) b.setAttribute("aria-pressed", String(b.dataset.v === value));
  };
  /** The block of a choice for a part's section: its number, question, options and the reason for the recommended one. */
  const choice = (n, opts, more = "") => `
    <div class="pg-block pg-choice" id="c${n}">
      <h3 class="t-heading"><span class="cn">${n}</span><span data-t="c${n}.q"></span><span class="st dec" data-t="st.dec"></span></h3>
      <p data-t="c${n}.p"></p>
      <div class="pg-opts" data-choice="${n}" data-opts="${opts}" data-rec="${REC[n]}"></div>
      <p class="pg-why" data-t="c${n}.why"></p>
      ${more}
    </div>`;
  function renderOptions() {
    for (const box of $$(".pg-opts")) {
      const n = box.dataset.choice;
      box.innerHTML = [...box.dataset.opts]
        .map(
          (v) => `
          <label class="pg-opt">
            <input class="sr" type="radio" name="c${n}" value="${v}" ${S.c[n] === v ? "checked" : ""}>
            <span class="letter">${v.toUpperCase()}</span>
            <span class="txt"><b>${T(`c${n}.${v}`)}${box.dataset.rec === v ? `<span class="st rec">${T("st.rec")}</span>` : ""}</b><small>${T(`c${n}.${v}.d`)}</small></span>
          </label>`,
        )
        .join("");
    }
  }
  function renderRecap() {
    const html = N.map((n) => {
      const v = S.c[n];
      return `<a href="#c${n}"><span class="n">${n}</span><span class="q">${T(`c${n}.q`)}<small>${T(`c${n}.${v}`)}</small></span><span class="tag ${v === REC[n] ? "act" : ""}">${n}${v.toUpperCase()}</span></a>`;
    }).join("");
    for (const el of $$("[data-recap]")) el.innerHTML = html;
    $("#answer").textContent = N.map((n) => `${n}${S.c[n].toUpperCase()}`).join(" ");
  }
  function choose(n, v) {
    S.c[n] = v;
    root.dataset[`c${n}`] = v;
    store.set(`r3-c${n}`, v);
    for (const p of parts) p.chosen?.(Number(n), v);
  }

  // ---------------------------------------------------------------- the page's own switches
  const fill = (el = document) => {
    for (const x of $$("[data-t]", el)) x.innerHTML = T(x.dataset.t);
    for (const x of $$("[data-t-attr]", el)) {
      for (const pair of x.dataset.tAttr.split(";")) {
        const [attr, key] = pair.split(":");
        x.setAttribute(attr, T(key).replaceAll("&amp;", "&"));
      }
    }
  };
  /** A group of buttons that picks one value: set(value) stores it and draws what changed. */
  const seg = (id, set) =>
    $(id)?.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-v]");
      if (!b || b.disabled) return;
      set(b.dataset.v);
      fitAll();
    });
  function renderScenes() {
    for (const p of parts) p.render();
    fitAll();
  }
  function renderAll() {
    fill();
    renderOptions();
    renderRecap();
    renderScenes();
    press($("#sw-theme"), root.dataset.theme);
    press($("#sw-lang"), root.lang);
  }
  function start() {
    for (const p of parts) p.mount();
    for (const el of $$("i[data-logo]")) el.outerHTML = logo(el.dataset.logo);
    for (const el of $$("i[data-i]")) el.outerHTML = ic(el.dataset.i);
    document.addEventListener("change", (e) => {
      const m = /^c([1-6])$/.exec(e.target.name || "");
      if (!m) return;
      choose(m[1], e.target.value);
      renderScenes();
      renderRecap();
    });
    $("#reset").addEventListener("click", () => {
      for (const n of N) choose(n, REC[n]);
      renderAll();
    });
    $("#sw-theme").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      root.dataset.theme = b.dataset.v;
      store.set("ds-theme", b.dataset.v);
      press($("#sw-theme"), b.dataset.v);
    });
    $("#sw-lang").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      root.lang = b.dataset.v;
      store.set("ds-lang", b.dataset.v);
      renderAll();
    });
    new ResizeObserver(fitAll).observe($("main"));
    renderAll();
  }

  return {
    $, $$, T, tx, esc, lang, store,
    svg, ic, logo, working, sprig, fmark, avatar, lights,
    USER, P, S, REC,
    part, sidebar, win, stage, fitAll, press, seg, choice, fill, renderScenes, start,
  };
})();
