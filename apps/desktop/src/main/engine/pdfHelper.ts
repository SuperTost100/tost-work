/**
 * The program that reads a PDF's text for `pdfText` (pdfText.ts), in a process of its own: anyone can write a PDF, and
 * one that takes forever or all the memory must not hold up the app. It imports nothing of the app's, so that the build
 * keeps it in a file of its own and the tests can run it as it is.
 */
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import * as worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs";

/** The text of the pages, or why there's none. */
export type PdfAnswer = { text: string } | { failed: string };

// pdf.js looks here for its other half before it loads that from a file, which the build doesn't have.
Object.assign(globalThis, { pdfjsWorker: worker });

// The app has quit, crashed or been killed.
process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));

process.on("message", (question: { bytes: Uint8Array; pages: number }) => {
  read(question.bytes, question.pages).then(
    (text) => send({ text }),
    (err) => send({ failed: err instanceof Error ? err.message : String(err) }),
  );
});

async function read(bytes: Uint8Array, most: number): Promise<string> {
  // pdf.js takes a plain Uint8Array only, and says on the console what it finds odd in a file.
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  if (pdf.numPages > most) throw new Error(`${pdf.numPages} pages`);
  const lines: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    for (const item of (await page.getTextContent()).items)
      if ("str" in item) lines.push(item.str, item.hasEOL ? "\n" : "");
    lines.push("\n");
    page.cleanup();
  }
  return lines.join("");
}

const send = (answer: PdfAnswer) => process.send?.(answer);
