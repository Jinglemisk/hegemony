// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../game/state";
import type { PlayerId } from "../game/types";
import {
  BUILTIN_TRACKS,
  buildBuiltinCatalog,
  inferMoodsFromPath,
  orderFromFilename,
  titleFromFilename,
} from "./catalog";
import { MusicEngine, type AudioBackend } from "./engine";
import { deriveGameplayAudio } from "./mood";
import { DEFAULT_MUSIC_SETTINGS } from "./storage";
import { MUSIC_MOODS, type MusicSettings, type MusicTrack, type StingerTone } from "./types";

type MockBackendState = {
  played: Array<{ url: string; trackGain: number; fadeSec: number }>;
  paused: number;
  resumed: number;
  stopped: number;
  volumes: number[];
  ducked: boolean[];
  stingers: Array<{ tone: StingerTone; volume: number }>;
  nextResult: "playing" | "blocked" | "error";
  triggerEnded: () => void;
};

function makeMockBackend(): { backend: AudioBackend; spy: MockBackendState } {
  let onEndedCb: (() => void) | null = null;
  const spy: MockBackendState = {
    played: [],
    paused: 0,
    resumed: 0,
    stopped: 0,
    volumes: [],
    ducked: [],
    stingers: [],
    nextResult: "playing",
    triggerEnded: () => onEndedCb?.(),
  };
  const backend: AudioBackend = {
    unlock: async () => true,
    playTrack: async (url, trackGain, fadeSec, onEnded) => {
      spy.played.push({ url, trackGain, fadeSec });
      onEndedCb = onEnded;
      return spy.nextResult;
    },
    pause: () => {
      spy.paused += 1;
    },
    resume: async () => {
      spy.resumed += 1;
      return "playing";
    },
    stop: () => {
      spy.stopped += 1;
      onEndedCb = null;
    },
    setMasterVolume: (v) => {
      spy.volumes.push(v);
    },
    setDucked: (d) => {
      spy.ducked.push(d);
    },
    playStinger: (tone, volume) => {
      spy.stingers.push({ tone, volume });
    },
    dispose: () => {},
  };
  return { backend, spy };
}

const SAMPLE_TRACKS: MusicTrack[] = [
  {
    id: "builtin:lobby/01-dawn.mp3",
    fileKey: "lobby/01-dawn.mp3",
    title: "Aegean Dawn",
    moods: ["lobby"],
    gainDb: 0,
    enabled: true,
    order: 1,
    url: "/lobby-1.mp3",
  },
  {
    id: "builtin:lobby/02-delos.mp3",
    fileKey: "lobby/02-delos.mp3",
    title: "Harbour of Delos",
    moods: ["lobby"],
    gainDb: 0,
    enabled: true,
    order: 2,
    url: "/lobby-2.mp3",
  },
  {
    id: "builtin:peace/01-olives.mp3",
    fileKey: "peace/01-olives.mp3",
    title: "Olive Groves",
    moods: ["peace"],
    gainDb: 0,
    enabled: true,
    order: 1,
    url: "/peace-1.mp3",
  },
  {
    id: "builtin:peace/02-marble.mp3",
    fileKey: "peace/02-marble.mp3",
    title: "Marble and Salt",
    moods: ["peace"],
    gainDb: 0,
    enabled: true,
    order: 2,
    url: "/peace-2.mp3",
  },
  {
    id: "builtin:assembly/01-bema.mp3",
    fileKey: "assembly/01-bema.mp3",
    title: "Counsel at the Bema",
    moods: ["assembly"],
    gainDb: 0,
    enabled: true,
    order: 1,
    url: "/assembly-1.mp3",
  },
  {
    id: "builtin:crisis/01-smoke.mp3",
    fileKey: "crisis/01-smoke.mp3",
    title: "Smoke Over the Agora",
    moods: ["crisis"],
    gainDb: 0,
    enabled: true,
    order: 1,
    url: "/crisis-1.mp3",
  },
  {
    id: "builtin:threat/01-crowns.mp3",
    fileKey: "threat/01-crowns.mp3",
    title: "Three Crowns",
    moods: ["threat"],
    gainDb: 0,
    enabled: true,
    order: 1,
    url: "/threat-1.mp3",
  },
];

