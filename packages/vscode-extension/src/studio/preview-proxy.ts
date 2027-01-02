import { tr } from "@vibecode/studio-ui";
import http from "node:http";
import net from "node:net";
import type { Duplex } from "node:stream";

/** A door in front of the site of the project, only for the frame in Studio. It adds one script to the pages. */

export interface PreviewProxy {
  readonly origin: string;
  close(): Promise<void>;
}

const SCRIPT_PATH = "/.vibecode-pick.js";
const SCRIPT_TAG = `<script src="${SCRIPT_PATH}"></script>`;
const HEAD = /<head(?:\s[^>]*)?>/i;
/** A page that has no `<head>` by here gets the script at its end. */
const MAX_HEAD_BYTES = 64 * 1024;
/** They are about one connection, and here there are two. */
const ONE_CONNECTION = ["connection", "keep-alive", "proxy-connection", "transfer-encoding", "expect"];

const isPage = (req: http.IncomingMessage, res: http.IncomingMessage): boolean =>
  req.method !== "HEAD" &&
  // A part that a script of the page asks for stays as it is.
  /^(?:document|iframe)$/.test(String(req.headers["sec-fetch-dest"])) &&
  /^text\/html\b/i.test(res.headers["content-type"] ?? "") &&
  !res.headers["content-encoding"];

/** Passes the page on with the script in it. What comes after the head is not held back, so a page that arrives in parts still does. */
function addScript(from: http.IncomingMessage, to: http.ServerResponse): void {
  let start: Buffer | null = Buffer.alloc(0);
  let added = false;
  from.on("data", (chunk: Buffer) => {
    if (start) {
      start = Buffer.concat([start, chunk]);
      // One character for one byte, so the place is right in every encoding that has ASCII in it.
      const head = HEAD.exec(start.toString("latin1"));
      if (!head && start.length < MAX_HEAD_BYTES) return;
      const at = head ? head.index + head[0].length : 0;
      added = head !== null;
      chunk = added ? Buffer.concat([start.subarray(0, at), Buffer.from(SCRIPT_TAG), start.subarray(at)]) : start;
      start = null;
    }
    if (!to.write(chunk)) {
      from.pause();
      to.once("drain", () => from.resume());
    }
  });
  from.on("end", () => to.end(added ? undefined : Buffer.concat([start ?? Buffer.alloc(0), Buffer.from(SCRIPT_TAG)])));
}

/** `target` is an address of this computer that the app itself has opened. */
export async function startPreviewProxy(target: string, script: string): Promise<PreviewProxy> {
  const site = new URL(target);
  const sockets = new Set<Duplex>();
  let host = "";

  /** For the site it looks as if its own page asks. Another page must not get that: the site could trust it then. */
  const headersFor = (headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders => {
    const own = `http://${host}`;
    const sent: http.OutgoingHttpHeaders = { ...headers, host: site.host };
    if (headers.origin === own) sent.origin = site.origin;
    if (headers.referer?.startsWith(`${own}/`)) sent.referer = site.origin + headers.referer.slice(own.length);
    return sent;
  };
  const without = (headers: http.OutgoingHttpHeaders, names: readonly string[]): http.OutgoingHttpHeaders =>
    Object.fromEntries(Object.entries(headers).filter(([name]) => !names.includes(name)));

  const answer = (req: http.IncomingMessage, res: http.ServerResponse, from: http.IncomingMessage): void => {
    const headers = without(from.headers, ONE_CONNECTION);
    const { location } = from.headers;
    if (location && /^https?:/i.test(location) && URL.canParse(location)) {
      const to = new URL(location);
      if (to.origin === site.origin) headers.location = `http://${host}${to.pathname}${to.search}${to.hash}`;
    }
    const page = isPage(req, from);
    res.writeHead(from.statusCode ?? 502, page ? without(headers, ["content-length", "etag", "last-modified"]) : headers);
    from.on("error", () => res.destroy());
    if (page) addScript(from, res);
    else from.pipe(res);
  };

  const server = http.createServer((req, res) => {
    // A page elsewhere could reach this door through a name of its own that points here.
    if (req.headers.host !== host) return void res.writeHead(403).end();
    if (req.url === SCRIPT_PATH) return void res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }).end(script);
    const ask = http.request(
      // Packed pages could not be changed.
      { hostname: site.hostname, port: site.port || 80, path: req.url, method: req.method, headers: without(headersFor(req.headers), [...ONE_CONNECTION, "accept-encoding"]) },
      (from) => answer(req, res, from),
    );
    ask.on("error", () => {
      if (res.headersSent) return void res.destroy();
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" }).end(tr("Trang không trả lời."));
    });
    // A page that waits for news is closed again when the frame is.
    res.on("close", () => ask.destroy());
    req.pipe(ask);
  });
  server.on("upgrade", (req: http.IncomingMessage, client: Duplex, head: Buffer) => {
    if (req.headers.host !== host) return void client.destroy();
    const ask = net.connect({ host: site.hostname, port: Number(site.port || 80) }, () => {
      const lines = Object.entries(headersFor(req.headers)).map(([name, value]) => `${name}: ${String(value)}`);
      ask.write(`${req.method} ${req.url} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`);
      ask.write(head);
      ask.pipe(client).pipe(ask);
    });
    for (const [one, other] of [[client, ask], [ask, client]] as const) {
      sockets.add(one);
      one.on("error", () => other.destroy());
      one.on("close", () => {
        sockets.delete(one);
        other.destroy();
      });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  // The name stays: cookies of the site can be for "localhost" only.
  host = `${site.hostname}:${(server.address() as net.AddressInfo).port}`;
  return {
    origin: `http://${host}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
        for (const socket of sockets) socket.destroy();
      }),
  };
}
