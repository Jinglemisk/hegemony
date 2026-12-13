import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: [...configDefaults.exclude, "src/**/*.soak.test.ts"],
    maxWorkers: 4,
    // The seat glazes are read from the token sheet (src/ui/playerGlazes.ts).
    css: { include: [/tokens\.css/] },
    execArgv: ["--no-experimental-webstorage"],
  },
});
