import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { isTyping } from "../ui/keys";
import { MusicContext, type MusicController } from "./context";
import { MusicEngine, type MusicEngineOptions } from "./engine";

/**
 * Top-level adaptive music provider shared across LobbyScreen and HegemonyBoard so
 * the score flows seamlessly across the cloud-drop opening without ever cutting out.
 * Also binds the `M` hotkey (outside text fields) to mute/unmute.
 */
export function MusicProvider({
  children,
  engineOptions,
}: {
  children: ReactNode;
  engineOptions?: MusicEngineOptions;
}) {
  const [engine] = useState(() => new MusicEngine(engineOptions));
  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);

  useEffect(() => {
    void engine.init();
    return () => {
      engine.dispose();
    };
  }, [engine]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (event.key === "m" || event.key === "M") {
        engine.toggleMute();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [engine]);

  const controller = useMemo<MusicController>(() => {
    const currentTrack =
      snapshot.tracks.find((track) => track.id === snapshot.currentTrackId) ?? null;
    return {
      snapshot,
      currentTrack,
      toggleEnabled: () => {
        void engine.toggleEnabled();
      },
      setVolume: (volume) => engine.setVolume(volume),
      toggleMute: () => engine.toggleMute(),
      nextTrack: () => {
        void engine.nextTrack();
      },
      previousTrack: () => {
        void engine.previousTrack();
      },
      syncGameplay: (context) => engine.syncGameplay(context),
      engine,
    };
  }, [engine, snapshot]);

  return <MusicContext.Provider value={controller}>{children}</MusicContext.Provider>;
}
