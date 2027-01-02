// Settings (#121): what is wrong today, the structure of choice 4, the window with Settings open in the three places
// of choice 5, and what choice 6 removes. Every page is built from groups of rows, so the four bigger pages of 4B are
// the same groups stacked on fewer pages. The scene's own state is the object `st` below, and the scene is drawn again
// from it. None of this is app code.
(() => {
  const { $, $$, T, esc, ic, logo, fmark, lights, USER, S } = R3;

  // ---------------------------------------------------------------- what the app knows (shared/model.ts)
  const LEVELS = ["beginner", "intermediate", "advanced", "expert"];
  const SECTION_LEVEL = { skills: "beginner", quick: "beginner", jobs: "intermediate", board: "intermediate" };
  const SECTION_ICON = { skills: "magic-2", quick: "pencil", jobs: "calendar", board: "task" };
  const USED_GB = 0.8;

  // ---------------------------------------------------------------- the scene's state
  const st = {
    page: "general", w: 1440, update: "ok", tip: null, diagStays: false,
    lang: "system", theme: "system", size: "normal",
    login: true, shows: "menubar", stay: true,
    name: USER, role: null, notes: "", saved: false,
    acc: { chatgpt: true, claude: false }, key: "", keySaved: null, defaultAi: "chatgpt",
    fewer: false, prev: "full",
    level: "intermediate", sec: {}, suggest: true,
    notify: true, nt: { need: "normal", fail: "normal", done: "off" },
    keep: "90", limit: "5", debug: false,
  };
  // Today's Settings, for the drawing of what is wrong: the Expert level, so Avanzate shows.
  const TODAY = { ...st, level: "expert", acc: { ...st.acc }, nt: { ...st.nt }, sec: {} };
  const sectionOn = (s, key) => s.sec[key] ?? LEVELS.indexOf(s.level) >= LEVELS.indexOf(SECTION_LEVEL[key]);

  // ---------------------------------------------------------------- rows and controls
  // c is what a group is drawn for: { s: the state, id: a prefix for the ids, today: the 0.3 drawing, pin: its marks }.
  const pin = (c, n) => (c.pin ? `<span class="st-pin" aria-hidden="true">${n}</span>` : "");
  const rows = (...r) => `<div class="st-rows">${r.join("")}</div>`;
  const row = (c, key, o) => `
    <div class="srow${o.off ? " st-off" : ""}${o.cls ? ` ${o.cls}` : ""}">
      ${o.icon ?? ""}
      <span class="grow"><span class="k" id="${c.id}-${key}">${o.k}</span>${o.d ? `<span class="d">${o.d}</span>` : ""}${o.more ?? ""}</span>
      ${o.ctl ?? ""}
    </div>`;
  const sw = (c, key, on, off = false) =>
    `<button type="button" class="switch" role="switch" aria-checked="${on}" aria-labelledby="${c.id}-${key.replace(":", "-")}" data-sw="${key}" data-k="sw:${key}"${off ? " disabled" : ""}></button>`;
  const seg = (c, key, value, opts, off = false) =>
    `<div class="seg" role="group" aria-labelledby="${c.id}-${key}" data-seg="${key}">${opts
      .map(
        ([v, label]) =>
          `<button type="button" data-v="${v}" data-k="seg:${key}:${v}" aria-pressed="${v === value}"${off ? " disabled" : ""}>${label}</button>`,
      )
      .join("")}</div>`;
  const opts = (prefix, values) => values.map((v) => [v, T(`${prefix}.${v}`)]);

  // ---------------------------------------------------------------- the groups
  const G = {
    look(c) {
      const langs = [["system", T("s.lang.system")], ["en", "English"], ["it", "Italiano"]];
      const select = `<span class="select st-sel"><select class="field" aria-labelledby="${c.id}-lang" data-f="lang" data-k="f:lang">${langs
        .map(([v, l]) => `<option value="${v}"${v === c.s.lang ? " selected" : ""}>${l}</option>`)
        .join("")}</select>${ic("down")}</span>`;
      return rows(
        row(c, "lang", { k: T("s.lang"), ctl: select }),
        row(c, "theme", { k: T("s.theme"), ctl: seg(c, "theme", c.s.theme, opts("s.theme", ["light", "dark", "system"])) }),
        row(c, "size", { k: T("s.size"), d: T("s.size.d"), ctl: seg(c, "size", c.s.size, opts("s.size", ["small", "normal", "large"])) }),
      );
    },
    startup(c) {
      const s = c.s;
      return (
        rows(
          row(c, "login", { k: T("s.login"), d: c.today ? T("s.login.d") : "", ctl: sw(c, "login", s.login) }),
          row(c, "shows", {
            k: T("s.shows"), off: !s.login,
            ctl: seg(c, "shows", s.shows, opts("s.shows", ["menubar", "window"]), !s.login),
          }),
          row(c, "stay", { k: T("s.stay"), d: T(c.today ? "s.stay.d.today" : "s.stay.d"), ctl: sw(c, "stay", s.stay) }),
        ) + (c.today ? "" : `<p class="notice sm st-note">${ic("information")}<span>${T("s.startup.note")}</span></p>`)
      );
    },
    profile(c) {
      const s = c.s;
      return `
        <p class="st-lede">${T("s.you.sub")}</p>
        <div class="st-form">
          <div class="fld"><label for="${c.id}-f-name">${T("s.you.name")}</label>
            <input class="field" id="${c.id}-f-name" data-f="name" data-k="f:name" autocomplete="off" value="${esc(s.name)}"></div>
          <div class="fld"><label for="${c.id}-f-role">${T("s.you.work")}</label>
            <input class="field" id="${c.id}-f-role" data-f="role" data-k="f:role" autocomplete="off" placeholder="${esc(T("s.you.work.hint"))}" value="${esc(s.role ?? T("s.you.work.v"))}"></div>
          <div class="fld"><label for="${c.id}-f-notes">${T("s.you.notes")}</label>
            <textarea class="field area" id="${c.id}-f-notes" rows="4" data-f="notes" data-k="f:notes" placeholder="${esc(T("s.you.notes.hint"))}">${esc(s.notes)}</textarea></div>
          <div class="st-save">
            <button type="button" class="btn primary" data-act="save" data-k="act:save">${T("s.you.save")}</button>
            <span class="st-saved" role="status"${s.saved ? "" : " hidden"}>${ic("check-circle")}<span>${T("s.you.saved")}</span></span>
          </div>
        </div>`;
    },
    accounts(c) {
      const s = c.s;
      const account = (id, name, cli) => {
        const on = s.acc[id];
        const state = on
          ? `<span class="d st-state">${ic("check-circle")}<span>${T("s.acc.on")} · ${T(`s.acc.via.${cli}`)}</span>
               <button type="button" class="link quiet" data-act="tip:other" data-k="act:update:${id}" aria-label="${esc(T("s.acc.updateFor", { cli: cli === "codex" ? "Codex" : "Claude Code" }))}">${T("s.acc.update")}</button></span>`
          : `<span class="d">${T("s.acc.off")}. ${T(`s.acc.${id}.d`)}</span>`;
        const label = T(on ? "s.acc.signOutOf" : "s.acc.signInTo", { name });
        return row(c, `acc-${id}`, {
          k: T(`s.acc.${id}`), more: state,
          ctl: `<button type="button" class="btn" data-act="sign:${id}" data-k="act:sign:${id}" aria-label="${esc(label)}">${T(on ? "s.acc.signOut" : "s.acc.signIn")}</button>`,
        });
      };
      const key = s.keySaved
        ? `<span class="st-key"><span class="st-state">${ic("check-circle")}<span>${T("s.acc.key.saved", { last4: esc(s.keySaved) })}</span></span>
             <button type="button" class="btn" data-act="key:remove" data-k="act:key">${T("s.acc.key.remove")}</button></span>`
        : `<span class="st-key"><input class="field" type="password" data-f="key" data-k="f:key" autocomplete="off" spellcheck="false" placeholder="sk-…" aria-label="${esc(T("s.acc.key.label"))}" value="${esc(s.key)}">
             <button type="button" class="btn" data-act="key:use" data-k="act:key">${T("s.acc.key.use")}</button></span>`;
      const connected = [
        s.acc.chatgpt && ["chatgpt", "ChatGPT"],
        s.acc.claude && ["claude", "Claude"],
        s.keySaved && ["key", T("s.acc.key.short")],
      ].filter(Boolean);
      const current = connected.some(([v]) => v === s.defaultAi) ? s.defaultAi : connected[0]?.[0];
      return (
        `<p class="st-lede">${T("s.acc.sends")} <button type="button" class="link" data-act="tip:other" data-k="act:privacy">${T("s.acc.privacy")}</button></p>` +
        rows(
          account("chatgpt", "ChatGPT", "codex"),
          account("claude", "Claude", "claude"),
          row(c, "key", { k: T("s.acc.key"), d: T("s.acc.key.d"), ctl: key }),
          // As today: the default AI is a choice only with two or more connected.
          connected.length > 1
            ? row(c, "defaultAi", { k: T("s.acc.default"), d: T("s.acc.default.d"), ctl: seg(c, "defaultAi", current, connected) })
            : "",
        )
      );
    },
    questions(c) {
      return rows(row(c, "fewer", { k: T("s.fewer"), d: T("s.fewer.d"), ctl: sw(c, "fewer", c.s.fewer) }));
    },
    preview(c) {
      const file = (kind, n) => `<div class="frow">${fmark(kind)}<b>${T(`s.pv.f${n}`)}</b><em>${T("ui.open")}</em></div>`;
      const drawing = {
        full: `${file("docx", 1)}<div class="sheet"><i class="h"></i><i></i><i></i><i class="s"></i><i></i><i></i><i class="s"></i></div>`,
        recap: file("docx", 1) + file("xlsx", 2) + file("pptx", 3),
        none: `<div class="frow">${ic("folder")}<b>${T("s.pv.files")}</b><em>${T("s.pv.folder")}</em></div>`,
      };
      const card = (v) => `
        <div class="choice">
          <div class="st-pv" aria-hidden="true"><div class="ans">${"<i></i>".repeat(9)}</div><div class="files">${drawing[v]}</div></div>
          <label><input class="sr" type="radio" name="${c.id}-prev" value="${v}" data-k="prev:${v}"${c.s.prev === v ? " checked" : ""}><b>${T(`s.pv.${v}`)}</b></label>
          <p>${T(`s.pv.${v}.d`)}</p>
        </div>`;
      return `
        <p class="st-lede">${T("s.pv.sub")}</p>
        <div class="st-prev" role="radiogroup" aria-label="${esc(T("s.g.preview"))}">${["full", "recap", "none"].map(card).join("")}</div>`;
    },
    level(c) {
      const card = (v) => `
        <div class="choice">
          <label><input class="sr" type="radio" name="${c.id}-level" value="${v}" data-k="level:${v}"${c.s.level === v ? " checked" : ""}><b>${T(`s.lv.${v}`)}</b></label>
          <p>${T(`s.lv.${v}.d`)}</p>
        </div>`;
      return `
        <p class="st-lede">${T("s.lv.sub")}</p>
        <div class="st-levels" role="radiogroup" aria-label="${esc(T("s.g.level"))}">${LEVELS.map(card).join("")}</div>`;
    },
    sections(c) {
      const s = c.s;
      const section = (key) =>
        row(c, `sec-${key}`, {
          icon: ic(SECTION_ICON[key]), k: T(`s.sec.${key}`),
          d: SECTION_LEVEL[key] === "beginner" ? "" : T("s.sec.from", { level: T(`s.lv.${SECTION_LEVEL[key]}`) }),
          ctl: sw(c, `sec:${key}`, sectionOn(s, key)),
        });
      return rows(
        row(c, "sec-work", { icon: ic("folder"), k: T("s.sec.work"), d: T("s.sec.always"), ctl: sw(c, "sec:work", true, true) }),
        ...Object.keys(SECTION_LEVEL).map(section),
        c.c6 === "a"
          ? ""
          : row(c, "sec-agents", { off: true, icon: ic("robot"), k: T("s.sec.agents"), d: T("s.sec.agents.d"), ctl: `<span class="st-lock">${ic("lock")}</span>` }),
        row(c, "suggest", { icon: ic("sparkles"), k: T("s.suggest"), d: T("s.suggest.d"), ctl: sw(c, "suggest", s.suggest) }),
      );
    },
    notify(c) {
      const s = c.s;
      const values = opts("s.nt", ["off", "quiet", "normal"]);
      const MARK = { need: "hand", fail: "alert", done: "check-circle" };
      const kind = (k) =>
        row(c, `nt-${k}`, {
          cls: "st-kind", off: !s.notify, k: T(`s.nt.${k}`),
          // Today's rows have no mark and no second line.
          icon: c.today ? "" : `<span class="st-mark ${k}">${ic(MARK[k])}</span>`,
          d: c.today ? "" : T(`s.nt.${k}.d`),
          ctl: seg(c, `nt-${k}`, s.nt[k], values, !s.notify),
        });
      return (
        rows(row(c, "notify", { k: T("s.nt"), d: T("s.nt.d"), ctl: sw(c, "notify", s.notify) }), ...["need", "fail", "done"].map(kind)) +
        `<p class="st-fine">${T("s.nt.note")}</p>`
      );
    },
    versions(c) {
      const s = c.s;
      const max = s.limit === "none" ? null : `${s.limit} GB`;
      const meter = max
        ? `<span class="meter" role="meter" aria-labelledby="${c.id}-space" aria-valuemin="0" aria-valuemax="${s.limit}" aria-valuenow="${USED_GB}"><i style="width:${Math.min(100, (USED_GB / Number(s.limit)) * 100)}%"></i></span>`
        : "";
      return (
        rows(
          row(c, "space", {
            k: T("s.vs.space"), d: max ? T("s.vs.used", { max }) : T("s.vs.usedNoMax"), more: meter,
            ctl: `<button type="button" class="btn" data-act="tip:free" data-k="act:free">${T("s.vs.free")}</button>`,
          }),
          row(c, "keep", { k: T("s.vs.keep"), d: T("s.vs.keep.d"), ctl: seg(c, "keep", s.keep, [["30", T("s.vs.30")], ["90", T("s.vs.90")], ["365", T("s.vs.365")], ["ever", T("s.vs.ever")]]) }),
          row(c, "limit", { k: T("s.vs.limit"), d: T("s.vs.limit.d"), ctl: seg(c, "limit", s.limit, [["1", "1 GB"], ["5", "5 GB"], ["20", "20 GB"], ["none", T("s.vs.nolimit")]]) }),
        ) + `<p class="st-fine">${T("s.vs.note")}</p>`
      );
    },
    diag(c) {
      const s = c.s;
      // At Expert level, and for as long as the log is on, so the switch never hides while it has something to turn off.
      if (!c.today && s.level !== "expert" && !s.debug && !s.diagStays) return "";
      return (
        rows(row(c, "debug", { k: T("s.dg.debug") + pin(c, 2), d: T("s.dg.debug.d"), ctl: sw(c, "debug", s.debug) })) +
        `<div class="st-btns">
           <button type="button" class="btn" data-act="tip:other" data-k="act:log">${ic("folder-open")}${T("s.dg.open")}</button>
           <button type="button" class="btn" data-act="tip:other" data-k="act:export">${ic("download-2")}${T("s.dg.export")}</button>
         </div>`
      );
    },
    reset(c) {
      const app = row(c, "reset", {
        k: T("s.rs.app"), d: T("s.rs.app.d"),
        ctl: `<button type="button" class="btn danger" data-act="tip:reset" data-k="act:reset">${T("s.rs.app.btn")}</button>`,
      });
      // 6C keeps the row that only sends you to Projects. Otherwise it is one line of text.
      if (c.c6 !== "c") return rows(app) + `<p class="st-fine">${T("s.rs.one.line")}</p>`;
      return rows(
        app,
        row(c, "resetOne", {
          k: T("s.rs.one"), d: T("s.rs.one.d"),
          ctl: `<button type="button" class="btn" data-act="tip:other" data-k="act:resetOne">${T("s.rs.one.btn")}</button>`,
        }),
      );
    },
    about(c) {
      const ready = c.s.update === "ready";
      const link = (key, icon, note) =>
        `<button type="button" class="lrow" data-act="tip:${key === "news" ? "news" : "other"}" data-k="act:ab:${key}"><span class="grow"><span class="ttl">${T(`s.ab.${key}`)}</span>${
          note ? `<span class="sub">${T("s.ab.browser")}</span>` : ""
        }</span>${ic(icon)}</button>`;
      return `
        <div class="st-about">${logo(44)}<div><b>Tost Work</b><span>${T("s.ab.tagline")}</span></div></div>
        ${rows(
          row(c, "ver", {
            k: T("s.ab.version"),
            more: `<span class="d${ready ? " st-state ready" : ""}">${ready ? `<span class="dot"></span>` : ""}<span>${T(ready ? "s.ab.ready" : "s.ab.upToDate")}</span></span>`,
            ctl: ready
              ? `<button type="button" class="btn primary" data-act="tip:other" data-k="act:update">${T("s.ab.restart")}</button>`
              : `<button type="button" class="btn" data-act="tip:other" data-k="act:update">${T("s.ab.check")}</button>`,
          }),
        )}
        <div class="st-links">
          ${link("news", "right")}${link("credits", "right")}${link("terms", "right")}${link("privacy", "right")}
          ${link("site", "external-link")}${link("source", "external-link")}${c.c6 === "c" ? link("feedback", "external-link", true) : ""}
        </div>`;
    },
  };
  // The name of each group, shown as its heading when a page holds more than one.
  const GROUP_NAME = {
    look: "s.g.look", startup: "s.g.startup", profile: "s.p.you", accounts: "s.p.accounts", questions: "s.g.questions",
    preview: "s.g.preview", level: "s.g.level", sections: "s.g.sections", notify: "s.p.notify", versions: "s.g.versions",
    diag: "s.g.diag", reset: "s.g.reset", about: "s.p.about",
  };

  // ---------------------------------------------------------------- the pages of choice 4
  // heads: which groups show their name. "rest" leaves out the first, whose name the page's title already says.
  const PAGES = {
    a: [
      { id: "general", icon: "settings-3", groups: ["look", "startup"] },
      { id: "you", icon: "user-3", groups: ["profile"], heads: "none" },
      { id: "accounts", icon: "key-2", groups: ["accounts"], heads: "none" },
      { id: "tasks", icon: "chat-3", groups: ["questions", "preview"], heads: "rest" },
      { id: "level", icon: "layers", groups: ["level", "sections"], heads: "rest" },
      { id: "notify", icon: "notification", groups: ["notify"], heads: "none" },
      { id: "data", icon: "history", groups: ["versions", "diag", "reset"] },
    ],
    b: [
      { id: "youai", icon: "user-3", groups: ["profile", "accounts"] },
      { id: "work", icon: "chat-3", groups: ["questions", "preview", "level", "sections"] },
      { id: "app", icon: "settings-3", groups: ["look", "startup", "notify"] },
      { id: "data", icon: "history", groups: ["versions", "diag", "reset"] },
    ],
  };
  const ABOUT = { id: "about", icon: "information", groups: ["about"], heads: "none" };
  const LEAVES = [
    { id: "guide", icon: "book-2" },
    { id: "shortcuts", icon: "keyboard" },
    { id: "report", icon: "bug" },
  ];
  const pages = () => [...PAGES[S.c[4]], ABOUT];
  const pageOf = (group) => pages().find((p) => p.groups.includes(group));
  const current = () => pages().find((p) => p.id === st.page) ?? pages()[0];
  /** The menu: the pages, then what opens elsewhere. Choice 6 adds the placeholder and the double. */
  function menu() {
    const c6 = S.c[6];
    return {
      top: [
        ...PAGES[S.c[4]].map((p) => ({ ...p, kind: "page" })),
        ...(c6 === "a" ? [] : [{ id: "integr", icon: "plugin-2", kind: "locked" }]),
      ],
      bottom: [
        ...LEAVES.map((p) => ({ ...p, kind: "leave" })),
        ...(c6 === "c" ? [{ id: "news", icon: "sparkles", kind: "leave" }] : []),
        { ...ABOUT, kind: "page" },
      ],
    };
  }
  const TODAY_MENU = {
    top: [
      { id: "level", icon: "layers", kind: "page" },
      { id: "accounts", icon: "key-2", kind: "page" },
      { id: "t-look", label: "s.t.look", icon: "translate", kind: "page" },
      { id: "t-notify", label: "s.t.notify", icon: "notification", kind: "page" },
      { id: "t-tasks", label: "s.t.tasks", icon: "chat-3", kind: "page" },
      { id: "t-updates", label: "s.t.updates", icon: "refresh-2", kind: "page", pin: 5 },
      { id: "integr", icon: "plugin-2", kind: "locked", pin: 6 },
    ],
    bottom: [
      { id: "guide", icon: "book-2", kind: "plain" },
      { id: "shortcuts", icon: "keyboard", kind: "plain" },
      { id: "report", icon: "bug", kind: "plain" },
      { id: "news", icon: "sparkles", kind: "plain", pin: 7 },
      { id: "about", icon: "information", kind: "plain" },
    ],
  };
  const TODAY_PAGE = { id: "t-notify", label: "s.t.notify", groups: ["notify", "startup", "diag"], heads: { diag: "s.t.adv" } };
  const labelOf = (it) => T(it.label ?? `s.p.${it.id}`);

  // ---------------------------------------------------------------- drawing a menu and a page
  function menuRows(items, c, on) {
    return items
      .map((it) => {
        const name = `<span class="truncate">${labelOf(it)}</span>`;
        const mark = it.pin && c.pin ? pin(c, it.pin) : "";
        if (it.kind === "locked")
          return `<button type="button" class="row off" aria-disabled="true" data-k="nav:${it.id}" title="${esc(T("s.p.integr.d"))}" aria-label="${esc(`${labelOf(it)}. ${T("s.p.integr.d")}`)}">${ic(it.icon)}${name}<span class="end">${ic("lock", "xs")}${mark}</span></button>`;
        if (it.kind === "leave")
          return `<button type="button" class="row" data-act="tip:${it.id}" data-k="nav:${it.id}">${ic(it.icon)}${name}<span class="end">${ic("external-link", "xs")}<span class="sr">${T("s.leaves")}</span></span></button>`;
        if (it.kind === "plain") return `<button type="button" class="row">${ic(it.icon)}${name}${mark ? `<span class="end">${mark}</span>` : ""}</button>`;
        const dot =
          it.id === "about" && c.s.update === "ready" ? `<span class="end"><span class="dot" role="img" aria-label="${esc(T("s.ab.updateDot"))}"></span></span>` : "";
        return `<button type="button" class="row${it.id === on ? " on" : ""}" data-nav="${it.id}" data-k="nav:${it.id}"${it.id === on ? ` aria-current="page"` : ""}>${ic(it.icon)}${name}${dot}${mark ? `<span class="end">${mark}</span>` : ""}</button>`;
      })
      .join("");
  }
  const menuHTML = (m, c, on) =>
    `<nav class="st-nav" aria-label="${esc(T("s.nav"))}">${menuRows(m.top, c, on)}</nav><div class="st-navfoot">${menuRows(m.bottom, c, on)}</div>`;
  /** The name a group shows as its heading on a page, or null when the page's title already says it. */
  function headOf(page, g) {
    const heads = page.heads ?? "all";
    if (typeof heads === "object") return heads[g] ?? null;
    return heads === "all" || (heads === "rest" && page.groups.indexOf(g) > 0) ? GROUP_NAME[g] : null;
  }
  function pageHTML(c, page) {
    const parts = page.groups.map((g) => {
      const body = G[g](c);
      if (!body) return "";
      const h = headOf(page, g);
      return `<section class="st-g">${h ? `<h2 class="st-gh">${T(h)}${g === "diag" ? pin(c, 1) : ""}</h2>` : ""}${body}</section>`;
    });
    return `<div class="st-page"><h1 class="t-title">${labelOf(page)}${c.today ? pin(c, 3) : ""}</h1>${parts.join("")}</div>`;
  }
  const tipHTML = () => (st.tip ? `<div class="toast st-tip" role="status">${ic("information")}<span>${T(`s.tip.${st.tip}`)}</span></div>` : "");
  const scrollBox = (c, page) => `<div class="st-scrollbox"><div class="st-scroll">${pageHTML(c, page)}</div>${c.today ? "" : tipHTML()}</div>`;
  const ruler = (parts) =>
    `<div class="st-rule" aria-hidden="true">${parts
      .map(([w, key, cls, mark]) => `<span class="${cls ?? ""}" style="${cls === "page" ? "flex:1" : `width:${w}px`}"><b>${w}</b> ${T(key)}${mark ?? ""}</span>`)
      .join("")}</div>`;
  const crumb = () => `<div class="crumb"><b>${T("ui.settings")}</b></div>`;

  // ---------------------------------------------------------------- the scene: Settings open in the place of choice 5
  const SIDE = 248;
  const COL = 232;
  const DIALOG = [880, 620, 240];
  function sceneHTML() {
    const c = { s: st, id: "st", c6: S.c[6] };
    const place = S.c[5];
    const w = st.w;
    const h = w === 1440 ? 860 : 720;
    const page = current();
    const m = menuHTML(menu(), c, page.id);
    if (place === "a") {
      const side = `
        <aside class="side st-side">
          <div class="chrome">${lights()}<span class="grow"></span><button type="button" class="iconbtn" aria-label="${esc(T("ui.collapse"))}" title="${esc(T("ui.collapse"))}">${ic("layout-leftbar-close")}</button></div>
          <button type="button" class="row st-back" data-act="tip:back" data-k="act:back">${ic("back")}<span>${T("s.back")}</span></button>
          <h3 class="st-navh">${T("ui.settings")}</h3>
          ${m}
        </aside>`;
      return (
        R3.win({ w, h, cls: "st-win st-a", side, bar: "", body: `<div class="st-body">${scrollBox(c, page)}</div>` }) +
        ruler([[SIDE, "s.rule.nav"], [w - SIDE, "s.rule.page", "page"]])
      );
    }
    if (place === "b")
      return (
        R3.win({ w, h, cls: "st-win st-b", nav: "settings", bar: crumb(), body: `<div class="st-body"><div class="st-col">${m}</div>${scrollBox(c, page)}</div>` }) +
        ruler([[SIDE, "s.rule.side"], [COL, "s.rule.nav"], [w - SIDE - COL, "s.rule.page", "page"]])
      );
    const dialog = `
      <div class="dialog st-dialog" role="dialog" aria-labelledby="st-dlg-h">
        <div class="st-col"><h3 class="st-navh" id="st-dlg-h">${T("ui.settings")}</h3>${m}</div>
        <div class="st-dmain">
          <button type="button" class="iconbtn st-x" data-act="tip:back" data-k="act:back" aria-label="${esc(T("ui.close"))}" title="${esc(T("ui.close"))}">${ic("close")}</button>
          ${scrollBox(c, page)}
        </div>
      </div>`;
    const home = `<div class="st-home"><b class="t-title">${T("s.home")}</b><span class="box">${T("s.home.ph")}</span></div>`;
    return R3.win({ w, h, cls: "st-win st-c", nav: "settings", bar: "", body: home, over: dialog });
  }
  /** Draws the scene again and gives back the scroll position and the focus, which a new drawing would lose. */
  function drawScene(keep = true) {
    const box = $("#st-scene");
    if (!box) return;
    const top = keep ? ($(".st-scroll", box)?.scrollTop ?? 0) : 0;
    const left = $(".stage", box)?.scrollLeft ?? 0;
    const key = box.contains(document.activeElement) ? document.activeElement.closest("[data-k]")?.dataset.k : null;
    if (current().groups.includes("diag") && (st.level === "expert" || st.debug)) st.diagStays = true;
    box.innerHTML = R3.stage(st.w, sceneHTML());
    // What lies under the dialog can't be reached, as under any dialog.
    $(".st-c > .win", box)?.setAttribute("inert", "");
    R3.fitAll();
    const scroll = $(".st-scroll", box);
    if (scroll) scroll.scrollTop = top;
    $(".stage", box).scrollLeft = left;
    if (key) $$("[data-k]", box).find((el) => el.dataset.k === key)?.focus({ preventScroll: true });
    drawCaption();
  }
  function drawCaption() {
    const place = S.c[5];
    const p = place === "a" ? st.w - SIDE : place === "b" ? st.w - SIDE - COL : DIALOG[0] - DIALOG[2];
    $("#st-cap").innerHTML = `${T(`s.cap.${place}`, { w: st.w, p })} ${T(`s.try.${current().id}`)}`;
  }
  let tipTimer = 0;
  function tip(name) {
    st.tip = name;
    drawScene();
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      st.tip = null;
      $("#st-scene .st-tip")?.remove();
    }, 4500);
  }
  function go(id) {
    st.page = id;
    st.tip = null;
    st.diagStays = false;
    drawScene(false);
  }

  // ---------------------------------------------------------------- what is wrong today
  function drawToday() {
    const c = { s: TODAY, id: "td", c6: "c", today: true, pin: true };
    const body = `<div class="st-body"><div class="st-col">${menuHTML(TODAY_MENU, c, "t-notify")}</div>${scrollBox(c, TODAY_PAGE)}</div>`;
    const h = 880;
    const win = R3.win({ w: 960, h, cls: "st-win st-b", nav: "settings", bar: crumb(), body });
    const rule = ruler([[SIDE, "s.rule.side"], [COL, "s.rule.nav"], [960 - SIDE - COL, "s.rule.page", "page", pin(c, 8)]]);
    // The drawing is evidence, so nothing in it can be pressed or reached with the keyboard.
    $("#st-today").innerHTML = R3.stage(960, `<div class="st-todaywrap" style="--h:${h}px" inert>${win}<span class="st-pin at-me" aria-hidden="true">4</span>${rule}</div>`);
  }

  // ---------------------------------------------------------------- the whole structure, today and in 0.4
  function drawMap() {
    const c6 = S.c[6];
    const item = (icon, name, desc, tag) =>
      `<li>${ic(icon)}<b>${name}</b><small>${desc}</small>${tag ? `<span class="tag">${T(`s.kind.${tag}`)}</span>` : ""}</li>`;
    const list = (items) => `<ul>${items.join("")}</ul>`;
    const KIND = { guide: "screen", shortcuts: "dialog", report: "dialog", news: "sub", integr: "hold" };
    const today = (it, tag) => item(it.icon, labelOf(it), T(`s.md.t.${it.id.replace("t-", "")}`), tag);
    const todayCol = `
      <div class="st-map">
        <header><h4>${T("s.map.today")}</h4><span>${T("s.map.count", { n: 12, p: 6 })}</span></header>
        ${list(TODAY_MENU.top.map((it) => today(it, it.kind === "locked" ? "hold" : "page")))}
        ${list(TODAY_MENU.bottom.map((it) => today(it, KIND[it.id] ?? "own")))}
        <h5>${T("s.map.outside")}</h5>
        ${list([item("settings-3", T("s.t.adv"), T("s.md.t.adv"), "every"), item("user-3", T("s.p.you"), T("s.md.t.you"), "name")])}
      </div>`;
    const m = menu();
    const now = (it) => item(it.icon, labelOf(it), T(it.id === "about" && c6 === "c" ? "s.md.about.c" : `s.md.${it.id}`), KIND[it.id]);
    const all = [...m.top, ...m.bottom];
    const newCol = `
      <div class="st-map new">
        <header><h4>${T("s.map.new")}</h4><span>${T("s.map.count", { n: all.length, p: all.filter((it) => it.kind === "page").length })}</span></header>
        ${list(m.top.map(now))}
        ${list(m.bottom.map(now))}
      </div>`;
    $("#st-map").innerHTML = todayCol + newCol;
  }

  // ---------------------------------------------------------------- where each of today's settings goes
  function drawTable() {
    const c4 = S.c[4];
    const c6 = S.c[6];
    const dest = (g) => {
      const p = pageOf(g);
      const h = headOf(p, g);
      return `<b>${labelOf(p)}</b>${h ? ` · ${T(h)}` : ""}`;
    };
    // A page that keeps its name in 4A is a new page in 4B, so there the setting moves.
    const same = c4 === "a" ? "stay" : "moved";
    const cut = (gone, kept, keptMark = "stay") => (gone ? [T(kept[0]), "cut"] : [kept[1], keptMark]);
    const ROWS = [
      ["level", dest("level"), same],
      ["sections", dest("sections"), same],
      ["agents", ...cut(c6 === "a", ["s.to.agents.cut", dest("sections")], same)],
      ["accounts", dest("accounts"), same],
      ["look", dest("look"), "moved"],
      ["notify", dest("notify"), same],
      ["login", dest("startup"), "moved"],
      ["stay", dest("startup"), "moved"],
      ["fewer", dest("questions"), same],
      ["suggest", dest("sections"), "moved"],
      [null, dest("preview"), "new"],
      ["versions", dest("versions"), "moved"],
      ["update", T("s.to.update"), "moved"],
      ["reset", dest("reset"), "moved"],
      ["resetOne", ...cut(c6 !== "c", ["s.to.resetOne", T("s.to.resetOne.c")], "moved")],
      ["adv", T("s.to.adv"), "merged"],
      ["you", dest("profile"), "moved"],
      ["integr", ...cut(c6 === "a", ["s.to.integr.cut", T("s.to.integr")])],
      ["links", T("s.to.links"), "stay"],
      ["news", ...cut(c6 !== "c", ["s.to.news", T("s.to.news.c")])],
      ["about", T("s.to.about"), "stay"],
      ["feedback", ...cut(c6 !== "c", ["s.to.feedback.cut", T("s.to.feedback")])],
    ];
    const MARK = { stay: "tag quiet", moved: "tag", new: "tag act", merged: "st rec", cut: "st dec" };
    $("#st-table").innerHTML = `
      <table class="tbl st-tbl" role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">${T("s.tb.today")}</th><th scope="col" role="columnheader">${T("s.tb.new")}</th><th scope="col" role="columnheader">${T("s.tb.mark")}</th></tr></thead>
        <tbody role="rowgroup">${ROWS.map(
          ([from, to, mark]) =>
            `<tr role="row"><td role="cell">${from ? T(`s.tr.${from}`) : `<span class="none">${T("s.tb.none")}</span>`}</td><td role="cell">${to}</td><td role="cell"><span class="${MARK[mark]}">${T(`s.mk.${mark}`)}</span></td></tr>`,
        ).join("")}</tbody>
      </table>`;
  }

  // ---------------------------------------------------------------- the part
  const REDRAW = new Set(["login", "notify"]);
  function onClick(e) {
    if (!e.target.closest("#st-scene")) return;
    const nav = e.target.closest("[data-nav]");
    if (nav) return go(nav.dataset.nav);
    const toggle = e.target.closest("[data-sw]");
    if (toggle) {
      if (toggle.disabled) return;
      const key = toggle.dataset.sw;
      const on = toggle.getAttribute("aria-checked") !== "true";
      if (key.startsWith("sec:")) st.sec[key.slice(4)] = on;
      else st[key] = on;
      toggle.setAttribute("aria-checked", String(on));
      if (REDRAW.has(key)) drawScene();
      return;
    }
    const part = e.target.closest(".seg[data-seg] > button");
    if (part) {
      if (part.disabled) return;
      const group = part.parentElement;
      const key = group.dataset.seg;
      if (key.startsWith("nt-")) st.nt[key.slice(3)] = part.dataset.v;
      else st[key] = part.dataset.v;
      R3.press(group, part.dataset.v);
      // The meter follows the limit.
      if (key === "limit") drawScene();
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act.startsWith("tip:")) return tip(act.slice(4));
    if (act === "save") {
      st.saved = true;
      $("#st-scene .st-saved").hidden = false;
    } else if (act.startsWith("sign:")) {
      st.acc[act.slice(5)] = !st.acc[act.slice(5)];
      drawScene();
    } else if (act === "key:use") {
      const key = st.key.trim();
      if (key.length < 4) return $("#st-scene [data-f='key']").focus();
      st.keySaved = key.slice(-4);
      st.key = "";
      drawScene();
    } else if (act === "key:remove") {
      st.keySaved = null;
      drawScene();
    } else if (act === "profile") {
      // The name at the foot of the app's sidebar still opens Su di te.
      go(pageOf("profile").id);
    }
  }
  function onChange(e) {
    const el = e.target;
    if (!el.closest("#st-scene")) return;
    if (el.type === "radio" && el.name === "st-level") {
      st.level = el.value;
      drawScene();
    } else if (el.type === "radio" && el.name === "st-prev") st.prev = el.value;
    else if (el.matches("select[data-f]")) st[el.dataset.f] = el.value;
  }
  function onInput(e) {
    const el = e.target;
    if (!el.matches("#st-scene input[data-f], #st-scene textarea[data-f]")) return;
    st[el.dataset.f] = el.value;
    if (el.dataset.f === "key" || !st.saved) return;
    // What is typed after a save isn't saved yet.
    st.saved = false;
    $("#st-scene .st-saved").hidden = true;
  }

  R3.part({
    id: "settings",
    mount() {
      const sec = $("#impostazioni");
      const li = (prefix, n) => Array.from({ length: n }, (_, i) => `<li data-t="${prefix}.${i + 1}"></li>`).join("");
      sec.innerHTML = `
        <header>
          <h2 class="t-title" data-t="s.title"></h2>
          <p data-t="s.lede"></p>
        </header>

        <div class="pg-block">
          <h3 class="t-heading" data-t="s.wrong.h"></h3>
          <p data-t="s.wrong.p"></p>
          <div class="st-wrong">
            <figure class="st-fig" id="st-today" data-t-attr="aria-label:s.wrong.fig"></figure>
            <ol class="st-probs">${Array.from({ length: 8 }, (_, i) => `<li><span class="st-pin" aria-hidden="true">${i + 1}</span><span data-t="s.wrong.${i + 1}"></span></li>`).join("")}</ol>
          </div>
        </div>

        ${R3.choice(4, "ab", `<h4 class="st-sub" data-t="s.map.h"></h4><div class="st-maps" id="st-map"></div>`)}

        ${R3.choice(
          5,
          "abc",
          `<div class="pg-bar">
             <div class="seg" role="group" id="st-w" data-t-attr="aria-label:pg.width">
               <button type="button" data-v="1440">1440 px</button><button type="button" data-v="960">960 px</button>
             </div>
             <span class="opt" id="st-upd-l" data-t="s.bar.update"></span>
             <div class="seg" role="group" id="st-upd" aria-labelledby="st-upd-l">
               <button type="button" data-v="ok" data-t="s.bar.up.ok"></button><button type="button" data-v="ready" data-t="s.bar.up.ready"></button>
             </div>
           </div>
           <div id="st-scene"></div>
           <p class="pg-cap" id="st-cap" aria-live="polite"></p>`,
        )}

        ${R3.choice(6, "abc", `<h4 class="st-sub" data-t="s.tb.h"></h4><div class="pg-tablewrap" id="st-table"></div>`)}

        <div class="pg-block">
          <h3 class="t-heading" data-t="pg.settled"></h3>
          <ul class="pg-changes">${li("s.d", 8)}</ul>
        </div>`;
      sec.addEventListener("click", onClick);
      sec.addEventListener("change", onChange);
      sec.addEventListener("input", onInput);
      R3.seg("#st-w", (v) => {
        st.w = Number(v);
        R3.press($("#st-w"), v);
        drawScene();
      });
      R3.seg("#st-upd", (v) => {
        st.update = v;
        R3.press($("#st-upd"), v);
        // The version waiting for a restart shows in Informazioni, so the scene goes there.
        if (v === "ready") go("about");
        else drawScene();
      });
    },
    render() {
      R3.press($("#st-w"), String(st.w));
      R3.press($("#st-upd"), st.update);
      drawToday();
      drawMap();
      drawScene();
      drawTable();
    },
    chosen(n) {
      // The page that is open may not exist in the other structure: the one that holds its first group opens.
      if (n !== 4) return;
      const was = [...PAGES.a, ...PAGES.b, ABOUT].find((p) => p.id === st.page);
      st.page = pageOf(was?.groups[0] ?? "look")?.id ?? pages()[0].id;
    },
  });
})();
