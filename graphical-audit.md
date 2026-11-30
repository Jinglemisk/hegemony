# Graphical audit: the living map

Audited 2026-11-29 at `6b24b56` plus the working tree's uncommitted changes, as the running
dev server served them. Checked against the code on 2026-11-30 at `e6051ad`; the corrections
are folded into the items below and listed under "What the check changed". Scope: the 3D
map. The cards, HUD and icons are the strongest visual work in the game and are not covered.

## Where this stands

Nothing here is built, and the owner has ruled on none of it. This file is the hand-over: a
session that takes the map's second pass starts here.

- It is the roadmap's path 4 ("3D map, second pass"), which has no plan. The owner decides
  when it starts. This file is untracked at the repository root; when the work starts it
  belongs in `docs/plans/` with the roadmap linking it.
- Start with the capture script, then shadows. Neither needs a ruling.
- The ground, the keyline, the reactions and the plates each wait for an owner decision
  (see "Owner decisions").
- The map's code is `src/components/frame/map3d/`. `createScene` holds the lights, the tone
  ramp, the keyline, the tiles and the models. `createSea` holds the sea shader and its
  coast field. The runtime's `wash` and `paint` set the tile colours, `bandAlphas` the two
  zoom levels, `layoutMap` where every model stands, and `createTemplates` is the model kit.
- The work is visual only, so a PR marks the engine and the sim axes `N/A` with that
  reason. When a change lands, the presentation contract's "Map presentation" section takes
  the new facts and the item leaves this file.

## Verdict

The map runs smoothly and has a consistent look. Frame rate is not the problem. Three things
hold the picture back:

1. The surfaces that fill the screen (tile tops and sea) are blank, and the detail sits in
   models too small to read.
2. Shadows are dark and colourless, so trees, rocks and their shadows merge into blobs.
3. The map is alive but does not react. When the game changes, the new state appears in one
   frame.

The roadmap's item 4 ("3D map, second pass: better waves, better object rendering") names
two of the right targets. The ground is missing from it and comes first.

## How it was measured

The late-game scene (`?dev=late-game`) in headless Chrome with the real graphics card (Apple
M2), a 1600×900 window at 2× density, so 3200×1800 pixels. A throwaway script counted every
draw instruction, timed every frame, counted how often the page measured its own HTML, and
sampled colours from the screenshots. Nothing was changed in the repository.

| What                                     | Overview     | Close in         |
| ---------------------------------------- | ------------ | ---------------- |
| Draw calls per frame                     | 116          | 192              |
| Triangles per frame                      | 791,000      | 840,000          |
| Instances per frame                      | 2,667        | 3,127            |
| Frames drawn per second, camera still    | 30           | 30               |
| Frames drawn per second, camera moving   | 60           | 60               |
| Frames later than 20 ms in 24 s of use   | 0            | 0                |
| Script time per drawn frame (median)     | 0.7–2.4 ms   | 1.4–1.9 ms       |
| Script time per frame, wheel zoom        |              | 4.7 ms           |
| HTML sizes read per frame, camera moving | 64           | 45               |
| Main thread per frame, still / moving    | 1.3 / 4.1 ms | 1.4 / 3.4–7.3 ms |

A 60 fps frame has 16.7 ms. The map uses under half of it at its worst. GPU time was not
measured: no late frames says the frame fits, not by how much.

Colours sampled close in:

- Forest tile, lit: `160,152,96`. The same tile in a tree's shadow: `72,64,40`. That is 44%
  of the lit value with the hue unchanged.
- Mountain crags, shaded side: `48,48,40`, close to black.
- Open sea: every sample within 8 levels (3%) of `40,136,152`.
- One colour covers 62 to 68% of each tile top sampled.

