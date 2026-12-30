/** @vitest-environment node */
import { expect, it } from "vitest";
import { PageCheck } from "./pageCheck";
import { pdfText } from "./pdfText";

/** A PDF with these lines on one page. */
function pdf(...lines: string[]): Uint8Array {
  const text = `BT /F1 12 Tf 14 TL 72 720 Td ${lines.map((line) => `(${line.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let file = "%PDF-1.4\n";
  const at = objects.map((object, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(start).padStart(10, "0")} 00000 n \n`;
  });
  const end = file.length;
  file += `xref\n0 6\n0000000000 65535 f \n${at.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${end}\n%%EOF`;
  return Buffer.from(file, "latin1");
}

const on = new AbortController().signal;

it("reads a PDF's text in a process of its own, and gives up on what isn't one", async () => {
  expect(await pdfText(pdf("Open at most 270 days", "in a calendar year."), on)).toContain("Open at most 270 days");
  await expect(pdfText(Buffer.from("<html>Not found</html>"), on)).rejects.toThrow();
  await expect(pdfText(pdf("Any"), AbortSignal.abort(new Error("Stopped")))).rejects.toThrow("Stopped");
  // One that's still reading when Stop comes, or when its time is up, is killed and keeps nobody waiting.
  const stop = new AbortController();
  const reading = pdfText(pdf("Any"), stop.signal);
  stop.abort();
  await expect(reading).rejects.toThrow("aborted");
});

it("finds a cited passage in a PDF, and says so when its words or figures aren't there", async () => {
  const filler = Array.from({ length: 12 }, () => "Rules for a bed and breakfast run by a family in its own home.");
  const file = pdf(
    ...filler,
    "It may open for at most 270 days",
    "in a calendar year.",
    "Craftsmen",
    "Traders",
    "4.521,36",
    "4611,64",
  );
  const types: Record<string, string> = {
    a: "application/pdf",
    b: "application/octet-stream",
    c: "application/msword",
  };
  const check = new PageCheck(
    {
      fetch: async (url) => new Response(file as BodyInit, { headers: { "content-type": types[url.slice(-1)] ?? "" } }),
      resolve: async () => ["93.184.216.34"],
    },
    on,
  );
  for (const page of ["https://example.org/a", "https://example.org/b"]) {
    expect(await check.look(page, "open for at most 270 days in a calendar year")).toBe("found");
    expect(await check.look(page, "open for at most 280 days in a calendar year")).toBe("missing");
    // A table's cells come in another order than the one a reader sees, so its line can't be called wrong.
    expect(await check.look(page, "Traders 4.611,64 a year")).toBe("unread");
    expect(await check.look(page, "Traders 4.511,64 a year")).toBe("missing");
  }
  expect(await check.look("https://example.org/c", "open for at most 270 days in a calendar year")).toBe("unread");
});
