import type { ChildProcess } from "node:child_process";
import { extname, join } from "node:path";
import { startHelper } from "./listing";
import type { PdfAnswer } from "./pdfHelper";

/** pdfHelper.ts, which the build puts next to the main process's file as .js. The tests run the .ts. */
const HELPER = join(import.meta.dirname, `pdfHelper${extname(import.meta.filename)}`);

/** A text of 112 pages takes about half a second. */
const PDF_WAIT = 15_000;
const PDF_PAGES = 1500;

/**
 * What a PDF says, page after page. A process of its own reads it (pdfHelper.ts), which can't write files or start
 * programs and has a limit to its memory. Rejects when it isn't a PDF that can be read, or takes too long.
 */
export async function pdfText(bytes: Uint8Array, signal: AbortSignal): Promise<string> {
  const until = AbortSignal.any([signal, AbortSignal.timeout(PDF_WAIT)]);
  until.throwIfAborted();
  let helper: ChildProcess | undefined;
  try {
    helper = startHelper(until, HELPER, {
      execArgv: ["--permission", "--allow-fs-read=*", "--max-old-space-size=768"],
      serialization: "advanced",
    });
    const answer = await new Promise<PdfAnswer>((resolve, reject) => {
      helper?.once("message", (given) => resolve(given as PdfAnswer));
      helper?.on("error", reject);
      helper?.on("exit", (code, killed) => reject(new Error(`The PDF helper ended early (${killed ?? code})`)));
      helper?.send({ bytes, pages: PDF_PAGES }, (err) => err && reject(err));
    });
    if ("failed" in answer) throw new Error(answer.failed);
    return answer.text;
  } finally {
    helper?.kill("SIGKILL");
  }
}
