// Static server for the built Lekhni app (dist/). No dependencies, no keys, no dev server.
// Usage: node server.mjs   (env: PORT, default 3000; HOST, default 0.0.0.0)
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "dist");
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".onnx": "application/octet-stream",
  ".bin": "application/octet-stream",
};

// Turn a request path into a file under ROOT. Returns null if it escapes ROOT.
function resolveFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const target = path.normalize(path.join(ROOT, decoded));
  return target.startsWith(ROOT + path.sep) || target === ROOT ? target : null;
}

async function isFile(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

const server = createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const { pathname } = new URL(req.url || "/", "http://localhost");
  let file = resolveFile(pathname.endsWith("/") ? pathname + "index.html" : pathname);
  if (!file) {
    res.writeHead(400).end("Bad request");
    return;
  }
  // Unknown paths fall back to the app shell (single-page app).
  if (!(await isFile(file))) file = path.join(ROOT, "index.html");
  try {
    const body = await readFile(file);
    const ext = path.extname(file).toLowerCase();
    const isHtml = ext === ".html";
    res.writeHead(200, {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": isHtml ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(500).end("Server error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Lekhni running on http://localhost:${PORT} (serving ${ROOT})`);
});

// Stop cleanly on docker stop / Ctrl+C.
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
