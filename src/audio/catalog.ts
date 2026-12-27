import rawManifest from "../../assets/music/tracks.json";
import { MUSIC_MOODS, type MusicMood, type MusicTrack } from "./types";

/**
 * Discovers every audio file placed in `assets/music/` at build/dev time via Vite glob.
 * Dropping a new `.mp3`, `.ogg`, `.wav`, `.m4a`, `.flac`, or `.webm` file into
 * `assets/music/<mood>/` registers it automatically with zero code edits.
 */
const AUDIO_URLS = import.meta.glob("../../assets/music/**/*.{mp3,ogg,wav,m4a,flac,webm}", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

const PREFIX = "../../assets/music/";

export type ManifestTrackEntry = {
  title?: string;
  moods?: readonly string[];
  instruments?: string;
  durationSec?: number;
  gainDb?: number;
  enabled?: boolean;
};

export type MusicManifest = {
  schema?: number;
  tracks?: Record<string, ManifestTrackEntry>;
};

const MOOD_SET = new Set<string>(MUSIC_MOODS);

export function isMusicMood(value: string): value is MusicMood {
  return MOOD_SET.has(value);
}

/** Formats `"02-harbour-of-delos.mp3"` into `"Harbour of Delos"`. */
export function titleFromFilename(fileKey: string): string {
  const leaf = fileKey.split("/").pop() ?? fileKey;
  const stem = leaf.replace(/\.[^.]+$/, "");
  const cleaned = stem
    .replace(/^\d+[-_.\s]+/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!cleaned) return stem || "Untitled Track";
  const smallWords = new Set(["of", "the", "and", "at", "in", "on", "to", "for", "a", "an"]);
  return cleaned
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && smallWords.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

/** Extracts leading numeric ordering prefix (`"02-..."` → `2`), or `999` if unnumbered. */
export function orderFromFilename(fileKey: string): number {
  const leaf = fileKey.split("/").pop() ?? fileKey;
  const match = /^(\d+)[-_.\s]/.exec(leaf);
  return match ? Number(match[1]) : 999;
}

/** Infers moods from the leading subfolder (`"peace/foo.mp3"` → `["peace"]`, root → all moods). */
export function inferMoodsFromPath(fileKey: string): MusicMood[] {
  const parts = fileKey.split("/");
  if (parts.length > 1 && isMusicMood(parts[0])) {
    return [parts[0]];
  }
  return [...MUSIC_MOODS];
}

/** Builds the sorted built-in track list from discovered URLs and optional manifest entries. */
export function buildBuiltinCatalog(
  urlsByGlobPath: Readonly<Record<string, string>>,
  manifest: MusicManifest,
): MusicTrack[] {
  const entries = manifest.tracks ?? {};
  const list: MusicTrack[] = [];

  for (const [globPath, url] of Object.entries(urlsByGlobPath)) {
    const fileKey = globPath.startsWith(PREFIX) ? globPath.slice(PREFIX.length) : globPath;
    const meta = entries[fileKey];
    const validManifestMoods = Array.isArray(meta?.moods)
      ? meta.moods.filter(isMusicMood)
      : undefined;
    const moods =
      validManifestMoods && validManifestMoods.length > 0
        ? validManifestMoods
        : inferMoodsFromPath(fileKey);

    list.push({
      id: `builtin:${fileKey}`,
      fileKey,
      title: meta?.title?.trim() || titleFromFilename(fileKey),
      moods,
      instruments: meta?.instruments,
      durationSec: typeof meta?.durationSec === "number" ? meta.durationSec : undefined,
      gainDb: typeof meta?.gainDb === "number" ? meta.gainDb : 0,
      enabled: meta?.enabled !== false,
      order: orderFromFilename(fileKey),
      url,
    });
  }

  return sortTracks(list);
}

/** Stable sort: mood order, then numeric filename prefix, then title. */
export function sortTracks(tracks: readonly MusicTrack[]): MusicTrack[] {
  const moodRank = (track: MusicTrack) => {
    const first = track.moods[0];
    const idx = first ? MUSIC_MOODS.indexOf(first) : MUSIC_MOODS.length;
    return idx === -1 ? MUSIC_MOODS.length : idx;
  };
  return [...tracks].sort(
    (a, b) =>
      moodRank(a) - moodRank(b) ||
      a.order - b.order ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id),
  );
}

export const BUILTIN_TRACKS: readonly MusicTrack[] = buildBuiltinCatalog(
  AUDIO_URLS,
  rawManifest as MusicManifest,
);
