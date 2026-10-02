import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["packages/*/test/**/*.test.ts", "apps/api/test/**/*.test.ts", "apps/game/src/v2/net/**/*.test.ts"], testTimeout: 60000 },
});
