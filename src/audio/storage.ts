import type { MusicSettings } from "./types";

const SETTINGS_KEY = "hegemony-music-settings-v1";

export const DEFAULT_MUSIC_SETTINGS: MusicSettings = {
  enabled: true,
  volume: 0.65,
  muted: false,
  restSeconds: 8,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function loadMusicSettings(): MusicSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_MUSIC_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<MusicSettings>;
    return {
      enabled:
        typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_MUSIC_SETTINGS.enabled,
      volume:
        typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
          ? clamp(parsed.volume, 0, 1)
          : DEFAULT_MUSIC_SETTINGS.volume,
      muted: typeof parsed.muted === "boolean" ? parsed.muted : DEFAULT_MUSIC_SETTINGS.muted,
      restSeconds:
        typeof parsed.restSeconds === "number" && Number.isFinite(parsed.restSeconds)
          ? Math.round(clamp(parsed.restSeconds, 0, 30))
          : DEFAULT_MUSIC_SETTINGS.restSeconds,
    };
  } catch {
    return { ...DEFAULT_MUSIC_SETTINGS };
  }
}

export function saveMusicSettings(settings: MusicSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable (private mode / quota): settings stay in memory for this session.
  }
}
