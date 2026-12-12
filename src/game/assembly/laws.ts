import { current, isDraft } from "immer";
import type {
  BuildingId,
  HegemonyState,
  MaterialResource,
  PlayerId,
  PopType,
  Resource,
  Resources,
  Settlement,
  SettlementKind,
} from "../types";
import type { Ruleset } from "../ruleset";
import { getResolutionCard } from "../content";
import { getTile, isCapital, realmPops } from "../core/query";
import { slaveUnhappiness } from "../happiness";
import type { LawCostedAction, LawEffect, ResolutionCard, SettlementScope } from "./types";
import type { GameContent } from "../content";
import type { ActiveLaw } from "./types";
import type { NationalIdeaOwnership } from "../ideaTypes";

export type StandingEffectSource = {
  kind: "law" | "idea";
  id: string;
  label: string;
  effects: LawEffect[];
};
type StandingQueries = { sources: StandingEffectSource[]; effects: LawEffect[] };
/** A query's result with the ids it was derived from: the standing Laws' cards, or a
 *  seat's Ideas, in order. */
type Derived = { from: unknown; ids: string[]; result: StandingQueries };
// A result depends only on frozen content and those ids, so it is kept by their value.
// The array the ids were read from is a shortcut to it, checked on every read: a copy
// made for a hypothetical is not frozen, and a rule may have written to it since.
const lawQueries = new WeakMap<GameContent, Map<string, StandingQueries>>();
const lawQueriesByArray = new WeakMap<ActiveLaw[], Derived>();
const seatQueries = new WeakMap<StandingQueries, Map<string, StandingQueries>>();
const seatQueriesByArray = new WeakMap<NationalIdeaOwnership[], Derived>();
function snapshot<T>(value: T): T {
  return isDraft(value) ? current(value) : value;
}
function query(sources: StandingEffectSource[]): StandingQueries {
  return { sources, effects: sources.flatMap((source) => source.effects) };
}
/** The cached result for `items` read from the same source, if their ids still match. */
function derived<T>(
  cache: WeakMap<T[], Derived>,
  items: T[],
  from: unknown,
  idOf: (item: T) => string,
): StandingQueries | undefined {
  const hit = cache.get(items);
  if (!hit || hit.from !== from || hit.ids.length !== items.length) return undefined;
  for (let index = 0; index < items.length; index += 1)
    if (idOf(items[index]) !== hit.ids[index]) return undefined;
  return hit.result;
}
/** Keep `compute`'s result by the ids' value under `from`, and by the array they came from. */
function derive<K extends object, T>(
  byValue: WeakMap<K, Map<string, StandingQueries>>,
  byArray: WeakMap<T[], Derived>,
  from: K,
  items: T[],
  idOf: (item: T) => string,
  compute: () => StandingQueries,
): StandingQueries {
  const ids = items.map(idOf);
  const key = ids.join("|");
  let results = byValue.get(from);
  if (!results) byValue.set(from, (results = new Map()));
  let result = results.get(key);
  if (!result) results.set(key, (result = compute()));
  byArray.set(items, { from, ids, result });
  return result;
}
const lawId = (law: ActiveLaw) => law.cardId;
const ideaId = (owned: NationalIdeaOwnership): string => owned.id;

/** Only results derived from immutable content are memoized. Mutable content fixtures
 * are derived afresh; no cache is written into game state. */
