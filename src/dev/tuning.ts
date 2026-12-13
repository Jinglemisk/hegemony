import { getAuthoredGameContent } from "../game/content";
import type { GameContent } from "../game/content";
import { createGameDefinition, stableDefinitionHash } from "../game/definition";
import type { GameDefinition } from "../game/definition";
import { DEFAULT_RULESET, deriveRuleset, mergeRulesetPatches } from "../game/ruleset";
import type { Ruleset, RulesetPatch } from "../game/ruleset";
import { PLAYER_IDS } from "../game/data";
import type { BuildingDefinition, PlayerId } from "../game/types";
import { getTuningPreset, isTuningPresetId } from "./tuningPresets";
import type { TuningPresetId } from "./tuningPresets";

/**
 * The DEV tuning model. A tuning session is a flat map of dot-path → value overrides,
 * persisted to localStorage so it survives reloads but never touches source. The panel
 * (src/dev/TunePanel.tsx) edits it; {@link resolveTunedDefinition} resolves it at game
 * creation. Nothing here runs in a production build — the whole module is dev-gated at
 * its one call site and localStorage-guarded for non-browser (test/sim) contexts.
 *
 * Path grammar (the leaf is always a number or boolean):
 *   ruleset.<...>                      e.g. ruleset.actionCosts.foundColony.wood
 *   buildings.<id>.cost.<resource>     e.g. buildings.estate.cost.wood
 *   buildings.<id>.effects.<i>.amount  e.g. buildings.estate.effects.0.amount
 */

export type OverrideValue = number | boolean;
export type OverrideMap = Record<string, OverrideValue>;

const STORAGE_KEY = "hegemony-dev-overrides";
const PRESET_STORAGE_KEY = "hegemony-dev-tuning-preset-v1";

export function loadOverrides(): OverrideMap {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as OverrideMap) : {};
  } catch {
    return {};
  }
}

export function saveOverrides(map: OverrideMap): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage unavailable (private mode etc.) — tuning simply won't persist.
  }
}

export function loadTuningPresetId(): TuningPresetId | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(PRESET_STORAGE_KEY);
    return isTuningPresetId(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveTuningPresetId(id: TuningPresetId | null): void {
  if (typeof window === "undefined") return;
  try {
    if (id) window.localStorage.setItem(PRESET_STORAGE_KEY, id);
    else window.localStorage.removeItem(PRESET_STORAGE_KEY);
  } catch {
    // Storage unavailable — the preset still applies for the current reset only.
  }
}

// ── Dev fast-forward flag ────────────────────────────────────────────────────────────
// A persistent dev toggle, kept OUT of the tuning override map (which is for balance A/B
// that translates to a code patch). When on, every new game is fast-forwarded to the
// first Assembly — Year 2, four turns of seed-driven play in — so playtesting
// the rivalry layer never begins with four End Turn clicks. Set from the TUNE panel;
// read by the controller at game creation. Same effect as the `?dev=assembly` URL param,
// but sticky across reloads.

const START_AT_ASSEMBLY_KEY = "hegemony-dev-start-at-assembly";

export function loadStartAtAssembly(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(START_AT_ASSEMBLY_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveStartAtAssembly(on: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(START_AT_ASSEMBLY_KEY, on ? "1" : "0");
  } catch {
    // Storage unavailable (private mode etc.) — the toggle simply won't persist.
  }
}

// ── Who plays each seat ──────────────────────────────────────────────────────────────
// A person, or a bot: easy, medium, master (the hard level) or a personality (player
// trade's D4), so one person can play against bots. Like the fast-forward flag it stays out of the tuning map, and out of
// the match too: the engine does not care who sends a seat's commands. The controller
// plays the bot seats and follows a change at once.

export const SEAT_PLAYERS = [
  "human",
  "easy",
  "medium",
  "master",
  "slaver",
  "civic",
  "trader",
] as const;
export type SeatPlayer = (typeof SEAT_PLAYERS)[number];

const SEATS_KEY = "hegemony-dev-seats";
/** Fired on the window when the seats change. */
export const SEATS_EVENT = "hegemony-dev-seats";

/** Every seat a person by default, as hotseat always was. */
export function loadSeats(): Record<PlayerId, SeatPlayer> {
  const seats = Object.fromEntries(PLAYER_IDS.map((id) => [id, "human"])) as Record<
    PlayerId,
    SeatPlayer
  >;
  if (typeof window === "undefined") return seats;
  try {
    const saved = JSON.parse(window.localStorage.getItem(SEATS_KEY) ?? "{}");
    for (const id of PLAYER_IDS)
      if (SEAT_PLAYERS.includes(saved?.[id])) seats[id] = saved[id] as SeatPlayer;
  } catch {
    // Storage unavailable or garbled: everyone plays.
  }
  return seats;
}

export function saveSeats(seats: Record<PlayerId, SeatPlayer>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEATS_KEY, JSON.stringify(seats));
  } catch {
    // Storage unavailable: the change holds until the page reloads.
  }
  window.dispatchEvent(new CustomEvent(SEATS_EVENT, { detail: seats }));
}

// ── Path helpers ─────────────────────────────────────────────────────────────────────

