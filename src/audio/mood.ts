import type { HegemonyState, PlayerId } from "../game/types";
import { unrestStatus } from "../game/unrest";
import { victoryThreats } from "../game/victory";
import { presentEventEffects, presentYearCard } from "../ui/effects";
import { hungerShortfall } from "../ui/frameSelectors";
import { ceremonyMood } from "../components/board/modals/ceremonyMood";
import { endingFor } from "../components/board/modals/ending";
import type { GameplayAudioContext, MusicMood, StingerTone } from "./types";

export type GameplayMoodInput = {
  /** True while the lobby or opening transition owns the screen. */
  inLobby: boolean;
  G: HegemonyState | null;
  viewerId: PlayerId | null;
  /** The seats people play: whether the game's end is theirs or a bot's. */
  humans: readonly PlayerId[];
  phase: string | null;
  /** Active forced moment kind from HegemonyBoard, if any. */
  momentKind:
    | "draft"
    | "riot"
    | "revolt"
    | "yearCard"
    | "gameOver"
    | "turnNotice"
    | "hunger"
    | "event"
    | "assembly"
    | null;
  /** Current stage of the Assembly sitting when an Assembly is active. */
  assemblyStage: "proposal" | "drawn" | "ballot" | "vote" | "result" | "rises" | null;
  /** Current ballot result index during Assembly verdict readouts (to key stingers). */
  assemblyResultIndex?: number;
  /** Active non-forced dialog kind from HegemonyBoard, if any. */
  activeModalKind: "populationPrompt" | "drawnCard" | "hand" | "ideas" | null;
};

/**
 * Pure selector mapping live Hegemony state into the five adaptive musical moods
 * (Lobby, Peace, Assembly, Crisis, Threat) plus ceremony ducking and stinger cues.
 */
export function deriveGameplayAudio(input: GameplayMoodInput): GameplayAudioContext {
  const {
    inLobby,
    G,
    viewerId,
    humans,
    phase,
    momentKind,
    assemblyStage,
    assemblyResultIndex,
    activeModalKind,
  } = input;

  if (inLobby || !G || !viewerId) {
    return {
      mood: "lobby",
      ducked: false,
      duckReason: null,
      stingerKey: null,
      stingerTone: null,
    };
  }

  const mood = deriveMood(G, viewerId, humans, phase, momentKind);
  const ceremony = deriveCeremonyDucking(
    G,
    humans,
    momentKind,
    assemblyStage,
    assemblyResultIndex ?? 0,
    activeModalKind,
  );

  return {
    mood,
    ...ceremony,
  };
}

function deriveMood(
  G: HegemonyState,
  viewerId: PlayerId,
  humans: readonly PlayerId[],
  phase: string | null,
  momentKind: GameplayMoodInput["momentKind"],
): MusicMood {
  // 0. The race is over: a triumph lets the tension go; a defeat keeps the music it fell to.
  if (G.phase === "gameOver" && G.winner && endingFor(G.winner, humans).mood === "triumph")
    return "peace";

  // 1. Victory-threat urgency takes highest priority (a rival stands poised to win).
  if (phase === "gameOver" || G.phase === "gameOver" || victoryThreats(G).length > 0) {
    return "threat";
  }

  // 2. Crisis tension: riot, revolt, hunger, active unrest/revolt tier, or Plague year card.
  const unrest = unrestStatus(G, viewerId);
  const hasSevereUnrest = unrest.tier === "unrest" || unrest.tier === "revolt";
  const isPlagueYear =
    G.activeYearCard?.effect.type === "unrestTokens" &&
    G.activeYearCard.effect.change === "placeOne";
  const hasHunger = G.pendingHunger !== null || hungerShortfall(G, viewerId) !== null;

  if (
    momentKind === "riot" ||
    momentKind === "revolt" ||
    momentKind === "hunger" ||
    G.pendingRiot !== null ||
    hasSevereUnrest ||
    hasHunger ||
    isPlagueYear
  ) {
    return "crisis";
  }

  // 3. Assembly debate whenever the house sits.
  if (G.assembly !== null || momentKind === "assembly") {
    return "assembly";
  }

  // 4. Default gameplay state: unhurried peaceful polis-building.
  return "peace";
}

function deriveCeremonyDucking(
  G: HegemonyState,
  humans: readonly PlayerId[],
  momentKind: GameplayMoodInput["momentKind"],
  assemblyStage: GameplayMoodInput["assemblyStage"],
  assemblyResultIndex: number,
  activeModalKind: GameplayMoodInput["activeModalKind"],
): {
  ducked: boolean;
  duckReason: string | null;
  stingerKey: string | null;
  stingerTone: StingerTone | null;
} {
  if (momentKind === "yearCard" && G.activeYearCard) {
    const tone = ceremonyMood(presentYearCard(G.activeYearCard).tone);
    return {
      ducked: true,
      duckReason: "Year card",
      stingerKey: `year:${G.year}:${G.activeYearCard.id}`,
      stingerTone: tone,
    };
  }
  if (momentKind === "event" && G.pendingPlayerEvent) {
    const tone = ceremonyMood(presentEventEffects(G.pendingPlayerEvent.card.effects).tone);
    return {
      ducked: true,
      duckReason: "Fate card",
      stingerKey: `event:${G.turn}:${G.pendingPlayerEvent.card.id}`,
      stingerTone: tone,
    };
  }
  if (momentKind === "riot") {
    return {
      ducked: true,
      duckReason: "Riot",
      stingerKey: `riot:${G.turn}`,
      stingerTone: "wound",
    };
  }
  if (momentKind === "revolt") {
    return {
      ducked: true,
      duckReason: "Revolt",
      stingerKey: `revolt:${G.turn}`,
      stingerTone: "wound",
    };
  }
  if (momentKind === "hunger") {
    return {
      ducked: true,
      duckReason: "Hunger",
      stingerKey: `hunger:${G.turn}`,
      stingerTone: "wound",
    };
  }
  if (momentKind === "gameOver" && G.winner) {
    const { mood } = endingFor(G.winner, humans);
    return {
      ducked: true,
      duckReason: mood === "triumph" ? "Victory" : "Defeat",
      // Two games may well end in one year: the log's length tells a rematch's end apart.
      stingerKey: `gameover:${G.turn}:${G.log.length}`,
      stingerTone: mood,
    };
  }
  if (momentKind === "assembly" && (assemblyStage === "result" || assemblyStage === "rises")) {
    return {
      ducked: true,
      duckReason: assemblyStage === "rises" ? "Assembly rises" : "Assembly verdict",
      stingerKey: `assembly:${G.year}:${assemblyStage}:${assemblyResultIndex}`,
      stingerTone: "rite",
    };
  }
  if (activeModalKind === "drawnCard") {
    return {
      ducked: true,
      duckReason: "Development card",
      stingerKey: `devcard:${G.turn}:${G.log.length}`,
      stingerTone: "gift",
    };
  }

  return {
    ducked: false,
    duckReason: null,
    stingerKey: null,
    stingerTone: null,
  };
}
