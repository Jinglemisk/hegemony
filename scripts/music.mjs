/**
 * music.mjs — Easy repository music file management CLI for Hegemony.
 *
 * Commands:
 *   npm run music:list   Show every audio file under assets/music/ grouped by mood
 *   npm run music:sync   Add newly dropped audio files to assets/music/tracks.json
 *                        (pass --prune to remove entries whose files were deleted)
 *   npm run music:check  Verify manifest integrity and that every mood has tracks
 */

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const ROOT = path.resolve(process.cwd(), "assets/music");
const MANIFEST_PATH = path.join(ROOT, "tracks.json");
const MOODS = ["lobby", "peace", "assembly", "crisis", "threat"];
const EXTENSIONS = new Set([".mp3", ".ogg", ".wav", ".m4a", ".flac", ".webm"]);

function walkAudio(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkAudio(full, base));
    } else if (EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      results.push(path.relative(base, full).split(path.sep).join("/"));
    }
  }
  return results.sort();
}

function titleFromFilename(relPath) {
  const base = path.basename(relPath, path.extname(relPath));
  return base
    .replace(/^\d+[-_.\s]+/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

function inferMoods(relPath) {
  const first = relPath.split("/")[0];
  return MOODS.includes(first) ? [first] : [...MOODS];
}

function loadManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    return { schema: 1, tracks: {} };
  }
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
}

const cmd = process.argv[2] ?? "list";
const prune = process.argv.includes("--prune");
const files = walkAudio(ROOT);
const manifest = loadManifest();
manifest.tracks ??= {};

if (cmd === "list") {
  console.log(`Hegemony music library (${files.length} files in assets/music/):\n`);
  for (const mood of MOODS) {
    const matching = files.filter((file) => {
      const entry = manifest.tracks[file];
      const moods = Array.isArray(entry?.moods) ? entry.moods : inferMoods(file);
      return moods.includes(mood);
    });
    console.log(`  ${mood.toUpperCase()} (${matching.length})`);
    for (const file of matching) {
      const entry = manifest.tracks[file];
      const title = entry?.title ?? titleFromFilename(file);
      const kb = Math.round(statSync(path.join(ROOT, file)).size / 1024);
      const status = entry?.enabled === false ? " [disabled]" : entry ? "" : " [auto-discovered]";
      console.log(
        `    · ${title.padEnd(26)} ${file.padEnd(36)} ${String(kb).padStart(4)} KB${status}`,
      );
    }
  }
} else if (cmd === "sync") {
  let added = 0;
  let removed = 0;
  for (const file of files) {
    if (!manifest.tracks[file]) {
      manifest.tracks[file] = {
        title: titleFromFilename(file),
        moods: inferMoods(file),
        gainDb: 0,
        enabled: true,
      };
      added += 1;
    }
  }
  if (prune) {
    const fileSet = new Set(files);
    for (const key of Object.keys(manifest.tracks)) {
      if (!fileSet.has(key)) {
        delete manifest.tracks[key];
        removed += 1;
      }
    }
  }
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Synced assets/music/tracks.json (+${added} added, -${removed} pruned).`);
} else if (cmd === "check") {
  const errors = [];
  const fileSet = new Set(files);
  for (const [key, entry] of Object.entries(manifest.tracks)) {
    if (!fileSet.has(key)) {
      errors.push(`Manifest entry "${key}" has no file on disk.`);
    }
    if (Array.isArray(entry?.moods)) {
      for (const m of entry.moods) {
        if (!MOODS.includes(m)) errors.push(`Manifest entry "${key}" has unknown mood "${m}".`);
      }
    }
  }
  for (const mood of MOODS) {
    const enabled = files.filter((file) => {
      const entry = manifest.tracks[file];
      if (entry?.enabled === false) return false;
      const moods = Array.isArray(entry?.moods) ? entry.moods : inferMoods(file);
      return moods.includes(mood);
    });
    if (enabled.length === 0) {
      errors.push(`Mood "${mood}" has no enabled tracks.`);
    }
  }
  if (errors.length > 0) {
    console.error("Music library check failed:");
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(`Music library check passed: ${files.length} files across ${MOODS.length} moods.`);
} else {
  console.error(`Unknown music command: ${cmd}. Use list, sync, or check.`);
  process.exit(1);
}