function getByPath(root: unknown, segments: string[]): unknown {
  let cur: unknown = root;
  for (const key of segments) {
    if (cur == null || typeof cur !== "object") {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

/** Set `value` at `segments` in `obj`, creating plain-object links for missing parents
 *  (used to build a {@link deriveRuleset} patch; JS lets array indices be string keys). */
function setByPath(obj: Record<string, unknown>, segments: string[], value: unknown): void {
  let cur = obj;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const key = segments[i];
    const next = cur[key];
    if (next == null || typeof next !== "object") {
      cur[key] = {};
    }
    cur = cur[key] as Record<string, unknown>;
  }
  cur[segments[segments.length - 1]] = value;
}

/** The authored (code) value a path resolves to, for diffing and default display. */
function presetBaseline(presetId: TuningPresetId | null): {
  ruleset: Ruleset;
  content: GameContent;
} {
  const preset = getTuningPreset(presetId);
  const authored = getAuthoredGameContent();
  return {
    ruleset: preset ? deriveRuleset(DEFAULT_RULESET, preset.rulesetPatch) : DEFAULT_RULESET,
    content: preset ? preset.createContent(authored) : authored,
  };
}

export function tuningBaselineRuleset(presetId: TuningPresetId | null): Ruleset {
  return presetBaseline(presetId).ruleset;
}

export function defaultValueAt(
  path: string,
  presetId: TuningPresetId | null = null,
): OverrideValue | undefined {
  const segments = path.split(".");
  const baseline = presetBaseline(presetId);
  if (segments[0] === "ruleset") {
    return getByPath(baseline.ruleset, segments.slice(1)) as OverrideValue | undefined;
  }
  if (segments[0] === "buildings") {
    const building = baseline.content.buildings.find((candidate) => candidate.id === segments[1]);
    return building
      ? (getByPath(building, segments.slice(2)) as OverrideValue | undefined)
      : undefined;
  }
  return undefined;
}

/** The effective value at a path under a given override map — the override if present, else the code default. */
export function effectiveValueAt(
  map: OverrideMap,
  path: string,
  presetId: TuningPresetId | null = null,
): OverrideValue | undefined {
  return path in map ? map[path] : defaultValueAt(path, presetId);
}

// ── Applying overrides ─────────────────────────────────────────────────────────────

/** The ruleset PATCH implied by the `ruleset.*` overrides (the input to deriveRuleset),
 *  or null when the map touches no ruleset paths. Exposed so the headless sim can fold a
 *  tune-panel patch into its own ruleset-patch pipeline. */
export function rulesetPatchFromOverrides(map: OverrideMap): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  let touched = false;
  for (const [path, value] of Object.entries(map)) {
    const segments = path.split(".");
    if (segments[0] !== "ruleset") {
      continue;
    }
    setByPath(patch, segments.slice(1), value);
    touched = true;
  }
  return touched ? patch : null;
}

function cloneBuildings(base: BuildingDefinition[]): BuildingDefinition[] {
  return base.map((building) => ({
    ...building,
    cost: { ...building.cost },
    effects: building.effects.map((effect) => ({ ...effect })),
  }));
}

/** Apply the `buildings.*` overrides onto a deep copy of `base`; returns null when there
 *  are none, so the caller can clear the content override rather than install a clone. */
export function applyBuildingOverrides(
  base: BuildingDefinition[],
  map: OverrideMap,
): BuildingDefinition[] | null {
  const buildingPaths = Object.entries(map).filter(([path]) => path.startsWith("buildings."));
  if (buildingPaths.length === 0) {
    return null;
  }
  const clone = cloneBuildings(base);
  for (const [path, value] of buildingPaths) {
    const segments = path.split(".");
    const building = clone.find((candidate) => candidate.id === segments[1]);
    if (building) {
      setByPath(building as unknown as Record<string, unknown>, segments.slice(2), value);
    }
  }
  return clone;
}

export function stableTuningHash(value: unknown): string {
  return stableDefinitionHash(value);
}

export type ResolvedTuning = {
  ruleset: Ruleset;
  rulesetPatch: RulesetPatch | null;
  content: GameContent;
  definition: GameDefinition;
  presetId: TuningPresetId | null;
  resolvedContentHash: string;
  manualPatchHash: string | null;
};

/** Pure browser/simulator resolver. Precedence is mode → preset → explicit ruleset
 *  patch → manual dot-path overrides. Content is freshly cloned by every preset. */
export function resolveTuning(
  base: Ruleset,
  presetId: TuningPresetId | null,
  map: OverrideMap = {},
  explicitPatch: RulesetPatch | null = null,
): ResolvedTuning {
  const preset = getTuningPreset(presetId);
  const manualRuleset = rulesetPatchFromOverrides(map) as RulesetPatch | null;
  const rulesetPatch = mergeRulesetPatches(
    mergeRulesetPatches(preset?.rulesetPatch ?? null, explicitPatch),
    manualRuleset,
  );
  const authored = getAuthoredGameContent();
  const presetContent = preset ? preset.createContent(authored) : authored;
  const manualBuildings = applyBuildingOverrides(presetContent.buildings, map);
  const content = manualBuildings
    ? { ...presetContent, buildings: manualBuildings }
    : presetContent;

  const ruleset = rulesetPatch ? deriveRuleset(base, rulesetPatch) : base;
  const definition = createGameDefinition({ ruleset, content });

  return {
    ruleset,
    rulesetPatch,
    content,
    definition,
    presetId,
    resolvedContentHash: stableTuningHash(content),
    manualPatchHash: Object.keys(map).length > 0 ? stableTuningHash(map) : null,
  };
}

/**
 * The one browser integration point: called from the controller at game creation, with
 * the board's ruleset patch. It returns one immutable package without mutating
 * module-level content. Production packages the authored content with `base` and the
 * patch alone.
 */
export function resolveTunedDefinition(
  base: Ruleset,
  patch: RulesetPatch | null = null,
): GameDefinition {
  if (!import.meta.env.DEV) {
    return createGameDefinition({
      ruleset: patch ? deriveRuleset(base, patch) : base,
      content: getAuthoredGameContent(),
    });
  }
  const map = loadOverrides();
  const resolved = resolveTuning(base, loadTuningPresetId(), map, patch);
  return resolved.definition;
}
