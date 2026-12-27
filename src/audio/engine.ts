import { BUILTIN_TRACKS } from "./catalog";
import { playCeremonyStinger } from "./stingers";
import { DEFAULT_MUSIC_SETTINGS, loadMusicSettings, saveMusicSettings } from "./storage";
import type {
  GameplayAudioContext,
  MusicMood,
  MusicSettings,
  MusicSnapshot,
  MusicTrack,
  PlaybackPhase,
  StingerTone,
} from "./types";

const CROSSFADE_MOOD_SEC = 2.0;
const CROSSFADE_MANUAL_SEC = 0.75;
const DUCK_LEVEL = 0.34;
const DUCK_DOWN_TAU = 0.14;
const DUCK_UP_TAU = 0.35;

export type AudioBackend = {
  /** Ensures audio context exists and tries to resume it (call inside user gesture when possible). */
  unlock: () => Promise<boolean>;
  /** Crossfades to `url` with per-track linear gain `trackGain`, invoking `onEnded` when playback naturally finishes. */
  playTrack: (
    url: string,
    trackGain: number,
    fadeSec: number,
    onEnded: () => void,
  ) => Promise<"playing" | "blocked" | "error">;
  pause: () => void;
  resume: () => Promise<"playing" | "blocked">;
  stop: () => void;
  setMasterVolume: (linear: number) => void;
  setDucked: (ducked: boolean) => void;
  playStinger: (tone: StingerTone, linearVolume: number) => void;
  dispose: () => void;
};

type Deck = {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  endedHandler: (() => void) | null;
};

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Dual-deck Web Audio + HTMLAudioElement backend with sample-accurate equal-power
 * crossfading, smooth ceremony ducking, and subtle acoustic Greek stingers.
 */
