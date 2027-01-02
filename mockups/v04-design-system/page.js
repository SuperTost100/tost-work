// This page's behaviour only: the switches, the eight decisions, the drawings and the demos that can be tried.
// None of it is part of the proposal. The proposal is system.css.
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

  // The app marks the root while the keyboard moves the focus, so a text box can show its ring for Tab and not for a click.
  addEventListener("keydown", (e) => e.key === "Tab" && root.setAttribute("data-keys", ""), true);
  addEventListener("pointerdown", () => root.toggleAttribute("data-keys", false), true);

  // ---------------------------------------------------------------- pieces repeated on the page
  const row = (icon, key, k) =>
    `<button type="button" class="row" data-k="${k}"><i data-i="${icon}"></i><span class="truncate" data-t="${key}"></span></button>`;
  const recent = (key, mark, k = "") =>
    `<button type="button" class="row dim" data-k="${k}"><span class="truncate" data-t="${key}"></span><span class="end">${mark}</span></button>`;
  const NEEDS = `<span class="dot needmark"></span><i data-i="hand" class="hand"></i>`;
  const CHECK = `<span class="dot ring"></span>`;

  const TPL = {
    side: `
      <aside class="side">
        <div class="chrome">
          <span class="brand"><i data-logo="24"></i><span>Tost Work</span></span>
          <span class="grow"></span>
          <button type="button" class="iconbtn" data-t-attr="aria-label:ui.collapse"><i data-i="layout-leftbar-close"></i></button>
        </div>
        <label class="search quiet"><i data-i="search"></i><input class="field" type="search" data-t-attr="placeholder:ui.search;aria-label:ui.search"></label>
        <nav>
          ${row("edit", "ui.newTask", "new")}
          ${row("folder", "ui.projects", "")}
          ${row("magic-2", "ui.skills", "")}
          ${row("calendar", "ui.jobs", "")}
          ${row("task", "ui.board", "")}
        </nav>
        <h4 data-t="ui.recent"></h4>
        <div class="recent">
          ${recent("c.task.update", NEEDS)}
          ${recent("c.task.prices", CHECK, "task")}
          ${recent("c.task.write", NEEDS)}
          ${recent("c.task.expenses", "")}
        </div>
        <div class="me">
          <button type="button" class="row"><span class="avatar"><i data-face="1"></i></span><span>Giulia</span></button>
          <button type="button" class="iconbtn lg" data-t-attr="aria-label:ui.settings"><i data-i="settings-3"></i></button>
        </div>
      </aside>`,
    "radius-demo": `
      <div class="pg-stack">
        <div class="pg-rad">
          <div><i style="border-radius:var(--r-xs)"></i><span data-rv="--r-xs">xs</span></div>
          <div><i style="border-radius:var(--r-sm)"></i><span data-rv="--r-sm">sm</span></div>
          <div><i style="border-radius:var(--r-md)"></i><span data-rv="--r-md">md</span></div>
          <div><i style="border-radius:var(--r-lg)"></i><span data-rv="--r-lg">lg</span></div>
          <div><i style="border-radius:var(--r-xl)"></i><span data-rv="--r-xl">xl</span></div>
        </div>
        <div class="card">
          <div class="pg-line"><span class="tag act" data-t="ui.tag.needs"></span><span class="grow"></span><button type="button" class="btn" data-t="ui.cancel"></button><button type="button" class="btn primary" data-t="ui.save"></button></div>
          <input class="field" value="Studio Bianchi" data-t-attr="aria-label:ui.name">
        </div>
      </div>`,
    "size-demo": `
      <div class="pg-stack">
        <div class="pg-line"><button type="button" class="btn sm" data-t="ui.restore"></button><button type="button" class="btn" data-t="ui.cancel"></button><button type="button" class="btn primary lg" data-t="ui.start"></button></div>
        <div class="pg-line nowrap"><input class="field" value="Studio Bianchi" data-t-attr="aria-label:ui.name"><button type="button" class="btn primary" data-t="ui.createProject"></button></div>
        <div class="pg-w240 pg-stack" style="gap:2px">
          <button type="button" class="row on"><i data-i="edit"></i><span data-t="ui.newTask"></span></button>
          <button type="button" class="row"><i data-i="folder"></i><span data-t="ui.projects"></span></button>
        </div>
      </div>`,
    "need-demo": `
      <div class="pg-stack">
        <button type="button" class="needcard">
          <span class="top"><span class="tag act" data-t="ui.tag.needs"></span><span class="t-meta">Studio Bianchi</span></span>
          <b data-t="c.task.update"></b>
          <p data-t="c.task.update.q"></p>
        </button>
        <div class="pg-stack pg-list" style="gap:2px">
          ${recent("c.task.update", NEEDS)}
          ${recent("c.task.prices", CHECK)}
          ${recent("c.task.expenses", "")}
        </div>
      </div>`,
    "file-demo": `
      <div class="pg-stack">
        <div class="pg-line end"><i data-f="docx"></i><i data-f="xlsx"></i><i data-f="pptx"></i><i data-f="pdf"></i><i data-f="docx" class="lg"></i><i data-f="xlsx" class="lg"></i><i data-f="pptx" class="lg"></i><i data-f="pdf" class="lg"></i></div>
        <div>
          <div class="lrow"><i data-f="docx"></i><span class="grow"><span class="ttl">Proposta.docx</span><br><span class="sub" data-t="ui.prevVersion"></span></span><button type="button" class="btn sm" data-t="ui.restore"></button></div>
          <div class="lrow"><i data-f="xlsx"></i><span class="ttl">prezzi.xlsx</span></div>
          <div class="lrow"><i data-f="pptx"></i><span class="ttl">Corso di ottobre.pptx</span></div>
          <div class="lrow"><i data-f="pdf"></i><span class="ttl">Listino 2027.pdf</span></div>
        </div>
      </div>`,
    "panel-demo": `
      <div class="win pg-panel-demo">
        <div class="main">
          <div class="sheet"><div class="skel"><i style="width:82%"></i><i style="width:100%"></i><i style="width:94%"></i><i style="width:58%"></i></div></div>
        </div>
        <aside class="sidepanel">
          <h4 data-t="ui.madeChanged"></h4>
          <div class="prow"><i data-f="docx"></i><span class="k truncate grow">Proposta.docx</span></div>
          <div class="prow"><i data-f="xlsx"></i><span class="k truncate grow">prezzi.xlsx</span></div>
          <h4 data-t="ui.skillsUsed"></h4>
          <div class="prow"><i data-i="magic-2"></i><span class="k grow">docx</span></div>
        </aside>
      </div>`,
  };

  // ---------------------------------------------------------------- drawings
  const svg = (cls, box, body, extra = "") =>
    `<svg class="${cls}" viewBox="${box}" aria-hidden="true" focusable="false" ${extra}>${body}</svg>`;

  const logo = (n) =>
    svg(
      "logo",
      "0 0 64 64",
      `<rect width="64" height="64" rx="14" fill="var(--ink)"/><path d="M14 17h36v6H35v26h-6V23H14z" fill="var(--canvas)"/>`,
      `width="${n}" height="${n}"`,
    );

  const spinner = () =>
    svg(
      "spinner",
      "0 0 16 16",
      `<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/><path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    );

  // The working mark, in the three forms of decision 6. CSS shows one of them.
  const working = () =>
    svg(
      "wk-sprig grow-sprig",
      "0 0 24 24",
      `<path class="stem" pathLength="100" d="M12 22C12 16 11 9 12.5 3" fill="none" stroke="var(--ink)" stroke-width="1.6" stroke-linecap="round"/>
       <path class="leaf l1" d="M11.8 16C8 16 5.5 13.5 5 10C9 10 11.5 12 11.8 16Z" fill="var(--taupe)"/>
       <path class="leaf l2" d="M12 12C15.5 12 18.5 9.5 19 6C15 6 12.3 8 12 12Z" fill="var(--sprig-1)"/>
       <path class="leaf l3" d="M12.2 8C9.5 8 7.5 6 7.2 3C10.2 3 12 5 12.2 8Z" fill="var(--taupe)"/>`,
    ) + `<span class="wk-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="wk-line" aria-hidden="true"></span>`;

  // A leaf is two curves from its base to its tip, with a midrib. deg: -90 points up.
  const f1 = (n) => Math.round(n * 10) / 10;
  const leaf = (x, y, deg, len, wid, cls) => {
    const r = (deg * Math.PI) / 180;
    const dx = Math.cos(r);
    const dy = Math.sin(r);
    // a point t of the way along the leaf and s to its side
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
    b: [
      "0 -8 190 128",
      [
        [30, 106, -82, 30, 10, "a"],
        [58, 97, 28, 27, 9, "b"],
        [88, 84, -90, 34, 11, "b"],
        [116, 66, 10, 29, 10, "a"],
        [142, 44, -102, 30, 10, "a"],
        [156, 32, -2, 21, 7, "b"],
        [169, 21, -48, 22, 8, "a"],
      ],
      "M8 112C50 102 112 82 170 20",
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
    if (name === "old") {
      // The drawing the app and tost.one use today.
      return svg(
        "sprig",
        "0 0 120 200",
        `<path class="st" style="stroke-width:4" d="M60 200C58 140 62 90 60 20"/><path class="a" d="M60 60C40 50 28 34 30 12C52 16 62 36 60 60Z"/><path class="b" d="M60 110C80 100 92 82 90 60C68 66 58 86 60 110Z"/><path class="a" d="M60 150C42 142 32 128 33 110C52 114 61 130 60 150Z"/>`,
      );
    }
    const [box, leaves, stem] = SPRIG[name];
    return svg("sprig", box, `<path class="st" d="${stem}"/>` + leaves.map((l) => leaf(...l)).join(""));
  };

  const FILE = {
    docx: `<path d="M8 13h16M8 18h16M8 23h16M8 28h9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".75"/>`,
    xlsx: `<path d="M7.5 12.5h17v16h-17zM7.5 18h17M7.5 23h17M13.5 12.5v16M19 12.5v16" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".8"/>`,
    pptx: `<rect x="7" y="13" width="18" height="12" rx="1.5" fill="currentColor" opacity=".16"/><rect x="7" y="13" width="18" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".8"/><path d="M10.5 17.5h6M10.5 21h10M12 29.5h8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>`,
    pdf: `<path d="M8 13h8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M8 19h16M8 24h16M8 29h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".75"/><path d="M23 0h9v9z" fill="var(--canvas)"/><path d="M23 0v9h9" fill="none" stroke="var(--line)"/>`,
  };

  // Stand-in faces for the avatar of #257, drawn for this page.
  const FACE = {
    1: `<path d="M11 44C8 24 17 9 32 9s24 15 21 35c-3-9-6-15-9-18-7 4-15 5-22 4-3 3-7 8-11 14Z" fill="var(--ink)"/><circle cx="25" cy="37" r="1.9" fill="var(--ink)"/><circle cx="39" cy="37" r="1.9" fill="var(--ink)"/><path d="M32 38v6h-2.6M26 49.5c3.2 3 8.8 3 12 0" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    2: `<path d="M14 29c0-12 7-19 18-19s18 7 18 19c-5-5-11-8-18-8s-13 3-18 8Z" fill="var(--ink)"/><circle cx="24" cy="36" r="5.2" fill="none" stroke="var(--ink)" stroke-width="1.8"/><circle cx="40" cy="36" r="5.2" fill="none" stroke="var(--ink)" stroke-width="1.8"/><path d="M29.2 36h5.6M27 48.5c3 2.4 7 2.4 10 0" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linecap="round"/>`,
  };

  const swap = (sel, make) => {
    for (const el of $$(sel)) {
      const t = document.createElement("template");
      t.innerHTML = make(el).trim();
      el.replaceWith(t.content);
    }
  };

  swap("i[data-tpl]", (el) => {
    const t = document.createElement("div");
    t.innerHTML = TPL[el.dataset.tpl];
    if (el.dataset.on) $(`[data-k="${el.dataset.on}"]`, t)?.classList.add("on");
    return t.innerHTML;
  });
  swap("i[data-logo]", (el) => logo(el.dataset.logo));
  swap("i[data-spin]", spinner);
  swap("i[data-wk]", working);
  swap("i[data-sprig]", (el) => sprig(el.dataset.sprig));
  swap("i[data-face]", (el) => svg("", "0 0 64 64", FACE[el.dataset.face]));
  swap(
    "i[data-f]",
    (el) => `<span class="fmark ${el.dataset.f} ${el.className}">${svg("", "0 0 32 40", FILE[el.dataset.f])}</span>`,
  );
  swap("i[data-i]", (el) => svg(`ic ${el.className}`, "0 0 24 24", `<use href="#i-${el.dataset.i}"/>`));

  $("#space-scale").innerHTML = [2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64]
    .map((n) => `<div><i style="height:${n}px"></i>${n}</div>`)
    .join("");

  // ---------------------------------------------------------------- language
  const fill = () => {
    const dict = window.STR[root.lang] || window.STR.it;
    for (const el of $$("[data-t]")) el.innerHTML = dict[el.dataset.t] ?? el.dataset.t;
    for (const el of $$("[data-t-attr]")) {
      for (const pair of el.dataset.tAttr.split(";")) {
        const [attr, key] = pair.split(":");
        // Attribute values are plain text, so the entity the dictionary writes for innerHTML is turned back.
        const text = (dict[key] ?? key).replaceAll("&amp;", "&");
        if (attr === "value") el.value = text;
        else el.setAttribute(attr, text);
      }
    }
    recap();
  };

  const press = (group, value) => {
    for (const b of $$("button", group)) b.setAttribute("aria-pressed", String(b.dataset.v === value));
  };

  // ---------------------------------------------------------------- the eight decisions
  const N = [1, 2, 3, 4, 5, 6, 7, 8];
  const chosen = (n) => root.dataset[`d${n}`] || "a";
  function recap() {
    const dict = window.STR[root.lang] || window.STR.it;
    $("#recap").innerHTML = N.map((n) => {
      const v = chosen(n);
      return `<div><span class="n">${n}</span><span class="q">${dict[`d${n}.q`]}<small>${dict[`d${n}.${v}`]}</small></span><span class="tag ${v === "a" ? "act" : ""}">${n}${v.toUpperCase()}</span></div>`;
    }).join("");
    $("#answer").textContent = N.map((n) => `${n}${chosen(n).toUpperCase()}`).join(" ");
    for (const n of N) {
      const r = $(`input[name="d${n}"][value="${chosen(n)}"]`);
      if (r) r.checked = true;
    }
    for (const el of $$("[data-rv]")) {
      const px = getComputedStyle(el).getPropertyValue(el.dataset.rv).trim();
      el.textContent = `${el.dataset.rv.slice(4)} ${px.replace("px", "")}`;
    }
  }
  document.addEventListener("change", (e) => {
    const m = /^d([1-8])$/.exec(e.target.name || "");
    if (!m) return;
    root.dataset[`d${m[1]}`] = e.target.value;
    store.set(`ds-d${m[1]}`, e.target.value);
    recap();
  });
  $("#reset").addEventListener("click", () => {
    for (const n of N) {
      root.dataset[`d${n}`] = "a";
      store.set(`ds-d${n}`, "a");
    }
    recap();
  });

  // ---------------------------------------------------------------- theme and language switches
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
    press($("#sw-lang"), b.dataset.v);
    fill();
  });
  press($("#sw-theme"), root.dataset.theme);
  press($("#sw-lang"), root.lang);

  // ---------------------------------------------------------------- today next to proposed
  for (const seg of $$("[data-compare]")) {
    press(seg, "both");
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $(`#${seg.dataset.compare}`).dataset.mode = b.dataset.v;
      press(seg, b.dataset.v);
    });
  }
  // The redrawn screens are laid out at 1280 x 820, the size of today's pictures, and scaled to the space they get.
  const fit = new ResizeObserver((entries) => {
    for (const en of entries) en.target.style.setProperty("--k", en.contentRect.width / 1280);
  });
  for (const el of $$(".pg-scale")) fit.observe(el);

  // ---------------------------------------------------------------- controls that can be tried
  for (const seg of $$("[data-seg]")) {
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      for (const x of $$("button", seg)) x.setAttribute("aria-pressed", String(x === b));
    });
  }
  const arrows = (group, sel, pick) => {
    group.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      const all = $$(sel, group).filter((x) => !x.disabled);
      const next = all[(all.indexOf(document.activeElement) + step + all.length) % all.length];
      e.preventDefault();
      next.focus();
      pick?.(next);
    });
  };
  for (const tabs of $$("[data-tabs]")) {
    const pick = (b) => {
      for (const x of $$("button", tabs)) {
        x.setAttribute("aria-selected", String(x === b));
        x.tabIndex = x === b ? 0 : -1;
      }
    };
    pick($('[aria-selected="true"]', tabs));
    tabs.addEventListener("click", (e) => e.target.closest("button") && pick(e.target.closest("button")));
    arrows(tabs, "button", pick);
  }
  for (const group of $$("[data-choice]")) {
    const pick = (b) => {
      for (const x of $$("button", group)) {
        const on = x === b;
        x.setAttribute("aria-checked", String(on));
        x.classList.toggle("on", on);
        x.classList.remove("is-hover");
        x.tabIndex = on ? 0 : -1;
      }
    };
    group.addEventListener("click", (e) => e.target.closest("button") && pick(e.target.closest("button")));
    arrows(group, "button", pick);
    for (const x of $$("button", group)) x.tabIndex = x.classList.contains("on") ? 0 : -1;
  }
  for (const sw of $$("[data-switch]")) {
    sw.addEventListener("click", () => sw.setAttribute("aria-checked", String(sw.getAttribute("aria-checked") !== "true")));
  }

  // Motion: the element is there at rest. Play sends it away and brings it back, so both halves can be seen.
  for (const b of $$("[data-play]")) {
    const target = $(`#${b.dataset.play}`);
    let timer;
    b.addEventListener("click", () => {
      clearTimeout(timer);
      target.classList.add("m-out");
      timer = setTimeout(() => target.classList.toggle("m-out", false), 500);
    });
  }

  // Menus are popovers: the browser closes them on Esc and on a click outside, and gives the focus back.
  const place = (menu, x, y) => {
    menu.style.cssText = "position:fixed;inset:auto;margin:0;left:0;top:0";
    menu.showPopover();
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
    $(".menu-item", menu)?.focus();
  };
  for (const menu of $$(".menu[popover]")) {
    menu.addEventListener("click", (e) => e.target.closest(".menu-item") && menu.hidePopover());
    arrows(menu, ".menu-item");
  }
  const menuBtn = $("#menu-btn");
  const menuPop = $("#menu-pop");
  menuBtn.addEventListener("click", (e) => {
    // Opened here and not by popovertarget alone, so the menu can be placed under its button.
    e.preventDefault();
    if (menuPop.matches(":popover-open")) return menuPop.hidePopover();
    const r = menuBtn.getBoundingClientRect();
    place(menuPop, r.left, r.bottom + 4);
  });
  const ctxRow = $("#ctx-row");
  const ctxPop = $("#ctx-pop");
  ctxRow.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const r = ctxRow.getBoundingClientRect();
    // From the keyboard there is no pointer position, so the menu opens under the row.
    const key = e.clientX === 0 && e.clientY === 0;
    place(ctxPop, key ? r.left + 8 : e.clientX, key ? r.bottom : e.clientY);
  });
  ctxPop.addEventListener("toggle", (e) => e.newState === "closed" && ctxRow.focus());

  // The dialog is the platform's own: showModal() traps the focus, Esc closes it, the page behind is inert.
  const dlg = $("#dlg");
  $("#dlg-open").addEventListener("click", () => dlg.showModal());
  dlg.addEventListener("click", (e) => {
    // closedby="any" closes on a click outside where the browser supports it. This covers the others.
    if (e.target === dlg) dlg.close();
  });

  fill();
})();