**The check of 2026-11-30** did not run the map. It read the code, redid the colour
arithmetic, and counted triangles from the model kit and the stored late-game board (each
model's triangles times the instances `layoutMap` places). The audit's numbers reproduce:
shadow at 0.44 / (0.44 + 0.52) = 46% of lit against 44% measured, a lit forest top at
`165,155,102` against `160,152,96`, and 810,000 and 854,000 triangles against 791,000 and
840,000.

Where the triangles are, on the late-game board (37 tiles, Archipelago):

| What                       | Triangles | Share close in |
| -------------------------- | --------- | -------------- |
| Grain fields (163 of them) | 690,000   | 81%            |
| Every other model, shaded  | 103,000   | 12%            |
| Keyline hulls              | 59,000    | 7%             |
| Tiles                      | 900       | under 1%       |
| Total close in             | 854,000   |                |
| Total in the overview      | 810,000   |                |

## Decide first: the look

The map's drawing grammar copies an icon set the owner has retired. The tone ramp has three
steps "like the icons' three-stop gradients" (the scene's own comment), and every model
wears a vase-black keyline. On 2026-11-28 the owner dropped the painted-bronze icons because
they read as cartoon. The house set is now small realistic paintings with no outline
(`docs/reference/icons.md`), and those paintings already sit on the map as the tiles'
badges.

So the question is wider than item 1's "drawn pattern or painted texture": does the map
follow the icons to painted?

- **Keep the vase look.** Drawn ground patterns; the ramp and the keyline stay.
- **Painted ground, toon models.** One painted texture per terrain, made the way the icons
  were. Whether the keyline stays is then its own call.
- **Painted throughout.** A later and much larger pass.

Items 1 and 5 depend on the answer. Items 2, 3, 4 and 6 do not. Recommended: after the
shadows, show the owner one tile both ways as stills (drawn pattern, painted texture) before
building either.

## What is wrong, largest visible gain first

### 1. The land is a flat fill

**What you see.** Each tile top is one colour edge to edge. Trees and towns stand on a blank
slab, and tiles of one terrain are identical. The terrains are also close to one another:
before light, plains are `221,201,149`, hills `209,171,125`, mountains `197,187,163` and
forest `172,171,128`.

**Why.** The tiles are one shape drawn once per tile with a single colour each. Nothing
draws a surface on them. `wash` mixes each terrain's glaze half way to bone, which is what
pulls the four terrains together.

**Fix.** Give the tile material a surface chosen by terrain: furrows on plains, scrub on
hills, leaf litter in forest, scree on mountain. In the overview, where tiles wear their
owner's paint, keep the pattern as light and dark only. It stays one draw call. How:

- Terrain goes to the shader as one value per tile; it never changes on a board. Add it
  when the tiles are made. A shader input added later is a new program, compiled mid-game
  in one long frame (the scene's comments warn of this for colours).
- Draw the pattern in the tile material's own shader (the keyline material already patches
  its shader the same way), on the colour before the light is applied, so shadows and the
  tone ramp still work on it. Top faces only; the coast's walls keep the flat colour.
- **Sand rim.** Read the sea's coast field in the tile shader instead of passing each
  tile's sea sides. The field is already baked once per board, holds the distance to the
  coast 0.5 units inland, and the sea reads the same one, so sand and shallows meet at the
  coast. It has about 14 samples per world unit, so the rim is soft; break it with noise.
- **Filtering.** A drawn pattern gets none unless written in. Without it, furrows shimmer
  in the overview and while panning. Fade the pattern by how many pixels it covers, or by
  the zoom level. A painted texture gets this for free.
- **Fields.** In the overview, draw the grain as the plains' pattern and bring the stems in
  only close in (item 5).
- **Terrain colour.** Try a smaller mix toward bone in `wash` (it is one number, 0.5 now)
  and judge it on the stills.

**Where.** The tile instances and their material in `createScene`, the coast field in
`createSea`, the tile colours in the runtime's `wash`.

**Owner decision.** The look (above), and how busy.

### 2. Shadows are dark and have no colour

**What you see.** A tree and its shadow read as one dark shape. Crags vanish into their own
shade. Shadowed ground looks dirty.

**Why.** Light is 0.44 from the sky and 0.52 from the sun (the code multiplies both by π to
match the prototype's lighting). A surface in shadow keeps only the sky's share, and the sky
light is the same cream as the sun, so shadow is the lit colour at 46%.

The near-black crag sides have a second cause, which the tone ramp does not touch. A side
face in cast shadow gets no sun at all, and the ramp only scales the sun. Its light is the
sky light alone, half its sky colour and half its ground colour, and the ground colour is a
dark teal (`0x2b5d66`). That computes to `42,45,37` on a crag, against `48,48,40` measured.
A face turned from the sun but not in cast shadow computes to `75,74,59`; the ramp's darkest
step (100 of 255) sets that one.

**Fix.** Four numbers and the ramp:

- Make the sky light cooler (toward pale blue) and give it a larger share. Aim for shadow at
  about 60% of lit, shifted toward blue.
- Make the sun warmer to pay for it. An upward lit face receives `0.960, 0.905, 0.798` of
  its colour today (0.44 × sky + 0.52 × sun). To keep lit tops where they are, the new sun
  must supply that minus the new sky's part. Example: a sky of `0.86, 0.92, 1.00` at 0.58
  leaves a sun of about `1.00, 0.81, 0.47` (`0xffcd79`) at 0.46. That sun is clearly orange,
  so sun-facing walls warm up; only flat tops hold still. The stills decide how far to go.
- Lift the sky light's ground colour from dark teal to a warm middle tone, as light bounced
  off the land. This is what lifts walls, trunks and crag sides that stand in shadow.
- Raise the ramp's darkest step so faces turned from the sun stop at dark brown. Keep vase
  black for the keylines.

Build two or three presets, switchable in a dev build, and let the owner pick from stills.
Then delete the others.

**Where.** `LIGHT` in the palette; the two strengths and the ramp in `createScene`.

### 3. The sea is one colour with a line drawn round the islands

**What you see.** The sea is the largest surface on screen and it is one flat teal. The surf
is an even pale line at a fixed distance from every coast, so it reads as a contour.

**Why.** The sea shader colours water by distance from the board's centre, varies it by
about 8%, and tints the shallows at half strength within 1.1 units of the coast. The foam at
the coast varies by 20%. On an Archipelago board, which the late-game scene is, colour by
distance from the centre ignores the outer islands' coasts.

**Fix.** All inside the existing sea shader, no new draw calls:

- Colour the water by distance from the coast, using the coast field the shader already
  has: a turquoise shelf near land, deeper farther out. The field reaches 2.5 units from the
  coast; beyond that keep a slow gradient.
- Break the foam with large-scale noise so it comes and goes along the coast.
- Add sparse sun glints on open water that drift with the swell.
- Darken the water at the foot of the coast walls.
- Optional: the island's shadow on the water. The sea shader takes no shadows, so the
  island casts none. Read the coast field a short step toward the sun (which stands to the
  north-west) and darken where that step lands on land. The walls are 0.2 high, so the
  shadow is about 0.16 units long on the south-east coasts.

With the sand rim from item 1, the coast stops being a hard wall into flat water.

**Where.** The fragment shader in `createSea`; the colours in the palette's `SEA`.

### 4. The map does not react to the game

**What you see.** People stroll, ships sail, grain sways and smoke rises. But a town
founded, a building raised, a tile changing hands, pops moving or a card such as Rats taking
food all appear in one frame, or not at all on the map.

**Why.** The scene is handed the new state and writes it straight in: `setLayout` replaces
the model positions and `paint` the colours, rings and borders, with nothing eased between
old and new. The map receives only the new state, not what changed.

**Fix.** A short arrival for anything that appears or changes, inside the contract's 200 to
320 ms: models settle in, owner paint wipes across the tile, a border draws on. One mark at
the affected tile when a card changes something there. To build it:

- Decide where "what changed" comes from: the engine's events (a transition returns them;
  check how the toasts and the Chronicle read them) or a comparison of the old layout with
  the new.
- With the camera still the map draws 30 frames a second. A reaction needs the loop at full
  rate while it runs, as a camera move already has.
- The shadows are drawn again only when the layout changes. A model that casts while it
  arrives forces that every frame, fields included, which doubles the triangles for those
  frames. Let an arriving model cast no shadow until it lands; the one redraw at the end
  happens today anyway.
- Nothing under reduced motion or a software renderer: the new state in one frame, as now.

**Owner decision.** "Nothing moves" was ruled for cards on 2026-10-28. The map has no
ruling. Which events deserve a reaction is a product call.

### 5. Detail is spent where it cannot be seen

**What you see.** Models are 20 to 40 px wide and read as specks, yet the frame carries
840,000 triangles.

**Why.** The grain fields are 81% of them: 163 fields at 3,300 to 4,900 triangles each,
every stem a four-sided tube. They are drawn whole at both zoom levels. The fields carry no
keyline hull, and neither do the figures. The hulls on everything else are 59,000 triangles,
7% of the frame. (The audit first said the hulls cost half the triangles. That was wrong.)

The keyline itself is too thin to see. The hull's push is 0.0065 in the model's own units,
before each instance's scale, so a larger instance has a thicker line. That is about a
quarter of a pixel in the overview and two thirds of a pixel close in.

**Fix.**

- **Fields.** Draw the grain as ground pattern in the overview and the stems only close in,
  crossfaded at the zoom threshold like the other close-in layers (`bandAlphas`). That
  removes about 85% of the overview's triangles and the specks with them.
- **Keyline.** Wait for the look decision, which may remove it. If it stays, give it a fixed
  width on screen, about 1.25 px at every zoom: push the hull in screen space, which needs
  the canvas size as a shader input, set on resize. It is a few lines, not one. Dropping the
  hull in the overview saves 56,000 triangles and up to 28 draw calls; do it only if the
  stills look better without it.
- Thin the other models only if a weaker machine needs it.

**Where.** `bandAlphas` and the model layers in `createScene` for the fields; the keyline
material in `createScene`.

### 6. Name plates cover the towns they name

**What you see.** Close in, a settlement's plate sits on top of its own town (Sikyon,
Olynthos).

**Why.** The contract anchors each tile's badge and plate on the hex centre, and the town
stands 0.08 units north of it. Close in the badge fades but keeps its place, so the plate
that hangs under it lands on the town.

**Fix.** Two ways:

- Hang the plate from the tile's southern edge. This reopens the "one anchor per tile"
  ruling.
- Keep the anchor and let what hangs under the badge hang lower as the close level comes
  in. It is CSS on the cell under the badge (`.lm-under`), as a transform, not a margin: a
  margin lays the page out again on every zoom frame. The offset scales with the hex's drawn
  width, which the stage already publishes (`--hex`). The stage must also publish the close
  level itself: the badge's own fade (`--a-res`) is held at 1 in Economy and 0 in Political.
  The placing of the goods' names reads the plates' boxes after they are placed, so it
  follows.

**Owner decision.** "One anchor per tile" is a ruling in the presentation contract. The
second way keeps it, and still moves where plates sit close in.

## Not wrong, with a caveat

- **HTML that follows the camera.** While the camera moves, the page reads 45 to 64 element
  sizes and lays out twice per frame (`settleLabels` reads each box between style writes).
  On this machine that adds 2 to 6 ms and no frame is late. It is the first thing that will
  fail on a slow machine. If it does: measure label sizes when their text changes, not every
  frame.
- **Colour pipeline.** Colour management is off and there is no tone mapping. This keeps the
  map's colours identical to the icons'. It rules out glow and anything brighter than white.
  Nothing above needs that. Leave it unless a later look does; switching means retuning
  every colour.

## Leave alone

Drawing only when something moves, React kept out of the frame, shaders built before the map
shows, instanced models, the camera's frame-rate-independent ease, the colours shared with
the tokens, and the ambient life. The tone ramp and the keyline are not on this list: they
wait for the look decision.

## What is missing around the map

Nothing checks the picture. The browser test runs on a software renderer, and no script
produces stills or frame numbers. Before any of the fixes, a capture script, so each change
is judged before and after:

- Open the late-game scene. Its stored board loads at once while it matches the state's
  shape; when it is stale the page says so and `npm run dev:late-game` remakes it.
- Run on the real graphics card. Playwright's Chromium renders in software by default, and
  on a software renderer the map stops its ambient motion. The UI audit scripts in
  `scripts/` launch it that way. The audit's own launch flags were not recorded; confirm
  the run is on the GPU by the renderer's name.
- Save named stills at 1600×900 and 2× density: overview, close in, and each of the four
  map modes. Take them under reduced motion, which holds the sea and its life at time zero,
  so two runs give the same picture.
- Print the table above, plus triangles by model and the GPU time of a finished frame. The
  audit counted draw calls by wrapping the page's WebGL calls, with no hook in the app.

## Order of work

1. The capture script.
2. Shadows (item 2), as presets the owner picks from. An hour, and it changes every
   screenshot.
3. The look decision, from stills of one tile both ways.
4. Ground and sand rim (item 1), with the fields as ground pattern in the overview (item 5).
5. Sea (item 3).
6. Plates (item 6), once the owner has ruled.
7. Reactions (item 4), once the owner has ruled.
8. Keyline (item 5), after the look decision.

## Estimated cost

Estimates from the code and the measurements above, for the M2 at 3200×1800. None is
measured, and there is no GPU baseline; the capture script replaces these with numbers.

| Change                                         | Per frame                                 |
| ---------------------------------------------- | ----------------------------------------- |
| Capture script, shadow numbers and presets     | None                                      |
| Ground pattern and sand rim, drawn             | About +0.2 to 0.5 ms GPU                  |
| Ground as painted textures                     | Less GPU than drawn; 7 to 25 MB of memory |
| Sea: shelf, broken foam, glints, island shadow | About +0.2 to 0.5 ms GPU                  |
| Fields as ground pattern in the overview       | Saves about 0.3 to 0.6 ms GPU             |
| Keyline at a fixed width on screen             | Negligible                                |
| Dropping the keyline                           | Saves about 0.1 to 0.2 ms of script       |
| Plates hanging lower close in, as a transform  | Negligible                                |
| Reactions, arriving models casting no shadow   | Near zero                                 |
| Reactions, arriving models casting             | Up to +0.5 to 1 ms while one runs         |

In all: under 1 ms a frame added close in, and about even in the overview. None of it adds
main-thread work. The painted textures' memory is 7 MB at 512 px a terrain and 25 MB at
1,024 px, and they add a download at load.

A weak integrated GPU at 2× density is the open risk: the ground and the sea cost by the
pixel, so they could take several ms there. The lever is the pixel-density cap, 2 now, and
the field change helps those machines most.

## Owner decisions

1. **The look.** Vase or painted, drawn pattern or painted texture, how busy, and whether
   the keyline stays.
2. **The shadow preset**, picked from stills.
3. **Terrain colour.** Whether the tiles take more of their terrain's own colour.
4. **Reactions.** Whether the map reacts at all, and to which events.
5. **Plates.** The southern edge, or the anchor kept and the plate hung lower close in.

## What the check changed

- Item 5's cause. The fields are 81% of the triangles and have no keyline hull; the hulls
  are 7%, not half.
- Item 2 gained a fourth number, the sky light's ground colour, which is what darkens crag
  sides in shadow. "Lit colours do not move" holds for flat tops only.
- Item 1 gained the sand rim from the coast field, the filtering a drawn pattern needs, the
  terrains' closeness in colour, and the fields.
- Item 3 gained the Archipelago case and the island's shadow on the water.
- Item 4 gained what the loop and the shadows need.
- Item 6 gained a way that keeps the anchor.
- The look decision and the cost estimates are new. The keyline moved to the end of the
  order, behind the look.

## Corrections to the earlier analysis

`~/graphic-fidelity-analysis.md` first said that only the sea and a selection frame move on
the map, and that the camera-following HTML was the likely source of stutter while panning.
Both were wrong. The map has ambient life, and no stutter was measured.