function createBrowserAudioBackend(): AudioBackend {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let duckGain: GainNode | null = null;
  let decks: [Deck, Deck] | null = null;
  let activeIndex: 0 | 1 = 0;
  let currentVolume = DEFAULT_MUSIC_SETTINGS.volume;
  let isDucked = false;
  let fadeCleanupTimer: number | null = null;

  const ensureGraph = (): boolean => {
    if (decks) return true;
    if (typeof Audio === "undefined") return false;

    const AudioCtx =
      typeof window !== "undefined"
        ? (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;

    if (AudioCtx) {
      try {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        duckGain = ctx.createGain();
        masterGain.gain.value = currentVolume;
        duckGain.gain.value = isDucked ? DUCK_LEVEL : 1;
        duckGain.connect(masterGain);
        masterGain.connect(ctx.destination);
      } catch {
        ctx = null;
        masterGain = null;
        duckGain = null;
      }
    }

    const makeDeck = (): Deck => {
      const audio = new Audio();
      audio.preload = "auto";
      audio.crossOrigin = "anonymous";
      audio.loop = false;
      let source: MediaElementAudioSourceNode | null = null;
      let gain: GainNode | null = null;
      if (ctx && duckGain) {
        try {
          source = ctx.createMediaElementSource(audio);
          gain = ctx.createGain();
          gain.gain.value = 0;
          source.connect(gain);
          gain.connect(duckGain);
        } catch {
          source = null;
          gain = null;
        }
      }
      return { audio, source, gain, endedHandler: null };
    };

    decks = [makeDeck(), makeDeck()];
    return true;
  };

  const clearDeckEnded = (deck: Deck) => {
    if (deck.endedHandler) {
      deck.audio.removeEventListener("ended", deck.endedHandler);
      deck.endedHandler = null;
    }
  };

  const clearFadeTimer = () => {
    if (fadeCleanupTimer !== null) {
      window.clearTimeout(fadeCleanupTimer);
      fadeCleanupTimer = null;
    }
  };

  const tryResumeContext = async (timeoutMs: number): Promise<boolean> => {
    const audioCtx = ctx;
    if (!audioCtx) return true;
    if (audioCtx.state === "running") return true;
    try {
      await Promise.race([
        audioCtx.resume(),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, timeoutMs);
        }),
      ]);
    } catch {
      return false;
    }
    return ctx !== null && (audioCtx.state as AudioContextState) === "running";
  };

  return {
    async unlock() {
      if (!ensureGraph()) return false;
      return tryResumeContext(250);
    },

    async playTrack(url, trackGain, fadeSec, onEnded) {
      if (!ensureGraph() || !decks) return "error";
      clearFadeTimer();
      const running = await tryResumeContext(80);
      if (!decks) return "error";
      if (ctx && !running) {
        return "blocked";
      }

      const outgoing = decks[activeIndex];
      const nextIndex: 0 | 1 = activeIndex === 0 ? 1 : 0;
      const incoming = decks[nextIndex];

      clearDeckEnded(outgoing);
      clearDeckEnded(incoming);

      incoming.audio.pause();
      incoming.audio.src = url;
      incoming.audio.currentTime = 0;
      incoming.endedHandler = onEnded;
      incoming.audio.addEventListener("ended", onEnded, { once: true });

      const target = Math.max(0, Math.min(2, trackGain));
      if (incoming.gain && ctx) {
        incoming.gain.gain.cancelScheduledValues(ctx.currentTime);
        incoming.gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      } else {
        incoming.audio.volume = Math.max(
          0,
          Math.min(1, currentVolume * (isDucked ? DUCK_LEVEL : 1) * target),
        );
      }

      try {
        await incoming.audio.play();
      } catch (err) {
        clearDeckEnded(incoming);
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError") {
          return "blocked";
        }
        return "error";
      }

      activeIndex = nextIndex;
      const now = ctx?.currentTime ?? 0;
      const dur = Math.max(0.08, fadeSec);

      if (ctx && incoming.gain && outgoing.gain) {
        // Equal-power fade curve for incoming and outgoing decks
        const steps = 16;
        const inCurve = new Float32Array(steps);
        const outCurve = new Float32Array(steps);
        const outStart = outgoing.gain.gain.value;
        for (let i = 0; i < steps; i++) {
          const p = i / (steps - 1);
          inCurve[i] = Math.sin(p * (Math.PI / 2)) * target;
          outCurve[i] = Math.cos(p * (Math.PI / 2)) * outStart;
        }
        incoming.gain.gain.cancelScheduledValues(now);
        incoming.gain.gain.setValueCurveAtTime(inCurve, now, dur);
        outgoing.gain.gain.cancelScheduledValues(now);
        outgoing.gain.gain.setValueCurveAtTime(outCurve, now, dur);

        fadeCleanupTimer = window.setTimeout(
          () => {
            outgoing.audio.pause();
            outgoing.audio.currentTime = 0;
          },
          Math.ceil(dur * 1000) + 120,
        );
      } else {
        outgoing.audio.pause();
        outgoing.audio.currentTime = 0;
      }

      return "playing";
    },

    pause() {
      if (!decks) return;
      clearFadeTimer();
      for (const deck of decks) {
        deck.audio.pause();
      }
    },

    async resume() {
      if (!decks) return "blocked";
      const running = await tryResumeContext(250);
      if (ctx && !running) return "blocked";
      const active = decks[activeIndex];
      if (!active.audio.src) return "blocked";
      try {
        await active.audio.play();
        return "playing";
      } catch {
        return "blocked";
      }
    },

    stop() {
      if (!decks) return;
      clearFadeTimer();
      for (const deck of decks) {
        clearDeckEnded(deck);
        deck.audio.pause();
        deck.audio.currentTime = 0;
        if (deck.gain && ctx) {
          deck.gain.gain.cancelScheduledValues(ctx.currentTime);
          deck.gain.gain.setValueAtTime(0, ctx.currentTime);
        }
      }
    },

    setMasterVolume(linear) {
      currentVolume = Math.max(0, Math.min(1, linear));
      if (masterGain && ctx) {
        masterGain.gain.cancelScheduledValues(ctx.currentTime);
        masterGain.gain.setTargetAtTime(currentVolume, ctx.currentTime, 0.05);
      } else if (decks) {
        const active = decks[activeIndex];
        active.audio.volume = Math.max(0, Math.min(1, currentVolume * (isDucked ? DUCK_LEVEL : 1)));
      }
    },

    setDucked(ducked) {
      isDucked = ducked;
      if (duckGain && ctx) {
        const target = ducked ? DUCK_LEVEL : 1;
        const tau = ducked ? DUCK_DOWN_TAU : DUCK_UP_TAU;
        duckGain.gain.cancelScheduledValues(ctx.currentTime);
        duckGain.gain.setTargetAtTime(target, ctx.currentTime, tau);
      } else if (decks) {
        const active = decks[activeIndex];
        active.audio.volume = Math.max(0, Math.min(1, currentVolume * (ducked ? DUCK_LEVEL : 1)));
      }
    },

    playStinger(tone, linearVolume) {
      if (!ctx || !masterGain || ctx.state !== "running") return;
      playCeremonyStinger(ctx, masterGain, tone, linearVolume);
    },

    dispose() {
      clearFadeTimer();
      if (decks) {
        for (const deck of decks) {
          clearDeckEnded(deck);
          deck.audio.pause();
          deck.audio.src = "";
        }
        decks = null;
      }
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
      masterGain = null;
      duckGain = null;
    },
  };
}

