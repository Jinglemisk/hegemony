import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: [...configDefaults.exclude, "src/**/*.soak.test.ts"],
    maxWorkers: 4,
    execArgv: ["--no-experimental-webstorage"],
  },
});
