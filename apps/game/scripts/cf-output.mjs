// Writes the Cloudflare Build Output (.cloudflare/output) from the Vite build in dist/, for
// `cf deploy --prebuilt`. `cf build` alone auto-detects plain Vite and runs `vite build`, which
// never writes this tree — so deploys silently re-uploaded a stale copy. This makes it explicit.
import { loadAndParseConfig, loadAndParseConfigSettings } from "@cloudflare/config";
import { cleanBuildOutputDir, writeAssets, writeRootConfig, writeWorkerConfig } from "@cloudflare/build-output-utils";
import { existsSync } from "node:fs";

const root = process.cwd();
if (!existsSync("dist/index.html")) throw new Error("Run `vite build` first: dist/ is missing.");
const ctx = { isPreview: false, mode: undefined };
const parsed = (await loadAndParseConfig("cloudflare.config.ts", ctx)).result;
if (!parsed.success) throw parsed.error;
const settings = (await loadAndParseConfigSettings("cloudflare.config.ts", ctx)).result;
await cleanBuildOutputDir(root);
await writeAssets({ root, sourceDirectory: "dist" });
await writeWorkerConfig({ root, config: parsed.data.worker });
await writeRootConfig(root, settings.success ? settings.data : undefined, ctx);
console.log("Build Output written to .cloudflare/output from dist/");
