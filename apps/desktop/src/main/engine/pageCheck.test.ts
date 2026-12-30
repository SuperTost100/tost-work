/** @vitest-environment node */
import { expect, it, vi } from "vitest";
import { hasPassage, PageCheck, type PageFetch, pageLetters } from "./pageCheck";

const html = (body: string) => `<html><head><style>p{}</style></head><body>${body}</body></html>`;
const filler = `<p>${"Corso di formazione per le aziende del territorio. ".repeat(20)}</p>`;
const page = (body: string, type = "text/html; charset=utf-8", status = 200) =>
  new Response(body, { status, headers: { "content-type": type } });

function check(pages: Record<string, () => Response>, ips: Record<string, string> = {}) {
  const fetch = vi.fn(async (url: string) => pages[url]?.() ?? page("", "text/html", 404));
  const net: PageFetch = { fetch, resolve: async (host) => [ips[host] ?? "93.184.216.34"] };
  return { fetch, check: new PageCheck(net, new AbortController().signal) };
}

it("finds a passage however the page writes it", () => {
  const read = pageLetters(
    html(`<p>Il costo &egrave; di <b>1.250&nbsp;&euro;</b> + IVA,<br>per “una” giornata&#8217;s work</p><!-- no 900 -->
      <script>self.data={"text":"Durata: 16 ore \\u003cb\\u003eonline\\u003c/b\\u003e per l\\u0027azienda"}</script>`),
  );
  for (const quote of [
    'Il costo è di 1.250 € + IVA, per "una" giornata',
    "Il costo e' di 1.250 […] per una giornata",
    "Durata: 16 ore online per l'azienda",
  ])
    expect(hasPassage(read, quote), quote).toBe(true);
  for (const quote of ["Il costo è di 1.350 € + IVA", "Il costo è di 1.250 … per due giornate intere", "no 900 no 900"])
    expect(hasPassage(read, quote), quote).toBe(false);
  // A decimal mark says which amount it is, also when it's in a tag of its own.
  const price = pageLetters("<p>Prezzo: 1<sup>,50</sup> euro al pezzo, 2.400 euro l'anno e 12,5 kg</p>");
  for (const quote of ["Prezzo: 1,50 euro al pezzo", "2,400 euro l'anno", "Prezzo: 1,50 euro … 12,5 kg"])
    expect(hasPassage(price, quote), quote).toBe(true);
  for (const quote of ["Prezzo: 15,0 euro al pezzo", "Prezzo: 1,50 euro … 999 euro", "Prezzo: 1,50 euro … gratis"])
    expect(hasPassage(price, quote), quote).toBe(false);
  // Too short to tell anything.
  expect(hasPassage(read, "€")).toBeNull();
});

it("reads a page once, follows redirects, and says when it can't tell", async () => {
  const { check: pages, fetch } = check({
    "https://example.org/a": () => page(html(`${filler}<p>Prezzo: 890 euro a persona</p>`)),
    "https://example.org/old": () => new Response(null, { status: 301, headers: { location: "/a" } }),
    "https://example.org/pdf": () => page("%PDF-1.7", "application/pdf"),
    "https://example.org/login": () => page(html("<p>Accedi</p>")),
    "https://example.org/latin": () =>
      new Response(Buffer.from(html(`${filler}<p>Perché costa di più: città</p>`), "latin1"), {
        headers: { "content-type": "text/html; charset=iso-8859-1" },
      }),
  });
  expect(await pages.look("https://example.org/a#prezzi", "Prezzo: 890 euro a persona")).toBe("found");
  expect(await pages.look("https://example.org/a", "Prezzo: 990 euro a persona")).toBe("missing");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await pages.look("https://example.org/old", "Prezzo: 890 euro")).toBe("found");
  expect(await pages.look("https://example.org/latin", "Perché costa di più: città")).toBe("found");
  for (const name of ["pdf", "login", "gone"])
    expect(await pages.look(`https://example.org/${name}`, "Prezzo: 890 euro"), name).toBe("unread");
});

it("never opens an address on the user's own network, not even through a redirect or a public name", async () => {
  const { check: pages, fetch } = check(
    { "https://example.org/": () => new Response(null, { status: 302, headers: { location: "http://192.168.1.1/" } }) },
    { "router.example": "10.0.0.1" },
  );
  for (const url of ["http://localhost/", "https://router.example/", "https://example.org/"])
    expect(await pages.look(url, "Prezzo: 890 euro"), url).toBe("unread");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["https://example.org/"]);
});

it("ends a script and a style where a browser does, also with something after the tag's name", () => {
  const { shown, data } = pageLetters(
    "<p>Prezzo</p><script>var a = 1</script\t\n x><p>390 euro</p><style>b{}</style y>fine",
  );
  expect(shown.text).toBe("prezzo390eurofine");
  expect(data.text).toBe("vara1");
});

it("reads a page whose tags are left open in one go, however many there are", () => {
  // Each of these took minutes with patterns that look for the end again from every start.
  for (const tag of ["<", "<!--", "<script>", "<svg>", "</script", "<script></script"])
    expect(pageLetters(`<p>Prezzo</p>${tag.repeat(400_000)}`).shown.text.slice(0, 6), tag).toBe("prezzo");
  expect(pageLetters(`<script>${"<".repeat(400_000)}</script>390 euro`).shown.text).toBe("390euro");
  expect(pageLetters("Prezzo < 400 euro<br>a persona").shown.text).toBe("prezzo400euroapersona");
  expect(pageLetters("Prezzo <400 euro").shown.text).toBe("prezzo400euro");
  expect(pageLetters("Sconto <gruppi 400 euro").shown.text).toBe("scontogruppi400euro");
  // An element drawn without an end tag of its own hides nothing after it.
  expect(pageLetters("<svg/><p>390 euro</p>").shown.text).toBe("390euro");
});

it("doesn't take part of a number for the number", () => {
  const read = pageLetters(
    "<p>I negozianti pagano 1000 euro, gli artigiani 1.250,50 euro, gli altri 100</p><p>2026</p>",
  );
  for (const quote of ["I negozianti pagano 1000", "gli artigiani 1.250,50", "gli altri 100", "pagano 1.000 euro"])
    expect(hasPassage(read, quote), quote).toBe(true);
  for (const quote of [
    "I negozianti pagano 100",
    "gli artigiani 1.250",
    "000 euro, gli artigiani",
    "50 euro, gli altri 100",
  ])
    expect(hasPassage(read, quote), quote).toBe(false);
  // Cells of a table: each number ends where its cell does.
  const row = pageLetters("<tr><td>Manutenzione</td><td>400-800</td><td>200</td><td>6.000</td></tr>");
  for (const quote of ["| Manutenzione | 400-800 |", "Manutenzione 400-800 200", "| Manutenzione | 400"])
    expect(hasPassage(row, quote), quote).toBe(true);
  // Every place of a long row of digits is looked at, and quickly.
  const long = pageLetters(`${"1 ".repeat(300_000)}${"1".repeat(300_000)}2`);
  expect(hasPassage(long, "11111111111112222")).toBe(false);
});
