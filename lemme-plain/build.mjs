import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { fileURLToPath } from "node:url";

const VALID_STATUSES = new Set(["todo", "wip", "done", "deferred"]);
const DATA_PLACEHOLDER = "/*__LEMME_DATA__*/";

const lemmeDir = path.dirname(fileURLToPath(import.meta.url));
const metaPath = path.join(lemmeDir, "meta.json");
const itemsDir = path.join(lemmeDir, "items");
const templatePath = path.join(lemmeDir, "template.html");
const indexJsonPath = path.join(lemmeDir, "index.json");
const indexHtmlPath = path.join(lemmeDir, "index.html");

function compareIdNatural(a, b) {
  const matchA = /^([A-Z]+)-(\d+)$/.exec(a);
  const matchB = /^([A-Z]+)-(\d+)$/.exec(b);
  if (matchA && matchB) {
    if (matchA[1] !== matchB[1]) return matchA[1].localeCompare(matchB[1]);
    return Number(matchA[2]) - Number(matchB[2]);
  }
  return a.localeCompare(b);
}

function sameIdSet(listA, listB) {
  if (listA.length !== listB.length) return false;
  const setA = new Set(listA);
  return listB.every((id) => setA.has(id));
}

function sameTouchList(listA, listB) {
  if (listA.length !== listB.length) return false;
  const key = (entry) => `${entry.id}\0${entry.reason}`;
  const setA = new Set(listA.map(key));
  return listB.every((entry) => setA.has(key(entry)));
}

