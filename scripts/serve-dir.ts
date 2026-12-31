import { createReadStream, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { Readable } from "node:stream";

const TYPES: Record<string, string> = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".txt": "text/plain",
};

export function decodeRequestPath(rawUrl: string): string | null {
  if (!URL.canParse(rawUrl, "http://x")) return null;
  const { pathname } = new URL(rawUrl, "http://x");
  try {
    return decodeURIComponent(pathname);
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
}

/** Heads the answer with a file and opens it, whole or the range asked for, nothing for a range
 *  past its end: a browser seeks only in a recording whose host answers ranges. */
function openFile(file: string, request: IncomingMessage, response: ServerResponse) {
  const { size } = statSync(file);
  const range = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  response.setHeader("Content-Type", TYPES[extname(file)] ?? "text/html");
  response.setHeader("Accept-Ranges", "bytes");
  const start = Number(range?.[1]);
  const end = Math.min(Number(range?.[2] || size - 1), size - 1);
  if (start >= size) {
    response.statusCode = 416;
    response.setHeader("Content-Range", `bytes */${size}`);
    return Readable.from([]);
  }
  // Without a range, or with one that ends before it starts, which counts as none.
  if (!(start <= end)) return createReadStream(file);
  response.statusCode = 206;
  response.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
  return createReadStream(file, { start, end });
}

/** Serves a built site's folder on a free port of 127.0.0.1 under `base` (such as `/slides`): a
 *  path is its file, or its folder's `index.html`. For `slides-density --site` and the page tests. */
export async function serveDir(dir: string, base = "") {
  const root = resolve(dir);
  const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile();
  const server = createServer((request, response) => {
    const missing = () => {
      response.statusCode = 404;
      response.end();
    };
    const path = decodeRequestPath(request.url ?? "/");
    if (path === null) return missing();
    const file = join(root, normalize(path.slice(base.length)));
    const found =
      path.startsWith(`${base}/`) &&
      file.startsWith(root) &&
      [file, join(file, "index.html")].find(isFile);
    if (!found) return missing();
    openFile(found, request, response).on("error", missing).pipe(response);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  return { origin: `http://127.0.0.1:${port}`, close: () => server.close() };
}
