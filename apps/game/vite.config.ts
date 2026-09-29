import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig({
  plugins: [solid()],
  server: { port: 5173 },
  resolve: { dedupe: ["three"] },
  build: { target: "es2022", chunkSizeWarningLimit: 4000, rollupOptions: { input: { main: "index.html", beauty: "beauty.html", mockups: "mockups.html", play: "play.html", camera: "camera.html" } } },
  worker: { format: "es" },
});
