import { SEAT_IDS } from "../game/data";
import type { PlayerId } from "../game/types";
import tokens from "../styles/frame/tokens.css?raw";
import { COIN_NAMES, GLAZE_IDS, COIN_IDS } from "../lobby/lobby";
import type { CoinId, GlazeId, MatchSeat } from "../lobby/lobby";

/**
 * Who each seat is, visually. This is the frontend's business, which is why it
 * lives here and not beside the rules — `src/game/data.ts` used to carry a
 * `PLAYER_COLORS` map of Tailwind primaries (`#1e3a8a`, `#eab308`, `#7c3aed`,
 * `#c1121f`), four saturated web colours in a game otherwise painted entirely in
 * fired clay. They fought the palette everywhere they appeared.
 *
 * Two rules hold this together, and they are the reason five players stay legible
 * on a board of forty tiles:
 *
 * 1. **A glaze is identity and nothing else.** It never says good or bad — that
 *    is `--pos`/`--neg`, on text, next to a sign.
 * 2. **A glaze never travels alone.** Every owner mark carries the seat's Greek
 *    blazon letter and an ivory keyline, so the seats are told apart by shape as
 *    well as hue and survive both a colour-blind player and the sea behind them.
 */
export type PlayerGlaze = {
  id: PlayerId;
  name: string;
  /** The glaze's own name — these are real ceramic colours, and the UI says them. */
  glaze: string;
  /** The fired colour, read from the token table's `--seat-*`; inline styles get it
   *  through --owner and the map takes it as it is. */
  color: string;
  /** The seat's blazon: the Greek initial of the PLAYER's name, not the glaze's —
   *  two glazes start with kappa, and the blazon has to stay unique. */
  blazon: string;
  /** The struck coin's emblem, chosen apart from the glaze in the lobby. */
  coin: CoinId;
};

/** A glaze's fired colour, from the token table: tokens.css is where colours are defined. */
function seatColour(glaze: GlazeId): string {
  const found = new RegExp(`--seat-${glaze}:\\s*(#[0-9a-f]{6})`, "i").exec(tokens);
  if (!found) throw new Error(`tokens.css has no --seat-${glaze}`);
  return found[1];
}

/** No glaze shares a hue with the board: Melichron (honey) left on 2026-10-28, as it read
 *  as the plains' wheat. Every glaze is dark enough for an ivory blazon. Prasinos, a leek
 *  green well off the forest's olive and the sea's teal, is the fifth seat's placeholder
 *  until the owner picks its glaze. */
const GLAZE_NAMES: Record<GlazeId, string> = {
  kyanos: "Kyanos",
  melas: "Melas",
  porphyra: "Porphyra",
  kinnabari: "Kinnabari",
  prasinos: "Prasinos",
};
export const GLAZES = Object.fromEntries(
  GLAZE_IDS.map((id) => [id, { glaze: GLAZE_NAMES[id], color: seatColour(id) }]),
) as Record<GlazeId, { glaze: string; color: string }>;

/** Epsilon is a plain struck coin, the fifth seat's placeholder until its art is picked. */
export const COIN_LABELS: Record<CoinId, string> = {
  owl: "Owl",
  horse: "Winged horse",
  turtle: "Turtle",
  lion: "Lion",
  epsilon: "Epsilon",
};

const CLASSIC_BLAZONS = ["Δ", "Ν", "Θ", "Κ", "Λ"];

/**
 * The table now playing, by seat. The lobby seats it once, before the board mounts
 * ({@link seatTheTable}), and it holds for the whole match, so every reader can look a
 * seat up at render time. Until then it is the classic table: Damon in Kyanos, Nikos in
 * Melas, Theron in Porphyra, Kyros in Kinnabari, and a fifth seat, Lykos in Prasinos.
 */
export const PLAYER_GLAZES: Record<PlayerId, PlayerGlaze> = Object.fromEntries(
  SEAT_IDS.map((id, i) => [
    id,
    {
      id,
      name: COIN_NAMES[COIN_IDS[i]],
      ...GLAZES[GLAZE_IDS[i]],
      blazon: CLASSIC_BLAZONS[i],
      coin: COIN_IDS[i],
    },
  ]),
) as Record<PlayerId, PlayerGlaze>;

/** Seat a match's table. Each seat's entry is updated in place, so lists built from
 *  this table stay current. */
export function seatTheTable(seats: Partial<Record<PlayerId, MatchSeat>>): void {
  for (const id of SEAT_IDS) {
    const seat = seats[id];
    if (!seat) continue;
    Object.assign(PLAYER_GLAZES[id], {
      name: seat.name,
      ...GLAZES[seat.glaze],
      blazon: seat.blazon,
      coin: seat.coin,
    });
  }
}

/** The fired colour for a seat. The one call site anything should use for a hex. */
export function glazeOf(playerId: PlayerId): string {
  return PLAYER_GLAZES[playerId].color;
}

/** The match's seats' identities, in turn order. */
export function glazesOf(seats: readonly PlayerId[]): PlayerGlaze[] {
  return seats.map((id) => PLAYER_GLAZES[id]);
}
