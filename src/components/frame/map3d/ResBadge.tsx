import { RESOURCE_RASTERS } from "../../../ui/iconRegistry";
import { rasterIcon } from "../../../ui/icons/art";
import type { MapTile } from "./mapModel";
import type { Plates } from "./plates";
import "../../../styles/frame/map3d.css";

type Dot = readonly [number, number];
/** A pointy-top hex of seven places, like a tile: the ring from the top, clockwise. */
const RING: readonly Dot[] = [
  [0, -1],
  [0.87, -0.5],
  [0.87, 0.5],
  [0, 1],
  [-0.87, 0.5],
  [-0.87, -0.5],
];
const [, UR, LR, , LL, UL] = RING;
const MID: Dot = [0, 0];
/** Where each count's dots fall: dice faces up to five, the ring at six, the full hex
 *  at seven, so a count reads as a shape rather than being counted. */
const FACES: readonly (readonly Dot[])[] = [
  [],
  [MID],
  [UR, LL],
  [UR, MID, LL],
  [UL, UR, LR, LL],
  [UL, UR, MID, LR, LL],
  RING,
  [MID, ...RING],
];

/** A tile's slots as dots, the settlement plate's pips: built (square), worked by a
 *  slave, or open. */
function SlotDots({ slots, built, worked }: { slots: number; built: number; worked: number }) {
  return (
    <svg className="slots" viewBox="-1.45 -1.45 2.9 2.9">
      {FACES[slots].map(([x, y], i) =>
        i < built ? (
          <rect className="b" height={0.7} key={i} width={0.7} x={x - 0.35} y={y - 0.35} />
        ) : (
          <circle className={i < built + worked ? "w" : "o"} cx={x} cy={y} key={i} r={0.34} />
        ),
      )}
    </svg>
  );
}

/** A tile's resource badge on its centre, a dark chip or an ivory plate (the player's
 *  `Plates`): its slots and its land's resource (a slot where the land makes nothing).
 *  A card that leaves the land barren this year crosses the resource out.
 *  It shows in the overview; close in the land says the same, so by default it fades
 *  but in Economy (the camera's `res`). Who holds the tile is its paint (the runtime's). */
export function ResBadge({ tile, look }: { tile: MapTile; look: Plates["look"] }) {
  const held = tile.settlements;
  const slots = Math.max(
    tile.slots,
    held.reduce((n, s) => n + s.slots, 0),
  );
  return (
    <div className={`lm-res${look === "ivory" ? " is-ivory" : ""}`}>
      {look === "dots" && slots < FACES.length ? (
        <SlotDots
          built={held.reduce((n, s) => n + s.built, 0)}
          slots={slots}
          worked={held.reduce((n, s) => n + s.worked, 0)}
        />
      ) : (
        <b>{tile.slots}</b>
      )}
      <span className={tile.barren ? "lm-barred" : undefined}>
        <img
          alt=""
          src={rasterIcon(tile.land ? RESOURCE_RASTERS[tile.land] : "settlements/slot")}
        />
      </span>
    </div>
  );
}
