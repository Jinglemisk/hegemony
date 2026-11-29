# Icons

The house set, chosen by the owner on 2026-11-28 after the painted-bronze set read as
cartoon: small realistic paintings in the manner of Imperator: Rome's icons, and one-colour
symbols on buttons. `src/ui/icons/art.ts` resolves both by `family/concept` path; `Ico` draws
them. Sizes are the icon standard in `icons.css` (see
[frontend-presentation](frontend-presentation.md), "Icon sizes").

## The rules

- **A thing is a painting.** A resource, a class, a place, a building, a state, an event:
  one painting each, drawn at every size and on the map.
- **A button's own icon is a symbol.** The verb the button does or the place it opens:
  sidebar, tabs, map modes, dock actions, plaques and lacquers, menu rows, Codex chapters,
  the Assembly's buttons. `<Ico symbol>` draws it as a mask filled with the button's ink,
  so pressed and disabled states recolour it. A concept with no symbol falls back to its
  painting.
- **What a button names or lets you pick stays a painting.** A price, a count, a term in
  the button's sentence ("Clear the Unrest"), a class or a place offered as a choice, an
  alarm disc.
- **One object per icon, filling the frame, no outline.** Plus and minus are one standard
  disc at the lower right. Struck out is one terracotta bar.
- **A soft dark rim.** Every painting carries a baked shadow round the object (Imperator's
  files do the same). It is what separates the object from marble once the outline is gone.
- **A colour of its own, mid to dark in value.** The panels are pale marble, so a pale
  icon melts into them. Crimson, indigo, olive, blue-grey stone, dark bronze, black glaze;
  gold as an accent.
- **A near-neutral ground.** The light surfaces were parchment yellow until 2026-11-29.
  Most of the set is warm, and on a warm ground it stood off by lightness alone; on marble
  it stands off by colour too (colour difference from the ground 19 on parchment, 22 on
  marble, at 24 px).
- **People are busts without expressions.** Citizen is the wreath, freeman the felt cap,
  slave the yoke.

## The files

- `assets/icons/painted/<family>/<concept>.webp`: 256 px, transparent, rim included. Drawn
  from 20 px to card art, so it only ever scales down.
- `assets/icons/symbols/<family>/<concept>.png`: 192 px, black with alpha. Only the alpha is
  used.
- `assets/icons/bronze/` and `assets/icons/placeholder/` are the two older sets. Nothing
  reads them any more.

## Making one

Paintings and symbols were generated in sheets of nine and cut by script; none is retouched.

- **Painting brief.** Realistic gouache, one soft light from the upper left, a near-black
  core shadow at the lower right, small bright highlights. One object, large and chunky,
  readable at 20 px. No outline, no cartoon look, no text, no frame, no cast shadow. Flat
  magenta background, and no magenta, pink or purple in the object.
- **Cut.** Key the magenta out, take the magenta lean out of the 3 px inside the edge, pull
  the edge in 1 px. Square the object with 3% margin each side.
- **Rim.** On the 256 px cut-out: pad 13 px, blur the alpha by 7.2 px, fill it `rgb(20 12 6)`
  at 96%, put the painting over it, scale back to 256.
- **Badges.** Base at 86% in the upper left; disc radius 37/160 of the frame, centred 38/160
  in from the lower right; olive `rgb(84 104 52)` for plus, terracotta `rgb(150 58 40)` for
  minus, ivory ring and sign.
- **Symbol brief.** Black-figure manner: a solid black silhouette with the detail cut
  through it, on white. Lightness becomes alpha.
