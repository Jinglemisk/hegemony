import {
  formatPopName,
  formatRuleNumber,
  formatRuleResourceDelta,
  formatTokenChange,
} from "./core/format";
import { realmPops } from "./core/query";
import { cloneResources, diffResources } from "./core/resources";
import type { HegemonyState, PlayerId, PopType } from "./types";

/** What happens to a seat from here on: its stocks, its Unrest tokens and its pops. The
 *  answer is read off the board, so it says what a card did, not what the card prints. */
export function watchSeat(G: HegemonyState, seat: PlayerId): () => string {
  const resources = cloneResources(G.players[seat].resources);
  const tokens = G.players[seat].unrestTokens;
  const pops = { ...realmPops(G, seat) };
  return () => {
    const said: string[] = [];
    const stocks = diffResources(G.players[seat].resources, resources);
    if (Object.values(stocks).some(Boolean)) said.push(formatRuleResourceDelta(stocks));
    const placed = G.players[seat].unrestTokens - tokens;
    if (placed) said.push(formatTokenChange(placed));
    for (const [pop, n] of Object.entries(realmPops(G, seat)) as [PopType, number][]) {
      const change = n - pops[pop];
      if (change) said.push(`${formatRuleNumber(change, true)} ${formatPopName(pop, change)}`);
    }
    return said.join(", ") || "no change";
  };
}
