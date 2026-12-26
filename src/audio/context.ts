import { createContext, useContext } from "react";
import type { MusicEngine } from "./engine";
import type { GameplayAudioContext, MusicSnapshot, MusicTrack } from "./types";

export type MusicController = {
  snapshot: MusicSnapshot;
  currentTrack: MusicTrack | null;
  toggleEnabled: () => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  syncGameplay: (context: GameplayAudioContext) => void;
  engine: MusicEngine;
};

export const MusicContext = createContext<MusicController | null>(null);

export function useOptionalMusic(): MusicController | null {
  return useContext(MusicContext);
}
