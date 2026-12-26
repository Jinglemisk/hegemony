import { useEffect, useState, useSyncExternalStore } from "react";
import type { GameCommand } from "../game/legalMoves";
import type { HegemonyState, PlayerId } from "../game/types";
import { titleChanges, titleHolders } from "../game/victory";
import { isTyping } from "../ui/keys";

/**
 * AI turn pacing: how long each bot beat lingers on screen, the player's persistent
 * speed choice (`normal` / `fast` / `instant`), and the hold-Space speed-up hotkey.
 *
 * Timing keeps every 3D card scene (Fate cards, Raiders, Agitators) and map reaction
 * (foundings, buildings, upgrades, title grabs) visible long enough to read before the
 * next action or turn begins, while letting veterans accelerate on demand.
 */
export type BotSpeed = "normal" | "fast" | "instant";

export const BOT_SPEED_OPTIONS: ReadonlyArray<{ speed: BotSpeed; label: string }> = [
  { speed: "normal", label: "Normal" },
  { speed: "fast", label: "Fast" },
  { speed: "instant", label: "Instant" },
];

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

const DELAYS: Record<BotSpeed, Record<BotBeatKind, number>> = {
  normal: {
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
  },
  fast: {
    opening: 140,
    tradeAnswer: 80,
    cardScene: 420,
    major: 360,
    placement: 360,
    build: 260,
    routine: 200,
    assembly: 200,
    assemblyQuick: 100,
    turnEnd: 120,
  },
  instant: {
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
  },
};

const STORAGE_KEY = "hegemony.botSpeed";
const VALID_SPEEDS = new Set<BotSpeed>(["normal", "fast", "instant"]);
const listeners = new Set<() => void>();

let current: BotSpeed | null = null;

function stored(): BotSpeed | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY) as BotSpeed | null;
    return value && VALID_SPEEDS.has(value) ? value : null;
  } catch {
    return null;
  }
}

function read(): BotSpeed {
  return (current ??= stored() ?? "normal");
}

export function setBotSpeed(speed: BotSpeed): void {
  current = speed;
  try {
    localStorage.setItem(STORAGE_KEY, speed);
  } catch {
    // Private mode or blocked storage: the choice holds for this visit only.
  }
  listeners.forEach((listener) => listener());
}

/** Cycle Normal → Fast → Instant → Normal for one-click banner toggles. */
export function nextBotSpeed(speed: BotSpeed): BotSpeed {
  return speed === "normal" ? "fast" : speed === "fast" ? "instant" : "normal";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Persistent AI pace preference, synced across every consumer (banner, Menu, controller). */
export function useBotSpeed(): [BotSpeed, (speed: BotSpeed) => void] {
  const speed = useSyncExternalStore(subscribe, read, () => "normal" as BotSpeed);
  return [speed, setBotSpeed];
}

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

/** Milliseconds to hold after `kind` at the active pace (or under Space speed-up). */
export function beatDelayMs(
  kind: BotBeatKind,
  speed: BotSpeed,
  boosted: boolean,
  nextIsHuman = false,
): number {
  if (kind === "turnEnd" && nextIsHuman) return 0;
  const effective: BotSpeed = boosted ? "instant" : speed;
  return DELAYS[effective][kind];
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (isTyping(target)) return true;
  return Boolean(target.closest("button, a, [role='button'], [role='tab'], [role='option']"));
}

/**
 * Hold Space while bots are acting to accelerate them to instant pace. Ignored while
 * typing, while a modal dialog owns the screen, or when an interactive control holds focus
 * so Space still activates buttons as expected.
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
