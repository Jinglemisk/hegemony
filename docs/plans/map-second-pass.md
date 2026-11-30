---
status: active
phase: "post-v2"
updated: 2026-11-30
---

# 3D map, second pass

## Outcome

The map looks drawn rather than blocked in, and costs less to draw. The audit of 2026-11-29
is built: ground, shadows, sea, keyline, fields, reactions, plates and a capture script. How
it works is in the [presentation contract](../reference/frontend-presentation.md#map-presentation).
The audit itself is in git history (`graphical-audit.md` at `85d332c`).

## What it costs

The Year 9 board at 3200x1800 on an M2, old code against new by turns, four rounds, the
median of each:

|                                | Overview      | Close in      |
| ------------------------------ | ------------- | ------------- |
| Draw calls                     | 116 to 42     | 192 to 79     |
| Triangles                      | 791k to 115k  | 840k to 492k  |
| Finished frame, script and GPU | 7.3 to 5.2 ms | 7.2 to 5.4 ms |

About 3 ms of a finished frame is the measuring itself and an empty canvas of that size. The
surfaces cost more than the flat ones did; welding the models and drawing fewer fields pays
for them and more.

## For the owner to ratify

Each was open in the audit and is built one way, so there is something to look at. Any of
them can change without touching the others.

1. **The look.** Built: the vase look kept, with drawn patterns, the three-step ramp and the
   keyline. The other way is painted textures, one per terrain, made as the icons were. No
   painted tile was made to compare.
2. **The shadows.** Built: `cool`. A dev build shows the other two with `?light=soft` and
   `?light=dusk`. Once one is picked, delete the others and the switch.
3. **Terrain colour.** Built: each tile a third of the way to bone, where it was half.
4. **Reactions.** Built: foundings, buildings, tiles changing hands, pops changing and
   losses, 300 ms. "Nothing moves" was ruled for cards; the map had no ruling.
5. **Plates.** Built: the anchor kept, the plate hung lower close in.

## Not built

- **A mark for a card that touches only stocks** (Rats taking food). It names no tile, so
  the map has nowhere to put it.
- **Label sizes measured less often.** A moving camera still reads 45 to 64 element sizes a
  frame. No frame is late for it on an M2; it is the first thing to fix on a slower machine.
- **A weak integrated GPU at 2x density** is untested. The lever is the pixel-density cap.

## Three-axis parity

- **Engine / backend:** N/A, visual only: the map reads the engine's selectors and changes
  nothing.
- **Frontend:** the map's scene, its labels and the capture script.
- **Simulation & AI:** N/A, nothing the bots observe or the sims run changes.