export type MusicEngineOptions = {
  builtinTracks?: readonly MusicTrack[];
  backend?: AudioBackend;
  initialSettings?: MusicSettings;
  persistSettings?: (settings: MusicSettings) => void;
};

/**
 * Stateful adaptive music coordinator for Hegemony.
 * Owns track discovery (assets/music/), mood-aware crossfading, history for
 * Previous/Next, natural breathing rests, ceremony ducking, and persistence.
 */
export class MusicEngine {
  private tracks: readonly MusicTrack[];
  private settings: MusicSettings;
  private persistSettings: (settings: MusicSettings) => void;
  private backend: AudioBackend;

  private gameplayMood: MusicMood = "lobby";
  private currentTrackId: string | null = null;
  private phase: PlaybackPhase = "stopped";
  private ducked = false;
  private duckReason: string | null = null;
  private lastStingerKey: string | null = null;
  private restRemainingSec = 0;
  private error: string | null = null;

  private history: string[] = [];
  private historyIndex = -1;
  private playNonce = 0;
  private restTimer: ReturnType<typeof setInterval> | null = null;
  private gestureCleanup: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private cachedSnapshot: MusicSnapshot | null = null;

  constructor(options: MusicEngineOptions = {}) {
    this.tracks = options.builtinTracks ?? BUILTIN_TRACKS;
    this.settings = options.initialSettings ?? loadMusicSettings();
    this.persistSettings = options.persistSettings ?? saveMusicSettings;
    this.backend = options.backend ?? createBrowserAudioBackend();
    this.backend.setMasterVolume(this.effectiveVolume());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): MusicSnapshot => {
    if (!this.cachedSnapshot) {
      this.cachedSnapshot = {
        settings: this.settings,
        tracks: this.tracks,
        gameplayMood: this.gameplayMood,
        currentTrackId: this.currentTrackId,
        phase: this.phase,
        ducked: this.ducked,
        duckReason: this.duckReason,
        restRemainingSec: this.restRemainingSec,
        error: this.error,
      };
    }
    return this.cachedSnapshot;
  };

  async init(): Promise<void> {
    if (this.settings.enabled && this.phase === "stopped") {
      await this.startForCurrentMood(CROSSFADE_MANUAL_SEC);
    }
  }

  private emit(): void {
    this.cachedSnapshot = null;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private updateSettings(patch: Partial<MusicSettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.persistSettings(this.settings);
    this.backend.setMasterVolume(this.effectiveVolume());
    this.emit();
  }

  private effectiveVolume(): number {
    return this.settings.enabled && !this.settings.muted ? this.settings.volume : 0;
  }

  private getEnabledTracks(): MusicTrack[] {
    return this.tracks.filter((track) => track.enabled);
  }

  /** Returns the active rotation pool: current mood's enabled tracks,
   *  falling back to all enabled tracks if the mood has fewer than 2 tracks on manual skip
   *  or zero tracks on auto selection. */
  private getPool(preferAllWhenSingle = false): MusicTrack[] {
    const enabled = this.getEnabledTracks();
    const moodPool = enabled.filter((track) => track.moods.includes(this.gameplayMood));
    if (moodPool.length === 0) return enabled;
    if (preferAllWhenSingle && moodPool.length < 2 && enabled.length > moodPool.length) {
      return enabled;
    }
    return moodPool;
  }

  private clearRest(): void {
    if (this.restTimer !== null) {
      clearInterval(this.restTimer);
      this.restTimer = null;
    }
    this.restRemainingSec = 0;
  }

  private clearGestureWait(): void {
    if (this.gestureCleanup) {
      this.gestureCleanup();
      this.gestureCleanup = null;
    }
  }

  private armGestureUnlock(): void {
    if (this.gestureCleanup || typeof window === "undefined") return;
    const wake = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      // Let the Play/Pause button's own click handler drive playback without double-toggling.
      if (target?.closest('[data-c="music-play-toggle"]')) return;
      this.clearGestureWait();
      if (!this.settings.enabled || this.phase !== "waiting-gesture") return;
      void this.backend.unlock().then((ok) => {
        if (!ok || !this.settings.enabled || this.phase !== "waiting-gesture") return;
        const pool = this.getPool(false);
        const queued = pool.find((t) => t.id === this.currentTrackId) ?? pool[0];
        if (queued) {
          void this.startTrack(queued, CROSSFADE_MANUAL_SEC, true);
        }
      });
    };
    window.addEventListener("pointerdown", wake, { capture: true });
    window.addEventListener("keydown", wake, { capture: true });
    this.gestureCleanup = () => {
      window.removeEventListener("pointerdown", wake, { capture: true });
      window.removeEventListener("keydown", wake, { capture: true });
    };
  }

