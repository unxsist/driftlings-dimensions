// Standalone demo page for @driftlings/audio. Plain object export so no `vite` import
// is needed at type-check time.
import { fileURLToPath } from "node:url";

const demo = fileURLToPath(new URL("./demo.html", import.meta.url));

export default {
  root: fileURLToPath(new URL(".", import.meta.url)),
  build: {
    rollupOptions: { input: { demo } },
  },
  server: { open: "/demo.html" },
};
