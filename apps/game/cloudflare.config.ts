import { defineConfig } from "cf/config";

export default defineConfig({
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? "",
  worker: {
    name: "driftlings",
    compatibilityDate: "2026-09-25",
    observability: { enabled: true },
    domains: ["driftlings.example"],
  },
});
