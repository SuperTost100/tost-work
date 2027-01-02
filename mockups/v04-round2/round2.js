// This page's behaviour: the switches, the five choices and the scenes. Every scene is drawn again from the state
// below, so a choice or the language changes all of them at once. None of this is app code.
(() => {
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
    for (const [k, v] of Object.entries(vars ?? {})) s = s.replace(`{${k}}`, v);
    return s;
  };
  // A text of the invented content: { it, en }, or a plain string when it is a name.
  const tx = (o) => (typeof o === "string" ? o : o[lang()]);
  const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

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
  const fmark = (kind) => `<span class="fmark ${kind}">${svg("", "0 0 32 40", FILE[kind])}</span>`;
  const FACE = `<path d="M11 44C8 24 17 9 32 9s24 15 21 35c-3-9-6-15-9-18-7 4-15 5-22 4-3 3-7 8-11 14Z" fill="var(--ink)"/><circle cx="25" cy="37" r="1.9" fill="var(--ink)"/><circle cx="39" cy="37" r="1.9" fill="var(--ink)"/><path d="M32 38v6h-2.6M26 49.5c3.2 3 8.8 3 12 0" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  const avatar = () => `<span class="avatar">${svg("", "0 0 64 64", FACE)}</span>`;

  // ---------------------------------------------------------------- the invented content
  const P = { sb: "Studio Bianchi", ff: "Ferrari & Figli", am: { it: "Amministrazione", en: "Accounts" } };
  const proj = (t) => (t.proj ? tx(P[t.proj]) : T("ui.quick"));
  const APPROVE = [
    { k: "new", it: "Salva come nuovo file", en: "Save as new file", main: true },
    { k: "yes", it: "Sostituisci", en: "Replace" },
    { k: "no", it: "Non salvare", en: "Don't save", quiet: true },
  ];
  const TASKS = [
    {
      id: "w1", st: "need", proj: "sb", when: { it: "ora", en: "now" },
      title: { it: "Aggiorna la proposta con i nuovi prezzi", en: "Update the proposal with the new prices" },
      ask: { it: "Questa attività vuole sostituire Proposta.docx", en: "This task wants to replace Proposta.docx" },
      opts: APPROVE,
      brief: { it: "Aggiorna la proposta per Studio Bianchi con i prezzi del listino 2027.", en: "Update the proposal for Studio Bianchi with the prices of the 2027 list." },
      files: [["docx", "Proposta.docx"]],
    },
    {
      id: "w2", st: "need", proj: "ff", when: { it: "4 min", en: "4 min" },
      title: { it: "Scrivi una proposta per Ferrari &amp; Figli dagli appunti", en: "Write a proposal for Ferrari &amp; Figli from the notes" },
      ask: {
        it: "Gli appunti non dicono chi paga l'assicurazione del trasporto. Cosa scrivo nella proposta?",
        en: "The notes don't say who pays the transport insurance. What should the proposal say?",
      },
      opts: [
        { k: "1", it: "Paga il cliente", en: "The client pays" },
        { k: "2", it: "È compresa nel prezzo", en: "It is included in the price" },
        { k: "3", it: "Lascialo in sospeso", en: "Leave it open" },
      ],
      brief: { it: "Scrivi una proposta per Ferrari &amp; Figli dagli appunti della chiamata.", en: "Write a proposal for Ferrari &amp; Figli from the call notes." },
      files: [],
    },
    {
      id: "w3", st: "need", proj: "am", when: { it: "12 min", en: "12 min" }, many: true,
      title: { it: "Riordina le fatture del terzo trimestre", en: "Sort the invoices of the third quarter" },
      ask: { it: "Questa attività vuole eliminare 3 file doppi", en: "This task wants to delete 3 duplicate files" },
      opts: [
        { k: "keep", it: "Mantieni", en: "Keep", main: true },
        { k: "trash", it: "Sposta nel Cestino", en: "Move to the Bin" },
      ],
      brief: { it: "Riordina le fatture del terzo trimestre per fornitore e togli i doppioni.", en: "Sort the invoices of the third quarter by supplier and remove the duplicates." },
      files: [["xlsx", "fatture-T3.xlsx"]],
    },
    {
      id: "w4", st: "need", proj: "am", when: { it: "20 min", en: "20 min" }, many: true,
      title: { it: "Prepara la lettera di sollecito", en: "Prepare the payment reminder" },
      ask: { it: "A chi va indirizzata la lettera, e con quale scadenza?", en: "Who is the letter addressed to, and with what deadline?" },
      opts: null,
      brief: { it: "Prepara una lettera di sollecito per la fattura di settembre.", en: "Prepare a reminder letter for September's invoice." },
      files: [],
    },
    {
      id: "w5", st: "need", proj: "sb", when: { it: "35 min", en: "35 min" }, many: true, job: true,
      title: { it: "Traduci il listino in inglese", en: "Translate the price list into English" },
      ask: { it: "Traduco anche le note a piè di pagina?", en: "Should I translate the footnotes too?" },
      opts: [
        { k: "y", it: "Sì", en: "Yes" },
        { k: "n", it: "No", en: "No" },
      ],
      brief: { it: "Traduci in inglese il listino prezzi 2027.", en: "Translate the 2027 price list into English." },
      files: [["pdf", "Listino 2027.pdf"]],
    },
    {
      id: "r1", st: "run", proj: "sb", when: { it: "ora", en: "now" }, step: [2, 4],
      title: { it: "Scrivi l'offerta per il corso di ottobre", en: "Write the offer for the October course" },
      sum: "Offerta corso.docx",
      brief: { it: "Scrivi l'offerta per il corso di ottobre, con i prezzi del listino 2027.", en: "Write the offer for the October course, with the prices of the 2027 list." },
      files: [["docx", "Offerta corso.docx"]],
    },
    {
      id: "r2", st: "run", proj: "am", when: { it: "ora", en: "now" }, step: [1, 3], many: true, job: true,
      title: { it: "Riassumi le spese di ottobre", en: "Summarise October's expenses" },
      sum: { it: "Lettura delle ricevute", en: "Reading the receipts" },
      brief: { it: "Ogni lunedì, riassumi le spese della settimana in un foglio Excel.", en: "Every Monday, summarise the week's expenses in an Excel sheet." },
      files: [],
    },
    {
      id: "r3", st: "run", proj: "ff", when: { it: "2 min", en: "2 min" }, step: [3, 5], many: true,
      title: { it: "Confronta i tre preventivi", en: "Compare the three quotes" },
      sum: "confronto.xlsx",
      brief: { it: "Confronta i tre preventivi per il trasporto e dimmi quale conviene.", en: "Compare the three transport quotes and tell me which is best." },
      files: [["xlsx", "confronto.xlsx"]],
    },
    {
      id: "d1", st: "draft", proj: "sb", when: { it: "ieri", en: "yesterday" },
      title: { it: "Prepara le slide per la riunione di lunedì", en: "Prepare the slides for Monday's meeting" },
      brief: { it: "Prepara dieci slide per la riunione di lunedì, a partire dalla proposta.", en: "Prepare ten slides for Monday's meeting, starting from the proposal." },
      files: [],
    },
    {
      id: "d2", st: "draft", proj: "am", when: { it: "lun", en: "Mon" }, many: true,
      title: { it: "Aggiorna l'elenco dei fornitori", en: "Update the list of suppliers" },
      brief: { it: "Aggiorna l'elenco dei fornitori con i contatti nuovi.", en: "Update the list of suppliers with the new contacts." },
      files: [],
    },
    {
      id: "c1", st: "check", proj: "sb", when: { it: "18 min", en: "18 min" },
      title: { it: "Prepara il listino prezzi 2027", en: "Prepare the 2027 price list" },
      sum: "Listino 2027.pdf, prezzi.xlsx",
      brief: { it: "Prepara il listino prezzi 2027 con le tre fasi del corso.", en: "Prepare the 2027 price list with the course's three phases." },
      files: [["pdf", "Listino 2027.pdf"], ["xlsx", "prezzi.xlsx"]],
    },
    {
      id: "c2", st: "check", proj: "am", when: { it: "1 h", en: "1 h" }, many: true, job: true,
      title: { it: "Riassumi le spese di settembre", en: "Summarise September's expenses" },
      sum: "spese-settembre.xlsx",
      brief: { it: "Ogni lunedì, riassumi le spese della settimana in un foglio Excel.", en: "Every Monday, summarise the week's expenses in an Excel sheet." },
      files: [["xlsx", "spese-settembre.xlsx"]],
    },
    {
      id: "f1", st: "done", proj: "ff", when: { it: "ieri", en: "yesterday" },
      title: { it: "Correggi il contratto di fornitura", en: "Fix the supply contract" },
      sum: "Contratto.docx",
      brief: { it: "Correggi le date e i nomi nel contratto di fornitura.", en: "Fix the dates and the names in the supply contract." },
      files: [["docx", "Contratto.docx"]],
    },
    {
      id: "f2", st: "done", proj: "sb", when: { it: "mar", en: "Tue" }, many: true,
      title: { it: "Impagina il programma del corso", en: "Lay out the course programme" },
      sum: "Programma.pdf",
      brief: { it: "Impagina il programma del corso in due pagine.", en: "Lay out the course programme on two pages." },
      files: [["pdf", "Programma.pdf"]],
    },
    {
      id: "f3", st: "done", proj: null, when: { it: "lun", en: "Mon" }, many: true,
      title: { it: "Rispondi alla richiesta di preventivo", en: "Answer the request for a quote" },
      sum: null,
      brief: { it: "Scrivi una risposta breve alla richiesta di preventivo.", en: "Write a short answer to the request for a quote." },
      files: [],
    },
    {
      id: "f4", st: "done", proj: "am", when: { it: "12 dic", en: "12 Dec" }, many: true, older: true,
      title: { it: "Riassumi le spese di agosto", en: "Summarise August's expenses" },
      sum: "spese-agosto.xlsx", brief: { it: "Riassumi le spese di agosto.", en: "Summarise August's expenses." },
      files: [["xlsx", "spese-agosto.xlsx"]],
    },
    {
      id: "f5", st: "done", proj: "sb", when: { it: "9 dic", en: "9 Dec" }, many: true, older: true,
      title: { it: "Prepara le slide del corso", en: "Prepare the course slides" },
      sum: "Corso di ottobre.pptx", brief: { it: "Prepara le slide del corso di ottobre.", en: "Prepare the slides of the October course." },
      files: [["pptx", "Corso di ottobre.pptx"]],
    },
    {
      id: "s1", st: "stop", proj: "ff", when: { it: "mer", en: "Wed" }, many: true,
      title: { it: "Converti il catalogo in PDF", en: "Convert the catalogue to PDF" },
      brief: { it: "Converti il catalogo in un PDF da mandare per email.", en: "Convert the catalogue into a PDF to send by email." },
      files: [],
    },
  ];
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const tasksFor = (content) => (content === "empty" ? [] : clone(TASKS.filter((t) => content === "many" || !t.many)));

  // ---------------------------------------------------------------- state
  const REC = { 1: "a", 2: "b", 3: "a", 4: "a", 5: "a" };
  const N = [1, 2, 3, 4, 5];
  const S = {
    c: Object.fromEntries(N.map((n) => [n, store.get(`r2-c${n}`) || REC[n]])),
    win: { os: "win", state: "wide", drag: false },
    tray: "many",
    board: { content: "many", w: 1440, view: "columns", filter: "all", sel: null, older: false, more: false, tasks: tasksFor("many") },
  };
  for (const n of N) root.dataset[`c${n}`] = S.c[n];

  // ---------------------------------------------------------------- the window of each system
  const GLYPH = {
    min: `<path d="M0 5h10"/>`,
    max: `<rect x=".5" y=".5" width="9" height="9"/>`,
    restore: `<path d="M2.5 2.5v-2h7v7h-2M.5 2.5h7v7h-7z"/>`,
    close: `<path d="M0 0l10 10M10 0L0 10"/>`,
  };
  const wbtn = (kind, label, cls = "", act = "") =>
    `<button type="button" class="${cls}" aria-label="${label}" title="${label}" ${act}>${svg("", "0 0 10 10", GLYPH[kind])}</button>`;
  // layout: right (three on the right), left (three on the left), close (only Close, on the right).
  function controls(o) {
    const round = o.os === "linux" && S.c[1] === "a";
    const close = wbtn("close", T("ui.close"), "close");
    const min = wbtn("min", T("ui.minimize"));
    const max = wbtn(o.max ? "restore" : "max", T(o.max ? "ui.restoreWin" : "ui.maximize"), o.snap ? "is-hover" : "", 'data-act="max"');
    const set = o.layout === "close" ? close : o.layout === "left" ? close + min + max : min + max + close;
    return `<div class="wincontrols${round ? " round" : ""}${o.layout === "left" ? " left" : ""}" role="group" aria-label="${T("ui.winButtons")}">${set}</div>`;
  }
  const navRow = (icon, key, on) =>
    `<button type="button" class="row${on ? " on" : ""}">${ic(icon)}<span class="truncate">${T(key)}</span></button>`;
  const recentRow = (t) =>
    `<button type="button" class="row dim"><span class="truncate">${tx(t.title)}</span><span class="end">${
      t.st === "need" ? `<span class="dot"></span>` : t.st === "check" ? `<span class="dot ring"></span>` : ""
    }</span></button>`;
  function sidebar(o) {
    // With the dots of macOS, or the desktop's buttons, on the left, the logo moves to the row under them.
    const left = o.os === "mac" ? `<span class="lights"><i></i><i></i><i></i></span>` : o.layout === "left" ? controls(o) : "";
    const brand = `<span class="brand">${logo(24)}<span>Tost Work</span></span>`;
    const collapse = `<button type="button" class="iconbtn" data-act="rail" aria-label="${T("ui.collapse")}" title="${T("ui.collapse")}">${ic("layout-leftbar-close")}</button>`;
    const recent = TASKS.filter((t) => ["w1", "r1", "w2", "c1", "f1"].includes(t.id));
    return `
      <aside class="side">
        <div class="chrome dragzone">${left || brand}<span class="grow"></span>${collapse}</div>
        ${left ? `<div class="brandrow">${brand}</div>` : ""}
        <label class="search quiet">${ic("search")}<input class="field" type="search" placeholder="${T("ui.search")}" aria-label="${T("ui.search")}"></label>
        <nav>
          ${navRow("edit", "ui.newTask", false)}
          ${navRow("folder", "ui.projects", false)}
          ${navRow("magic-2", "ui.skills", false)}
          ${navRow("calendar", "ui.jobs", false)}
          ${navRow("task", "ui.board", o.screen === "board")}
        </nav>
        <h4>${T("ui.recent")}</h4>
        <div class="recent">${recent.map(recentRow).join("")}</div>
        <div class="me">
          <button type="button" class="row">${avatar()}<span>Giulia</span></button>
          <button type="button" class="iconbtn lg" aria-label="${T("ui.settings")}">${ic("settings-3")}</button>
        </div>
      </aside>`;
  }
  function rail(o) {
    const left = o.os === "mac" ? `<span class="lights"><i></i><i></i><i></i></span>` : o.layout === "left" ? controls(o) : "";
    const logoBtn = `<button type="button" class="logo-btn" data-act="rail" aria-label="${T("ui.expand")}" title="${T("ui.expand")}">${logo(24)}</button>`;
    const b = (icon, key, on) =>
      `<button type="button" class="iconbtn lg${on ? " on" : ""}" aria-label="${T(key)}" title="${T(key)}">${ic(icon)}</button>`;
    return `
      <nav class="rail${left && o.os !== "mac" ? " wide" : ""}">
        ${left ? `<span class="top dragzone">${left}</span>` : ""}
        <span class="top dragzone">${logoBtn}</span>
        ${b("search", "ui.search")}<span class="gap"></span>
        ${b("edit", "ui.newTask")}${b("folder", "ui.projects")}${b("magic-2", "ui.skills")}${b("calendar", "ui.jobs")}${b("task", "ui.board", o.screen === "board")}
        <span class="end">${avatar()}</span>
      </nav>`;
  }
  const SNAP = `<div class="snap" aria-hidden="true"><div class="l2"><i></i><i></i></div><div class="l21"><i></i><i></i></div><div class="l3"><i></i><i></i><i></i></div><div class="l12"><i></i><i></i><i></i></div><div class="l4"><i></i><i></i><i></i><i></i></div><div class="l121"><i></i><i></i><i></i></div></div>`;
  const taskBar = (o) => `
    <div class="crumb grow">${o.w > 1100 ? `<button type="button" class="link quiet">Studio Bianchi</button><span class="sep">/</span>` : ""}<b class="truncate nodrag">${tx(TASKS[5].title)}</b></div>
    <span class="tag">${T("ui.tag.working")} · 2 ${lang() === "it" ? "di" : "of"} 4</span>
    <button type="button" class="btn quiet sm">${ic("stop")}<span>${T("ui.stop")}</span></button>
    <button type="button" class="iconbtn" aria-label="${T("ui.more")}" title="${T("ui.more")}">${ic("more-1")}</button>`;
  const taskBody = () => `
    <div class="tw">
      <div class="bubble">${T("ui.msg")}</div>
      <div class="working">${working()}<span>${T("ui.working")}</span><span class="step">${T("ui.step")}</span></div>
      <div class="steps">
        <div class="row">${ic("check")}<span>${T("ui.st.1")}</span></div>
        <div class="row now">${ic("edit")}<span>${T("ui.st.2")}</span></div>
        <div class="row">${ic("time")}<span>${T("ui.st.3")}</span></div>
        <div class="row">${ic("time")}<span>${T("ui.st.4")}</span></div>
      </div>
    </div>`;
  /** One window. o: os, w, h, side (open or rail), layout, max, inactive, snap, screen, bar, body. */
  function win(o) {
    o = { side: "open", layout: "right", screen: "task", ...o };
    const right = o.os !== "mac" && o.layout !== "left" && !o.today;
    const over = o.snap
      ? S.c[1] === "a" && o.os === "win"
        ? SNAP
        : `<span class="tip tipbox">${T("w.tip.max")}</span>`
      : "";
    // Today's Windows: the system's own bar above the page, with its name and its buttons.
    const today = o.today
      ? `<div class="systitle">${logo(16)}<span>Tost Work</span><div class="wincontrols">${wbtn("min", T("ui.minimize"))}${wbtn("max", T("ui.maximize"))}${wbtn("close", T("ui.close"), "close")}</div></div>`
      : "";
    return `
      <div class="osw os-${o.os}${o.max ? " max" : ""}${o.inactive ? " inactive" : ""}${o.crop ? " crop" : ""}${o.today ? " today" : ""}" style="width:${o.w}px;height:${o.h}px">
        ${today}
        <div class="win">
          ${o.side === "rail" ? rail(o) : sidebar(o)}
          <div class="main">
            <div class="topbar dragzone">${o.bar ?? taskBar(o)}${right ? controls(o) : ""}</div>
            ${o.body ?? taskBody()}
          </div>
        </div>
        ${over}
      </div>`;
  }
  // A stage scales its scene to the room it has, and lets it scroll sideways below a size that can still be read.
  const stage = (w, inner, cls = "") =>
    `<div class="stage ${cls}" tabindex="0" role="group" aria-label="${T("pg.scroll")}" data-w="${w}"><div class="fit" style="--w:${w}">${inner}</div></div>`;
  const cropped = (o) => stage(o.w, win({ ...o, crop: true }), "crop");
  const figure = (cap, inner) => `<figure>${inner}<figcaption class="pg-cap">${cap}</figcaption></figure>`;

  function renderCompare() {
    const w = 1180;
    const h = 250;
    $("#win-compare").innerHTML = [
      ["win", "w.cap.today", { today: true, h: h + 32 }],
      ["mac", "w.cap.mac", {}],
      ["win", "w.cap.win", {}],
      ["linux", "w.cap.linux", {}],
    ]
      .map(([os, cap, more]) => figure(T(cap), cropped({ os, w, h, ...more })))
      .join("");
  }
  function renderLinux() {
    $("#win-linux-p").textContent = T(`w.linux.p.${S.c[1]}`);
    const w = 1180;
    const h = 200;
    $("#win-linux").innerHTML = [
      ["right", "w.l.right"],
      ["left", "w.l.left"],
      ["close", "w.l.close"],
    ]
      .map(([layout, cap]) => figure(T(cap), cropped({ os: "linux", w, h, layout })))
      .join("");
  }
  function renderStates() {
    const { os, state, drag } = S.win;
    const snapOff = os === "linux";
    const st = snapOff && state === "snap" ? "wide" : state;
    S.win.state = st;
    const w = st === "narrow" ? 960 : 1440;
    const h = 430;
    const o = { os, w, h, side: st === "rail" ? "rail" : "open", max: st === "max", inactive: st === "inactive", snap: st === "snap" };
    let inner = win(o);
    if (st === "max") {
      inner =
        os === "win"
          ? `<div class="screen">${inner}<div class="bar"><i></i><i></i><i class="on"></i><i></i><i></i></div></div>`
          : `<div class="screen"><div class="bar top"><span>${lang() === "it" ? "Attività" : "Activities"}</span><span>${lang() === "it" ? "lun 9:41" : "Mon 9:41"}</span><span></span></div>${inner}</div>`;
    }
    if (st === "inactive") {
      inner = `<div style="position:relative">${inner}<div class="frontwin"><div class="t">${T("w.front")}${controls({ os: "win", layout: "right" }).replace('class="wincontrols', 'class="wincontrols plain')}</div><div class="skel"><i style="width:70%"></i><i style="width:92%"></i><i style="width:56%"></i></div></div></div>`;
    }
    $("#win-states").innerHTML = stage(w, inner, `${drag ? "show-drag" : ""}${st === "inactive" ? " clipb" : ""}`);
    $("#win-cap").textContent = T(st === "snap" ? `w.c.snap.${S.c[1]}` : `w.c.${st}`);
    $("#win-legend").hidden = !drag;
    press($("#win-os"), os);
    press($("#win-state"), st);
    $('#win-state [data-v="snap"]').disabled = snapOff;
    $("#win-drag").setAttribute("aria-checked", String(drag));
  }

  // ---------------------------------------------------------------- the tray panel
  const tag = (key, cls = "") => `<span class="tag ${cls}">${T(key)}</span>`;
  const optBtn = (o, cls = "") =>
    `<button type="button" class="btn sm ${o.main ? "primary" : o.quiet ? "quiet" : ""} ${cls}" data-answer="${o.k}"><span>${tx(o)}</span></button>`;
  function waitCard(t, where) {
    // where: tray (choice 2) or board (choice 4).
    const buttons = where === "tray" ? S.c[2] === "c" : S.c[4] === "a";
    const check = t.st === "check";
    const acts = !buttons
      ? ""
      : check
        ? `<span class="acts"><button type="button" class="btn sm primary" data-review>${ic("check")}<span>${T("ui.markChecked")}</span></button></span>`
        : `<span class="acts">${
            t.opts
              ? t.opts.map((o) => optBtn(o)).join("")
              : `<button type="button" class="btn sm primary" data-open>${ic("arrow-right")}<span>${T("ui.replyInTask")}</span></button>`
          }</span>`;
    return `
      <div class="needcard${S.board.sel === t.id && where === "board" ? " sel" : ""}" data-id="${t.id}">
        <button type="button" class="hit" aria-label="${esc(tx(t.title))}" ${check ? 'draggable="true"' : ""}></button>
        <span class="top">${tag(check ? "ui.tag.check" : "ui.tag.needs", "act")}${t.job ? tag("ui.tag.job") : ""}<span class="t-meta truncate">${proj(t)}</span></span>
        <b>${tx(t.title)}</b>
        <p class="clamp2">${check ? tx(t.sum) : tx(t.ask)}</p>
        ${acts}
      </div>`;
  }
  function tray(state) {
    const by = (ids) => ids.map((id) => TASKS.find((t) => t.id === id));
    const need = state === "many" ? by(["w1", "w2", "w5"]) : [];
    const run = state === "empty" ? [] : state === "many" ? by(["r1", "r3"]) : by(["r1"]);
    const done = state === "many" ? by(["c1", "f1"]) : [];
    const needHtml = !need.length
      ? ""
      : `<h4>${T("ui.needsYou")}<span class="count">${need.length}</span></h4>` +
        (S.c[2] === "a"
          ? need.map((t) => `<button type="button" class="row"><span class="lead"><span class="dot"></span></span><span class="truncate">${tx(t.title)}</span><span class="end">${ic("right")}</span></button>`).join("")
          : `<div class="cards">${need.map((t) => waitCard(t, "tray")).join("")}</div>`);
    const runHtml = !run.length
      ? ""
      : `<h4>${T("ui.working")}</h4>` +
        run.map((t) => `<button type="button" class="row"><span class="lead">${working()}</span><span class="truncate">${tx(t.title)}</span><span class="end num">${t.step[0]} ${lang() === "it" ? "di" : "of"} ${t.step[1]}</span></button>`).join("");
    const doneHtml = !done.length
      ? ""
      : `<h4>${T("ui.justDone")}</h4>` +
        done
          .map((t) =>
            t.st === "check"
              ? `<button type="button" class="row"><span class="lead"><span class="dot ring"></span></span><span class="truncate">${tx(t.title)}</span><span class="end">${tag("ui.tag.check")}</span></button>`
              : `<button type="button" class="row"><span class="lead">${ic("check", "done")}</span><span class="truncate">${tx(t.title)}</span><span class="end">${tx(t.when)}</span></button>`,
          )
          .join("");
    const next = `<div class="next">${ic("time")}<span class="truncate">${T("ui.nextJob")}</span></div>`;
    const body =
      state === "empty"
        ? `<div class="tp-empty"><p>${T("ui.quiet")}</p>${sprig("c")}</div>${next}`
        : needHtml + runHtml + doneHtml + next;
    const update =
      state === "update"
        ? `<div class="notice sm">${ic("refresh-2")}<span class="grow"><b>${T("ui.update")}</b>${T("ui.update.d")}</span><button type="button" class="btn sm">${T("ui.restartNow")}</button></div>`
        : "";
    return `
      <div class="tp">
        <div class="tp-head">${logo(20)}<b class="grow">Tost Work</b><button type="button" class="btn sm">${ic("add")}<span>${T("ui.newTask")}</span></button></div>
        <div class="tp-body">${body}</div>
        ${update}
        <div class="tp-foot"><button type="button" class="btn quiet sm">${ic("layout")}<span>${T("ui.openApp")}</span></button><span class="grow"></span><button type="button" class="iconbtn" aria-label="${T("ui.settings")}" title="${T("ui.settings")}">${ic("settings-3")}</button><button type="button" class="btn quiet sm">${T("ui.quit")}</button></div>
      </div>`;
  }
  function renderTray() {
    $("#tray-scene").innerHTML = tray(S.tray);
    $("#tray-cap").textContent = T(`t.c.${S.tray}`);
    press($("#tray-state"), S.tray);
  }
  function renderWhere() {
    const icon = `<span class="ticon">${logo(14)}</span>`;
    const dots = (n) => "<i class='d'></i>".repeat(n);
    const clock = lang() === "it" ? "lun 9:41" : "Mon 9:41";
    const mini = (style) => `<div class="mini" style="${style}">${tray("one")}</div>`;
    const desks = [
      ["t.w.mac", `<div class="dbar top"><span class="l">${dots(4)}</span>${dots(2)}${icon}${dots(2)}<span>${clock}</span></div>${mini("top:64px;right:36px")}`],
      ["t.w.win", `<div class="dbar bottom"><span class="l">${dots(5)}</span>${icon}${dots(2)}<span>9:41</span></div>${mini("bottom:80px;right:56px")}`],
      ["t.w.linux", `<div class="dbar bottom"><span class="l">${dots(4)}</span>${dots(1)}${icon}${dots(1)}<span>9:41</span></div>${mini("bottom:80px;right:12px")}`],
    ];
    $("#tray-where").innerHTML = desks.map(([cap, inner]) => figure(T(cap), `<div class="desk">${inner}</div>`)).join("");
    const menu = `
      <div class="sysmenu" aria-hidden="true">
        <div>${T("t.menu.need")}: ${tx(TASKS[0].title)}</div>
        <div>${T("t.menu.need")}: ${tx(TASKS[1].title)}</div>
        <div class="off">${T("t.menu.run")}</div>
        <hr>
        <div>${T("ui.newTask")}</div>
        <div>${T("ui.openApp")}</div>
        <hr>
        <div>${T("ui.quit")}</div>
      </div>`;
    const quit = `
      <div class="dialog sm">
        <div class="dialog-head"><h3>${T("ui.quitTitle")}</h3></div>
        <div class="dialog-body"><p>${T("ui.quitDetail")}</p></div>
        <div class="dialog-foot"><button type="button" class="btn">${T("ui.cancel")}</button><button type="button" class="btn primary">${T("ui.quit")}</button></div>
      </div>`;
    $("#tray-fall").innerHTML =
      `<div><h4>${T("t.fall.a")}</h4><p>${T("t.fall.a.p")}</p><div class="fallbox">${menu}</div></div>` +
      `<div><h4>${T("t.fall.b")}</h4><p>${T("t.fall.b.p")}</p><div class="fallbox">${quit}</div></div>`;
  }

  // ---------------------------------------------------------------- the board
  // Where a task sits. With choice 5B, finished tasks to check wait for you like the ones that stopped.
  const place = (t) => (t.st === "check" && S.c[5] === "b" ? "need" : t.st);
  const PASS = {
    all: () => true,
    need: (t) => place(t) === "need",
    run: (t) => t.st === "run",
    check: (t) => t.st === "check",
    jobs: (t) => Boolean(t.job),
  };
  const GROUP = { draft: "ui.g.draft", run: "ui.g.run", need: "ui.g.need", check: "ui.g.check", done: "ui.g.done", stop: "ui.g.stop" };
  const summary = (t) =>
    t.st === "draft" ? T("ui.notStarted") : t.st === "stop" ? "" : t.st === "need" ? tx(t.ask) : t.sum ? tx(t.sum) : T("ui.chat");
  const moreBtn = () => `<button type="button" class="iconbtn sm more" aria-label="${T("ui.more")}" title="${T("ui.more")}">${ic("more-1")}</button>`;
  function card(t) {
    if (place(t) === "need") return waitCard(t, "board");
    const movable = t.st === "draft" || t.st === "check";
    const marks =
      t.st === "run"
        ? `${working()}<span class="tag">${t.step[0]} ${lang() === "it" ? "di" : "of"} ${t.step[1]}</span>`
        : t.st === "check"
          ? `<span class="dot ring"></span>${tag("ui.tag.check")}`
          : t.st === "stop"
            ? tag("ui.tag.stopped")
            : "";
    return `
      <div class="card bcard${movable ? " movable" : ""}${S.board.sel === t.id ? " sel" : ""}" data-id="${t.id}">
        <button type="button" class="hit" aria-label="${esc(tx(t.title))}" ${movable ? 'draggable="true"' : ""}></button>
        <span class="nm">${tx(t.title)}</span>
        <span class="sn">${marks}${t.job ? tag("ui.tag.job") : ""}<span class="clamp2">${summary(t)}</span></span>
        ${t.st === "draft" ? `<span class="acts"><button type="button" class="btn sm" data-start>${ic("play")}<span>${T("ui.start")}</span></button></span>` : ""}
        <span class="meta"><span class="truncate grow">${proj(t)}</span><span>${tx(t.when)}</span>${moreBtn()}</span>
      </div>`;
  }
  function row(t) {
    const kind = t.st === "draft" ? "none" : (t.files[0]?.[0] ?? "none");
    const marks =
      t.st === "run"
        ? `<span class="tag">${T("ui.tag.working")} · ${t.step[0]} ${lang() === "it" ? "di" : "of"} ${t.step[1]}</span>`
        : t.st === "check"
          ? `<span class="dot ring"></span>${tag("ui.tag.check")}`
          : t.st === "stop"
            ? tag("ui.tag.stopped")
            : "";
    return `
      <div class="brow${S.board.sel === t.id ? " sel" : ""}" data-id="${t.id}">
        <button type="button" class="hit" aria-label="${esc(tx(t.title))}"></button>
        ${fmark(kind)}
        <span><span class="ttl truncate">${tx(t.title)}</span><span class="sub">${marks}${t.job ? tag("ui.tag.job") : ""}<span class="truncate">${summary(t)}</span></span>${
          t.st === "draft" ? `<span class="acts"><button type="button" class="btn sm" data-start>${ic("play")}<span>${T("ui.start")}</span></button></span>` : ""
        }</span>
        <span class="c c-proj truncate">${proj(t)}</span>
        <span class="c c-ai truncate">${t.st === "draft" ? "" : `ChatGPT · ${lang() === "it" ? "Equilibrato" : "Balanced"}`}</span>
        <span class="c c-when t3">${tx(t.when)}</span>
        ${moreBtn()}
      </div>`;
  }
  const olderBtn = (n) =>
    n ? `<button type="button" class="btn quiet sm older" data-older>${ic("history")}<span>${T(S.board.older ? "ui.hideOlder" : "ui.showOlder")}</span></button>` : "";
  function boardBody() {
    const B = S.board;
    if (!B.tasks.length)
      return `
        <div class="bd-empty">
          ${sprig("a")}
          <div class="empty"><b>${T("ui.emptyBoard")}</b><p>${T("ui.emptyBoard.p")}</p><button type="button" class="btn primary">${ic("edit")}<span>${T("ui.newTask")}</span></button></div>
        </div>`;
    const shown = B.tasks.filter(PASS[B.filter]);
    const at = (p) => shown.filter((t) => place(t) === p && (B.older || !t.older));
    const hidden = shown.filter((t) => t.older).length;
    const need = at("need");
    // Choice 3A: what waits for you leaves the columns and the list, and sits in a band above both.
    const cap = B.w < 1100 ? 4 : 6;
    const inBand = B.more ? need : need.slice(0, cap);
    const band =
      S.c[3] === "a" && need.length
        ? `<section class="bd-band" aria-label="${T("ui.g.need")}">
             <h2 class="need">${T("ui.g.need")}<span class="count">${need.length}</span></h2>
             <div class="cards">${inBand.map(card).join("")}</div>
             ${need.length > cap && !B.more ? `<button type="button" class="btn quiet sm older" data-more>${ic("down")}<span>${T("ui.showMore", { n: String(need.length - cap) })}</span></button>` : ""}
           </section>`
        : "";
    const head = (p, n) =>
      `<h2 class="${p === "need" ? "need" : ""}">${T(GROUP[p])}${p === "need" && n ? `<span class="count">${n}</span>` : `<span class="n">${n}</span>`}</h2>`;
    if (B.view === "columns") {
      const order = { a: ["draft", "run", "check", "done"], b: ["need", "draft", "run", "check", "done"], c: ["draft", "run", "need", "check", "done"] }[S.c[3]];
      const cols = order.filter((p) => !(p === "check" && S.c[5] === "b"));
      if (B.tasks.some((t) => t.st === "stop")) cols.push("stop");
      return (
        band +
        `<div class="bd-cols" style="grid-template-columns:${cols.map((p) => (p === "need" ? (S.c[3] === "b" ? "minmax(300px,1.7fr)" : "minmax(260px,1.4fr)") : "minmax(184px,1fr)")).join(" ")}">${cols
          .map((p) => {
            const list = at(p);
            return `
              <section class="bd-col${p === "need" && S.c[3] === "b" ? " wide" : ""}" data-place="${p}" aria-label="${T(GROUP[p])}">
                ${head(p, list.length)}
                <div class="list">${list.length ? list.map(card).join("") : `<p class="empty-inline">${T("ui.emptyCol")}</p>`}</div>
                ${p === "done" ? olderBtn(hidden) : ""}
              </section>`;
          })
          .join("")}</div>`
      );
    }
    const groups = [
      ...(S.c[3] === "a" ? [] : [["need", ["need"], "ui.g.need"]]),
      ["run", ["run"], "ui.g.run"],
      ["draft", ["draft"], "ui.g.draft"],
      ["done", ["check", "done"], "ui.g.recent"],
      ["stop", ["stop"], "ui.g.stop"],
    ];
    const sections = groups
      .map(([key, places, label]) => {
        const list = places.flatMap((p) => at(p));
        if (!list.length && !(key === "done" && hidden)) return "";
        const inner = key === "need" ? `<div class="needlist">${list.map(card).join("")}</div>` : list.map(row).join("");
        return `<section aria-label="${T(label)}"><h2 class="${key === "need" ? "need" : ""}">${T(label)}${key === "need" ? `<span class="count">${list.length}</span>` : ""}</h2>${inner}${key === "done" ? olderBtn(hidden) : ""}</section>`;
      })
      .join("");
    return (
      band +
      `<div class="bd-list">
         <div class="thead" aria-hidden="true"><span style="grid-column:1 / 3">${T("ui.col.task")}</span><span class="c-proj">${T("ui.col.project")}</span><span class="c-ai">${T("ui.col.ai")}</span><span class="c-when">${T("ui.col.updated")}</span></div>
         ${sections || (band ? "" : `<p class="empty-inline" style="margin-top:16px">${T("ui.none")}</p>`)}
       </div>`
    );
  }
  function detail(t) {
    const waits = t.st === "need";
    return `
      <aside class="sidepanel" id="board-panel" aria-label="${esc(tx(t.title))}">
        <div class="sp-head"><b class="grow">${tx(t.title)}</b>${moreBtn()}<button type="button" class="iconbtn sm" data-close aria-label="${T("ui.close")}" title="${T("ui.close")}">${ic("close")}</button></div>
        <p class="sp-meta"><span class="t-meta truncate">${proj(t)}</span>${
          t.st === "need" ? tag("ui.tag.needs", "act") : t.st === "check" ? tag("ui.tag.check", "act") : t.st === "run" ? tag("ui.tag.working") : t.st === "stop" ? tag("ui.tag.stopped") : ""
        }</p>
        ${
          waits
            ? `<div class="sp-ask"><p>${tx(t.ask)}</p><div class="acts">${
                t.opts
                  ? t.opts.map((o) => `<button type="button" class="btn ${o.main ? "primary" : ""}" data-answer="${o.k}">${tx(o)}</button>`).join("")
                  : `<button type="button" class="btn primary" data-open>${ic("arrow-right")}<span>${T("ui.replyInTask")}</span></button>`
              }</div></div>`
            : ""
        }
        <h4>${T("ui.asked")}</h4>
        <p class="sp-brief">${tx(t.brief)}</p>
        <h4>${T("ui.made")}</h4>
        ${
          t.files.length
            ? t.files.map(([k, name]) => `<div class="prow">${fmark(k)}<span class="k truncate grow">${name}</span><button type="button" class="btn sm">${T("ui.open")}</button></div>`).join("")
            : `<p class="empty-inline">${T("ui.noFiles")}</p>`
        }
        <div class="sp-foot">
          ${t.st === "draft" ? `<button type="button" class="btn primary" data-start>${ic("play")}<span>${T("ui.start")}</span></button>` : ""}
          ${t.st === "check" ? `<button type="button" class="btn primary" data-review>${ic("check")}<span>${T("ui.markChecked")}</span></button>` : ""}
          <button type="button" class="btn" data-open>${ic("arrow-right")}<span>${T("ui.openTask")}</span></button>
        </div>
      </aside>`;
  }
  function renderBoard() {
    const B = S.board;
    const count = (f) => B.tasks.filter(PASS[f]).length;
    const fbtn = (f) =>
      `<button type="button" data-filter="${f}" aria-pressed="${B.filter === f}">${T(`ui.f.${f}`)}${(f === "need" || f === "check") && count(f) ? `<span class="n">${count(f)}</span>` : ""}</button>`;
    const bar = `
      <span class="grow"></span>
      <button type="button" class="btn quiet sm">${ic("add")}<span>${T("ui.new")}</span></button>
      <button type="button" class="iconbtn" data-view="list" aria-pressed="${B.view === "list"}" aria-label="${T("ui.list")}" title="${T("ui.list")}">${ic("list-check")}</button>
      <button type="button" class="iconbtn" data-view="columns" aria-pressed="${B.view === "columns"}" aria-label="${T("ui.columns")}" title="${T("ui.columns")}">${ic("layout")}</button>
      <button type="button" class="iconbtn" aria-label="${T("ui.display")}" title="${T("ui.display")}">${ic("sliders")}</button>`;
    const open = B.tasks.find((t) => t.id === B.sel);
    const body = `
      <div class="bd">
        <div class="bd-page">
          <div class="bd-head"><h1 class="t-title">${T("ui.board")}</h1>${B.tasks.length ? `<div class="seg" role="group" aria-label="${T("ui.filter")}">${["all", "need", "run", "check", "jobs"].filter((f) => !(f === "check" && S.c[5] === "b")).map(fbtn).join("")}</div>` : ""}</div>
          ${boardBody()}
        </div>
        ${open ? detail(open) : ""}
      </div>`;
    const h = B.w === 960 ? 720 : 860;
    // On a phone the sidebar is collapsed, so more of the board shows before scrolling.
    const side = innerWidth < 720 ? "rail" : "open";
    $("#board-scene").innerHTML = stage(B.w, win({ os: "win", w: B.w, h, side, screen: "board", bar, body }));
    press($("#board-content"), B.content);
    press($("#board-width"), String(B.w));
    press($("#board-view"), B.view);
  }
  // Choices 4 and 5, each shown small and at full size, so they can be read on a phone.
  function renderDemos() {
    const keep = S.board.sel;
    S.board.sel = null;
    $("#answer-demo").innerHTML = `<div class="bd demo-cards">${[TASKS[0], TASKS[1], TASKS[3]].map((t) => waitCard(t, "board")).join("")}</div>`;
    const need = [TASKS[0], ...(S.c[5] === "b" ? [TASKS[10]] : [])];
    $("#counts-demo").innerHTML = `
      <div class="bd demo-split">
        <section class="bd-col"><h2 class="need">${T("ui.g.need")}<span class="count">${need.length}</span></h2><div class="list">${need.map(card).join("")}</div></section>
        ${S.c[5] === "a" ? `<section class="bd-col"><h2>${T("ui.g.check")}<span class="n">1</span></h2><div class="list">${card(TASKS[10])}</div></section>` : ""}
      </div>`;
    S.board.sel = keep;
  }

  // What a click in the board does. The scene is drawn again, and the focus goes back to the same card.
  const boardScene = $("#board-scene");
  const taskOf = (el) => S.board.tasks.find((t) => t.id === el.closest("[data-id]")?.dataset.id) ?? S.board.tasks.find((t) => t.id === S.board.sel);
  const redraw = (focusId) => {
    const x = $(".bd-page", boardScene)?.scrollTop ?? 0;
    renderBoard();
    fitAll();
    const page = $(".bd-page", boardScene);
    if (page) page.scrollTop = x;
    if (focusId) $(`[data-id="${focusId}"] > .hit`, boardScene)?.focus({ preventScroll: true });
    // Where the scene scrolls sideways, an opened detail is brought into view.
    const st = $(".stage", boardScene);
    if (S.board.sel && st.scrollWidth > st.clientWidth) st.scrollLeft = st.scrollWidth;
  };
  const start = (t) => Object.assign(t, { st: "run", step: [1, 4], sum: null, when: { it: "ora", en: "now" } });
  const review = (t) => Object.assign(t, { st: "done", when: { it: "ora", en: "now" } });
  boardScene.addEventListener("click", (e) => {
    const B = S.board;
    const b = e.target.closest("button");
    if (!b) return;
    const t = taskOf(b);
    if (b.dataset.filter) B.filter = b.dataset.filter;
    else if (b.dataset.view) {
      B.view = b.dataset.view;
      store.set("r2-view", B.view);
    } else if ("older" in b.dataset) B.older = !B.older;
    else if ("more" in b.dataset) B.more = true;
    else if ("close" in b.dataset) {
      const id = B.sel;
      B.sel = null;
      return redraw(id);
    } else if (b.matches(".hit")) B.sel = B.sel === t.id ? null : t.id;
    else if ("start" in b.dataset && t) start(t);
    else if ("review" in b.dataset && t) review(t);
    else if ("answer" in b.dataset && t) {
      // Any answer lets the task go on, so it moves to Running.
      start(t);
      if (B.sel === t.id) B.sel = null;
    } else if (b.dataset.act === "max" || b.dataset.act === "rail") return;
    else return;
    redraw(t?.id);
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !S.board.sel || !boardScene.contains(document.activeElement)) return;
    const id = S.board.sel;
    S.board.sel = null;
    redraw(id);
  });
  // The two drops that do something, as in the app: a draft on Running starts it, one to check on Done marks it.
  let dragged = null;
  const accepts = (p, t) => (p === "run" && t?.st === "draft") || (p === "done" && t?.st === "check");
  boardScene.addEventListener("dragstart", (e) => {
    dragged = taskOf(e.target);
    if (!dragged) return;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", tx(dragged.title));
    e.target.closest("[data-id]").classList.add("lifted");
    for (const col of $$(".bd-col", boardScene)) col.classList.toggle("can-drop", accepts(col.dataset.place, dragged));
  });
  boardScene.addEventListener("dragover", (e) => {
    const col = e.target.closest(".bd-col");
    for (const c of $$(".bd-col.over", boardScene)) if (c !== col) c.classList.remove("over");
    if (!col || !accepts(col.dataset.place, dragged)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    col.classList.add("over");
  });
  boardScene.addEventListener("drop", (e) => {
    const col = e.target.closest(".bd-col");
    if (!col || !accepts(col.dataset.place, dragged)) return;
    e.preventDefault();
    if (col.dataset.place === "run") start(dragged);
    else review(dragged);
  });
  boardScene.addEventListener("dragend", () => {
    dragged = null;
    redraw();
  });

  // ---------------------------------------------------------------- the five choices
  const press = (group, value) => {
    for (const b of $$("button", group)) b.setAttribute("aria-pressed", String(b.dataset.v === value));
  };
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
    // With 5B the "to check" filter goes, so a board filtered by it shows everything again.
    if (String(n) === "5" && v === "b" && S.board.filter === "check") S.board.filter = "all";
    root.dataset[`c${n}`] = v;
    store.set(`r2-c${n}`, v);
  }
  document.addEventListener("change", (e) => {
    const m = /^c([1-5])$/.exec(e.target.name || "");
    if (!m) return;
    choose(m[1], e.target.value);
    renderScenes();
    renderRecap();
  });
  $("#reset").addEventListener("click", () => {
    for (const n of N) choose(n, REC[n]);
    renderAll();
  });

  // ---------------------------------------------------------------- the page's own switches
  const fill = () => {
    for (const el of $$("[data-t]")) el.innerHTML = T(el.dataset.t);
    for (const el of $$("[data-t-attr]")) {
      for (const pair of el.dataset.tAttr.split(";")) {
        const [attr, key] = pair.split(":");
        el.setAttribute(attr, T(key).replaceAll("&amp;", "&"));
      }
    }
  };
  for (const el of $$("i[data-logo]")) el.outerHTML = logo(el.dataset.logo);
  for (const el of $$("i[data-i]")) el.outerHTML = ic(el.dataset.i);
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
  const seg = (id, set) =>
    $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.disabled) return;
      set(b.dataset.v);
      fitAll();
    });
  seg("#win-os", (v) => {
    S.win.os = v;
    renderStates();
  });
  seg("#win-state", (v) => {
    S.win.state = v;
    renderStates();
  });
  $("#win-drag").addEventListener("click", () => {
    S.win.drag = !S.win.drag;
    renderStates();
    fitAll();
  });
  // In the states scene two buttons of the window work: the sidebar's, and Maximize.
  $("#win-states").addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    const now = S.win.state;
    S.win.state = act === "rail" ? (now === "rail" ? "wide" : "rail") : now === "max" ? "wide" : "max";
    renderStates();
    fitAll();
  });
  seg("#tray-state", (v) => {
    S.tray = v;
    renderTray();
  });
  seg("#board-content", (v) => {
    Object.assign(S.board, { content: v, tasks: tasksFor(v), sel: null, filter: "all", older: false, more: false });
    renderBoard();
  });
  seg("#board-width", (v) => {
    S.board.w = Number(v);
    renderBoard();
  });
  seg("#board-view", (v) => {
    S.board.view = v;
    renderBoard();
  });

  // ---------------------------------------------------------------- scenes fit the room they have
  const MIN = 0.6;
  function fitAll() {
    for (const st of $$(".stage[data-w]")) {
      const cs = getComputedStyle(st);
      // The stage is as wide as its scene, so the room is what its parent has.
      const room = st.parentElement.clientWidth - Number.parseFloat(cs.paddingLeft) - Number.parseFloat(cs.paddingRight);
      const k = Math.min(1, Math.max(MIN, room / Number(st.dataset.w)));
      $(".fit", st).style.setProperty("--k", String(Math.floor(k * 1000) / 1000));
      // In the first part the subject is the right end of the row, so a scene that scrolls starts there.
      if (st.closest("#finestra") && !st.dataset.seen) {
        st.dataset.seen = "1";
        st.scrollLeft = st.scrollWidth;
      }
    }
  }
  new ResizeObserver(fitAll).observe($("main"));

  function renderScenes() {
    renderCompare();
    renderStates();
    renderLinux();
    renderTray();
    renderWhere();
    renderBoard();
    renderDemos();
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
  renderAll();
})();
