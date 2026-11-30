/**
 * Axis-aware test & check router for local agents, developers, and CI.
 *
 * Hegemony's architecture isolates `src/game` (pure engine), `src/sim` (headless
 * AI/telemetry), `src/components` + `src/ui` + `src/styles` (frontend), and `docs/`.
 * Inspecting `git diff` lets frontend work skip simulation suites, simulation work
 * skip browser/UI suites, and docs work run only documentation checks.
 *
 * Usage:
 *   npm run test:affected                       run checks for uncommitted or branch edits
 *   node scripts/test-affected.mjs --base main  diff against an explicit base ref
 *   node scripts/test-affected.mjs --all        force all fast gates + full Vitest suite
 *   node scripts/test-affected.mjs --github-output [--base <sha>] [--all]
 */

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import process from "node:process";

const args = process.argv.slice(2);
const forceAll = args.includes("--all");
const githubOutput = args.includes("--github-output");
const baseIdx = args.indexOf("--base");
const explicitBase = baseIdx !== -1 ? args[baseIdx + 1] : null;

function git(...gitArgs) {
  try {
    return execFileSync("git", gitArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    return [];
  }
}

function detectChangedFiles() {
  if (forceAll) return [];

  if (explicitBase) {
    const threeDot = git("diff", "--name-only", `${explicitBase}...HEAD`);
    if (threeDot.length > 0) return threeDot;
    return git("diff", "--name-only", explicitBase);
  }

  // Local working tree + staged + untracked files first.
  const porcelain = git("status", "--porcelain");
  const dirty = porcelain
    .map((line) => line.slice(3).trim())
    .map((entry) => (entry.includes(" -> ") ? entry.split(" -> ").at(-1) : entry))
    .filter(
      (file) =>
        file &&
        !file.startsWith("output/") &&
        !file.startsWith("outputs/") &&
        !file.startsWith(".playwright-") &&
        !file.startsWith(".sim/"),
    );

  if (dirty.length > 0) return [...new Set(dirty)];

  // Clean working tree: compare current branch against main (or HEAD~1 on main).
  for (const ref of ["origin/main", "main"]) {
    const branchDiff = git("diff", "--name-only", `${ref}...HEAD`);
    if (branchDiff.length > 0) return branchDiff;
  }

  return git("diff", "--name-only", "HEAD~1");
}

const ROOT_CONFIG_FILES = new Set([
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "vitest.config.ts",
  "eslint.config.js",
  "knip.json",
  ".github/workflows/ci.yml",
  "scripts/test-affected.mjs",
]);

function classify(files) {
  if (forceAll || files.length === 0) {
    return {
      all: true,
      docs: true,
      code: true,
      uiCheck: true,
      e2e: true,
      vitestDirs: ["src"],
    };
  }

  let all = false;
  let docs = false;
  let code = false;
  let uiCheck = false;
  let e2e = false;
  const vitestSet = new Set();

  for (const file of files) {
    if (ROOT_CONFIG_FILES.has(file)) {
      all = true;
      break;
    }

    if (file.startsWith("docs/") || file.endsWith(".md") || file === "scripts/check-docs.mjs") {
      docs = true;
      continue;
    }

    if (file.startsWith("e2e/") || file === "playwright.config.ts") {
      code = true;
      e2e = true;
      continue;
    }

    if (file.startsWith("src/sim/")) {
      code = true;
      vitestSet.add("src/sim");
      vitestSet.add("src/parity");
      continue;
    }

    if (file.startsWith("src/parity/")) {
      code = true;
      vitestSet.add("src/parity");
      continue;
    }

    if (file.startsWith("src/game/")) {
      // Engine rules feed UI, simulation, parity, and browser flows.
      code = true;
      uiCheck = true;
      e2e = true;
      vitestSet.add("src");
      continue;
    }

    if (
      file.startsWith("src/components/") ||
      file.startsWith("src/ui/") ||
      file.startsWith("src/styles/") ||
      file.startsWith("src/client/") ||
      file.startsWith("src/dev/") ||
      file.startsWith("src/") ||
      file === "index.html" ||
      file.startsWith("assets/") ||
      file === "scripts/check-ui-system.mjs" ||
      file.startsWith("scripts/audit-ui-")
    ) {
      code = true;
      uiCheck = true;
      e2e = true;
      vitestSet.add("src/components");
      vitestSet.add("src/ui");
      vitestSet.add("src/dev");
      vitestSet.add("src/parity");
      // `src/sim/format.ts` is the sole sim file importing from `src/ui/effects.ts`.
      if (file === "src/ui/effects.ts") {
        vitestSet.add("src/sim/telemetry.test.ts");
      }
      continue;
    }

    // Any other script or config file: run code checks conservatively.
    code = true;
    vitestSet.add("src/parity");
  }

  if (all) {
    return {
      all: true,
      docs: true,
      code: true,
      uiCheck: true,
      e2e: true,
      vitestDirs: ["src"],
    };
  }

  const vitestDirs = vitestSet.has("src") ? ["src"] : [...vitestSet];
  return { all: false, docs, code, uiCheck, e2e, vitestDirs };
}

const changedFiles = detectChangedFiles();
const plan = classify(changedFiles);

console.log(
  forceAll
    ? "Affected plan: --all (running all checks and suites)"
    : `Affected plan (${changedFiles.length} changed file${changedFiles.length === 1 ? "" : "s"}): ` +
        `docs=${plan.docs} code=${plan.code} ui=${plan.uiCheck} vitest=[${plan.vitestDirs.join(", ") || "none"}] e2e=${plan.e2e}`,
);

if (githubOutput) {
  const outPath = process.env.GITHUB_OUTPUT;
  const lines = [
    `docs=${plan.docs}`,
    `code=${plan.code}`,
    `ui_check=${plan.uiCheck}`,
    `e2e=${plan.e2e}`,
    `has_vitest=${plan.vitestDirs.length > 0}`,
    `vitest_targets=${plan.vitestDirs.join(" ")}`,
  ];
  if (outPath) {
    appendFileSync(outPath, `${lines.join("\n")}\n`);
  } else {
    console.log(lines.join("\n"));
  }
  process.exit(0);
}

function runStep(label, command, commandArgs) {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, commandArgs, { stdio: "inherit" });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (plan.docs) {
  runStep("Documentation checks", "node", ["scripts/check-docs.mjs"]);
}

if (plan.uiCheck) {
  runStep("UI design-system ratchet", "node", ["scripts/check-ui-system.mjs"]);
}

if (plan.vitestDirs.length > 0) {
  runStep(`Vitest (${plan.vitestDirs.join(" ")})`, "npx", ["vitest", "run", ...plan.vitestDirs]);
}

if (plan.e2e && !plan.all) {
  console.log(
    "\nℹ Browser/UI surfaces changed — run `npm run test:browser` if interactive flows were modified.",
  );
}
