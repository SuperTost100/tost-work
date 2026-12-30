import { Readable } from "node:stream";
import { net, session } from "electron";
import type { PageFetch } from "./engine/pageCheck";

/**
 * Opens pages for the check of a deep research's passages (pageCheck.ts), through the computer's own proxy settings. In
 * a session of its own, kept in memory only and sending no cookies, so no site knows it from one time to the next.
 */
export function pageFetch(): PageFetch {
  const partition = "research-pages";
  return {
    // `net.fetch` can't hand over a redirect without following it, so this asks with `net.request`.
    fetch: (url, { signal, headers }) =>
      new Promise((resolve, reject) => {
        const request = net.request({
          url,
          session: session.fromPartition(partition),
          credentials: "omit",
          redirect: "manual",
        });
        for (const [name, value] of Object.entries(headers)) request.setHeader(name, value);
        const stop = () => {
          request.abort();
          reject(signal.reason);
        };
        if (signal.aborted) return stop();
        signal.addEventListener("abort", stop, { once: true });
        request.on("error", reject);
        request.on("redirect", (status, _method, to) => {
          resolve(new Response(null, { status, headers: { location: to } }));
          request.abort();
        });
        request.on("response", (response) => {
          const given = new Headers();
          for (const name of ["content-type", "content-length"]) {
            const value = response.headers[name];
            if (value) given.set(name, String(value));
          }
          // Some sites answer with a number of their own, which a Response refuses.
          const status = response.statusCode >= 200 && response.statusCode <= 599 ? response.statusCode : 500;
          const body = [204, 205, 304].includes(status) ? null : Readable.toWeb(response as unknown as Readable);
          resolve(new Response(body as BodyInit | null, { status, headers: given }));
        });
        request.end();
      }),
    resolve: async (host) => {
      const { endpoints } = await session.fromPartition(partition).resolveHost(host.replace(/^\[|\]$/g, ""));
      return endpoints.map((e) => e.address);
    },
  };
}
