import { defineConfig, type Plugin } from "vite";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bootScript } from "./src/v2/i18n/boot.ts";

/** Dev only: the level-graph page saves level files straight back to packages/levels3/levels. */
function levelSaver(): Plugin {
  const dir = fileURLToPath(new URL("../../packages/levels3/levels/", import.meta.url));
  return {
    name: "driftlings-level-saver",
    configureServer(server) {
      // New level files (outside the app) should reach the level list without a restart.
      server.watcher.add(dir);
      server.middlewares.use("/__levels/save", (req, res) => {
        const name = new URL(req.url ?? "", "http://x").searchParams.get("name") ?? "";
        if (req.method !== "POST" || !/^[a-z0-9-]+$/.test(name)) {
          res.statusCode = 400;
          res.end("bad request");
          return;
        }
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          writeFileSync(`${dir}${name}.level.json5`, body);
          res.end("saved");
        });
      });
    },
  };
}

/**
 * Every page's first words in the player's language before the game's code arrives: a small
 * inline script at the foot of the page (src/v2/i18n/boot.ts) swaps the `data-i18n` text.
 */
function i18nBoot(): Plugin {
  return {
    name: "driftlings-i18n-boot",
    transformIndexHtml: () => [{ tag: "script", children: bootScript(), injectTo: "body" }],
  };
}

/** Where the dev server sends /api and /l: `pnpm dev:api` on 8787, or API_PORT / API_PROXY to point elsewhere. */
const apiTarget = process.env.API_PROXY || `http://localhost:${process.env.API_PORT || 8787}`;

export default defineConfig({
  plugins: [levelSaver(), i18nBoot()],
  server: {
    port: 5173,
    // The community API (`pnpm dev:api`) on the same origin in dev.
    proxy: { "/api": apiTarget, "/l/": apiTarget },
  },
  resolve: { dedupe: ["three"] },
  build: { target: "es2022", chunkSizeWarningLimit: 4000, rollupOptions: { input: { main: "index.html", galaxy: "galaxy.html", play: "play.html", graph: "graph.html", community: "community.html", mod: "mod.html", insights: "insights.html", create: "create.html" } } },
  worker: { format: "es" },
  // Changes with every build (and dev-server start): keys caches of things the code generates.
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
});