describe("music catalog and file discovery", () => {
  it("ships enabled Ancient Greek tracks across all five gameplay moods", () => {
    expect(BUILTIN_TRACKS.length).toBeGreaterThanOrEqual(10);
    for (const mood of MUSIC_MOODS) {
      const matching = BUILTIN_TRACKS.filter((t) => t.enabled && t.moods.includes(mood));
      expect(matching.length, `mood ${mood}`).toBeGreaterThanOrEqual(2);
    }
  });

  it("infers clean display titles, numeric sort order, and mood folders automatically", () => {
    expect(titleFromFilename("peace/02-harbour-of-samos.mp3")).toBe("Harbour of Samos");
    expect(titleFromFilename("01_aegean_dawn.ogg")).toBe("Aegean Dawn");
    expect(orderFromFilename("peace/03-terracotta.mp3")).toBe(3);
    expect(orderFromFilename("custom-song.wav")).toBe(999);
    expect(inferMoodsFromPath("assembly/01-bema.mp3")).toEqual(["assembly"]);
    expect(inferMoodsFromPath("general-theme.mp3")).toEqual([...MUSIC_MOODS]);
  });

  it("merges auto-discovered files with optional manifest metadata", () => {
    const built = buildBuiltinCatalog(
      {
        "../../assets/music/peace/01-olive-groves.mp3": "/a.mp3",
        "../../assets/music/crisis/05-dropped-by-owner.ogg": "/b.ogg",
      },
      {
        tracks: {
          "peace/01-olive-groves.mp3": { title: "Curated Olives", moods: ["peace", "lobby"] },
        },
      },
    );
    expect(built).toHaveLength(2);
    expect(built[0].title).toBe("Curated Olives");
    expect(built[0].moods).toEqual(["peace", "lobby"]);
    expect(built[1].title).toBe("Dropped By Owner");
    expect(built[1].moods).toEqual(["crisis"]);
  });
});

describe("gameplay mood and ceremony ducking derivation", () => {
  it("maps lobby, peaceful gameplay, Assembly, crisis, and victory threat states cleanly", () => {
    const G = createInitialState(42);

    expect(
      deriveGameplayAudio({
        inLobby: true,
        G: null,
        viewerId: null,
        humans: [],
        phase: null,
        momentKind: null,
        assemblyStage: null,
        activeModalKind: null,
      }).mood,
    ).toBe("lobby");

    const peace = deriveGameplayAudio({
      inLobby: false,
      G,
      viewerId: "0",
      humans: ["0"],
      phase: "gameplay",
      momentKind: null,
      assemblyStage: null,
      activeModalKind: null,
    });
    expect(peace.mood).toBe("peace");
    expect(peace.ducked).toBe(false);

    const assemblyDebate = deriveGameplayAudio({
      inLobby: false,
      G,
      viewerId: "0",
      humans: ["0"],
      phase: "gameplay",
      momentKind: "assembly",
      assemblyStage: "vote",
      activeModalKind: null,
    });
    expect(assemblyDebate.mood).toBe("assembly");
    expect(assemblyDebate.ducked).toBe(false);

    const assemblyVerdict = deriveGameplayAudio({
      inLobby: false,
      G,
      viewerId: "0",
      humans: ["0"],
      phase: "gameplay",
      momentKind: "assembly",
      assemblyStage: "result",
      assemblyResultIndex: 0,
      activeModalKind: null,
    });
    expect(assemblyVerdict.mood).toBe("assembly");
    expect(assemblyVerdict.ducked).toBe(true);
    expect(assemblyVerdict.stingerTone).toBe("rite");

    const riot = deriveGameplayAudio({
      inLobby: false,
      G,
      viewerId: "0",
      humans: ["0"],
      phase: "gameplay",
      momentKind: "riot",
      assemblyStage: null,
      activeModalKind: null,
    });
    expect(riot.mood).toBe("crisis");
    expect(riot.ducked).toBe(true);
    expect(riot.stingerTone).toBe("wound");

    // The end sounds as it reads: a bot's win is the people's defeat, a person's a triumph.
    G.phase = "gameOver";
    const over = (winner: PlayerId, humans: PlayerId[]) =>
      deriveGameplayAudio({
        inLobby: false,
        G: { ...G, winner },
        viewerId: "0",
        humans,
        phase: "gameOver",
        momentKind: "gameOver",
        assemblyStage: null,
        activeModalKind: null,
      });
    expect(over("0", ["0"])).toMatchObject({ mood: "peace", ducked: true, stingerTone: "triumph" });
    expect(over("1", ["0"])).toMatchObject({ mood: "threat", ducked: true, stingerTone: "defeat" });
    expect(over("1", ["0", "1"]).stingerTone).toBe("triumph");
  });
});

