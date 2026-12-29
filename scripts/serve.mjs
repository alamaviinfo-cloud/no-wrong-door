// Serves the local neighbourhood: each charity on its own address, so the browser treats
// them as three separate sites. Sends the same headers as the public host (_headers).
//
//   node scripts/serve.mjs [log file]
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".hocon": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
};

/** One charity's static site. */
class Site {
  constructor(folder, log) {
    this.folder = path.resolve(folder);
    this.log = log;
  }

  async listen(address) {
    const { hostname, port } = new URL(address);
    this.rules = Site.headerRules(await readFile(path.join(this.folder, "_headers"), "utf8"));
    const server = createServer((request, response) => {
      this.answer(request, response).catch(() => response.writeHead(500).end());
    });
    // Only this computer can reach it.
    server.listen(Number(port), hostname === "[::1]" ? "::1" : "127.0.0.1", () => console.log(`${path.basename(this.folder)}: ${address}/`));
  }

  /** Read "/path" lines, each followed by its indented "Name: value" lines. */
  static headerRules(text) {
    const rules = [];
    for (const line of text.split("\n")) {
      if (line.startsWith("/")) {
        rules.push({ path: line.trim(), headers: {} });
      } else if (line.trim()) {
        const colon = line.indexOf(":");
        rules.at(-1).headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
      }
    }
    return rules;
  }

  async answer(request, response) {
    let name = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    name = name.endsWith("/") ? `${name}index.html` : name;
    const file = path.join(this.folder, name);
    let body = null;
    if (file.startsWith(this.folder + path.sep) && path.basename(file) !== "_headers") {
      body = await readFile(file).catch(() => null);
    }
    const headers = { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" };
    for (const rule of this.rules) {
      if (rule.path === name || rule.path === "/*") {
        Object.assign(headers, rule.headers);
      }
    }
    if (this.log) {
      appendFileSync(this.log, `${JSON.stringify({ site: path.basename(this.folder), method: request.method, path: request.url, status: body ? 200 : 404, origin: request.headers.origin || "" })}\n`);
    }
    response.writeHead(body ? 200 : 404, body ? headers : { "Content-Type": "text/plain" });
    response.end(body || "Not found");
  }
}

const root = fileURLToPath(new URL("..", import.meta.url));
const addresses = JSON.parse(await readFile(path.join(root, "neighbourhood/addresses.local.json"), "utf8"));
for (const [slug, address] of Object.entries(addresses)) {
  await new Site(path.join(root, "dist/local", slug), process.argv[2]).listen(address);
}
