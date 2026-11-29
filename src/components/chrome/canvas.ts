import { useSyncExternalStore } from "react";

/**
 * The HUD canvas: the shell is drawn on a 1440×900 design canvas and scaled
 * uniformly to the screen, min(width / 1440, height / 900), held to 0.75…2, times
 * the player's UI scale (80…130 %). The 3D map stays outside it at native
 * resolution and takes the same scale for its labels and badges.
 *
 * Coordinates: getBoundingClientRect and pointer events are in SCREEN px; a box
 * drawn inside the canvas is in DESIGN px. Divide a screen length by
 * `overlayScale()` to get design px.
 */

const DESIGN_W = 1440;
const DESIGN_H = 900;

/** The element overlays portal into: the canvas's overlay layer, or the body when no canvas is mounted. */
export const OVERLAY_ROOT_ID = "hud-overlays";

/** The canvas's scale for a screen of this size, before the player's UI scale. */
export function fitScale(width: number, height: number): number {
  const k = Math.min(width / DESIGN_W, height / DESIGN_H);
  return Math.min(2, Math.max(0.75, Number.isFinite(k) && k > 0 ? k : 1));
}

/** The UI scale setting's range, in percent of the fit. Kept per browser. */
export const UI_SCALE = { min: 80, max: 130, step: 10 } as const;
const KEY = "hegemony.uiScale";
const listeners = new Set<() => void>();
let chosen: number | null = null;

function stored(): number {
  try {
    const percent = Number(localStorage.getItem(KEY));
    return percent >= UI_SCALE.min && percent <= UI_SCALE.max ? percent : 100;
  } catch {
    return 100;
  }
}

// Read from storage on first use, not at import.
const uiScale = () => (chosen ??= stored());

function setUiScale(percent: number) {
  chosen = Math.min(UI_SCALE.max, Math.max(UI_SCALE.min, percent));
  try {
    localStorage.setItem(KEY, String(chosen));
  } catch {
    // Private mode or blocked storage: the setting holds for this visit only.
  }
  listeners.forEach((listener) => listener());
}

/** The scale the HUD and the map's labels draw at: the fit times the UI scale. */
export function hudScale(): number {
  return (fitScale(window.innerWidth, window.innerHeight) * uiScale()) / 100;
}

/** Whether a canvas at this scale is narrower than the design's 1440: above 100 % on
 *  a screen no wider than 16:10, where the top bar draws its compact form. */
export function isNarrow(k: number): boolean {
  return window.innerWidth / k < DESIGN_W - 1;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("resize", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("resize", listener);
  };
}

/** The HUD's scale, kept up to date as the window or the setting changes. */
export function useHudScale(): number {
  return useSyncExternalStore(subscribe, hudScale, () => 1);
}

/** The UI scale setting, in percent, and its setter. */
export function useUiScale(): [number, (percent: number) => void] {
  return [useSyncExternalStore(subscribe, uiScale, () => 100), setUiScale];
}

/** Where a tooltip or popover portals: inside the scaled canvas when one is mounted. */
export function overlayRoot(): HTMLElement {
  return document.getElementById(OVERLAY_ROOT_ID) ?? document.body;
}

/** Screen px per design px where overlays draw (1 when they portal to the body). */
export function overlayScale(root: HTMLElement = overlayRoot()): number {
  const canvas = root.closest<HTMLElement>(".hud-canvas");
  if (!canvas || !canvas.offsetWidth) return 1;
  return canvas.getBoundingClientRect().width / canvas.offsetWidth || 1;
}
