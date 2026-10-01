// Driftlings: Dimensions as a desktop app (prototype): Electron loads the game's Vite build
// (apps/game/dist) from a secure custom scheme, app://game/, so ES modules, workers and WebGPU
// behave as on the web. See docs/native/README.md.
import { app, BrowserWindow, net, protocol } from "electron";
import { existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIST = normalize(join(dirname(fileURLToPath(import.meta.url)), "../game/dist"));

// Linux (and the Steam Deck): Chromium only turns WebGPU on by default for some GPUs; AMD needs
// these, and X11 (through XWayland under gamescope) is the stable path. They must be set before
// the app is ready.
if (process.platform === "linux") {
  app.commandLine.appendSwitch("enable-unsafe-webgpu");
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
  app.commandLine.appendSwitch("ozone-platform", "x11");
}

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

/** app://game/<path> → a file in dist (extensionless pages get .html, as on Cloudflare). */
function fileFor(url) {
  let p = decodeURIComponent(new URL(url).pathname);
  if (p === "/" || p === "") p = "/index.html";
  let f = normalize(join(DIST, p));
  if (!f.startsWith(DIST)) return null;
  if (!existsSync(f) && existsSync(f + ".html")) f += ".html";
  return existsSync(f) ? f : null;
}

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const f = fileFor(req.url);
    return f ? net.fetch(pathToFileURL(f).toString()) : new Response("not found", { status: 404 });
  });
  const win = new BrowserWindow({
    width: 1440, height: 900, backgroundColor: "#b08ae8", title: "Driftlings: Dimensions", autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  if (process.env.FULLSCREEN === "1") win.setFullScreen(true);
  win.loadURL("app://game/" + (process.env.PAGE ?? ""));
  // A quick report for the spike: which backend the game got, then (with SMOKE=1) quit.
  win.webContents.on("did-finish-load", () => {
    setTimeout(async () => {
      const info = await win.webContents.executeJavaScript(`({ backend: window.__backend ?? "n/a", gpu: !!navigator.gpu, secure: isSecureContext, url: location.href })`).catch((e) => ({ error: String(e) }));
      console.log("[native]", JSON.stringify(info));
      if (process.env.SMOKE === "1") {
        await win.webContents.capturePage().then((img) => process.env.SHOT && import("node:fs").then((fs) => fs.writeFileSync(process.env.SHOT, img.toPNG())));
        app.quit();
      }
    }, Number(process.env.WAIT ?? 8000));
  });
});

app.on("window-all-closed", () => app.quit());
