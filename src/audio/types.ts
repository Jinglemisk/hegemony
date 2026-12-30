/**
 * Core types for Hegemony's adaptive Ancient Greek music system (AUD-01).
 */

export const MUSIC_MOODS = ["lobby", "peace", "assembly", "crisis", "threat"] as const;

export type MusicMood = (typeof MUSIC_MOODS)[number];

export type MoodMeta = {
  readonly label: string;
  readonly short: string;
  readonly description: string;
};

export const MOOD_META: Record<MusicMood, MoodMeta> = {
  lobby: {
    label: "Lobby",
    short: "Lobby",
    description: "Anticipation over the newly dealt Aegean islands.",
  },
  peace: {
    label: "Polis Building",
    short: "Peace",
    description: "Unhurried Mediterranean score for peaceful turns.",
  },
  assembly: {
    label: "Assembly",
    short: "Assembly",
    description: "Measured debate and deliberation at the bema.",
  },
  crisis: {
    label: "Crisis",
    short: "Crisis",
    description: "Tension during unrest, plague, hunger, riot, or revolt.",
  },
  threat: {
    label: "Victory Threat",
    short: "Threat",
    description: "Urgency while a rival stands ready to claim hegemony.",
  },
};

export type MusicTrack = {
  readonly id: string;
  readonly fileKey: string;
  readonly title: string;
  readonly moods: readonly MusicMood[];
  readonly instruments?: string;
  readonly durationSec?: number;
  readonly gainDb: number;
  readonly enabled: boolean;
  readonly order: number;
  readonly url: string;
};

export type MusicSettings = {
  /** Master on/off toggle for the music player. */
  enabled: boolean;
  /** Output volume in [0, 1]. */
  volume: number;
  /** Quick mute toggle (preserves volume slider position). */
  muted: boolean;
  /** Mean silence duration in seconds between consecutive cues (breathing room). */
  restSeconds: number;
};

export type PlaybackPhase =
  "stopped" | "waiting-gesture" | "loading" | "playing" | "paused" | "resting";

export type StingerTone = "gift" | "wound" | "rite" | "triumph" | "defeat";

export type GameplayAudioContext = {
  mood: MusicMood;
  ducked: boolean;
  duckReason: string | null;
  stingerKey: string | null;
  stingerTone: StingerTone | null;
};

export type MusicSnapshot = {
  settings: MusicSettings;
  tracks: readonly MusicTrack[];
  gameplayMood: MusicMood;
  currentTrackId: string | null;
  phase: PlaybackPhase;
  ducked: boolean;
  duckReason: string | null;
  restRemainingSec: number;
  error: string | null;
};