  /** Updates live gameplay mood, ceremony ducking, and optional acoustic stinger. */
  syncGameplay(context: GameplayAudioContext): void {
    const moodChanged = context.mood !== this.gameplayMood;
    const duckChanged = context.ducked !== this.ducked || context.duckReason !== this.duckReason;
    let stingerFired = false;

    this.gameplayMood = context.mood;

    if (duckChanged) {
      this.ducked = context.ducked;
      this.duckReason = context.duckReason;
      this.backend.setDucked(this.ducked);
    }

    if (
      context.stingerKey &&
      context.stingerTone &&
      context.stingerKey !== this.lastStingerKey &&
      this.settings.enabled &&
      !this.settings.muted &&
      (this.phase === "playing" || this.phase === "resting")
    ) {
      this.lastStingerKey = context.stingerKey;
      stingerFired = true;
      this.backend.playStinger(context.stingerTone, this.effectiveVolume());
    }

    if (
      moodChanged &&
      this.settings.enabled &&
      (this.phase === "playing" || this.phase === "resting" || this.phase === "waiting-gesture")
    ) {
      const current = this.tracks.find((t) => t.id === this.currentTrackId);
      const alreadyFits = current?.enabled && current.moods.includes(this.gameplayMood);
      if (!alreadyFits) {
        if (this.phase === "waiting-gesture") {
          // Pick the right mood track to show as queued while waiting for gesture
          const next = this.getPool()[0] ?? null;
          this.currentTrackId = next?.id ?? null;
        } else {
          void this.startForCurrentMood(CROSSFADE_MOOD_SEC);
        }
      }
    }

    if (moodChanged || duckChanged || stingerFired) {
      this.emit();
    }
  }

  /** Toggles the music player on/off (play/pause). */
  async toggleEnabled(): Promise<void> {
    if (this.settings.enabled && (this.phase === "playing" || this.phase === "resting")) {
      this.clearRest();
      this.clearGestureWait();
      this.backend.pause();
      this.phase = "paused";
      this.updateSettings({ enabled: false });
      return;
    }

    this.error = null;
    this.clearGestureWait();
    this.updateSettings({ enabled: true });
    await this.backend.unlock();

    if (this.phase === "paused" && this.currentTrackId) {
      const stillEnabled = this.getEnabledTracks().some((t) => t.id === this.currentTrackId);
      if (stillEnabled) {
        const res = await this.backend.resume();
        if (res === "playing") {
          this.phase = "playing";
          this.emit();
          return;
        }
      }
    }

    const pool = this.getPool(false);
    const current = pool.find((t) => t.id === this.currentTrackId);
    if (current) {
      await this.startTrack(current, CROSSFADE_MANUAL_SEC, true);
      return;
    }
    await this.startForCurrentMood(CROSSFADE_MANUAL_SEC);
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.updateSettings({
      volume: clamped,
      muted:
        clamped === 0
          ? true
          : this.settings.muted && clamped === this.settings.volume
            ? this.settings.muted
            : false,
    });
  }

  toggleMute(): void {
    if (this.settings.muted && this.settings.volume === 0) {
      this.updateSettings({ muted: false, volume: DEFAULT_MUSIC_SETTINGS.volume });
    } else {
      this.updateSettings({ muted: !this.settings.muted });
    }
  }

  /** Plays a specific track immediately by ID (cancels any active rest and enables playback). */
  private async playTrackById(
    trackId: string,
    fadeSec = CROSSFADE_MANUAL_SEC,
    recordHistory = true,
  ): Promise<void> {
    const track = this.tracks.find((item) => item.id === trackId);
    if (!track) return;
    this.clearRest();
    this.clearGestureWait();
    this.error = null;
    if (!this.settings.enabled) {
      this.updateSettings({ enabled: true });
    }
    await this.backend.unlock();
    await this.startTrack(track, fadeSec, recordHistory);
  }