function lawQuery(G: HegemonyState): StandingQueries {
  const content = snapshot(G.definition.content);
  const activeLaws = snapshot(G.activeLaws);
  const cached = derived(lawQueriesByArray, activeLaws, content, lawId);
  if (cached) return cached;
  const compute = () =>
    query(
      activeLaws.flatMap((active) => {
        const card = getResolutionCard(content, active.cardId);
        return card?.kind === "law"
          ? [{ kind: "law" as const, id: card.id, label: card.name, effects: card.effects }]
          : [];
      }),
    );
  if (!Object.isFrozen(content) || !Object.isFrozen(content.resolutions)) return compute();
  return derive(lawQueries, lawQueriesByArray, content, activeLaws, lawId, compute);
}
function standingQuery(G: HegemonyState, playerID: PlayerId): StandingQueries {
  const laws = lawQuery(G);
  const nationalIdeas = snapshot(G.players[playerID].nationalIdeas);
  const cached = derived(seatQueriesByArray, nationalIdeas, laws, ideaId);
  if (cached) return cached;
  const content = snapshot(G.definition.content);
  const compute = () => {
    const ideas: StandingEffectSource[] = nationalIdeas.flatMap((owned) => {
      const idea = content.nationalIdeas.find((i) => i.id === owned.id);
      return idea ? [{ kind: "idea", id: idea.id, label: idea.name, effects: idea.effects }] : [];
    });
    return query([...laws.sources, ...ideas]);
  };
  // A Laws result from mutable content is fresh each call, so nothing is kept under it.
  if (!Object.isFrozen(content) || !Object.isFrozen(content.nationalIdeas)) return compute();
  return derive(seatQueries, seatQueriesByArray, laws, nationalIdeas, ideaId, compute);
}
/** A seat's standing effects: the table's Laws, then that seat's own Ideas. */
export function getStandingEffectSources(
  G: HegemonyState,
  playerID: PlayerId,
): StandingEffectSource[] {
  // Keep query results caller-owned, as before memoization.
  return standingQuery(G, playerID).sources.map((source) => ({ ...source }));
}
export function getStandingEffects(G: HegemonyState, playerID: PlayerId): LawEffect[] {
  return standingQuery(G, playerID).effects.slice();
}
/** The same sources and effects without the copy, for the engine's own loops: shared
 *  between calls, so read and never changed. */
export function standingSources(
  G: HegemonyState,
  playerID: PlayerId,
): readonly Readonly<StandingEffectSource>[] {
  return standingQuery(G, playerID).sources;
}
export function standingEffects(G: HegemonyState, playerID: PlayerId): readonly LawEffect[] {
  return standingQuery(G, playerID).effects;
}
/** The table's standing effects: the Laws alone, the same for every seat. Colony
 *  capacity, pop income and the slave resource are read from these; every other
 *  effect is the seat's: the Laws plus its own Ideas. */
