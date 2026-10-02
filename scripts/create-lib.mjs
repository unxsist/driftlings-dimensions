// Driving the Create editor (create.html) from scripts: a page with mouse or real touch (CDP),
// helpers to find things on the island on screen, and screenshots. Used by create-capture.mjs
// and create-touch.mjs.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { readdirSync } from "node:fs";

/** Screenshots into WebP (a tenth of the size) when ImageMagick is there; the PNGs go. */
export function toWebp(dir) {
  const pngs = readdirSync(dir).filter((f) => f.endsWith(".png"));
  if (!pngs.length) return;
  try {
    execSync(`magick mogrify -format webp -quality 86 ${pngs.map((f) => JSON.stringify(`${dir}/${f}`)).join(" ")}`);
    execSync(`rm ${pngs.map((f) => JSON.stringify(`${dir}/${f}`)).join(" ")}`);
  } catch {
    /* no ImageMagick: keep the PNGs */
  }
}

export async function openCreate({ base = process.env.BASE ?? "http://localhost:5173", query = "", device = "desktop" } = {}) {
  const browser = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
  });
  const touch = device !== "desktop";
  const viewport = device === "tablet" ? { width: 1180, height: 820 } : device === "portrait" ? { width: 820, height: 1180 } : { width: 1440, height: 900 };
  const page = await browser.newPage(touch ? { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport, deviceScaleFactor: 1 });
  const logs = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.text().startsWith("[create]")) logs.push(`[${m.type()}] ${m.text()}`);
    if (process.env.VERBOSE && m.text().startsWith("[create]")) console.log("  page:", m.text());
  });
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}\n${e.stack?.split("\n").slice(0, 3).join("\n")}`));
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  const sleep = (ms) => page.waitForTimeout(ms);
  await page.goto(`${base}/create.html${query}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__create && !document.getElementById("loading")?.checkVisibility?.(), null, { timeout: 60000 }).catch(() => {});
  await page.waitForFunction(() => window.__create, null, { timeout: 60000 });
  await sleep(2500);

  // A watchdog: if the page stops answering, pause it and print where it's stuck.
  if (process.env.WATCHDOG) {
    const dbg = await page.context().newCDPSession(page);
    await dbg.send("Debugger.enable");
    dbg.on("Debugger.paused", (ev) => {
      console.log("FROZEN at:\n" + ev.callFrames.slice(0, 12).map((f) => `  ${f.functionName || "(anon)"} ${f.url.split("/").pop()}:${f.location.lineNumber + 1}`).join("\n"));
      process.exit(3);
    });
    setInterval(async () => {
      const ok = await Promise.race([page.evaluate(() => 1).catch(() => 1), new Promise((r) => setTimeout(() => r(0), 6000))]);
      if (!ok) await dbg.send("Debugger.pause");
    }, 3000).unref();
  }
  const tp = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const api = {
    page, browser, logs, sleep, touch,
    /** Where a world point is on screen. */
    screen: (x, y, z) => page.evaluate(([a, b, c]) => window.__create.screen(a, b, c), [x, y, z]),
    /** A point's screen position (by name), raised by `up` world units. */
    async nodeAt(name, up = 0.1) {
      return page.evaluate(([n, u]) => {
        const s = window.__create.spec.nodes[n];
        // "knob": the Shape tool's knob above it (its height keeps step with the zoom).
        const lift = u === "knob" ? 1.5 * window.__create.ed.overlay.s : u;
        return window.__create.screen(s.at[0], 14 + s.h + lift, s.at[1]);
      }, [name, up]);
    },
    /** A path's point on screen, a share `t` along it. */
    edgeAt: (k, t = 0.5) => page.evaluate(([a, b]) => window.__create.edgeScreen(a, b), [k, t]),
    async ground(x, z) {
      return page.evaluate(([a, b]) => window.__create.screen(a, window.__create.ed.groundAt(a, b), b), [x, z]);
    },
    async tap(x, y) {
      if (process.env.VERBOSE) console.log("  tap", Math.round(x), Math.round(y));
      if (touch) {
        await tp("touchStart", [[x, y]]);
        await sleep(40);
        await tp("touchEnd", []);
      } else {
        await page.mouse.move(x, y);
        await sleep(30);
        await page.mouse.down();
        await sleep(30);
        await page.mouse.up();
      }
      await sleep(160);
    },
    async hover(x, y) {
      if (!touch) await page.mouse.move(x, y, { steps: 4 });
      await sleep(80);
    },
    /** A drag through these screen points (held at the end for `hold` ms, e.g. to screenshot mid-drag). */
    async drag(pts, { hold = 0, beforeUp } = {}) {
      const [x0, y0] = pts[0];
      if (touch) {
        await tp("touchStart", [[x0, y0]]);
        for (const p of pts.slice(1)) {
          await tp("touchMove", [p]);
          await sleep(24);
        }
        await sleep(hold);
        if (beforeUp) await beforeUp();
        await tp("touchEnd", []);
      } else {
        await page.mouse.move(x0, y0);
        await page.mouse.down();
        for (const p of pts.slice(1)) {
          await page.mouse.move(p[0], p[1], { steps: 3 });
          await sleep(16);
        }
        await sleep(hold);
        if (beforeUp) await beforeUp();
        await page.mouse.up();
      }
      await sleep(200);
    },
    /** A straight drag in `n` steps. */
    line(a, b, n = 12) {
      return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
    },
    async longPress(x, y) {
      if (touch) {
        await tp("touchStart", [[x, y]]);
        await sleep(700);
        await tp("touchEnd", []);
      } else {
        await page.mouse.click(x, y, { button: "right" });
      }
      await sleep(250);
    },
    /**
     * Press an element on the page: `css`, or `css:has-text("words")` (the first visible one
     * containing the words), found straight from the page (panels re-render as the island
     * regrows, so it looks again for a moment if it isn't there yet).
     */
    async click(sel) {
      if (process.env.VERBOSE) console.log("  click", sel);
      const m = /^(.*):has-text\("(.*)"\)$/.exec(sel);
      const css = m ? m[1] : sel, text = m ? m[2] : null;
      let box = null;
      for (let k = 0; k < 30 && !box; k++) {
        box = await page.evaluate(([q, t]) => {
          const els = [...document.querySelectorAll(q)].filter((e) => (!t || e.textContent.includes(t)) && e.getClientRects().length);
          const el = els[0];
          if (!el) return null;
          el.scrollIntoView({ block: "nearest" });
          const r = el.getBoundingClientRect();
          return r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
        }, [css, text]);
        if (!box) await sleep(150);
      }
      if (!box) {
        await page.screenshot({ path: process.env.FAILSHOT ?? "/tmp/create-fail.png" });
        throw new Error(`nothing at ${sel}`);
      }
      await api.tap(box.x + box.width / 2, box.y + box.height / 2);
    },
    async tool(id) {
      await api.click(`.ce-tool[data-tool="${id}"]`);
      await sleep(250);
    },
    /** Wait for the island to finish regrowing. */
    async settle(extra = 600) {
      await Promise.race([page.evaluate(() => window.__create.settled()), sleep(25000)]);
      await sleep(extra);
    },
    async shot(path) {
      await page.screenshot({ path });
      console.log("shot", path);
    },
    spec: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__create.spec))),
    errors: () => logs.filter((l) => !l.includes("rtt()")),
  };
  return api;
}
