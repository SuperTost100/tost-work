/** @vitest-environment node */
import type { MenuItemConstructorOptions } from "electron";
import { describe, expect, it } from "vitest";
import type { MenuAction } from "../shared/api";
import { translate } from "../shared/i18n";
import { DEFAULT_SETTINGS } from "../shared/model";
import { keysOn, SHORTCUTS } from "../shared/shortcuts";
import { menuTemplate, nextTextSize, textMenuTemplate } from "./appMenu";

function build(isMac: boolean, settings = DEFAULT_SETTINGS, task = { task: true, running: true }, isWindows = false) {
  const sent: MenuAction[] = [];
  const sizes: number[] = [];
  const shown: MenuAction[] = [];
  const menu = menuTemplate({
    t: (key) => translate("it", key),
    isMac,
    isWindows,
    settings,
    task,
    dev: false,
    send: (a) => sent.push(a),
    textSize: (step) => sizes.push(step),
    show: (a) => shown.push(a),
    openSite: () => {},
  });
  const items = (label: string) => (menu.find((m) => m.label === label)?.submenu ?? []) as MenuItemConstructorOptions[];
  const item = (menuLabel: string, label: string) => items(menuLabel).find((i) => i.label === label);
  const click = (menuLabel: string, label: string) => (item(menuLabel, label)?.click as (() => void) | undefined)?.();
  return { menu, sent, sizes, shown, items, item, click };
}

describe("menuTemplate", () => {
  it("gives a Mac the app menu with Settings and Quit, in the interface's language", () => {
    const { menu, item } = build(true);
    expect(menu.map((m) => m.label)).toEqual([
      "Tost Work",
      "File",
      "Modifica",
      "Vista",
      "Attività",
      "Finestra",
      "Aiuto",
    ]);
    expect(item("Tost Work", "Impostazioni…")?.accelerator).toBe("CmdOrCtrl+,");
    expect(item("Tost Work", "Esci da Tost Work")?.role).toBe("quit");
    expect(item("Modifica", "Incolla")?.role).toBe("paste");
  });

  it("puts Settings and Exit in File, and About in Help, on Windows and Linux", () => {
    const { menu, item, items } = build(false);
    expect(menu[0]?.label).toBe("File");
    expect(item("File", "Impostazioni")?.accelerator).toBe("CmdOrCtrl+,");
    expect(item("File", "Esci")?.role).toBe("quit");
    expect(items("Aiuto").map((i) => i.label)).toContain("Informazioni su Tost Work");
  });

  it("opens the About page from the app menu on a Mac and from Help elsewhere", () => {
    const mac = build(true);
    mac.click("Tost Work", "Informazioni su Tost Work");
    expect(mac.shown).toEqual(["about"]);
    const other = build(false);
    other.click("Aiuto", "Informazioni su Tost Work");
    expect(other.shown).toEqual(["about"]);
  });

  it("brings the window forward for Check for Updates, which may be picked while it's minimized", () => {
    const mac = build(true);
    mac.click("Tost Work", "Controlla aggiornamenti…");
    expect(mac.shown).toEqual(["updates"]);
    expect(mac.sent).toEqual([]);
    const other = build(false);
    other.click("Aiuto", "Controlla aggiornamenti…");
    expect(other.shown).toEqual(["updates"]);
  });

  it("hands its actions to the window, and its zoom to the text size", () => {
    const { sent, sizes, click, item } = build(true);
    click("File", "Nuova attività");
    click("File", "Nuovo progetto…");
    click("File", "Modifica veloce di un file…");
    click("Attività", "Interrompi");
    click("Attività", "Rinomina");
    click("Attività", "Mostra nella cartella");
    click("Attività", "Invia");
    click("Vista", "Testo più grande");
    click("Vista", "Testo normale");
    click("Vista", "Comprimi la barra laterale");
    expect(sent).toEqual([
      "new-task",
      "new-project",
      "quick-edit",
      "stop",
      "rename",
      "reveal",
      "send",
      "toggle-sidebar",
    ]);
    expect(sizes).toEqual([1, 0]);
    // Enter in the box already sends, so the menu shows the shortcut without taking it over.
    expect(item("Attività", "Invia")?.registerAccelerator).toBe(false);
  });

  it("offers the sidebar in View without a shortcut, so Cmd+B stays with the Skills editor", () => {
    expect(build(true).item("Vista", "Comprimi la barra laterale")?.accelerator).toBeUndefined();
    const hidden = build(true, { ...DEFAULT_SETTINGS, sidebarHidden: true });
    expect(hidden.item("Vista", "Espandi la barra laterale")?.accelerator).toBeUndefined();
    expect(hidden.item("Vista", "Comprimi la barra laterale")).toBeUndefined();
  });

  it("turns the Task items off without an open task, and Stop off when it isn't working", () => {
    const none = build(true, DEFAULT_SETTINGS, { task: false, running: false });
    expect(none.item("Attività", "Interrompi")?.enabled).toBe(false);
    expect(none.item("Attività", "Rinomina")?.enabled).toBe(false);
    expect(none.item("Attività", "Mostra nella cartella")?.enabled).toBe(false);
    // Send stays on: it sends what's in the box, on Home too.
    expect(none.item("Attività", "Invia")?.enabled).not.toBe(false);
    const done = build(true, DEFAULT_SETTINGS, { task: true, running: false });
    expect(done.item("Attività", "Interrompi")?.enabled).toBe(false);
    expect(done.item("Attività", "Rinomina")?.enabled).toBe(true);
  });

  it("turns Quick edit off in the menu when it's off in Settings", () => {
    const { item } = build(true, { ...DEFAULT_SETTINGS, sections: { quickEdit: false } });
    expect(item("File", "Modifica veloce di un file…")?.enabled).toBe(false);
  });
});

