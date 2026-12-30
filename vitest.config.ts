import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: [...configDefaults.exclude, "src/**/*.soak.test.ts"],
    maxWorkers: 4,
    // Catches hangs. The heaviest tests take 4 to 6 seconds on GitHub's shared cores.
    testTimeout: 20_000,
    execArgv: ["--no-experimental-webstorage"],
  },
});