function serializeForInlineScript(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function formatBytes(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function build() {
  const startedAt = performance.now();

  const [metaRaw, itemEntries, templateHtml] = await Promise.all([
    readFile(metaPath, "utf8"),
    readdir(itemsDir, { withFileTypes: true }),
    readFile(templatePath, "utf8"),
  ]);

  const meta = JSON.parse(metaRaw);
  const trackOrder = new Map((meta.tracks ?? []).map((track, index) => [track.id, index]));
  const pillarOrder = new Map((meta.pillars ?? []).map((pillar, index) => [pillar.slug, index]));
  const errors = [];

  const jsonFiles = itemEntries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();

  if (jsonFiles.length === 0) {
    throw new Error("No item JSON files found in lemme/items/");
  }

  const loadedItems = await Promise.all(
    jsonFiles.map(async (filename) => {
      const filePath = path.join(itemsDir, filename);
      const raw = await readFile(filePath, "utf8");
      const item = JSON.parse(raw);
      return { filename, item };
    }),
  );

  const itemById = new Map();
  for (const { filename, item } of loadedItems) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id) {
      errors.push(`lemme/items/${filename}: missing or invalid "id"`);
      continue;
    }
    const expectedFilename = `${item.id}.json`;
    if (filename !== expectedFilename) {
      errors.push(
        `lemme/items/${filename}: filename must match item id "${item.id}" (${expectedFilename})`,
      );
    }
    if (itemById.has(item.id)) {
      errors.push(`Duplicate item id "${item.id}"`);
      continue;
    }
    if (!VALID_STATUSES.has(item.status)) {
      errors.push(
        `lemme/items/${filename}: invalid status "${String(item.status)}" (expected todo|wip|done|deferred)`,
      );
    }
    if (typeof item.notes !== "string") {
      errors.push(`lemme/items/${filename}: "notes" must be a string`);
    }
    if (!trackOrder.has(item.track_id)) {
      errors.push(`lemme/items/${filename}: unknown track_id "${String(item.track_id)}"`);
    }
    if (!pillarOrder.has(item.pillar_slug)) {
      errors.push(`lemme/items/${filename}: unknown pillar_slug "${String(item.pillar_slug)}"`);
    }
    if (!Array.isArray(item.depends_on)) {
      errors.push(`lemme/items/${filename}: "depends_on" must be an array`);
    }
    itemById.set(item.id, item);
  }

  // Deterministic ordering matching meta.pillars order, then natural ID (fallback: track order).
  const sortedItems = [...itemById.values()].sort((a, b) => {
    const pillarA = pillarOrder.get(a.pillar_slug) ?? Number.MAX_SAFE_INTEGER;
    const pillarB = pillarOrder.get(b.pillar_slug) ?? Number.MAX_SAFE_INTEGER;
    if (pillarA !== pillarB) return pillarA - pillarB;
    const idCmp = compareIdNatural(a.id, b.id);
    if (idCmp !== 0) return idCmp;
    const trackA = trackOrder.get(a.track_id) ?? Number.MAX_SAFE_INTEGER;
    const trackB = trackOrder.get(b.track_id) ?? Number.MAX_SAFE_INTEGER;
    return trackA - trackB;
  });

  // Validate hard dependency references
  for (const item of sortedItems) {
    for (const depId of item.depends_on ?? []) {
      if (depId === item.id) {
        errors.push(`${item.id}: depends_on cannot reference itself`);
      } else if (!itemById.has(depId)) {
        errors.push(`${item.id}: depends_on references missing item "${depId}"`);
      }
    }
  }

  // Validate soft_edges references
  const softEdges = meta.soft_edges ?? [];
  for (const edge of softEdges) {
    if (!itemById.has(edge.a)) {
      errors.push(`meta.json soft_edges: missing item "${edge.a}"`);
    }
    if (!itemById.has(edge.b)) {
      errors.push(`meta.json soft_edges: missing item "${edge.b}"`);
    }
    if (edge.a === edge.b) {
      errors.push(`meta.json soft_edges: self-edge on "${edge.a}"`);
    }
  }

  // Validate parallel_waves references and build item -> wave lookup
  const waveByItemId = new Map();
  for (let index = 0; index < (meta.parallel_waves ?? []).length; index += 1) {
    const wave = meta.parallel_waves[index];
    const waveLabel = `Wave ${index + 1}`;
    for (const id of wave.ids ?? []) {
      if (!itemById.has(id)) {
        errors.push(`meta.json parallel_waves (${wave.wave}): missing item "${id}"`);
      } else {
        waveByItemId.set(id, waveLabel);
      }
    }
  }

  // Detect cycles & compute topological depth from depends_on
  const topoDepth = new Map();
  const visitState = new Map(); // 1 = visiting, 2 = visited

  function computeDepth(id, stack) {
    if (topoDepth.has(id)) return topoDepth.get(id);
    if (visitState.get(id) === 1) {
      errors.push(`Dependency cycle detected: ${[...stack, id].join(" -> ")}`);
      return 0;
    }
    visitState.set(id, 1);
    const deps = itemById.get(id)?.depends_on ?? [];
    let depth = 0;
    for (const depId of deps) {
      if (itemById.has(depId)) {
        depth = Math.max(depth, 1 + computeDepth(depId, [...stack, id]));
      }
    }
    visitState.set(id, 2);
    topoDepth.set(id, depth);
    return depth;
  }

  for (const item of sortedItems) {
    computeDepth(item.id, []);
  }

  if (errors.length > 0) {
    console.error("Checklist build validation failed:\n");
    for (const err of errors) {
      console.error(`- ${err}`);
    }
    process.exit(1);
  }

  // Derive reverse unblocks & soft touches; preserve original array order when sets match
  const derivedUnblocks = new Map(sortedItems.map((item) => [item.id, []]));
  for (const item of sortedItems) {
    for (const depId of item.depends_on) {
      derivedUnblocks.get(depId).push(item.id);
    }
  }

  const derivedTouches = new Map(sortedItems.map((item) => [item.id, []]));
  for (const edge of softEdges) {
    derivedTouches.get(edge.a).push({ id: edge.b, reason: edge.reason });
    derivedTouches.get(edge.b).push({ id: edge.a, reason: edge.reason });
  }

  const assembledItems = sortedItems.map((item) => {
    const expectedUnblocks = derivedUnblocks.get(item.id);
    const unblocks =
      Array.isArray(item.unblocks) && sameIdSet(item.unblocks, expectedUnblocks)
        ? item.unblocks
        : expectedUnblocks;

    const expectedTouches = derivedTouches.get(item.id);
    const touches =
      Array.isArray(item.touches) && sameTouchList(item.touches, expectedTouches)
        ? item.touches
        : expectedTouches;

    return {
      ...item,
      unblocks,
      touches,
      topo_depth: topoDepth.get(item.id),
    };
  });

  // Compute live totals
  const totals = {
    pillars: (meta.pillars ?? []).length,
    items: assembledItems.length,
    p0: assembledItems.filter((item) => item.priority.startsWith("P0")).length,
    p1: assembledItems.filter((item) => item.priority.startsWith("P1")).length,
    p2: assembledItems.filter((item) => item.priority.startsWith("P2")).length,
    missing: assembledItems.filter((item) => item.current_state === "missing").length,
    partial: assembledItems.filter((item) => item.current_state === "partial").length,
    needs_polish: assembledItems.filter((item) => item.current_state === "needs_polish").length,
  };

  const statusCounts = {
    todo: assembledItems.filter((item) => item.status === "todo").length,
    wip: assembledItems.filter((item) => item.status === "wip").length,
    done: assembledItems.filter((item) => item.status === "done").length,
    deferred: assembledItems.filter((item) => item.status === "deferred").length,
  };

  const assembledData = {
    game: meta.game,
    audit_date: meta.audit_date,
    overall_score: meta.overall_score,
    totals,
    pillars: meta.pillars,
    items: assembledItems,
    tracks: meta.tracks,
    parallel_waves: meta.parallel_waves,
    journey_stats: meta.journey_stats,
    soft_edges: softEdges,
  };

  // Build slim planning index (lemme/index.json)
  const indexJson = {
    meta: {
      game: meta.game,
      audit_date: meta.audit_date,
      overall_score: meta.overall_score,
      totals: {
        ...totals,
        ...statusCounts,
      },
    },
    tracks: meta.tracks,
    parallel_waves: meta.parallel_waves,
    soft_edges: softEdges,
    items: assembledItems.map((item) => ({
      id: item.id,
      title: item.title,
      pillar: item.pillar,
      track: item.track_id,
      priority: item.priority,
      effort: item.effort,
      status: item.status,
      deps: item.depends_on,
      unblocks: item.unblocks,
      soft_touches: item.touches.map((touch) => touch.id),
      wave: waveByItemId.get(item.id) ?? null,
      file: `lemme/items/${item.id}.json`,
    })),
  };

  const placeholderMatches = templateHtml.split(DATA_PLACEHOLDER).length - 1;
  if (placeholderMatches !== 1) {
    throw new Error(
      `lemme/template.html must contain ${DATA_PLACEHOLDER} exactly once (found ${placeholderMatches})`,
    );
  }

  const serializedData = serializeForInlineScript(assembledData);
  const compiledHtml = templateHtml.replace(DATA_PLACEHOLDER, () => serializedData);
  const formattedIndexJson = `${JSON.stringify(indexJson, null, 2)}\n`;

  await Promise.all([
    writeFile(indexJsonPath, formattedIndexJson, "utf8"),
    writeFile(indexHtmlPath, compiledHtml, "utf8"),
  ]);

  const elapsedMs = (performance.now() - startedAt).toFixed(1);
  const indexJsonBytes = Buffer.byteLength(formattedIndexJson, "utf8");
  const indexHtmlBytes = Buffer.byteLength(compiledHtml, "utf8");

  console.log(
    `Built ${assembledItems.length} items in ${elapsedMs} ms -> lemme/index.json (${formatBytes(indexJsonBytes)}), lemme/index.html (${formatBytes(indexHtmlBytes)})`,
  );
}

build().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
