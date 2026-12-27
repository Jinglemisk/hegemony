// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import type { AudioBackend } from "../../../audio/engine";
import { MusicProvider } from "../../../audio/MusicProvider";
import { DEFAULT_MUSIC_SETTINGS } from "../../../audio/storage";
import { MusicToggle } from "./MusicControl";

function makeSilentBackend(): { backend: AudioBackend; volumes: number[] } {
  const volumes: number[] = [];
  return {
    volumes,
    backend: {
      unlock: async () => true,
      playTrack: async () => "playing",
      pause: () => {},
      resume: async () => "playing",
      stop: () => {},
      setMasterVolume: (v) => volumes.push(v),
      setDucked: () => {},
      playStinger: () => {},
      dispose: () => {},
    },
  };
}

describe("MusicToggle UI", () => {
  it("opens the plain player popover, skips previous/next, adjusts volume, and toggles playback", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const { backend, volumes } = makeSilentBackend();

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <MusicProvider
          engineOptions={{
            backend,
            initialSettings: { ...DEFAULT_MUSIC_SETTINGS },
            persistSettings: () => {},
          }}
        >
          <MusicToggle slotPopover={false} />
        </MusicProvider>,
      );
    });

    const btn = host.querySelector<HTMLButtonElement>('[data-c="music-btn"]');
    expect(btn).not.toBeNull();

    await act(async () => {
      btn!.click();
    });

    const titleEl = () => document.querySelector(".mus-now-title")?.textContent;
    expect(titleEl()).toBe("Aegean Dawn");

    // Next song -> Harbour of Delos
    const nextBtn = document.querySelector<HTMLButtonElement>('[data-c="music-next"]')!;
    await act(async () => {
      nextBtn.click();
    });
    expect(titleEl()).toBe("Harbour of Delos");

    // Previous song -> Aegean Dawn
    const prevBtn = document.querySelector<HTMLButtonElement>('[data-c="music-prev"]')!;
    await act(async () => {
      prevBtn.click();
    });
    expect(titleEl()).toBe("Aegean Dawn");

    // Volume slider updates readout and backend volume
    const slider = document.querySelector<HTMLInputElement>('[data-c="music-volume"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(slider, "35");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.querySelector('[data-c="music-volume-readout"]')?.textContent).toBe("35%");
    expect(volumes.at(-1)).toBeCloseTo(0.35);

    // Pause toggle turns playback off
    const playToggle = document.querySelector<HTMLButtonElement>('[data-c="music-play-toggle"]')!;
    await act(async () => {
      playToggle.click();
    });
    expect(document.querySelector('[data-c="music-play-toggle"]')?.textContent).toContain("Play");

    act(() => root.unmount());
    host.remove();
  });
});