describe("the Keyboard shortcuts card", () => {
  /** An accelerator as the card's list writes it: "Shift+CmdOrCtrl+N" is "shift mod N". */
  const combo = (accelerator: string) =>
    accelerator
      .split("+")
      .map((key) => ({ CmdOrCtrl: "mod", Shift: "shift", Enter: "enter", Plus: "+", "-": "−" })[key] ?? key)
      .join(" ");

  it.each([
    ["a Mac", true],
    ["Windows and Linux", false],
  ])("lists every shortcut in the menu bar on %s", (_name, isMac) => {
    const listed = SHORTCUTS.flatMap((g) => g.rows).flatMap((row) => [
      keysOn(row, isMac),
      ...(row.more ? [row.more.keys] : []),
    ]);
    const inMenu = build(isMac)
      .menu.flatMap((m) => m.submenu as MenuItemConstructorOptions[])
      .flatMap((i) => (i.accelerator && i.visible !== false ? [combo(String(i.accelerator))] : []));
    expect(inMenu).toContain("shift mod N");
    expect(inMenu.filter((keys) => !listed.includes(keys))).toEqual([]);
  });

  it("makes the text bigger with + on a keyboard that has it without Shift too", () => {
    const { items, sizes } = build(false);
    const bigger = items("Vista").filter((i) => i.label === "Testo più grande");
    expect(bigger.map((i) => [i.accelerator, i.visible !== false])).toEqual([
      ["CmdOrCtrl+Plus", true],
      ["CmdOrCtrl+=", false],
    ]);
    for (const item of bigger) (item.click as unknown as () => void)();
    expect(sizes).toEqual([1, 1]);
  });

  it("opens the guide from the first item in Help, with F1 on Windows and Linux", () => {
    for (const isMac of [true, false]) {
      const { items, click, shown } = build(isMac);
      const first = items("Aiuto")[0];
      expect(first?.label).toBe("Guida di Tost Work");
      expect(first?.accelerator).toBe(isMac ? undefined : "F1");
      click("Aiuto", "Guida di Tost Work");
      expect(shown).toEqual(["guide"]);
    }
  });

  it("is the second item in Help, which shows its key and leaves it to the window", () => {
    for (const isMac of [true, false]) {
      const { items, click, shown } = build(isMac);
      const second = items("Aiuto")[1];
      expect(second?.label).toBe("Scorciatoie da tastiera");
      expect(second?.accelerator).toBe("CmdOrCtrl+/");
      expect(second?.registerAccelerator).toBe(false);
      click("Aiuto", "Scorciatoie da tastiera");
      expect(shown).toEqual(["shortcuts"]);
    }
    // Windows would write the key as the layout has it in that place: "Ctrl+ù" on an Italian keyboard.
    const windows = build(false, DEFAULT_SETTINGS, { task: true, running: true }, true).items("Aiuto")[1];
    expect(windows?.label).toBe("Scorciatoie da tastiera");
    expect(windows?.accelerator).toBeUndefined();
  });
});

describe("nextTextSize", () => {
  it("steps through the sizes and stops at the ends", () => {
    expect(nextTextSize("normal", 1)).toBe("large");
    expect(nextTextSize("large", 1)).toBe("large");
    expect(nextTextSize("normal", -1)).toBe("small");
    expect(nextTextSize("small", -1)).toBe("small");
    expect(nextTextSize("large", 0)).toBe("normal");
  });
});

describe("textMenuTemplate", () => {
  const t = (key: Parameters<typeof translate>[1]) => translate("it", key);
  const flags = { canCut: false, canCopy: false, canPaste: true, canSelectAll: true };

  it("offers Cut, Copy, Paste and Select all in a text field, each on only when it can act", () => {
    const menu = textMenuTemplate({ isEditable: true, selectionText: "", editFlags: flags }, t);
    expect(menu.map((i) => i.role ?? i.type)).toEqual(["cut", "copy", "paste", "separator", "selectAll"]);
    expect(menu.find((i) => i.role === "paste")?.label).toBe("Incolla");
    expect(menu.find((i) => i.role === "cut")?.enabled).toBe(false);
    expect(menu.find((i) => i.role === "paste")?.enabled).toBe(true);
  });

  it("offers Copy on selected text outside a field, and nothing on the bare page", () => {
    expect(
      textMenuTemplate({ isEditable: false, selectionText: "Preventivo", editFlags: flags }, t).map((i) => i.role),
    ).toEqual(["copy"]);
    expect(textMenuTemplate({ isEditable: false, selectionText: "  ", editFlags: flags }, t)).toEqual([]);
  });
});
