// Scheduled jobs (#266, and the waiting job of #480): the list, the editor in the three shapes of choice 1, the ways
// to describe the work of choice 2 and the Result step of choice 3. The editor's sections are built once and laid
// out by each shape, so a field typed in one place shows everywhere. None of this is app code.
(() => {
  const { $, $$, T, tx, esc, lang, ic, fmark, working, sprig, P, S, USER } = R3;

  // ---------------------------------------------------------------- time, written as the app writes it (shared/jobText.ts)
  // The scenes pretend it is Monday 4 January 2027, 10:12.
  const NOW = new Date(2027, 0, 4, 10, 12);
  const WEEK = [1, 2, 3, 4, 5, 6, 0];
  const REPEATS = ["daily", "weekdays", "weekly", "monthly"];
  const locale = () => (lang() === "it" ? "it-IT" : "en-GB");
  const weekday = (d, style = "long") => new Intl.DateTimeFormat(locale(), { weekday: style }).format(new Date(2026, 0, 4 + d));
  const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? `${n}th` : `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`);
  function scheduleText(s) {
    const it = lang() === "it";
    const at = it ? `alle ${s.time}` : `at ${s.time}`;
    if (s.repeat === "daily") return it ? `Ogni giorno ${at}` : `Every day ${at}`;
    if (s.repeat === "weekdays") return it ? `Nei giorni feriali ${at}` : `Weekdays ${at}`;
    if (s.repeat === "weekly") {
      const days = WEEK.filter((d) => s.days.includes(d)).map((d) => weekday(d));
      if (!days.length) return it ? `Ogni settimana ${at}` : `Every week ${at}`;
      const list = new Intl.ListFormat(locale(), { type: "conjunction" }).format(days);
      return it ? `Ogni ${list} ${at}` : `Every ${list} ${at}`;
    }
    const short = s.day > 28;
    return it
      ? `Il ${s.day} di ogni mese${short ? " (o l'ultimo giorno)" : ""} ${at}`
      : `On the ${ordinal(s.day)} of every month${short ? " (or the last day)" : ""} ${at}`;
  }
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const daysBetween = (a, b) => Math.round((midnight(b) - midnight(a)) / 86_400_000);
  function whenText(when) {
    const it = lang() === "it";
    const days = daysBetween(NOW, when);
    if (days === 0) return `${it ? "oggi" : "today"} ${hhmm(when)}`;
    if (days === 1) return `${it ? "domani" : "tomorrow"} ${hhmm(when)}`;
    if (days === -1) return `${it ? "ieri" : "yesterday"} ${hhmm(when)}`;
    if (days > 1 && days < 7) return `${weekday(when.getDay(), "short")} ${hhmm(when)}`;
    return `${new Intl.DateTimeFormat(locale(), { weekday: "short", day: "numeric", month: "short" }).format(when)} ${hhmm(when)}`;
  }
  function runsOn(s, day) {
    const wd = day.getDay();
    if (s.repeat === "daily") return true;
    if (s.repeat === "weekdays") return wd >= 1 && wd <= 5;
    if (s.repeat === "weekly") return s.days.includes(wd);
    const last = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
    return day.getDate() === Math.min(s.day, last);
  }
  function nextRun(s, after) {
    const [h = 0, m = 0] = s.time.split(":").map(Number);
    for (let i = 0; i < 400; i++) {
      const day = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i);
      if (!runsOn(s, day)) continue;
      const slot = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
      if (slot > after) return slot;
    }
    return null;
  }
  const nextRuns = (s, n) => {
    const out = [];
    for (let at = NOW; out.length < n; ) {
      at = nextRun(s, at);
      if (!at) break;
      out.push(at);
    }
    return out;
  };
  const GROUPS = ["today", "tomorrow", "week", "nextWeek", "later", "off"];
  function jobGroup(next) {
    if (!next) return "off";
    const days = daysBetween(NOW, next);
    if (days <= 0) return "today";
    if (days === 1) return "tomorrow";
    const left = 7 - (NOW.getDay() === 0 ? 7 : NOW.getDay());
    return days <= left ? "week" : days <= left + 7 ? "nextWeek" : "later";
  }
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // ---------------------------------------------------------------- the invented jobs
  const AI = { chatgpt: "ChatGPT", claude: "Claude" };
  const KINDS = ["auto", "docx", "xlsx", "pptx", "pdf"];
  const EXT = { docx: ".docx", xlsx: ".xlsx", pptx: ".pptx", pdf: ".pdf", auto: "" };
  const day = (y, m, d, h, min) => new Date(y, m, d, h, min);
  const JOBS = [
    {
      id: "spese", proj: "am", ai: "claude", on: true, wait: "ai",
      title: { it: "Riassunto delle spese", en: "Expenses summary" },
      what: {
        it: "Riassumi le spese della settimana appena finita: il totale, le spese per categoria e le tre più alte.",
        en: "Summarise the expenses of the week just ended: the total, the expenses by category and the three highest.",
      },
      from: { it: "Le ricevute e le fatture nella cartella Spese con la data di quella settimana.", en: "The receipts and invoices in the Spese folder dated that week." },
      care: {
        it: "Se una ricevuta non si legge, mettila in un elenco a parte e vai avanti senza chiedere.",
        en: "If a receipt can't be read, put it in a separate list and carry on without asking.",
      },
      schedule: { repeat: "weekly", time: "09:00", days: [1], day: 1 }, missed: "run",
      kind: "xlsx", naming: "new", output: { it: "Riepiloghi", en: "Summaries" },
      last: { at: day(2026, 11, 28, 9, 2), st: "done", file: ["xlsx", { it: "Riassunto delle spese 2026-12-28.xlsx", en: "Expenses summary 2026-12-28.xlsx" }] },
      due: day(2027, 0, 4, 9, 0),
    },
    {
      id: "solleciti", proj: "sb", ai: "default", on: true, wait: "answer",
      title: { it: "Controllo solleciti", en: "Follow-up check" },
      what: {
        it: "Elenca i preventivi inviati da oltre 7 giorni senza risposta, ordinati per chi chiamare prima.",
        en: "List the quotes sent more than 7 days ago with no reply, sorted by who to call first.",
      },
      from: { it: "Il foglio Preventivi.xlsx e le email salvate nella cartella Risposte.", en: "The sheet Preventivi.xlsx and the emails saved in the Risposte folder." },
      care: { it: "", en: "" },
      schedule: { repeat: "weekdays", time: "08:30", days: [1], day: 1 }, missed: "skip",
      kind: "docx", naming: "new", output: "",
      last: { at: day(2027, 0, 4, 8, 31), st: "need" },
      ask: { it: "Il preventivo per Ferrari & Figli ha due date d'invio. Quale conta?", en: "The quote for Ferrari & Figli has two send dates. Which one counts?" },
    },
    {
      id: "pdf", proj: "ff", ai: "default", on: true,
      title: { it: "Preventivi in PDF", en: "Quotes as PDF" },
      what: { it: "Salva in PDF i preventivi modificati oggi.", en: "Save as PDF the quotes changed today." },
      from: { it: "I file Word nella cartella Preventivi.", en: "The Word files in the Preventivi folder." },
      care: { it: "", en: "" },
      schedule: { repeat: "daily", time: "18:00", days: [1], day: 1 }, missed: "skip",
      kind: "pdf", naming: "new", output: "PDF",
      last: { at: day(2027, 0, 3, 18, 2), st: "done", file: ["pdf", "Preventivo 0142.pdf"] },
    },
    {
      id: "offerte", proj: "sb", ai: "default", on: true, skip: true,
      title: { it: "Riepilogo settimanale delle offerte", en: "Weekly summary of offers" },
      what: {
        it: "Riassumi le offerte inviate questa settimana: cliente, importo e stato di ognuna.",
        en: "Summarise the offers sent this week: the client, the amount and the state of each.",
      },
      from: { it: "I file nella cartella Offerte modificati negli ultimi sette giorni.", en: "The files in the Offerte folder changed in the last seven days." },
      care: { it: "Metti in cima quelle ancora senza risposta.", en: "Put the ones still without a reply at the top." },
      schedule: { repeat: "weekly", time: "17:00", days: [5], day: 1 }, missed: "run",
      kind: "docx", naming: "new", output: { it: "Riepiloghi", en: "Summaries" },
      last: { at: day(2027, 0, 1, 17, 4), st: "check", file: ["docx", { it: "Riepilogo settimanale delle offerte 2027-01-01.docx", en: "Weekly summary of offers 2027-01-01.docx" }] },
    },
    {
      id: "listino", proj: "ff", ai: "chatgpt", on: true,
      title: { it: "Listino aggiornato", en: "Updated price list" },
      what: { it: "Aggiorna il listino con i prezzi del foglio Prezzi.xlsx.", en: "Update the price list with the prices in the sheet Prezzi.xlsx." },
      from: { it: "Prezzi.xlsx e il listino del mese scorso.", en: "Prezzi.xlsx and last month's price list." },
      care: { it: "", en: "" },
      schedule: { repeat: "monthly", time: "10:00", days: [1], day: 1 }, missed: "skip",
      kind: "pdf", naming: "same", output: "",
      last: { at: day(2027, 0, 1, 10, 0), st: "missed" },
    },
    {
      id: "scadenze", proj: "am", ai: "default", on: false,
      title: { it: "Promemoria delle scadenze", en: "Deadline reminder" },
      what: { it: "Elenca le fatture che scadono nei prossimi sette giorni.", en: "List the invoices due in the next seven days." },
      from: { it: "Il foglio Scadenze.xlsx.", en: "The sheet Scadenze.xlsx." },
      care: { it: "", en: "" },
      schedule: { repeat: "weekly", time: "08:00", days: [1, 4], day: 1 }, missed: "run",
      kind: "auto", naming: "new", output: "",
      last: { at: day(2026, 11, 17, 8, 0), st: "error" },
    },
  ];
  const clone = (o) => structuredClone(o);
  const FOLDERS = { sb: ["Riepiloghi", "Offerte/2027"], ff: ["PDF", "Listini"], am: ["Riepiloghi", "Spese/2027"] };
  const EXAMPLES = ["offerte", "solleciti", "listino"];
  const byId = (id) => JOBS.find((j) => j.id === id);
  const projName = (id) => tx(P[id].name);

  // ---------------------------------------------------------------- state
  const L = { w: 1440, content: "jobs", jobs: clone(JOBS), menu: null, conn: { chatgpt: true, claude: false }, def: "chatgpt" };
  const blank = () => ({
    id: null, proj: "sb", ai: "default", title: "", auto: true, what: "", from: "", care: "", sentence: "", drafted: false,
    schedule: { repeat: "weekly", time: "09:00", days: [1], day: 1 }, missed: "run", kind: "auto", naming: "new", output: "",
  });
  // A job of the list as the editor holds it: its texts in the page's language.
  const draftOf = (j) => ({
    ...clone(j), title: tx(j.title), what: tx(j.what), from: tx(j.from), care: tx(j.care), output: tx(j.output),
    auto: false, sentence: tx(j.what), drafted: true,
  });
  const E = { mode: "new", w: 1440, step: 0, d: blank(), show: false, tried: null, confirm: false, folders: false, writing: false, saved: false, outside: false };
  let timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  function setMode(mode) {
    for (const t of timers) clearTimeout(t);
    timers = [];
    Object.assign(E, { mode, step: 0, show: false, tried: null, confirm: false, folders: false, writing: false, saved: false, made: false, outside: false, touched: false });
    if (mode === "new") E.d = blank();
    if (mode === "edit") E.d = draftOf(byId("offerte"));
    if (mode === "wait") E.d = draftOf(byId("spese"));
    if (mode === "tried") {
      E.d = draftOf(byId("offerte"));
      E.tried = "done";
      E.step = 3;
    }
    if (mode === "error") {
      // Someone pressed the last button with three things missing or wrong.
      E.d = { ...blank(), proj: "am", title: tx(byId("spese").title), auto: false, schedule: { repeat: "weekly", time: "09:00", days: [], day: 1 }, kind: "xlsx" };
      E.outside = true;
      E.show = true;
    }
    if (mode === "edit" || mode === "wait") E.step = S.c[1] === "b" ? 3 : 0;
  }

  // ---------------------------------------------------------------- what the draft says
  // One box (2A) holds the three answers as one text; three questions (2B) hold them apart; 2C starts from a sentence.
  const brief = (d) => [d.what, d.from, d.care].filter((s) => s.trim()).join("\n");
  const aiOf = (d) => (d.ai === "default" ? L.def : d.ai);
  const aiText = (d) => (d.ai === "default" ? T("j.ai.default", { ai: AI[L.def] }) : AI[d.ai]);
  const aiGone = (d) => !L.conn[aiOf(d)];
  function problems(d) {
    const p = {};
    const asked = S.c[2] === "c" ? d.sentence : d.what;
    if (!asked.trim()) p.what = T(S.c[2] === "c" ? "j.err.sentence" : "j.err.what");
    else if (S.c[2] === "c" && !d.drafted) p.what = T("j.err.draft");
    if (!d.title.trim()) p.title = T("j.err.title");
    if (d.schedule.repeat === "weekly" && !d.schedule.days.length) p.days = T("jobs.noDays");
    if (E.outside) p.folder = T("jobs.output.outside");
    return p;
  }
  const STEP_OF = { what: 0, title: 0, days: 1, folder: 2 };
  const suggest = (text) => {
    const s = text.trim().split(/[.:;\n]/)[0].split(/\s+/).slice(0, 6).join(" ");
    return s.length > 48 ? `${s.slice(0, 47).trimEnd()}…` : s;
  };
  function fileName(d) {
    const base = d.title.trim() || T("j.file.sample");
    const next = nextRuns(d.schedule, 1)[0];
    return `${base}${d.naming === "new" && next ? ` ${isoDay(next)}` : ""}${EXT[d.kind]}`;
  }
  const folderText = (d) => `${projName(d.proj)}${d.output ? ` › ${d.output.replaceAll("/", " › ")}` : ""}`;
  const fm = (kind) => fmark(kind === "auto" ? "none" : kind, "jb-fm");
  const resultText = (d) =>
    S.c[3] === "a"
      ? `${T(`j.kind.${d.kind}`)}, ${T(`j.naming.${d.naming}.s`)}`
      : d.output || T("jobs.output.project");

  // ---------------------------------------------------------------- the list
  const tag = (key, cls = "") => `<span class="tag ${cls}">${T(key)}</span>`;
  const fileChip = (f) => `<button type="button" class="jb-file" data-open title="${esc(tx(f[1]))}">${fm(f[0])}<span class="truncate">${esc(tx(f[1]))}</span></button>`;
  function lastCell(j) {
    const l = j.last;
    if (!l) return `<span class="t3">${T("jobs.last.never")}</span>`;
    const when = `<span class="t3">${whenText(l.at)}</span>`;
    if (l.st === "missed") return `<span class="jb-st">${tag("jobs.last.missed")}${when}</span>`;
    if (l.st === "error") return `<span class="jb-st" title="${T("j.err.noai")}">${tag("jobs.last.error", "err")}${when}</span><span class="t3 jb-why">${T("j.err.noai")}</span>`;
    const st = { done: ["ui.tag.done", ""], check: ["ui.tag.check", "act"], need: ["ui.tag.needs", "act"], run: ["ui.tag.working", ""] }[l.st];
    const mark = j.wait === "answer" ? "" : tag(st[0], st[1]);
    return `<button type="button" class="jb-st link quiet" data-open>${l.st === "run" ? working() : ""}${mark}${when}</button>${l.file ? fileChip(l.file) : ""}`;
  }
  function nextCell(j) {
    if (!j.on) return `<span class="t3">${T("j.off")}</span>`;
    if (j.wait === "ai") return `<span class="t3">${T("j.wait.next")}</span>`;
    const first = nextRun(j.schedule, NOW);
    const next = j.skip ? nextRun(j.schedule, first) : first;
    return `
      <span>${whenText(next)}</span>
      ${j.skip ? `<span class="t3">${T("jobs.skipping", { when: whenText(first) })}</span>` : ""}
      ${j.wait === "answer" ? `<span class="t3">${T("j.wait.skips")}</span>` : ""}
      <button type="button" class="btn quiet sm jb-skip" data-skip>${ic("skip-forward")}<span>${T(j.skip ? "jobs.unskip" : "jobs.skipOnce")}</span></button>`;
  }
  const aiMenu = (j) => `
    <div class="menu jb-menu" role="menu" aria-label="${T("j.wait.other")}">
      <div class="menu-label">${T("j.wait.menu")}</div>
      ${Object.keys(AI)
        .filter((k) => k !== j.ai)
        .map((k) => `<button type="button" class="menu-item" role="menuitem" data-use="${k}" ${L.conn[k] ? "" : 'aria-disabled="true"'}>${ic("sparkles")}<span>${AI[k]}</span><span class="keys">${T(L.conn[k] ? "j.ai.on" : "j.ai.off")}</span></button>`)
        .join("")}
      <button type="button" class="menu-item" role="menuitem" data-use="default">${ic("refresh-2")}<span>${T("j.wait.follow")}</span><span class="keys">${AI[L.def]}</span></button>
    </div>`;
  function askBox(j, menu) {
    if (j.wait === "ai")
      return `
        <div class="jb-ask">
          <p>${T("j.wait.ai", { ai: AI[j.ai], when: whenText(j.due) })}</p>
          <span class="acts">
            <button type="button" class="btn sm primary" data-reconnect>${T("j.wait.again", { ai: AI[j.ai] })}</button>
            <span class="jb-menuwrap"><button type="button" class="btn sm" data-other aria-haspopup="menu" aria-expanded="${menu}">${T("j.wait.other")}${ic("down")}</button>${menu ? aiMenu(j) : ""}</span>
          </span>
        </div>`;
    return `
      <div class="jb-ask">
        <p>${esc(tx(j.ask))}</p>
        <span class="acts"><button type="button" class="btn sm primary" data-open>${ic("arrow-right")}<span>${T("j.wait.reply")}</span></button></span>
      </div>`;
  }
  /** One job of the list. A job that waits for the user is the same row on paper, with what it asks under it. */
  function jobRow(j, o = {}) {
    const name = esc(tx(j.title));
    return `
      <div class="jb-row${j.on ? "" : " off"}${j.wait ? " wait" : ""}" data-job="${j.id}">
        ${j.wait ? `<span class="jb-flag">${tag("ui.tag.needs", "act")}</span>` : ""}
        <button type="button" class="jb-main" data-edit aria-label="${T("jobs.edit")}: ${name}">
          <span class="ttl">${name}</span>
          <span class="sub">${scheduleText(j.schedule)} · ${projName(j.proj)}</span>
        </button>
        <div class="jb-next"><span class="sr">${T("jobs.col.next")}: </span>${nextCell(j)}</div>
        <div class="jb-last"><span class="sr">${T("jobs.col.last")}: </span>${lastCell(j)}</div>
        <button type="button" class="switch" role="switch" aria-checked="${j.on}" data-toggle aria-label="${T("jobs.on")}: ${name}"></button>
        ${j.wait ? askBox(j, o.menu ?? L.menu === j.id) : ""}
        ${o.note ? `<p class="jb-note">${ic("check")}${o.note}</p>` : ""}
      </div>`;
  }
  function listBody() {
    const head = `
      <div class="jb-head">
        <h1 class="t-title grow">${T("ui.jobs")}</h1>
        <button type="button" class="btn primary" data-new>${ic("add")}${T("jobs.new")}</button>
      </div>`;
    if (L.content === "empty")
      return `<div class="jb-page"><div class="jb-col">${head}
        <div class="jb-empty">${sprig("a")}<div class="empty"><b>${T("jobs.empty")}</b><p>${T("jobs.emptyBody")}</p><button type="button" class="btn primary" data-new>${ic("add")}${T("jobs.new")}</button><button type="button" class="link quiet jb-guide">${T("j.guide")}</button></div></div>
      </div></div>`;
    const waiting = L.jobs.filter((j) => j.wait && j.on);
    const rest = L.jobs.filter((j) => !(j.wait && j.on));
    const groups = new Map();
    for (const j of rest) {
      const first = j.on ? nextRun(j.schedule, NOW) : null;
      const next = j.on && j.skip ? nextRun(j.schedule, first) : first;
      const g = jobGroup(next);
      groups.set(g, [...(groups.get(g) ?? []), { j, next }]);
    }
    for (const list of groups.values()) list.sort((a, b) => (a.next ?? 0) - (b.next ?? 0));
    return `
      <div class="jb-page"><div class="jb-col">
        ${head}
        ${waiting.length ? `<section class="jb-band" aria-label="${T("j.band")}"><h2 class="need">${T("j.band")}<span class="count">${waiting.length}</span></h2>${waiting.map((j) => jobRow(j)).join("")}</section>` : ""}
        <div class="jb-thead" aria-hidden="true"><span>${T("jobs.col.job")}</span><span>${T("jobs.col.next")}</span><span>${T("jobs.col.last")}</span><span>${T("jobs.on")}</span></div>
        ${GROUPS.filter((g) => groups.has(g))
          .map((g) => `<section aria-label="${T(`jobs.group.${g}`)}"><h2>${T(`jobs.group.${g}`)}</h2>${groups.get(g).map(({ j }) => jobRow(j)).join("")}</section>`)
          .join("")}
      </div></div>`;
  }
  const hasWait = () => L.jobs.some((j) => j.wait && j.on);
  function renderList() {
    const h = L.w === 960 ? 720 : 860;
    $("#jb-list").innerHTML = R3.stage(L.w, R3.win({ w: L.w, h, nav: "jobs", jobsDot: L.content === "jobs" && hasWait(), body: listBody() }));
    R3.press($("#jb-list-w"), String(L.w));
    R3.press($("#jb-list-c"), L.content);
  }
  // The three moments of a job whose AI was disconnected, side by side.
  function renderWait() {
    const j = byId("spese");
    const after = { ...clone(j), wait: null, ai: "chatgpt", last: { at: NOW, st: "run" } };
    const fig = (key, inner) => `<figure><div class="jb-mini">${inner}</div><figcaption class="pg-cap">${T(key)}</figcaption></figure>`;
    $("#jb-wait").innerHTML =
      fig("j.wait.f1", jobRow(j, { menu: false })) + fig("j.wait.f2", jobRow(j, { menu: true })) + fig("j.wait.f3", jobRow(after, { note: T("j.wait.after", { ai: "ChatGPT" }) }));
  }

  // ---------------------------------------------------------------- the editor's sections
  const errSlot = (p, key) => `<span class="err" id="jb-e-${key}" data-err="${key}" role="alert" ${p[key] && E.show ? "" : "hidden"}>${ic("alert", "xs")}<span>${p[key] ?? ""}</span></span>`;
  const bad = (p, key) => (p[key] && E.show ? `aria-invalid="true" aria-describedby="jb-e-${key}"` : 'aria-invalid="false"');
  const pressed = (on) => `aria-pressed="${on}"`;
  function askWhat(d, p) {
    const v = S.c[2];
    if (v === "a")
      return `
        <label class="fld"><span class="lbl">${T("jobs.brief")}</span>
          <textarea class="field area jb-tall" data-f="brief" data-k="what" maxlength="20000" placeholder="${T("j.brief.ph")}" ${bad(p, "what")}>${esc(brief(d))}</textarea>
          ${errSlot(p, "what")}
          <span class="hint">${T("j.brief.hint")}</span>
        </label>
        <div class="jb-starts" role="group" aria-label="${T("j.starts")}"><span class="t-label">${T("j.starts")}</span>${EXAMPLES.map((id) => `<button type="button" class="chip plain" data-example="${id}">${esc(tx(byId(id).title))}</button>`).join("")}</div>`;
    if (v === "b")
      return `
        <label class="fld"><span class="lbl"><i class="jb-n">a</i>${T("j.q.what")}</span>
          <textarea class="field area jb-short" data-f="what" data-k="what" maxlength="6000" placeholder="${T("j.q.what.ph")}" ${bad(p, "what")}>${esc(d.what)}</textarea>
          ${errSlot(p, "what")}
        </label>
        <label class="fld"><span class="lbl"><i class="jb-n">b</i>${T("j.q.from")}</span>
          <textarea class="field area jb-short" data-f="from" data-k="from" maxlength="6000" placeholder="${T("j.q.from.ph")}">${esc(d.from)}</textarea>
          <span class="hint">${T("j.q.from.hint", { folder: tx(P[d.proj].folder) })}</span>
        </label>
        <label class="fld"><span class="lbl"><i class="jb-n">c</i>${T("j.q.care")}<span class="jb-optional">${T("j.optional")}</span></span>
          <textarea class="field area jb-short" data-f="care" data-k="care" maxlength="6000" placeholder="${T("j.q.care.ph")}">${esc(d.care)}</textarea>
          <span class="hint">${T("j.q.care.hint")}</span>
        </label>`;
    const draft = d.drafted
      ? `
        <label class="fld"><span class="lbl">${T("j.c.draft")}</span>
          <textarea class="field area jb-tall" data-f="brief" data-k="draft" maxlength="20000">${esc(brief(d))}</textarea>
          <span class="hint">${T("j.c.draft.hint")}</span>
        </label>`
      : E.writing
        ? `<div class="working jb-writing" role="status">${working()}<span>${T("j.c.writing", { ai: AI[aiOf(d)] })}</span></div>`
        : "";
    return `
      <label class="fld"><span class="lbl">${T("j.c.sentence")}</span>
        <textarea class="field area jb-short" data-f="sentence" data-k="what" maxlength="600" placeholder="${T("j.c.ph")}" ${bad(p, "what")}>${esc(d.sentence)}</textarea>
        ${errSlot(p, "what")}
      </label>
      <div class="jb-starts"><button type="button" class="btn sm" data-write ${E.writing ? "disabled" : ""}>${ic("sparkles")}${T(d.drafted ? "j.c.again" : "j.c.write")}</button><span class="hint">${T("j.c.cost", { ai: AI[aiOf(d)] })}</span></div>
      ${draft}`;
  }
  function secWhat(d, p) {
    const projects = Object.keys(P).map((k) => `<option value="${k}" ${d.proj === k ? "selected" : ""}>${esc(projName(k))}</option>`).join("");
    const ais = ["default", "chatgpt", "claude"]
      .map((k) => `<button type="button" data-set="ai" data-v="${k}" ${pressed(d.ai === k)}>${k === "default" ? T("j.ai.default", { ai: AI[L.def] }) : AI[k]}${k !== "default" && !L.conn[k] ? `<span class="n">${T("j.ai.off")}</span>` : ""}</button>`)
      .join("");
    return `
      <label class="fld jb-half"><span class="lbl">${T("j.project")}</span>
        <span class="select"><select class="field" data-f="proj" data-k="proj">${projects}</select>${ic("down")}</span>
        <span class="hint">${T("j.project.hint", { folder: tx(P[d.proj].folder) })}</span>
      </label>
      ${askWhat(d, p)}
      <label class="fld jb-half"><span class="lbl">${T("jobs.name")}</span>
        <input class="field" data-f="title" data-k="title" maxlength="120" placeholder="${T("jobs.nameHint")}" value="${esc(d.title)}" ${bad(p, "title")}>
        ${errSlot(p, "title")}
        <span class="hint">${T("j.name.hint")}</span>
      </label>
      <div class="fld" role="group" aria-label="${T("j.ai")}"><span class="lbl">${T("j.ai")}</span>
        <div class="seg jb-seg">${ais}</div>
        <span class="hint">${T(aiGone(d) ? "j.ai.gone" : "j.ai.hint", { ai: AI[aiOf(d)] })}</span>
      </div>`;
  }
  function secWhen(d, p) {
    const s = d.schedule;
    const reps = REPEATS.map((r) => `<button type="button" data-set="repeat" data-v="${r}" ${pressed(s.repeat === r)}>${T(`jobs.repeat.${r}`)}</button>`).join("");
    const days = WEEK.map((w) => `<button type="button" data-day="${w}" ${pressed(s.days.includes(w))} aria-label="${weekday(w)}">${weekday(w, "short")}</button>`).join("");
    const dom = Array.from({ length: 31 }, (_, i) => `<option ${s.day === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("");
    const missed = ["run", "skip"]
      .map((m) => `<label class="jb-radio"><input type="radio" class="radio" name="jb-missed-${d.id ?? "n"}-${p.scope}" data-set="missed" data-v="${m}" data-k="missed-${m}" ${d.missed === m ? "checked" : ""}><span><b>${T(`jobs.missed.${m}`)}</b><small>${T(`j.missed.${m}.d`)}</small></span></label>`)
      .join("");
    return `
      <div class="fld" role="group" aria-label="${T("jobs.repeat")}"><span class="lbl">${T("jobs.repeat")}</span><div class="seg jb-seg">${reps}</div></div>
      ${s.repeat === "weekly" ? `<div class="fld" role="group" aria-label="${T("jobs.days")}"><span class="lbl">${T("jobs.days")}</span><div class="seg jb-seg jb-days" data-k="days">${days}</div>${errSlot(p, "days")}</div>` : ""}
      <div class="jb-inline">
        ${s.repeat === "monthly" ? `<label class="fld"><span class="lbl">${T("jobs.day")}</span><span class="select"><select class="field" data-f="day" data-k="day">${dom}</select>${ic("down")}</span></label>` : ""}
        <label class="fld"><span class="lbl">${T("jobs.time")}</span><input class="field" type="time" required data-f="time" data-k="time" value="${s.time}"></label>
      </div>
      ${s.repeat === "monthly" && s.day > 28 ? `<p class="hint">${T("j.day.short")}</p>` : ""}
      <div class="fld" role="radiogroup" aria-label="${T("jobs.missed")}"><span class="lbl">${T("jobs.missed")}</span><div class="jb-radios">${missed}</div></div>
      <p class="jb-nexts" data-live="nexts">${nextsLine(d)}</p>
      <p class="hint jb-open">${ic("information", "xs")}<span>${T("j.open")} <button type="button" class="link">${T("j.open.link")}</button></span></p>`;
  }
  const nextsLine = (d) => {
    const runs = nextRuns(d.schedule, 3);
    return runs.length ? `<span class="t-label">${T("j.nexts")}</span>${runs.map((r) => `<span class="jb-t">${whenText(r)}</span>`).join("")}` : `<span class="t-label">${T("j.nexts.none")}</span>`;
  };
  function folderField(d, p) {
    const menu = E.folders
      ? `<div class="menu jb-menu" role="menu" aria-label="${T("jobs.output")}">
          <button type="button" class="menu-item" role="menuitem" data-folder="">${ic("folder")}<span>${T("jobs.output.project")}</span></button>
          ${FOLDERS[d.proj].map((f) => `<button type="button" class="menu-item" role="menuitem" data-folder="${f}">${ic("folder")}<span>${f}</span></button>`).join("")}
          <div class="menu-sep"></div>
          <button type="button" class="menu-item" role="menuitem" data-folder="*">${ic("folder-open")}<span>${T("j.folder.else")}</span></button>
        </div>`
      : "";
    const shown = E.outside ? T("j.folder.outside") : d.output || T("jobs.output.project");
    return `
      <div class="fld" role="group" aria-label="${T("jobs.output")}"><span class="lbl">${T(S.c[3] === "a" ? "j.where" : "jobs.output")}</span>
        <div class="field jb-folder" ${E.outside && E.show ? 'aria-invalid="true"' : ""}>
          ${ic("folder")}<span class="truncate grow" title="${esc(shown)}">${esc(shown)}</span>
          ${d.output || E.outside ? `<button type="button" class="iconbtn sm" data-folder="" aria-label="${T("jobs.output.reset")}" title="${T("jobs.output.reset")}">${ic("close")}</button>` : ""}
          <span class="jb-menuwrap"><button type="button" class="btn sm" data-folders data-k="folders" aria-haspopup="menu" aria-expanded="${E.folders}">${T("jobs.output.choose")}</button>${menu}</span>
        </div>
        ${errSlot(p, "folder")}
        <span class="hint">${T("j.where.hint", { project: projName(d.proj) })}</span>
      </div>`;
  }
  const example = (d) => `
    <div class="jb-example" data-live="example">
      <span class="t-label">${T("j.example")}</span>
      <span class="jb-exfile">${fm(d.kind)}<span><b>${esc(fileName(d))}</b><small>${esc(folderText(d))}${d.kind === "auto" ? ` · ${T("j.kind.auto.s")}` : ""}</small></span></span>
    </div>`;
  function secResult(d, p) {
    if (S.c[3] === "b") return `${folderField(d, p)}${example(d)}<p class="hint">${T("jobs.output.d")}</p>`;
    const kinds = KINDS.map(
      (k) => `<label class="jb-kind"><input type="radio" class="sr" name="jb-kind-${d.id ?? "n"}-${p.scope}" data-set="kind" data-v="${k}" data-k="kind-${k}" ${d.kind === k ? "checked" : ""}>${fm(k)}<span>${T(`j.kind.${k}`)}</span></label>`,
    ).join("");
    const naming = ["new", "same"]
      .map((n) => `<label class="jb-radio"><input type="radio" class="radio" name="jb-naming-${d.id ?? "n"}-${p.scope}" data-set="naming" data-v="${n}" data-k="naming-${n}" ${d.naming === n ? "checked" : ""}><span><b>${T(`j.naming.${n}`)}</b><small>${T(`j.naming.${n}.d`)}</small></span></label>`)
      .join("");
    return `
      <div class="fld" role="radiogroup" aria-label="${T("j.kind")}"><span class="lbl">${T("j.kind")}</span><div class="jb-kinds">${kinds}</div></div>
      <div class="fld" role="radiogroup" aria-label="${T("j.naming")}"><span class="lbl">${T("j.naming")}</span><div class="jb-radios">${naming}</div></div>
      ${folderField(d, p)}
      ${example(d)}`;
  }
  /** What the job will do, to read before turning it on, with the trial and the buttons that end the editor. */
  function check(d, o = {}) {
    const p = problems(d);
    const n = Object.keys(p).length;
    const line = (icon, key, k, val) =>
      `<button type="button" class="prow jb-sum" data-goto="${key}">${ic(icon)}<span class="grow"><span class="d">${k}</span><span class="k">${val}</span></span>${ic("right", "xs")}</button>`;
    const nexts = nextRuns(d.schedule, 3).map((r) => whenText(r)).join(" · ");
    const trial =
      E.tried === "running"
        ? `<div class="jb-trial" role="status"><span class="working">${working()}<span>${T("j.try.running")}</span></span><button type="button" class="btn sm" data-open>${T("jobs.try.open")}</button></div>`
        : E.tried === "done"
          ? `<div class="jb-trial" role="status"><span class="jb-st">${tag("ui.tag.check", "act")}<span>${T("j.try.done")}</span></span>
              <span class="jb-exfile">${fm(d.kind)}<span><b>${esc(fileName(d))}</b><small>${esc(folderText(d))}</small></span></span>
              <span class="acts"><button type="button" class="btn sm" data-open>${T("jobs.try.open")}</button><button type="button" class="btn quiet sm" data-try>${T("j.try.again")}</button></span></div>`
          : `<button type="button" class="btn block" data-try>${ic("play")}${T("jobs.try.run")}</button><p class="hint">${T("j.try.hint")}</p>`;
    const missing =
      n && E.show
        ? `<div class="notice sm danger" role="alert">${ic("alert")}<div><b>${T(n === 1 ? "j.missing.1" : "j.missing.n", { n })}</b>${Object.keys(p)
            .map((k) => `<button type="button" class="link" data-goto="${k}">${p[k]}</button>`)
            .join("")}</div></div>`
        : "";
    const done = E.saved ? `<p class="jb-saved" role="status">${ic("check-circle")}<span>${T(d.id ? "j.saved.edit" : "j.saved.new", { when: nexts.split(" · ")[0] ?? "" })}</span></p>` : "";
    return `
      <h4>${T("j.check")}</h4>
      <div class="jb-sums">
        ${line("edit-2", "what", T("jobs.step.what"), `${esc(d.title.trim() || "…")} · ${esc(projName(d.proj))}`)}
        ${line("time", "days", T("jobs.step.when"), `${scheduleText(d.schedule)}<small>${nexts ? `${T("j.nexts")} ${nexts}` : T("j.nexts.none")}</small><small>${T("jobs.missed")}: ${T(`jobs.missed.${d.missed}`).toLowerCase()}</small>`)}
        ${line("folder", "folder", T("jobs.step.result"), `${esc(resultText(d))}<small>${esc(folderText(d))}</small>`)}
        ${line("sparkles", "ai", T("j.ai"), `${aiText(d)}${aiGone(d) ? `<small class="jb-warn">${T("j.ai.off")}</small>` : ""}`)}
      </div>
      <h4>${T("jobs.step.try")}</h4>
      ${trial}
      ${missing}${done}
      ${o.buttons === false ? "" : `<div class="jb-end">${saveButton(d)}</div>`}`;
  }
  const saveButton = (d) => `<button type="button" class="btn primary${E.w === 960 || S.c[1] !== "a" ? "" : " block"}" data-save data-k="save">${T(d.id || E.made ? "jobs.save" : "j.activate")}</button>`;
  const delButton = (d, cls = "danger") => (d.id ? `<button type="button" class="btn ${cls}" data-del>${T("jobs.delete")}</button>` : "");
  const waitNotice = (d) =>
    E.mode === "wait" && aiGone(d)
      ? `<div class="notice need jb-waitnote">${ic("hand")}<div><b>${T("j.wait.title")}</b>${T("j.wait.ai", { ai: AI[aiOf(d)], when: whenText(byId("spese").due) })}
          <div class="acts"><button type="button" class="btn sm primary" data-reconnect>${T("j.wait.again", { ai: AI[aiOf(d)] })}</button><button type="button" class="btn sm" data-goto="ai">${T("j.wait.pick")}</button></div></div></div>`
      : "";
  const SECS = [
    ["what", "j.s.what", "j.s.what.q", secWhat, "edit-2"],
    ["when", "j.s.when", "j.s.when.q", secWhen, "time"],
    ["result", "j.s.result", "j.s.result.q", secResult, "folder"],
  ];

  // ---------------------------------------------------------------- the three shapes of the editor
  const crumb = (d) =>
    `<div class="crumb grow"><button type="button" class="link quiet" data-close>${T("ui.jobs")}</button><span class="sep">/</span><b class="truncate">${esc(d.id ? d.title : T("jobs.new"))}</b></div>`;
  // 1A: one page. The sections one under the other, and what the job will do in the flat panel on the right.
  function shapePage(d, p) {
    const secs = SECS.map(
      ([id, name, , fn], i) => `<section class="jb-sec" data-sec="${id}"><h3><span class="jb-num">${i + 1}</span>${T(name)}</h3><div class="jb-fields">${fn(d, p)}</div></section>`,
    ).join("");
    return {
      bar: `${crumb(d)}${delButton(d, "quiet danger sm")}`,
      body: `<div class="jb-ed"><div class="jb-lay"><div class="jb-form"><div class="jb-formcol">${waitNotice(d)}${secs}</div></div><aside class="sidepanel jb-check" data-sec="check" data-live="check" aria-label="${T("j.check")}">${check(d)}</aside></div></div>`,
    };
  }
  // 1B: one step at a time. A job being changed opens on the last step, where every line leads to its step.
  function shapeSteps(d, p) {
    const last = E.step === 3;
    const [id, , q, fn] = SECS[E.step] ?? [];
    const dots = [0, 1, 2, 3].map((i) => `<button type="button" class="jb-dot${i === E.step ? " on" : ""}${i < E.step ? " done" : ""}" data-step="${i}" aria-label="${T("j.step", { n: i + 1 })}: ${T(i === 3 ? "j.check" : SECS[i][1])}" ${i === E.step ? 'aria-current="step"' : ""}></button>`).join("");
    return {
      bar: `${crumb(d)}${delButton(d, "quiet danger sm")}`,
      body: `
        <div class="jb-ed steps"><div class="jb-stepcol">
          <div class="jb-prog"><span class="t-label">${T("j.step", { n: E.step + 1 })} ${T("j.of")} 4</span><span class="jb-dots">${dots}</span></div>
          ${waitNotice(d)}
          ${
            last
              ? `<h2 class="t-title">${T("j.check.q")}</h2><div class="jb-check inline nohead" data-sec="check" data-live="check">${check(d, { buttons: false })}</div>`
              : `<h2 class="t-title">${T(q)}</h2><section class="jb-sec" data-sec="${id}"><div class="jb-fields">${fn(d, p)}</div></section>`
          }
          <div class="jb-stepfoot">
            ${E.step > 0 ? `<button type="button" class="btn" data-step="${E.step - 1}">${T("ui.back")}</button>` : ""}
            <span class="grow"></span>
            ${last ? saveButton(d) : `<button type="button" class="btn primary" data-step="${E.step + 1}" data-k="next">${T("ui.next")}${ic("arrow-right")}</button>`}
          </div>
        </div></div>`,
    };
  }
  // 1C: the dialog of today, with its steps on the left.
  function shapeDialog(d, p) {
    const subs = [d.title.trim() || "…", scheduleText(d.schedule), resultText(d), T("jobs.step.try.d")];
    const names = ["jobs.step.what", "jobs.step.when", "jobs.step.result", "jobs.step.try"];
    const icons = ["edit-2", "time", "folder", "play"];
    const wrong = (i) => E.show && Object.keys(p).some((k) => STEP_OF[k] === i);
    const steps = names
      .map(
        (n, i) => `<li><button type="button" class="jb-stepbtn${E.step === i ? " on" : ""}" data-step="${i}" ${E.step === i ? 'aria-current="step"' : ""}><b>${ic(icons[i])}${T(n)}${wrong(i) ? `<span class="dot jb-errdot"></span><span class="sr">${T("j.haserr")}</span>` : ""}</b><span class="truncate" data-live="sub${i}">${esc(subs[i])}</span></button></li>`,
      )
      .join("");
    const [id, , , fn] = SECS[E.step] ?? [];
    const form = E.step === 3 ? `<div class="jb-check inline" data-sec="check" data-live="check">${check(d, { buttons: false })}</div>` : `<section class="jb-sec" data-sec="${id}"><div class="jb-fields">${waitNotice(d)}${fn(d, p)}</div></section>`;
    return {
      bar: "",
      body: listBody(),
      over: `
        <div class="dialog jb-dialog" role="dialog" aria-modal="true" aria-label="${T(d.id ? "jobs.edit" : "jobs.new")}">
          <div class="dialog-head"><h3>${T(d.id ? "jobs.edit" : "jobs.new")}</h3><button type="button" class="iconbtn" data-close aria-label="${T("ui.cancel")}">${ic("close")}</button></div>
          <div class="jb-dbody"><ol class="jb-steplist">${steps}</ol><div class="jb-dform">${form}</div></div>
          <div class="dialog-foot jb-dfoot">
            ${d.id ? delButton(d) : E.step > 0 ? `<button type="button" class="btn" data-step="${E.step - 1}">${T("ui.back")}</button>` : ""}
            <span class="grow"></span>
            ${!d.id && E.step < 3 ? `<button type="button" class="btn primary" data-step="${E.step + 1}" data-k="next">${T("ui.next")}${ic("arrow-right")}</button>` : saveButton(d)}
          </div>
        </div>`,
    };
  }
  const confirmBox = () => `
    <div class="dialog sm" role="alertdialog" aria-modal="true" aria-label="${T("jobs.deleteConfirm")}">
      <div class="dialog-head"><h3>${T("jobs.deleteConfirm")}</h3></div>
      <div class="dialog-body"><p>${T("jobs.deleteDetail")}</p></div>
      <div class="dialog-foot"><button type="button" class="btn" data-confirm="no" data-k="no">${T("ui.cancel")}</button><button type="button" class="btn danger fill" data-confirm="yes">${T("jobs.delete")}</button></div>
    </div>`;
  function renderEditor() {
    const d = E.d;
    const p = { ...problems(d), scope: "ed" };
    const shape = { a: shapePage, b: shapeSteps, c: shapeDialog }[S.c[1]](d, p);
    const h = E.w === 960 ? 720 : 860;
    const over = E.confirm ? confirmBox() : shape.over;
    $("#jb-editor").innerHTML = R3.stage(E.w, R3.win({ w: E.w, h, nav: "jobs", jobsDot: true, bar: shape.bar, body: shape.body, over, cls: `jb-shape-${S.c[1]}` }));
    R3.press($("#jb-ed-w"), String(E.w));
    R3.press($("#jb-ed-mode"), E.mode);
    $("#jb-ed-cap").textContent = `${T(`j.cap.${E.mode}`)} ${T(`j.cap.shape.${S.c[1]}`)}`;
  }
  // The section of a choice, alone, with the same draft as the editor above it.
  function renderDemos() {
    const d = E.d;
    const p = { ...problems(d), scope: "demo" };
    $("#jb-demo-what").innerHTML = `<div class="jb-demo jb-sec" data-sec="what"><div class="jb-fields">${askWhat(d, p)}</div></div>`;
    $("#jb-demo-result").innerHTML = `<div class="jb-demo jb-sec" data-sec="result"><div class="jb-fields">${secResult(d, p)}</div></div>`;
  }
  // How to find the same control again after a scene is drawn again.
  const ATTRS = ["k", "set", "v", "day", "step", "goto", "example", "folder", "job"];
  function selOf(el) {
    const own = (x) => ATTRS.filter((a) => x.dataset[a] !== undefined).map((a) => `[data-${a}="${CSS.escape(x.dataset[a])}"]`).join("");
    const flags = ["toggle", "skip", "edit", "other", "reconnect", "save", "try", "del", "write", "folders", "close", "new", "open"].filter((a) => el.dataset[a] !== undefined).map((a) => `[data-${a}]`).join("");
    const row = el.closest("[data-job]");
    const self = own(el) + flags;
    return self ? `${row && row !== el ? `${own(row)} ` : ""}${self}` : null;
  }
  /** Runs a drawing function and puts the focus back on the same control of the same scene. */
  function keep(draw, focusKey) {
    const a = document.activeElement;
    const scene = a?.closest?.("#jb-editor, #jb-demo-what, #jb-demo-result, #jb-list");
    const sel = focusKey ? `[data-k="${focusKey}"]` : a && scene ? selOf(a) : null;
    draw();
    R3.fitAll();
    const into = focusKey ? $("#jb-editor") : scene && $(`#${scene.id}`);
    if (sel && into) $(sel, into)?.focus({ preventScroll: true });
  }
  const redraw = (focusKey) =>
    keep(() => {
      renderEditor();
      renderDemos();
    }, focusKey);
  // While someone types, only what depends on the text is drawn again, so the field keeps the caret.
  function live(from) {
    const d = E.d;
    const p = problems(d);
    for (const el of $$("#lavori [data-live='check']")) el.innerHTML = check(d, { buttons: el.classList.contains("sidepanel") });
    for (const el of $$("#lavori [data-live='example']")) el.outerHTML = example(d);
    for (const el of $$("#lavori [data-live='nexts']")) el.innerHTML = nextsLine(d);
    [d.title.trim() || "…", scheduleText(d.schedule), resultText(d)].forEach((s, i) => {
      const el = $(`#lavori [data-live='sub${i}']`);
      if (el) el.textContent = s;
    });
    for (const el of $$("#lavori [data-err]")) {
      const msg = p[el.dataset.err];
      el.hidden = !(msg && E.show);
      if (msg) el.lastElementChild.textContent = msg;
    }
    for (const el of $$("#lavori [data-f]")) {
      const k = { brief: "what", what: "what", sentence: "what", title: "title" }[el.dataset.f];
      if (k) el.setAttribute("aria-invalid", String(Boolean(p[k] && E.show)));
      // The same field in the other scene follows what is typed here.
      if (el !== from && el.dataset.f === from?.dataset.f && el.value !== from.value) el.value = from.value;
    }
    const title = $$("#lavori [data-f='title']");
    for (const el of title) if (el !== from && el.value !== d.title) el.value = d.title;
    const crumbName = $("#jb-editor .crumb b");
    if (crumbName && d.id) crumbName.textContent = d.title;
  }

  // ---------------------------------------------------------------- what the scenes answer to
  function onInput(e) {
    const el = e.target.closest("[data-f]");
    if (!el) return;
    const d = E.d;
    const f = el.dataset.f;
    E.saved = false;
    if (f === "brief") {
      // One box: the text is the request. Its first line stays the "what" that names the job.
      const [first, ...rest] = el.value.split("\n");
      Object.assign(d, { what: first, from: rest.join("\n"), care: "" });
    } else if (f === "time") {
      if (el.value) d.schedule.time = el.value;
    } else if (f === "day") d.schedule.day = Number(el.value);
    else if (f === "proj") {
      // A folder picked in the old project isn't one of the new project's: the choice starts over.
      Object.assign(d, { proj: el.value, output: "" });
      E.outside = false;
    } else d[f] = el.value;
    if (f === "sentence") d.drafted = false;
    if (f === "title") d.auto = false;
    if (d.auto && ["what", "brief", "sentence"].includes(f)) d.title = suggest(f === "sentence" ? d.sentence : d.what);
    if (f === "proj" || f === "day" || (f === "sentence" && $("#lavori [data-f='brief']"))) redraw();
    else live(el);
  }
  function goto(key) {
    const sec = { what: "what", title: "what", ai: "what", days: "when", folder: "result" }[key] ?? key;
    if (S.c[1] !== "a") {
      E.step = { what: 0, when: 1, result: 2 }[sec];
      redraw();
    }
    const k = { what: "what", title: "title", days: "days", folder: "folders" }[key];
    const target = (k && $(`#jb-editor [data-k="${k}"]`)) || $(`#jb-editor [data-sec="${sec}"]`);
    target?.scrollIntoView({ block: "nearest" });
    (target?.matches("[data-k='days']") ? $("button", target) : target)?.focus?.({ preventScroll: true });
  }
  function save() {
    const p = problems(E.d);
    const keys = Object.keys(p);
    E.show = keys.length > 0;
    E.saved = !keys.length;
    if (E.saved) E.made = true;
    if (!keys.length && E.mode === "error") E.mode = "new";
    redraw();
    if (keys.length) goto(keys[0]);
    return !keys.length;
  }
  function tryIt() {
    if (!save()) return;
    E.saved = false;
    E.tried = "running";
    redraw();
    later(2600, () => {
      E.tried = "done";
      live();
    });
  }
  function resolve(j, ai) {
    // The job runs at once with the AI chosen, and keeps it for the later runs (#480).
    Object.assign(j, { wait: null, ai, last: { at: NOW, st: "run" } });
    L.menu = null;
  }
  function onClick(e) {
    const t = e.target;
    const has = (sel) => t.closest(sel);
    const list = has("#jb-list");
    const row = has("[data-job]");
    const job = row && L.jobs.find((j) => j.id === row.dataset.job);
    const d = E.d;
    // ---- the list
    if (list && job) {
      if (has("[data-toggle]")) job.on = !job.on;
      else if (has("[data-skip]")) job.skip = !job.skip;
      else if (has("[data-reconnect]")) {
        L.conn[job.ai] = true;
        resolve(job, job.ai);
      } else if (has("[data-other]")) L.menu = L.menu === job.id ? null : job.id;
      else if (has("[data-use]")) {
        if (has("[data-use]").getAttribute("aria-disabled") === "true") return;
        resolve(job, has("[data-use]").dataset.use);
      } else if (has("[data-edit]")) return openEditor(job);
      else return;
      return keep(renderList);
    }
    if (list && has("[data-new]")) return openEditor(null);
    if (list && L.menu) {
      L.menu = null;
      return keep(renderList);
    }
    // ---- the editor and the two demos
    if (!has("#jb-editor, #jb-demo-what, #jb-demo-result")) return;
    const set = has("[data-set]");
    if (E.confirm) {
      const c = has("[data-confirm]");
      if (!c) return;
      E.confirm = false;
      if (c.dataset.confirm === "yes") setMode("new");
      return redraw();
    }
    if (set && set.tagName === "BUTTON") {
      const { set: k, v } = set.dataset;
      if (k === "repeat") d.schedule.repeat = v;
      else d[k] = v;
      return redraw();
    }
    if (has("[data-day]")) {
      const n = Number(has("[data-day]").dataset.day);
      const days = d.schedule.days;
      d.schedule.days = days.includes(n) ? days.filter((x) => x !== n) : [...days, n];
      return redraw();
    }
    if (has("[data-example]")) {
      const j = byId(has("[data-example]").dataset.example);
      Object.assign(d, { what: tx(j.what), from: tx(j.from), care: tx(j.care) });
      if (d.auto) d.title = tx(j.title);
      return redraw("what");
    }
    if (has("[data-write]")) {
      if (!d.sentence.trim()) {
        E.show = true;
        return redraw("what");
      }
      E.writing = true;
      d.drafted = false;
      redraw();
      later(1800, () => {
        // The draft a model would write from the sentence: here, the texts of the nearest example.
        const j = byId(d.id ?? "offerte");
        E.writing = false;
        Object.assign(d, { drafted: true, what: d.sentence.trim().replace(/\.?$/, "."), from: tx(j.from), care: tx(j.care) });
        redraw();
      });
      return;
    }
    if (has("[data-folders]")) {
      E.folders = !E.folders;
      return redraw();
    }
    if (has("[data-folder]")) {
      const f = has("[data-folder]").dataset.folder;
      // "Another folder" stands for the system's folder window, and here picks one outside the project.
      E.outside = f === "*";
      if (f !== "*") d.output = f;
      E.show = E.show || E.outside;
      E.folders = false;
      return redraw("folders");
    }
    if (E.folders) {
      E.folders = false;
      return redraw();
    }
    if (has("[data-step]")) {
      E.step = Number(has("[data-step]").dataset.step);
      return redraw();
    }
    if (has("[data-goto]")) return goto(has("[data-goto]").dataset.goto);
    if (has("[data-save]")) return void save();
    if (has("[data-try]")) return tryIt();
    if (has("[data-del]")) {
      E.confirm = true;
      return redraw("no");
    }
    if (has("[data-reconnect]")) {
      L.conn[aiOf(d)] = true;
      return redraw();
    }
    if (has("[data-close]")) {
      setMode("new");
      return redraw();
    }
  }
  function onChange(e) {
    const el = e.target.closest("input[data-set]");
    if (!el || !el.checked) return;
    E.d[el.dataset.set] = el.dataset.v;
    redraw();
  }
  function openEditor(job) {
    setMode("new");
    if (job) {
      E.mode = job.wait === "ai" ? "wait" : "edit";
      E.d = draftOf(job);
      E.step = S.c[1] === "b" ? 3 : 0;
    }
    redraw();
    $("#jb-editor-block").scrollIntoView({ block: "start" });
  }

  // ---------------------------------------------------------------- the part
  const segBar = (id, label, opts) =>
    `<div class="seg scrolly" role="group" id="${id}" data-t-attr="aria-label:${label}">${opts.map(([v, key]) => `<button type="button" data-v="${v}" ${key ? `data-t="${key}"` : ""}>${key ? "" : v}</button>`).join("")}</div>`;
  R3.part({
    id: "jobs",
    mount() {
      const sec = $("#lavori");
      sec.innerHTML = `
        <header>
          <h2 class="t-title" data-t="j.title"></h2>
          <p data-t="j.lede"></p>
        </header>

        <div class="pg-block">
          <h3 class="t-heading" data-t="j.list"></h3>
          <p data-t="j.list.p"></p>
          <div class="pg-bar">
            ${segBar("jb-list-w", "pg.width", [["1440"], ["960"]])}
            ${segBar("jb-list-c", "j.list.content", [["jobs", "j.list.jobs"], ["empty", "j.list.empty"]])}
          </div>
          <div id="jb-list"></div>
          <p class="pg-cap" data-t="j.list.cap"></p>
        </div>

        <div class="pg-block">
          <h3 class="t-heading" data-t="j.waitb"></h3>
          <p data-t="j.waitb.p"></p>
          <div class="pg-grid jb-waitgrid" id="jb-wait"></div>
        </div>

        ${R3.choice(
          1,
          "abc",
          `<div id="jb-editor-block">
            <div class="pg-bar">
              ${segBar("jb-ed-mode", "j.mode", [["new", "j.mode.new"], ["edit", "j.mode.edit"], ["error", "j.mode.error"], ["wait", "j.mode.wait"], ["tried", "j.mode.tried"]])}
              ${segBar("jb-ed-w", "pg.width", [["1440"], ["960"]])}
            </div>
            <div id="jb-editor"></div>
            <p class="pg-cap" id="jb-ed-cap" aria-live="polite"></p>
          </div>`,
        )}
        ${R3.choice(2, "abc", `<div class="pg-demo" id="jb-demo-what"></div><p class="pg-cap" data-t="j.demo.cap"></p>`)}
        ${R3.choice(3, "ab", `<div class="pg-demo" id="jb-demo-result"></div><p class="pg-cap" data-t="j.demo3.cap"></p>`)}

        <div class="pg-block">
          <h3 class="t-heading" data-t="j.kept"></h3>
          <p data-t="j.kept.p"></p>
          <div class="pg-tablewrap" tabindex="0" role="region" data-t-attr="aria-label:j.kept"><table class="tbl" id="jb-kept" role="table"></table></div>
        </div>

        <div class="pg-block">
          <h3 class="t-heading" data-t="pg.settled"></h3>
          <ul class="pg-changes">${[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<li data-t="j.d.${i}"></li>`).join("")}</ul>
        </div>`;
      sec.addEventListener("click", onClick);
      sec.addEventListener("input", onInput);
      sec.addEventListener("change", onChange);
      sec.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (L.menu || E.folders || E.confirm) {
          L.menu = null;
          E.folders = false;
          E.confirm = false;
          renderList();
          redraw();
        }
      });
      R3.seg("#jb-list-w", (v) => {
        L.w = Number(v);
        renderList();
      });
      R3.seg("#jb-list-c", (v) => {
        L.content = v;
        renderList();
      });
      R3.seg("#jb-ed-w", (v) => {
        E.w = Number(v);
        redraw();
      });
      R3.seg("#jb-ed-mode", (v) => {
        setMode(v);
        redraw();
      });
    },
    chosen(n) {
      // A job being changed opens on the last step only in the step-by-step shape.
      if (n === 1 && (E.mode === "edit" || E.mode === "wait")) E.step = S.c[1] === "b" ? 3 : 0;
    },
    render() {
      // The texts of a job being changed follow the page's language while nobody has typed in them.
      if (E.d.id && !E.touched) E.d = { ...draftOf(byId(E.d.id)), ai: E.d.ai, schedule: E.d.schedule, missed: E.d.missed, kind: E.d.kind, naming: E.d.naming };
      $("#jb-kept").innerHTML = `<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">${T("j.kept.h1")}</th><th scope="col" role="columnheader">${T("j.kept.h2")}</th></tr></thead><tbody role="rowgroup">${Array.from({ length: 12 }, (_, i) => `<tr role="row"><td role="cell">${T(`j.kept.${i + 1}.a`)}</td><td role="cell">${T(`j.kept.${i + 1}.b`)}</td></tr>`).join("")}</tbody>`;
      renderList();
      renderWait();
      renderEditor();
      renderDemos();
    },
  });
  // Typing in a job being changed keeps its texts when the language switches.
  document.addEventListener("input", (e) => e.target.closest?.("#lavori [data-f]") && (E.touched = true));
})();
