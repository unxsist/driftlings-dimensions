import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["packages/*/test/**/*.test.ts", "apps/api/test/**/*.test.ts", "apps/game/src/v2/net/**/*.test.ts", "apps/game/src/v2/i18n/**/*.test.ts", "apps/game/src/v2/world/**/*.test.ts"], testTimeout: 60000 },
});
