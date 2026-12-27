import { useEffect, useState } from "react";
import type { GameCommand } from "../game/legalMoves";
import type { HegemonyState, PlayerId } from "../game/types";
import { titleChanges, titleHolders } from "../game/victory";
import { isTyping } from "../ui/keys";

/**
 * AI turn pacing: how long each bot beat lingers on screen, plus the hold-Space
 * speed-up hotkey.
 *
 * Timing keeps every 3D card scene (Fate cards, Raiders, Agitators) and map reaction
 * (foundings, buildings, upgrades, title grabs) visible long enough to read before the
 * next action or turn begins, while letting players accelerate on demand by holding Space.
 */
export type BotBeatKind =
  | "opening"
  | "tradeAnswer"
  | "cardScene"
  | "major"
  | "placement"
  | "build"
  | "routine"
  | "assembly"
  | "assemblyQuick"
  | "turnEnd";

const NORMAL_DELAYS: Record<BotBeatKind, number> = {
  opening: 380,
  tradeAnswer: 180,
  cardScene: 1150,
  major: 950,
  placement: 950,
  build: 700,
  routine: 520,
  assembly: 520,
  assemblyQuick: 260,
  turnEnd: 360,
};

const BOOSTED_DELAYS: Record<BotBeatKind, number> = {
  opening: 30,
  tradeAnswer: 20,
  cardScene: 90,
  major: 75,
  placement: 75,
  build: 55,
  routine: 40,
  assembly: 40,
  assemblyQuick: 25,
  turnEnd: 25,
};

/** Classify how long a bot's just-executed step should linger so the player reads it. */
export function classifyBotBeat(
  prevG: HegemonyState,
  nextG: HegemonyState,
  _actor: PlayerId,
  command: GameCommand,
): BotBeatKind {
  const addedLogs = nextG.log.slice(prevG.log.length);
  const hadCardSceneMoment = addedLogs.some(
    (entry) =>
      entry.moment?.kind === "revolt" ||
      entry.moment?.kind === "riot" ||
      entry.moment?.kind === "freeCard" ||
      entry.moment?.kind === "playerEvent" ||
      entry.moment?.kind === "devCard",
  );
  const hadTitleChange =
    prevG.phase === "gameplay" && titleChanges(nextG, titleHolders(prevG)).length > 0;

  switch (command.type) {
    case "placeCapital":
    case "placeCity":
    case "placeColony":
      return "placement";
    case "resolveEvent":
      return command.decline ? "routine" : "cardScene";
    case "playDevCard":
    case "resolveRiot":
      return "cardScene";
    case "buyDevCard":
      return hadCardSceneMoment ? "cardScene" : hadTitleChange ? "major" : "routine";
    case "foundColony":
    case "upgradeColonyToCity":
    case "buyIdea":
    case "pickIdea":
      return "major";
    case "buildBuilding":
    case "resolveHunger":
    case "tradeOffer":
    case "tradeSettle":
      return hadTitleChange ? "major" : "build";
    case "tradeAnswer":
      return "tradeAnswer";
    case "assemblyPropose":
    case "assemblyProposeRepeal":
    case "assemblyVote":
    case "assemblyBribe":
      return "assembly";
    case "assemblyDraw":
    case "assemblyDiscardHeld":
    case "assemblyPass":
    case "assemblyReady":
    case "assemblyClose":
      return "assemblyQuick";
    case "endTurn":
      if (hadCardSceneMoment) return "cardScene";
      if (hadTitleChange) return "major";
      return "turnEnd";
    default:
      return hadTitleChange ? "major" : "routine";
  }
}

/** Milliseconds to hold after `kind` at normal pace or under Space speed-up. */
export function beatDelayMs(kind: BotBeatKind, boosted: boolean, nextIsHuman = false): number {
  if (kind === "turnEnd" && nextIsHuman) return 0;
  return boosted ? BOOSTED_DELAYS[kind] : NORMAL_DELAYS[kind];
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (isTyping(target)) return true;
  return Boolean(target.closest("button, a, [role='button'], [role='tab'], [role='option']"));
}

/**
 * Hold Space while bots are acting to accelerate them. Ignored while typing, while a
 * modal dialog owns the screen, or when an interactive control holds focus so Space
 * still activates buttons as expected.
 */
export function useSpaceBoost(active: boolean): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!active) {
      setHeld(false);
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.key !== " ") return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (isInteractiveTarget(event.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      if (!event.repeat) setHeld(true);
    };

    const release = () => setHeld(false);
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === " ") setHeld(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
    };
  }, [active]);

  return active && held;
}