  /** Skips immediately to the next track in the active rotation. */
  async nextTrack(): Promise<void> {
    this.clearRest();
    const pool = this.getPool(true);
    if (pool.length === 0) {
      this.error = "No enabled tracks available.";
      this.emit();
      return;
    }

    // If user stepped backward in history, step forward along history first.
    if (this.historyIndex >= 0 && this.historyIndex < this.history.length - 1) {
      const nextId = this.history[this.historyIndex + 1];
      const nextTrack = pool.find((t) => t.id === nextId);
      if (nextTrack) {
        this.historyIndex += 1;
        await this.playTrackById(nextTrack.id, CROSSFADE_MANUAL_SEC, false);
        return;
      }
    }

    const currentIdx = pool.findIndex((t) => t.id === this.currentTrackId);
    const next = pool[(currentIdx + 1) % pool.length];
    await this.playTrackById(next.id, CROSSFADE_MANUAL_SEC, true);
  }

  /** Skips immediately to the previous track in history or active rotation. */
  async previousTrack(): Promise<void> {
    this.clearRest();
    const pool = this.getPool(true);
    if (pool.length === 0) {
      this.error = "No enabled tracks available.";
      this.emit();
      return;
    }

    if (this.historyIndex > 0) {
      const prevId = this.history[this.historyIndex - 1];
      const prevTrack = this.getEnabledTracks().find((t) => t.id === prevId);
      if (prevTrack) {
        this.historyIndex -= 1;
        await this.playTrackById(prevTrack.id, CROSSFADE_MANUAL_SEC, false);
        return;
      }
    }

    const currentIdx = pool.findIndex((t) => t.id === this.currentTrackId);
    const prevIdx = currentIdx <= 0 ? pool.length - 1 : currentIdx - 1;
    await this.playTrackById(pool[prevIdx].id, CROSSFADE_MANUAL_SEC, true);
  }

  private async startForCurrentMood(fadeSec: number): Promise<void> {
    const pool = this.getPool(false);
    if (pool.length === 0) {
      this.backend.stop();
      this.currentTrackId = null;
      this.phase = "stopped";
      this.emit();
      return;
    }
    const candidates = pool.filter((t) => t.id !== this.currentTrackId);
    const pick = candidates[0] ?? pool[0];
    await this.startTrack(pick, fadeSec, true);
  }

  private async startTrack(
    track: MusicTrack,
    fadeSec: number,
    recordHistory: boolean,
  ): Promise<void> {
    const nonce = ++this.playNonce;
    this.currentTrackId = track.id;
    this.phase = "loading";
    this.error = null;
    if (recordHistory) {
      if (this.history[this.historyIndex] !== track.id) {
        this.history = [...this.history.slice(0, this.historyIndex + 1), track.id].slice(-40);
        this.historyIndex = this.history.length - 1;
      }
    }
    this.emit();

    const result = await this.backend.playTrack(
      track.url,
      dbToLinear(track.gainDb),
      fadeSec,
      () => {
        if (this.playNonce !== nonce) return;
        this.handleTrackEnded();
      },
    );

    if (this.playNonce !== nonce) return;

    if (result === "playing") {
      this.phase = "playing";
      this.emit();
    } else if (result === "blocked") {
      this.phase = "waiting-gesture";
      this.armGestureUnlock();
      this.emit();
    } else {
      this.phase = "stopped";
      this.error = `Could not play "${track.title}".`;
      this.emit();
    }
  }

  private handleTrackEnded(): void {
    if (!this.settings.enabled) return;
    if (this.settings.restSeconds > 0) {
      this.beginRest(this.settings.restSeconds);
      return;
    }
    void this.advanceAfterCue();
  }

  private beginRest(seconds: number): void {
    this.clearRest();
    this.phase = "resting";
    this.restRemainingSec = seconds;
    this.emit();

    this.restTimer = setInterval(() => {
      this.restRemainingSec = Math.max(0, this.restRemainingSec - 1);
      if (this.restRemainingSec <= 0) {
        this.clearRest();
        void this.advanceAfterCue();
      } else {
        this.emit();
      }
    }, 1000);
  }

  private async advanceAfterCue(): Promise<void> {
    if (!this.settings.enabled) return;
    const pool = this.getPool(false);
    if (pool.length === 0) {
      this.phase = "stopped";
      this.emit();
      return;
    }
    const currentIdx = pool.findIndex((t) => t.id === this.currentTrackId);
    const next = pool[(currentIdx + 1) % pool.length];
    await this.startTrack(next, CROSSFADE_MOOD_SEC, true);
  }

  dispose(): void {
    this.clearRest();
    this.clearGestureWait();
    this.backend.dispose();
    this.listeners.clear();
  }
}
