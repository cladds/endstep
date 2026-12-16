// Endstep scrape server: a job queue on disk that a worker in the browser pulls from.
//
//   node scripts/scrape/server.mjs                      start on http://localhost:8787
//   node scripts/scrape/server.mjs seed <type> <file>   add URLs (JSON array) as jobs of <type>
//   node scripts/scrape/server.mjs status               queue counts
//
// The worker (served at /worker.js) runs in a tab on the source site, so requests are
// same-origin and paced by the worker. Results land in .scrape/<type>.jsonl, one line per page.
import http from "node:http";
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = join(ROOT, ".scrape");
const STATE = join(DIR, "state.json");
const PORT = Number(process.env.SCRAPE_PORT ?? 8787);
mkdirSync(DIR, { recursive: true });

const load = () => existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { jobs: {}, order: [] };
let mtime = 0;
const save = (s) => { writeFileSync(STATE, JSON.stringify(s)); mtime = statSync(STATE).mtimeMs; };
let state = load();
// pick up jobs added by `seed` while the server is running
const fresh = () => { if (existsSync(STATE) && statSync(STATE).mtimeMs !== mtime) { state = load(); mtime = statSync(STATE).mtimeMs; } };

function add(url, type, meta = {}) {
  const id = `${type}|${url}`;
  if (state.jobs[id]) return false;
  state.jobs[id] = { id, url, type, meta, status: "queued", tries: 0 };
  state.order.push(id);
  return true;
}
function counts() {
  const c = {};
  for (const j of Object.values(state.jobs)) { c[j.type] ??= {}; c[j.type][j.status] = (c[j.type][j.status] ?? 0) + 1; }
  return c;
}

const [cmd, a1, a2] = process.argv.slice(2);
if (cmd === "seed") {
  const urls = JSON.parse(readFileSync(a2, "utf8"));
  let n = 0; for (const u of urls) if (add(typeof u === "string" ? u : u.url, a1, typeof u === "string" ? {} : u.meta)) n++;
  save(state); console.log(`added ${n} ${a1} jobs`); process.exit(0);
}
if (cmd === "status") { console.log(JSON.stringify(counts(), null, 2)); process.exit(0); }

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Private-Network": "true",
};
const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { ...cors, "content-type": type });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const body = (req) => new Promise((ok) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => ok(b ? JSON.parse(b) : {})); });

http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (req.method === "OPTIONS") return send(res, 204, "");
  try {
    fresh();
    if (u.pathname === "/worker.js") {
      const parsers = readFileSync(join(ROOT, "scripts/scrape/parsers", `${u.searchParams.get("site") ?? "fabtcg"}.js`), "utf8");
      return send(res, 200, parsers + "\n" + readFileSync(join(ROOT, "scripts/scrape/worker.js"), "utf8"), "text/javascript");
    }
    if (u.pathname === "/status") return send(res, 200, counts());
    if (u.pathname === "/job") {
      const types = u.searchParams.get("types")?.split(",");
      // a job left "running" for 10 minutes is handed out again
      const now = Date.now();
      const id = state.order.find((i) => { const j = state.jobs[i]; return (!types || types.includes(j.type)) && (j.status === "queued" || (j.status === "running" && now - j.started > 600000)); });
      if (!id) return send(res, 200, { done: true });
      const j = state.jobs[id]; j.status = "running"; j.started = now; j.tries++; save(state);
      return send(res, 200, j);
    }
    if (u.pathname === "/result" && req.method === "POST") {
      const r = await body(req);
      const j = state.jobs[r.id];
      if (!j) return send(res, 404, { error: "unknown job" });
      if (r.error) {
        j.error = r.error;
        j.status = r.retry && j.tries < 3 ? "queued" : "failed";
      } else {
        appendFileSync(join(DIR, `${j.type}.jsonl`), JSON.stringify({ url: j.url, meta: j.meta, at: new Date().toISOString(), data: r.data }) + "\n");
        j.status = "done"; delete j.error;
        for (const d of r.discover ?? []) add(d.url, d.type, d.meta);
      }
      save(state);
      return send(res, 200, { ok: true });
    }
    if (u.pathname.startsWith("/dump/") && req.method === "POST") {
      // one-off: save data already collected in a tab
      const name = u.pathname.slice(6).replace(/[^a-z0-9_-]/gi, "");
      writeFileSync(join(DIR, `${name}.json`), JSON.stringify(await body(req)));
      return send(res, 200, { ok: true, saved: `.scrape/${name}.json` });
    }
    send(res, 404, { error: "not found" });
  } catch (e) { send(res, 500, { error: String(e) }); }
}).listen(PORT, "127.0.0.1", () => console.log(`scrape server on http://localhost:${PORT}`, counts()));
