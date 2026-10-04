// A scouting studio: one headless Chrome kept open behind a tiny HTTP server, so camera angles,
// moments and title cards can be tried one after another without reloading the game each time.
//   node scripts/trailer/studio.mjs [port]      (default 5299)
//   curl -s localhost:5299/open -d '{"path":"/play.html?level=2&cinema"}'
//   curl -s localhost:5299/run -d '{"js":"__cinema.cam({...})"}'
//   curl -s localhost:5299/step -d '{"n":30}'
//   curl -s localhost:5299/shot -d '{"file":"/tmp/a.png"}'
import http from "node:http";
import { readFileSync } from "node:fs";
import { launch, open, ready, freeze, advance, still } from "./lib.mjs";

const PORT = Number(process.argv[2] ?? 5299);
const browser = await launch();
let cur = null;

async function handle(cmd, body) {
  if (cmd === "open") {
    if (cur) await cur.ctx.close();
    cur = await open(browser, body.path, { saves: body.saves, settings: body.settings });
    await ready(cur.page, body.ready ?? "() => window.__cinema", body.settle ?? 2500);
    await freeze(cur.page, cur.cdp);
    return { ok: true, logs: cur.logs.splice(0) };
  }
  if (cmd === "quit") {
    setTimeout(async () => {
      await browser.close();
      process.exit(0);
    }, 50);
    return { ok: true };
  }
  if (!cur) throw new Error("nothing open");
  if (cmd === "run") {
    const r = await cur.page.evaluate(body.js);
    return { r, logs: cur.logs.splice(0) };
  }
  if (cmd === "runfile") {
    // A file holding one function expression, called in the page with `arg`.
    const src = readFileSync(body.file, "utf8");
    const r = await cur.page.evaluate(`(${src})(${JSON.stringify(body.arg ?? null)})`);
    return { r, logs: cur.logs.splice(0) };
  }
  if (cmd === "step") {
    const now = await advance(cur.page, body.n ?? 1, body.ms ?? 1000 / 60);
    return { now, logs: cur.logs.splice(0) };
  }
  if (cmd === "shot") {
    await still(cur.cdp, body.file);
    return { file: body.file, logs: cur.logs.splice(0) };
  }
  if (cmd === "close") {
    if (cur) await cur.ctx.close();
    cur = null;
    return { ok: true };
  }
  throw new Error("unknown command " + cmd);
}

http.createServer((req, res) => {
  let data = "";
  req.on("data", (c) => (data += c));
  req.on("end", async () => {
    const cmd = req.url.replace(/^\//, "");
    try {
      const out = await handle(cmd, data ? JSON.parse(data) : {});
      res.end(JSON.stringify(out) + "\n");
    } catch (e) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(e.stack ?? e).slice(0, 2000), logs: cur?.logs.splice(0) }) + "\n");
    }
  });
}).listen(PORT, () => console.log("studio on", PORT));