export function getLawEffects(G: HegemonyState): LawEffect[] {
  return lawQuery(G).effects.slice();
}
/** Whether a settlement of this kind is in the scope. An unnamed kind is only in "all". */
export function inScope(scope: SettlementScope, kind?: SettlementKind): boolean {
  return scope === "all" || (kind !== undefined && (scope === "colony") === (kind === "colony"));
}
// A derived ruleset is kept per frozen base and standing Laws: the Laws' result is one
// object per set of Laws under frozen content, and a frozen base cannot change under it.
const derivedRulesets = new WeakMap<Ruleset, WeakMap<StandingQueries, Map<string, Ruleset>>>();
function frozenRules(base: Ruleset): boolean {
  return (
    Object.isFrozen(base) &&
    Object.isFrozen(base.settlements) &&
    Object.isFrozen(base.settlements.colony) &&
    Object.isFrozen(base.popIncome) &&
    Object.values(base.popIncome).every(
      (income) => Object.isFrozen(income) && Object.isFrozen(income.flat),
    )
  );
}
/** A derived ruleset; never written into the match definition or persisted. */
export function effectiveRuleset(G: HegemonyState, kind?: SettlementKind): Ruleset {
  if (G.activeLaws.length === 0) return G.ruleset;
  const base = snapshot(G.ruleset);
  const laws = lawQuery(G);
  let byLaws = derivedRulesets.get(base);
  if (!byLaws && frozenRules(base)) derivedRulesets.set(base, (byLaws = new WeakMap()));
  let byKind = byLaws?.get(laws);
  if (byLaws && !byKind) byLaws.set(laws, (byKind = new Map()));
  const cached = byKind?.get(kind ?? "");
  if (cached) return cached;
  const rules: Ruleset = {
    ...base,
    settlements: { ...base.settlements, colony: { ...base.settlements.colony } },
    popIncome: {
      citizens: { ...base.popIncome.citizens, flat: { ...base.popIncome.citizens.flat } },
      freemen: { ...base.popIncome.freemen, flat: { ...base.popIncome.freemen.flat } },
      slaves: { ...base.popIncome.slaves, flat: { ...base.popIncome.slaves.flat } },
    },
  };
  for (const effect of laws.effects) {
    if (effect.type === "colonyCapacity") rules.settlements.colony.popCapacity = effect.amount;
    if (effect.type === "popIncome" && inScope(effect.scope ?? "all", kind))
      rules.popIncome[effect.pop].flat[effect.resource] = effect.amount;
  }
  // A kept ruleset is shared between calls: frozen, as the base it patches is.
  if (byKind) {
    Object.freeze(rules.settlements.colony);
    Object.freeze(rules.settlements);
    for (const income of Object.values(rules.popIncome)) Object.freeze(Object.freeze(income).flat);
    Object.freeze(rules.popIncome);
    byKind.set(kind ?? "", Object.freeze(rules));
  }
  return rules;
}
export function isPriceLaw(card: ResolutionCard): boolean {
  return (
    card.kind === "law" &&
    card.effects.some((effect) => ["actionCost", "calmPayment"].includes(effect.type))
  );
}
/** An effect that adds a line of its own to the happiness level. */
function addsHappinessLine(effect: LawEffect): boolean {
  return effect.type === "happiness" || effect.type === "slaveUnrestWeight";
}
export function isHappinessLaw(card: ResolutionCard): boolean {
  return card.kind === "law" && card.effects.some(addsHappinessLine);
}
export function applyLawActionCost(
  G: HegemonyState,
  playerID: PlayerId,
  action: LawCostedAction,
  cost: Partial<Resources>,
  context: { pop?: PopType; buildingId?: BuildingId } = {},
): Partial<Resources> {
  for (const effect of standingEffects(G, playerID)) {
    if (
      effect.type === "actionCost" &&
      effect.action === action &&
      (!effect.pop || effect.pop === context.pop) &&
      (!effect.buildingIds ||
        (context.buildingId !== undefined && effect.buildingIds.includes(context.buildingId)))
    )
      return { ...effect.cost };
  }
  return cost;
}
export function getLawIncomeContributions(
  G: HegemonyState,
  playerID: PlayerId,
): Array<{ resource: Resource; amount: number; label: string; settlementId: string }> {
  return standingSources(G, playerID).flatMap((source) =>
    source.effects.flatMap((effect) => {
      if (effect.type !== "settlementIncome") return [];
      return G.players[playerID].settlements.flatMap((tileId) => {
        const settlement = getTile(G, tileId)?.settlements.find((s) => s.owner === playerID);
        if (!settlement || !inScope(effect.scope, settlement.kind)) return [];
        return [
          {
            resource: effect.resource,
            amount: effect.amount,
            label: source.label,
            settlementId: settlement.id,
          },
        ];
      });
    }),
  );
}
/** How many times a slave counts for unrest where no standing effect weighs it. */
export const SLAVE_UNREST_WEIGHT = 1;

/** How many times this seat's slaves count for unrest under its standing effects. */
export function slaveUnrestCount(G: HegemonyState, playerID: PlayerId): number {
  return (
    standingEffects(G, playerID).find((effect) => effect.type === "slaveUnrestWeight")?.amount ??
    SLAVE_UNREST_WEIGHT
  );
}
/** What working slaves make on any terrain under a standing Law, instead of their tile's. */
export function lawSlaveResource(G: HegemonyState): MaterialResource | undefined {
  return lawQuery(G).effects.find((effect) => effect.type === "slaveResource")?.resource;
}
/** The sources that forbid this seat new buildings of this kind. */
export function buildingForbiddenBy(
  G: HegemonyState,
  playerID: PlayerId,
  building: BuildingId,
): string[] {
  return standingSources(G, playerID).flatMap((source) =>
    source.effects.some(
      (effect) => effect.type === "buildingForbidden" && effect.building === building,
    )
      ? [source.label]
      : [],
  );
}
/** How many buildings this seat's colonies may hold, and the source that allows it;
 *  null when they raise nothing but a colony building. */
