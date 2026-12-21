/** A Word list paragraph: "mso-list:l0 level1 lfo1" in its style. "mso-list:none" and "mso-list:Ignore" are not. */
const ITEM_STYLE = /mso-list:\s*l\d+/i;
/** The bullet or number Word writes in front of an item, in a span of its own: "1.", "a)", "iv." for numbers. */
const NUMBER = /^(?:\d+|[a-z]|[ivxlcdm]+)[.)]$/i;
/** Word's deepest list level. A pasted level past it, however large, goes there. */
const DEEPEST = 9;

/**
 * Word copies a list as paragraphs, each with its bullet or number as text in a span marked "mso-list:Ignore", and a
 * paste would bring them in as paragraphs that start with "·" or "1.". This turns each run of them into a real list,
 * nested by Word's level, so they paste as a list. HTML from anywhere else comes back as it is.
 */
export function wordLists(html: string): string {
  if (!/mso-list/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const items = Array.from(doc.body.querySelectorAll("p")).filter((p) =>
    ITEM_STYLE.test(p.getAttribute("style") ?? ""),
  );
  if (!items.length) return html;
  // Read before anything moves: an item right after another of the same list continues it. Word names the list each
  // paragraph belongs to with "lfo" and a number (the list's own numbering), or only with "l" and a number in older
  // copies, so two lists Word put one after the other stay two.
  const listOf = (p: Element) => {
    const style = p.getAttribute("style") ?? "";
    const lfo = /\blfo(\d+)/i.exec(style)?.[1];
    return lfo ? `lfo${lfo}` : `l${/mso-list:\s*l(\d+)/i.exec(style)?.[1]}`;
  };
  const starts = new Set(
    items.filter((p) => {
      const before = p.previousElementSibling;
      return !before || !items.includes(before as HTMLParagraphElement) || listOf(before) !== listOf(p);
    }),
  );
  let lists: HTMLElement[] = [];
  for (const p of items) {
    if (starts.has(p)) lists = [];
    const level = Math.min(DEEPEST, Math.max(1, Number(/level(\d+)/i.exec(p.getAttribute("style") ?? "")?.[1] ?? 1)));
    const mark = Array.from(p.querySelectorAll("span")).find((s) =>
      /mso-list:\s*ignore/i.test(s.getAttribute("style") ?? ""),
    );
    const marked = mark?.textContent?.replace(/\s/g, "") ?? "";
    const tag = NUMBER.test(marked) ? "OL" : "UL";
    mark?.remove();
    lists = lists.slice(0, level);
    // A level deeper than the one before opens a list in the item above, as many levels as it skips.
    while (lists.length < level) {
      const list = doc.createElement(tag);
      const parent = lists.at(-1);
      if (parent) (parent.lastElementChild ?? parent).append(list);
      else p.before(list);
      lists.push(list);
    }
    // A bullet after numbers at the same level starts a new list beside them.
    let list = lists[level - 1] as HTMLElement;
    if (list.tagName !== tag) {
      const next = doc.createElement(tag);
      list.after(next);
      lists[level - 1] = next;
      list = next;
    }
    // A numbered list that starts past 1, as "3.", keeps its first number.
    const start = /^(\d{1,9})[.)]$/.exec(marked)?.[1];
    if (tag === "OL" && start && start !== "1" && !list.querySelector(":scope > li")) list.setAttribute("start", start);
    const li = doc.createElement("li");
    // Without the comments around the bullet, "[if !supportLists]", which say only that it's Word's.
    li.append(...Array.from(p.childNodes).filter((n) => n.nodeType !== Node.COMMENT_NODE));
    list.append(li);
    p.remove();
  }
  return doc.body.innerHTML;
}
