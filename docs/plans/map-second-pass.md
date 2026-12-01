---
status: active
phase: "post-v2"
updated: 2026-12-01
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

1. **The look.** Picked for now (2026-11-30): painted ground in its own strong colours, hills
   regraded to light brown and mountains to grey. The same paintings in the palette's colours and the drawn patterns
   are kept until the owner settles it: a dev build shows them with `?ground=muted` and
   `?ground=drawn`. Then delete the others and the switch.
2. **The shadows.** Built: `cool`. A dev build shows the other two with `?light=soft` and
   `?light=dusk`. Once one is picked, delete the others and the switch.
3. **Terrain colour.** Built: each tile a third of the way to bone, where it was half.
4. **Reactions.** Built: foundings, buildings, tiles changing hands, pops changing and
   losses, 300 ms. "Nothing moves" was ruled for cards; the map had no ruling.
5. **Plates.** Built: the anchor kept, the plate hung lower close in.

## Card scenes

Built: every Fate and year card, Raiders, Agitators, hunger and a strike, twenty-four in all.
How they work is in the presentation contract. Informer and the cards a seat plays on itself
have none.

- **With the design pass at the bots:** a pause between a bot's actions, so its one-off scenes
  are seen.
- **Open for the owner:** whether a riot's and the titles' chips become marks too, their
  number a small badge; whether the marks stand beside the town close in, where one can cover
  part of the name plate north of it.
- **Weak:** a strike is hard to notice, and settlers and captives are small among the grain.
- **Cost:** a board with no scene draws as before. Pairs of scenes, three rounds by turns
  against the commit before: 4 to 13 more draw calls, 7k to 29k more triangles; a finished
  frame close in 5.5 to 6.2 ms where it was 5.5, with no more late frames.

## Not built

- **Label sizes measured less often.** A moving camera still reads 45 to 64 element sizes a
  frame. No frame is late for it on an M2; it is the first thing to fix on a slower machine.
- **A weak integrated GPU at 2x density** is untested. The lever is the pixel-density cap.
- **Some changes still appear in one frame:** trees cleared for a town, its worn ground and
  lanes, a ship setting out. Building, pop and loss reactions have not been watched on screen.

## Three-axis parity

- **Engine / backend:** no rule changes. A Fate or development card's history line also
  carries the turn, where its pop went and what it changed (`watchSeat`), all of it public
  once the card resolves. Older saves load; their lines just show no scene.
- **Frontend:** the map's scene, its labels, marks and tips, and the capture script.
- **Simulation & AI:** N/A, nothing the bots observe or the sims run changes.