export function colonyBuildingLimit(
  G: HegemonyState,
  playerID: PlayerId,
): { amount: number; label: string } | null {
  for (const source of standingSources(G, playerID))
    for (const effect of source.effects)
      if (effect.type === "colonyBuildings") return { amount: effect.amount, label: source.label };
  return null;
}
/** How many colony pieces standing effects add to (or take from) this seat's limit. */
export function colonyLimitDelta(G: HegemonyState, playerID: PlayerId): number {
  return standingEffects(G, playerID).reduce(
    (n, effect) => n + (effect.type === "colonyLimit" ? effect.amount : 0),
    0,
  );
}
/** Votes standing effects add to (or take from) a seat's base for one of its settlements. */
export function settlementVoteDelta(
  G: HegemonyState,
  playerID: PlayerId,
  kind: SettlementKind,
): number {
  return standingEffects(G, playerID).reduce(
    (n, effect) =>
      n + (effect.type === "settlementVotes" && inScope(effect.scope, kind) ? effect.amount : 0),
    0,
  );
}
/** How many times this settlement may grow per turn, and the source that set it (null at
 *  the base): the ruleset's cap, scaled by a standing `growLimit` factor. A later source
 *  overrides an earlier one. Null is no cap, which only a factor of 0 closes. */
export function growLimit(
  G: HegemonyState,
  settlement: Settlement,
): { amount: number | null; label: string | null } {
  const cap = G.ruleset.turnCaps.grow;
  let limit: { amount: number | null; label: string | null } = { amount: cap, label: null };
  for (const source of standingSources(G, settlement.owner))
    for (const effect of source.effects)
      if (
        effect.type === "growLimit" &&
        (effect.scope === "colony"
          ? settlement.kind === "colony"
          : isCapital(G, settlement.owner, settlement.tileId))
      )
        limit = {
          amount: cap === null && effect.factor !== 0 ? null : (cap ?? 0) * effect.factor,
          label: source.label,
        };
  return limit;
}
/** Whether a standing effect leaves this owner's building idle: it stands and does nothing. */
export function buildingIdle(G: HegemonyState, owner: PlayerId, building: BuildingId): boolean {
  return standingEffects(G, owner).some(
    (effect) => effect.type === "buildingIdle" && effect.building === building,
  );
}
/** What one source adds to the level, or null when it has no happiness line. A slave
 *  weight (Manumission) changes the existing slave count; its extra charge is the line. */
function happinessLine(G: HegemonyState, effects: LawEffect[], slaves: number): number | null {
  let amount = 0;
  let adds = false;
  for (const effect of effects) {
    if (effect.type === "happiness") amount += effect.amount;
    if (effect.type === "slaveUnrestWeight")
      amount -= slaveUnhappiness(G, effect.amount * slaves) - slaveUnhappiness(G, slaves);
    adds ||= addsHappinessLine(effect);
  }
  return adds ? amount : null;
}
/** One line per Law, with its extra charge shown separately so the level's ledger still
 * explains the total. */
export function getLawHappinessContributions(
  G: HegemonyState,
  playerID: PlayerId,
): Array<{ amount: number; label: string }> {
  // The count the slave term uses: slaves on the move included.
  const { slaves } = realmPops(G, playerID);
  return standingQuery(G, playerID).sources.flatMap((source) => {
    const amount = happinessLine(G, source.effects, slaves);
    return amount === null ? [] : [{ amount, label: source.label }];
  });
}
/** `level` with each of those lines added in order, for a realm of `slaves` slaves. */
export function addLawHappiness(
  G: HegemonyState,
  playerID: PlayerId,
  slaves: number,
  level: number,
): number {
  for (const source of standingQuery(G, playerID).sources) {
    const amount = happinessLine(G, source.effects, slaves);
    if (amount !== null) level += amount;
  }
  return level;
}
export function getFoundColonyRiders(G: HegemonyState, playerID: PlayerId) {
  return standingSources(G, playerID).flatMap((source) =>
    source.effects.flatMap((effect) =>
      effect.type === "onFoundColony"
        ? [{ grantPop: effect.grantPop, amount: effect.amount ?? 1, label: source.label }]
        : [],
    ),
  );
}