describe("MusicEngine adaptive playback, controls, rests, and ducking", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("supports toggle on/off, volume, mute, and immediate previous/next song stepping", async () => {
    const { backend, spy } = makeMockBackend();
    const persisted: MusicSettings[] = [];
    const engine = new MusicEngine({
      builtinTracks: SAMPLE_TRACKS,
      backend,
      initialSettings: { ...DEFAULT_MUSIC_SETTINGS },
      persistSettings: (s) => persisted.push(s),
    });

    await engine.init();
    expect(engine.getSnapshot().phase).toBe("playing");
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:lobby/01-dawn.mp3");

    await engine.nextTrack();
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:lobby/02-delos.mp3");

    await engine.previousTrack();
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:lobby/01-dawn.mp3");

    engine.setVolume(0.4);
    expect(engine.getSnapshot().settings.volume).toBe(0.4);
    expect(spy.volumes.at(-1)).toBeCloseTo(0.4);

    engine.toggleMute();
    expect(engine.getSnapshot().settings.muted).toBe(true);
    expect(spy.volumes.at(-1)).toBe(0);

    engine.toggleMute();
    expect(engine.getSnapshot().settings.muted).toBe(false);
    expect(spy.volumes.at(-1)).toBeCloseTo(0.4);

    await engine.toggleEnabled();
    expect(engine.getSnapshot().settings.enabled).toBe(false);
    expect(engine.getSnapshot().phase).toBe("paused");
    expect(spy.paused).toBe(1);

    await engine.toggleEnabled();
    expect(engine.getSnapshot().settings.enabled).toBe(true);
    expect(engine.getSnapshot().phase).toBe("playing");
    expect(spy.resumed).toBe(1);
    expect(persisted.length).toBeGreaterThan(0);

    engine.dispose();
  });

  it("crossfades seamlessly across gameplay moods, ducks for ceremonies, and inserts breathing rests", async () => {
    const { backend, spy } = makeMockBackend();
    const engine = new MusicEngine({
      builtinTracks: SAMPLE_TRACKS,
      backend,
      initialSettings: { ...DEFAULT_MUSIC_SETTINGS, restSeconds: 4 },
      persistSettings: () => {},
    });

    await engine.init();
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:lobby/01-dawn.mp3");

    engine.syncGameplay({
      mood: "peace",
      ducked: false,
      duckReason: null,
      stingerKey: null,
      stingerTone: null,
    });
    await vi.runAllTicks();
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:peace/01-olives.mp3");

    engine.syncGameplay({
      mood: "peace",
      ducked: true,
      duckReason: "Year card",
      stingerKey: "year:2:festival",
      stingerTone: "gift",
    });
    expect(engine.getSnapshot().ducked).toBe(true);
    expect(spy.ducked.at(-1)).toBe(true);
    expect(spy.stingers).toHaveLength(1);
    expect(spy.stingers[0].tone).toBe("gift");

    engine.syncGameplay({
      mood: "peace",
      ducked: false,
      duckReason: null,
      stingerKey: null,
      stingerTone: null,
    });
    expect(engine.getSnapshot().ducked).toBe(false);
    expect(spy.ducked.at(-1)).toBe(false);

    spy.triggerEnded();
    expect(engine.getSnapshot().phase).toBe("resting");
    expect(engine.getSnapshot().restRemainingSec).toBe(4);

    await vi.advanceTimersByTimeAsync(4000);
    expect(engine.getSnapshot().phase).toBe("playing");
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:peace/02-marble.mp3");

    engine.syncGameplay({
      mood: "crisis",
      ducked: false,
      duckReason: null,
      stingerKey: null,
      stingerTone: null,
    });
    await vi.runAllTicks();
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:crisis/01-smoke.mp3");

    engine.syncGameplay({
      mood: "threat",
      ducked: false,
      duckReason: null,
      stingerKey: null,
      stingerTone: null,
    });
    await vi.runAllTicks();
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:threat/01-crowns.mp3");

    engine.dispose();
  });

  it("recovers cleanly from autoplay block on single Play click", async () => {
    const { backend, spy } = makeMockBackend();
    spy.nextResult = "blocked";
    const engine = new MusicEngine({
      builtinTracks: SAMPLE_TRACKS,
      backend,
      initialSettings: { ...DEFAULT_MUSIC_SETTINGS },
      persistSettings: () => {},
    });

    await engine.init();
    expect(engine.getSnapshot().phase).toBe("waiting-gesture");
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:lobby/01-dawn.mp3");

    spy.nextResult = "playing";
    await engine.toggleEnabled();
    expect(engine.getSnapshot().phase).toBe("playing");
    expect(engine.getSnapshot().currentTrackId).toBe("builtin:lobby/01-dawn.mp3");

    engine.dispose();
  });
});
