import {
  Fragment,
  memo,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactNode } from "react";
import type { HegemonyState, PlayerId } from "../../../game/types";
import type { LeanSide } from "../../../game/trade";
import { RESOURCE_LABELS, formatSignedNumber } from "../../../ui/formatters";
import { BUILDING_RASTERS, LUXURY_GOOD_RASTERS, RESOURCE_RASTERS } from "../../../ui/iconRegistry";
import { rasterIcon } from "../../../ui/icons/art";
import { PLAYER_GLAZES } from "../../../ui/playerGlazes";
import { RESOURCE_ORDER } from "../../../ui/resourceVisuals";
import { settlementNames } from "../../../ui/settlementNames";
import { Tooltip } from "../../overlays/Tooltip";
import { SeatMark, Tip, TipBody, TipLedger } from "../parts";
import { BoardTip } from "./BoardTip";
import { H_TILE } from "./camera";
import { MAIN_Z, layoutMap } from "./layout";
import type { Layout, Town } from "./layout";
import type { SceneMark } from "./sceneLayout";
import type { CardScene } from "./cardScenes";
import { boardShape, mapModel, shapeKey } from "./mapModel";
import type { MapModel, MapSettlement, MapTile } from "./mapModel";
import { MAP_MODES } from "./modes";
import type { MapMode, MapRealm } from "./modes";
import type { Plates } from "./plates";
import { createRuntime } from "./runtime";
import type { Runtime } from "./runtime";
import { ARROWS, tileTip } from "./tileTip";
import { useHudScale } from "../../chrome/canvas";
import { SeatCoin } from "../../chrome/SeatCoin";
import "../../../styles/frame/map3d.css";

/**
 * The living map: the island as a three.js board, in the map mode (the shell's view
 * state). The scene draws the board; over it sit the HTML labels, upright at every
 * angle, and one real button per tile, clipped to the hex as drawn, so clicks, focus,
 * screen readers and the shell's popover anchors work on the tiles themselves. Every
 * mode's labels are drawn at once; the zoom bands and the mode fade each kind in or out.
 */

type BoardProps = {
  G: HegemonyState;
  mode: MapMode;
  /** How the resource badges are drawn: the player's choice. */
  plates: Plates;
  selectedTileId: string | null;
  /** Whose tiles wear the pick's frame: the viewing seat's while its Realm drawer is open. */
  framedSeat?: PlayerId | null;
  highlightTileIds?: readonly string[];
  placementActive?: boolean;
  /** While a settlement is being placed: where colonies could be founded from a tile,
   *  shown faded while that tile is hovered. Empty for a tile the placement refuses. */
  reachFrom?: (tileId: string) => readonly string[];
  onTileAction: (tileId: string) => void;
  /** A click on the sea, not on a tile or a mooring. */
  onBackgroundAction?: () => void;
  onMooringAction?: (vertexId: string) => void;
  /** The player moved the map: anything anchored to a tile's old position is stale. */
  onViewChange?: () => void;
};

const icon = (path: string) => <img alt="" src={rasterIcon(path)} />;
/** A mark in its owner's colour; without an owner it stays plain. */
const own = (owner: PlayerId | null) =>
  owner ? ({ "--own": PLAYER_GLAZES[owner].color } as CSSProperties) : undefined;

/** A settlement's slots as pips: built, worked by a slave, or open. */
function Pips({ built, worked, slots }: { built: number; worked: number; slots: number }) {
  return (
    <>
      {Array.from({ length: slots }, (_, i) => (
        <i className={i < built ? "b" : i < built + worked ? "w" : undefined} key={i} />
      ))}
    </>
  );
}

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
function ResBadge({ tile, look }: { tile: MapTile; look: Plates["look"] }) {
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
        {icon(tile.land ? RESOURCE_RASTERS[tile.land] : "settlements/slot")}
      </span>
    </div>
  );
}

/** A tile's name plate, one line: the settlements on it, each led by its owner's seat
 *  disc, and, close in, each one's slots as pips and its pops. A capital's shows at both
 *  bands, the rest close in; a pick's candidate's at any zoom (`asked`). Trade's hint
 *  hangs under a capital's. */
function Plate({ tile, asked, hint }: { tile: MapTile; asked: boolean; hint?: ReactNode }) {
  const [lead] = tile.settlements;
  const shared = tile.settlements.length > 1;
  return (
    <div
      className={`lm-plate${lead.capital ? " capital" : ""}${asked ? " is-asked" : ""}${shared ? " is-shared" : ""}`}
    >
      {hint}
      {/* Each settlement's own row: two on a tile may have two owners, and stacked their
          plate is no wider than one, so it stays inside its hex (MAP-3). */}
      {tile.settlements.map((s) => (
        <span className="pl-row" key={s.id}>
          <SeatMark playerID={s.owner} />
          <span className="pl-name">{s.name}</span>
          <span className="pips">
            <Pips built={s.built} slots={s.slots} worked={s.worked} />
          </span>
          <span className="pl-pops">
            {icon("pops/crowd")}
            {s.pops}
          </span>
        </span>
      ))}
    </div>
  );
}

/** Whether a slave here makes something other than the land's resource, which the badge
 *  above shows (Land Reform: food everywhere): then Economy's readout names it. */
const worksOther = (tile: MapTile) => tile.resource !== null && tile.resource !== tile.land;

/** Economy's slot readout, "output / free": what the worked slots make a turn, signed,
 *  and the slots neither built on nor worked. */
function Readout({ output, free }: { output: number; free: number }) {
  return (
    <span className="rd">
      {formatSignedNumber(output)} / {free}
    </span>
  );
}

/** Economy's cards on a settled tile: compact in the overview (the slot readout); full
 *  close in, where the hexes have room for it (the readout, the settlement's net a turn
 *  as its ledger prints it, and its buildings). The readout leads both, so it stays put
 *  as they cross. Two colonies sharing the tile share the card, a block each, in the
 *  order of their icons on the badge. */
function EcoCards({ tile }: { tile: MapTile }) {
  const slots = (s: MapSettlement) => (
    <span className="row">
      {worksOther(tile) ? icon(RESOURCE_RASTERS[tile.resource!]) : null}
      <Readout free={s.open} output={s.worksFor} />
    </span>
  );
  return (
    <>
      <div className="lm-eco compact">
        {tile.settlements.map((s, i) => (
          <Fragment key={s.id}>
            {i ? <hr /> : null}
            {slots(s)}
          </Fragment>
        ))}
      </div>
      <div className="lm-eco full">
        {tile.settlements.map((s, i) => {
          const net = RESOURCE_ORDER.filter((k) => s.net[k]);
          return (
            <Fragment key={s.id}>
              {i ? <hr /> : null}
              {slots(s)}
              {net.length ? (
                <span className="row">
                  {net.map((k) => (
                    <Fragment key={k}>
                      {icon(RESOURCE_RASTERS[k])}
                      {formatSignedNumber(s.net[k])}
                    </Fragment>
                  ))}
                </span>
              ) : null}
              {s.buildings.length ? (
                <span className="row">
                  {s.buildings.map((b) => (
                    <Fragment key={b}>{icon(BUILDING_RASTERS[b])}</Fragment>
                  ))}
                </span>
              ) : null}
            </Fragment>
          );
        })}
      </div>
    </>
  );
}

/** Economy's card on an open tile: what its slots make (nothing yet) over its free
 *  slots. */
function EcoEmpty({ tile }: { tile: MapTile }) {
  return (
    <div className="lm-eco empty">
      {worksOther(tile) && tile.perSlave ? icon(RESOURCE_RASTERS[tile.resource!]) : null}
      <Readout free={tile.slots} output={0} />
    </div>
  );
}

/** Political's realm name, large across its land (RealmBanners), with its Unrest
 *  tokens when it holds any; close in, its glaze and counts. */
function RealmName({ realm }: { realm: MapRealm }) {
  const seat = PLAYER_GLAZES[realm.owner];
  const { cities, colonies } = realm.census;
  return (
    <div className="lm-realm">
      <span className="rn">
        <b>{seat.name.toUpperCase()}</b>
        {realm.tokens ? (
          <span className="lm-tokens">
            {icon("unrest/unrest")}
            {realm.tokens}
          </span>
        ) : null}
      </span>
      <small>
        <SeatCoin aria-hidden="true" className="lm-realm-coin" seat={realm.owner} />
        {seat.glaze} · {cities} {cities === 1 ? "city" : "cities"}, {colonies}{" "}
        {colonies === 1 ? "colony" : "colonies"}
      </small>
    </div>
  );
}

/** Trade's hint under a realm's capital: what it has to export (a red arrow out) and
 *  what it needs to import (a green arrow in). Its tip says why; hovering it is hovering
 *  the capital. */
function Hint({ realm, onHover }: { realm: MapRealm; onHover: (rect: DOMRect | null) => void }) {
  const { exports, imports } = realm.lean;
  if (!exports && !imports) return null;
  const side = (way: "out" | "in", s: LeanSide | null) =>
    s ? (
      <span className={`lean ${way}`}>
        <b>{way === "out" ? "↑" : "↓"}</b>
        {icon(RESOURCE_RASTERS[s.resource])}
      </span>
    ) : null;
  return (
    <div
      className="lm-hint"
      data-hint-tile={realm.home ?? undefined}
      onPointerEnter={(event) => onHover(event.currentTarget.getBoundingClientRect())}
      onPointerLeave={() => onHover(null)}
    >
      {side("out", exports)}
      {side("in", imports)}
    </div>
  );
}

/** The hint's tip: each side said with its numbers. */
function hintRows({ lean }: MapRealm) {
  const row = (key: string, verb: string, s: LeanSide | null) =>
    s
      ? [
          {
            key,
            icon: RESOURCE_RASTERS[s.resource],
            label: `${verb} ${RESOURCE_LABELS[s.resource].toLowerCase()}`,
            value: `${formatSignedNumber(s.income)} a turn, holds ${s.stock}`,
          },
        ]
      : [];
  return [...row("out", "Exports", lean.exports), ...row("in", "Imports", lean.imports)];
}

/**
 * Each tile's tag, anchored on its hex's centre: its resource badge, and under it what
 * the mode hangs there (a plate, the realm's name, Economy's card; the Oracle's chip).
 * Under a realm's capital's plate, Trade's hint. One anchor, so nothing jumps when the
 * zoom crosses the threshold or the mode changes. A tile hovered or selected (`lit`)
 * or a pick's candidate shows its badge close in too.
 */
function TileTag({
  tile,
  realm,
  dimmed,
  asked,
  lit,
  look,
  onHint,
}: {
  tile: MapTile;
  realm: MapRealm | undefined;
  dimmed: boolean;
  asked: boolean;
  lit: boolean;
  look: Plates["look"];
  onHint: (realm: MapRealm, rect: DOMRect | null) => void;
}) {
  const oracle = tile.terrain === "oracle";
  return (
    <div
      className={`lm-tag${dimmed ? " is-dimmed" : ""}${asked ? " is-asked" : ""}${lit ? " is-lit" : ""}`}
      data-far=""
      data-wx={tile.x}
      data-wy={tile.y}
    >
      {/* Before the badge, so the badge, drawn after it, lies over its tucked top edge. */}
      <div className="lm-under">
        {oracle ? (
          <div className="lm-oracle">Oracle · never settled</div>
        ) : tile.settlements.length ? (
          <>
            <Plate
              asked={asked}
              hint={realm ? <Hint onHover={(rect) => onHint(realm, rect)} realm={realm} /> : null}
              tile={tile}
            />
            <EcoCards tile={tile} />
          </>
        ) : (
          <EcoEmpty tile={tile} />
        )}
      </div>
      {oracle ? null : <ResBadge look={look} tile={tile} />}
    </div>
  );
}

/** Each building as a bronze icon on a stem over it: a selected tile's always, every
 *  town's close in on Economy, above its tile's badge. */
function Badges({
  towns,
  model,
  selected,
}: {
  towns: Town[];
  model: MapModel;
  selected: string | null;
}) {
  return towns.flatMap((town) => {
    const tile = model.tiles.find((t) => t.id === town.tileId)!;
    return town.sites.map((site) => (
      <div
        className="lm-badge"
        data-alpha={town.tileId === selected ? undefined : "building"}
        data-chip-x={tile.x}
        data-chip-y={tile.y}
        data-wh={H_TILE + (site.building === "port" ? 0.19 : 0.24)}
        data-wx={site.x}
        data-wy={site.z}
        key={`badge-${town.settlementId}-${site.building}`}
      >
        {icon(BUILDING_RASTERS[site.building])}
      </div>
    ));
  });
}

/** Neighbouring tiles' centres stand √3 apart: anything under 2 touches. */
const TOUCH = 2;

/** A realm's largest stretch of touching land (its capital's on a tie). */
function heartland(tiles: readonly MapTile[], home: string | null): MapTile[] {
  const left = new Set(tiles);
  let best: MapTile[] = [];
  while (left.size > 0) {
    const [first] = left;
    const group = [first];
    left.delete(first);
    for (let i = 0; i < group.length; i++) {
      for (const t of [...left]) {
        if (Math.hypot(t.x - group[i].x, t.y - group[i].y) < TOUCH) {
          group.push(t);
          left.delete(t);
        }
      }
    }
    const homeHere = group.some((t) => t.id === home);
    if (group.length > best.length || (group.length === best.length && homeHere)) best = group;
  }
  return best;
}

/** Political's realm names, large across each realm's land: at the middle of its
 *  largest stretch of touching tiles, at every zoom. Each carries that stretch's tiles
 *  and the realm's size, so the runtime can move it along its land, or shrink or hide
 *  it, where it would print over another realm's name. */
function RealmBanners({ model }: { model: MapModel }) {
  return model.realms.flatMap((realm) => {
    const held = model.tiles.filter((t) => t.settlements[0]?.owner === realm.owner);
    const land = heartland(held, realm.home);
    if (land.length === 0) return [];
    const mid = (pick: (t: MapTile) => number) =>
      land.reduce((sum, t) => sum + pick(t), 0) / land.length;
    return [
      <div
        className="lm-banner"
        data-alpha="realm"
        data-along={JSON.stringify(land.map((t) => [t.x, t.y]))}
        data-size={held.length}
        data-wx={mid((t) => t.x)}
        data-wy={mid((t) => t.y)}
        key={`realm-${realm.owner}`}
      >
        <RealmName realm={realm} />
      </div>,
    ];
  });
}

/** The events over a realm's towns: its riot over each burning city and its titles
 *  over its capital. */
function RealmEvents({ model, layout }: { model: MapModel; layout: Layout }) {
  return model.realms.flatMap((realm: MapRealm) => {
    const capital = model.tiles.find((t) =>
      t.settlements.some((s) => s.owner === realm.owner && s.capital),
    );
    const at = (t: { x: number; y: number }, h: number) => ({
      "data-wx": t.x,
      "data-wy": t.y + MAIN_Z,
      "data-wh": h,
    });
    return [
      capital && realm.titles ? (
        <div
          className="lm-chip"
          data-alpha="event"
          {...at(capital, 0.92)}
          key={`titles-${realm.owner}`}
        >
          {icon("victory/laurel")}
          {realm.titles} titles
        </div>
      ) : null,
      ...layout.riots
        .filter((riot) => riot.owner === realm.owner)
        .map((riot) => (
          <div
            className="lm-chip"
            data-alpha="event"
            {...at({ x: riot.x, y: riot.z }, 1.05)}
            key={`riot-${riot.x},${riot.z}`}
          >
            {icon("unrest/riot")}
            {realm.riot === "revolt" ? "Revolt" : "Riot"} {formatSignedNumber(realm.happiness)}
          </div>
        )),
    ];
  });
}

/** An effect as a sentence, its minus the shell's. */
const said = (effect: string) => {
  const line = effect.replaceAll(/(^|\s)-(?=\d)/g, "$1\u2212");
  return line[0].toUpperCase() + line.slice(1) + (line.endsWith(".") ? "" : ".");
};

/** A card's scene that the pointer is on. */
type SceneHover = { scene: CardScene; rect: DOMRect };

/** The cards' scenes, marked: a disc for each, floating over its town and wobbling, each in
 *  its own time. Its ring says whether it helps or harms; hovering it says what it did and
 *  what brought it. */
function SceneMarks({
  marks,
  onHover,
}: {
  marks: SceneMark[];
  onHover: (hover: SceneHover | null) => void;
}) {
  // Each disc floats on its own, so it finds its own spot (see `floatSpots`).
  return marks.flatMap((mark, k) =>
    mark.scenes.map((scene, i) => (
      <div
        className="lm-marks"
        data-alpha="event"
        data-hint-tile={mark.tileId}
        data-wh={mark.h}
        data-wx={mark.x}
        data-wy={mark.z}
        key={`${mark.key}-${scene.kind}`}
      >
        <span
          className={`lm-mark ${scene.good ? "is-up" : "is-down"}`}
          onPointerEnter={(event) =>
            onHover({ scene, rect: event.currentTarget.getBoundingClientRect() })
          }
          onPointerLeave={() => onHover(null)}
          style={{ "--beat": (k * 3 + i * 4) % 10 } as CSSProperties}
        >
          <b>{icon(scene.icon)}</b>
        </span>
      </div>
    )),
  );
}

/** Trade's chip on each Port: the good it holds. It hangs off the Port away from the
 *  good's raft and name. */
function PortChips({ towns, model }: { towns: Town[]; model: MapModel }) {
  return towns.flatMap((town) =>
    town.sites
      .filter((site) => site.building === "port")
      .map((site) => {
        const good = model.moorings.find((m) => m.claimedBy === town.settlementId);
        const below = good ? good.y < site.z : false;
        return (
          <div
            className="lm-chip"
            data-alpha="port"
            data-hang={below ? "down" : undefined}
            data-wh={below ? H_TILE : H_TILE + 0.3}
            data-wx={site.x}
            data-wy={site.z}
            key={`port-${town.settlementId}`}
          >
            {icon(good ? LUXURY_GOOD_RASTERS[good.goodId] : BUILDING_RASTERS.port)}
            {good ? `Port · ${good.name}` : "Port"}
          </div>
        );
      }),
  );
}

function LivingMap({
  G,
  mode,
  plates,
  selectedTileId,
  framedSeat = null,
  highlightTileIds,
  placementActive = false,
  reachFrom,
  onTileAction,
  onBackgroundAction,
  onMooringAction,
  onViewChange,
}: BoardProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const runtime = useRef<Runtime | null>(null);
  const hud = useHudScale();
  const names = useMemo(() => settlementNames(G.board.tiles), [G.board.tiles]);
  // The scene is built once per board shape, not each time a piece moves.
  const key = shapeKey(G.board.tiles);
  const shape = useMemo(() => boardShape(key), [key]);
  const model = useMemo(() => mapModel(G, shape, names), [G, shape, names]);
  const layout = useMemo(() => layoutMap(model, G.seed), [model, G.seed]);
  const candidates = useMemo(
    () => (placementActive ? new Set(highlightTileIds ?? []) : null),
    [placementActive, highlightTileIds],
  );
  const framed = useMemo(
    () =>
      framedSeat
        ? new Set(
            model.tiles
              .filter((t) => t.settlements.some((s) => s.owner === framedSeat))
              .map((t) => t.id),
          )
        : null,
    [model, framedSeat],
  );

  // A tile hovered, or a realm's trade hint.
  const [hover, setHover] = useState<{ tileId: string; rect: DOMRect; hint?: MapRealm } | null>(
    null,
  );
  const homes = useMemo(
    () => new Map(model.realms.flatMap((realm) => (realm.home ? [[realm.home, realm]] : []))),
    [model],
  );
  const onHint = (realm: MapRealm, rect: DOMRect | null) => {
    if (!rect) setHover(null);
    else if (!runtime.current?.isMoving()) setHover({ tileId: realm.home!, rect, hint: realm });
  };
  const hoveredTile = hover && !hover.hint ? hover.tileId : null;
  const reach = useMemo(
    () => (hoveredTile && reachFrom ? new Set(reachFrom(hoveredTile)) : null),
    [hoveredTile, reachFrom],
  );
  const [mark, setMark] = useState<SceneHover | null>(null);
  const onMark = (next: SceneHover | null) => {
    if (next && runtime.current?.isMoving()) return;
    setMark(next);
  };
  const [roving, setRoving] = useState<string | null>(null);
  // The tile the keyboard is on, ringed only when focus came by keyboard.
  const [focusRing, setFocusRing] = useState<string | null>(null);

  const viewChange = useRef(onViewChange);
  useLayoutEffect(() => {
    viewChange.current = onViewChange;
  });

  useLayoutEffect(() => {
    const made = createRuntime({
      stage: stageRef.current!,
      shape,
      onViewChange: () => {
        setHover(null);
        setMark(null);
        viewChange.current?.();
      },
    });
    runtime.current = made;
    return () => {
      made.dispose();
      runtime.current = null;
    };
  }, [shape]);

  // The heavy work (the fit, the shaders) waits for the passive pass; see `start`.
  useEffect(() => runtime.current?.start(), [shape]);

  // Holding Alt shows every tile's badge, close in where they fade.
  useEffect(() => {
    const stage = stageRef.current!;
    const peek = (e: KeyboardEvent) => stage.classList.toggle("is-peek", e.altKey);
    const stop = () => stage.classList.remove("is-peek");
    window.addEventListener("keydown", peek);
    window.addEventListener("keyup", peek);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", peek);
      window.removeEventListener("keyup", peek);
      window.removeEventListener("blur", stop);
    };
  }, []);

  // The badges follow the selection and the plates a pick's candidates, so the labels
  // are collected again with them; a badge's look changes its width, measured anew.
  useLayoutEffect(() => {
    runtime.current?.setModel(model, layout);
    runtime.current?.collect();
  }, [model, layout, selectedTileId, candidates, plates.look]);

  useLayoutEffect(() => {
    runtime.current?.setMode(mode);
  }, [shape, mode]);

  useLayoutEffect(() => {
    runtime.current?.setPlateSize(plates.size);
  }, [shape, plates.size]);

  // After the frame has taken the new scale, so the chrome is measured where it now is.
  useLayoutEffect(() => {
    runtime.current?.setHud(hud);
  }, [shape, hud]);

  useLayoutEffect(() => {
    runtime.current?.setMarks({
      selected: selectedTileId,
      focus: focusRing,
      candidates,
      reach,
      framed,
    });
  }, [shape, selectedTileId, focusRing, candidates, reach, framed]);

  // A pick (from the map, a drawer or the outliner) eases the camera until the place is
  // clear of the chrome that opens for it (the place panel, the sidebar: anything marked
  // `data-exclude`). Not while placing: its popover is pinned where the tile stands, and
  // disarming must not jump the camera after the fact.
  const revealPick = useEffectEvent((id: string) => {
    if (!placementActive) runtime.current?.reveal(id);
  });
  useEffect(() => {
    if (selectedTileId) revealPick(selectedTileId);
  }, [selectedTileId]);

  const tabStop =
    (roving && model.tiles.some((tile) => tile.id === roving) ? roving : null) ??
    selectedTileId ??
    model.tiles[0]?.id ??
    null;
  const dragged = () => runtime.current?.wasDrag() ?? false;
  const hoverTile = hover ? G.board.tiles.find((tile) => tile.id === hover.tileId) : undefined;
  const tip = hoverTile ? tileTip(G, hoverTile, names) : null;

  return (
    <div
      aria-describedby="lm-help"
      aria-label="The island"
      aria-roledescription="map"
      className="living-map"
      data-placing={placementActive || undefined}
      data-plates-close={plates.close}
      onClick={(event) => {
        // A drag that ends on the sea is a pan; a click on a tile or a good is theirs.
        const target = event.target as Element;
        if (dragged() || target.closest("[data-tile-id], .lm-moor, .lm-compass")) return;
        // A trade hint stands for its capital, and a card's mark for its town.
        const home = target.closest<HTMLElement>("[data-hint-tile]")?.dataset.hintTile;
        if (home) {
          onTileAction(home);
          return;
        }
        const raft = runtime.current?.pickMooring(event.clientX, event.clientY);
        if (raft) onMooringAction?.(raft);
        else onBackgroundAction?.();
      }}
      ref={stageRef}
      role="application"
      tabIndex={0}
    >
      <p className="visuallyHidden" id="lm-help">
        Drag to pan. Wheel or pinch to zoom toward the pointer. Keys 1 to 4 switch the map mode. Q
        and E turn the map up to 15° either way. With the map focused, arrows pan, + and − zoom, 0
        or the compass returns to the opening view. Hold Alt to show every tile's slots. Tab once
        more to walk the tiles with the arrow keys; Enter picks one.
      </p>
      {/* A mode switched by its key is said, with what it shows. */}
      <p className="visuallyHidden" role="status">
        {MAP_MODES.filter((m) => m.id === mode).map((m) => `${m.label} map. ${m.note}`)}
      </p>
      <div aria-label="Tiles" className="lm-tiles" role="group">
        {model.tiles.map((tile) => (
          <button
            aria-label={tile.labels[mode]}
            className="lm-tile"
            data-tile={tile.id}
            data-tile-id={tile.id}
            key={tile.id}
            onBlur={() => setFocusRing(null)}
            onClick={() => {
              if (!dragged()) onTileAction(tile.id);
            }}
            onFocus={(event) => {
              setRoving(tile.id);
              setFocusRing(event.currentTarget.matches(":focus-visible") ? tile.id : null);
            }}
            onKeyDown={(event) => {
              if (event.key in ARROWS) {
                event.preventDefault();
                const next = runtime.current?.rove(tile.id, event.key);
                if (!next) return;
                setRoving(next);
                stageRef.current
                  ?.querySelector<HTMLElement>(`.lm-tile[data-tile-id="${next}"]`)
                  ?.focus({ preventScroll: true });
                runtime.current?.reveal(next);
              }
            }}
            onPointerEnter={(event) => {
              if (runtime.current?.isMoving()) return;
              setHover({ tileId: tile.id, rect: event.currentTarget.getBoundingClientRect() });
            }}
            onPointerLeave={() => setHover(null)}
            tabIndex={tile.id === tabStop ? 0 : -1}
            type="button"
          />
        ))}
      </div>
      <div aria-hidden="true" className="lm-overlay">
        {model.tiles.map((tile) => (
          <TileTag
            asked={Boolean(candidates?.has(tile.id))}
            dimmed={Boolean(candidates && !candidates.has(tile.id))}
            key={tile.id}
            lit={tile.id === hover?.tileId || tile.id === selectedTileId}
            look={plates.look}
            onHint={onHint}
            realm={homes.get(tile.id)}
            tile={tile}
          />
        ))}
        <RealmBanners model={model} />
        <RealmEvents layout={layout} model={model} />
        <SceneMarks marks={layout.marks} onHover={onMark} />
        <PortChips model={model} towns={layout.towns} />
        <Badges model={model} selected={selectedTileId} towns={layout.towns} />
        {layout.ships.map((ship, i) => (
          <div
            className="lm-ship"
            data-alpha="ship"
            data-ship={i}
            data-wh="0.3"
            data-wx={ship.route[0].x}
            data-wy={ship.route[0].z}
            key={ship.id}
          >
            {ship.label}
          </div>
        ))}
      </div>
      <div className="lm-moorings">
        {model.moorings.map((m) => (
          <button
            aria-label={m.label}
            className="lm-moor"
            data-vertex-id={m.vertexId}
            data-wh="0"
            data-wx={m.x}
            data-wy={m.y}
            key={m.vertexId}
            onClick={() => {
              if (!dragged()) onMooringAction?.(m.vertexId);
            }}
            type="button"
          >
            {/* The good's icon on its raft, ringed thick in its holder's colour once
                claimed; its name under it. */}
            <b
              className={
                [m.barred && "lm-barred", m.owner && "is-held"].filter(Boolean).join(" ") ||
                undefined
              }
              style={own(m.owner)}
            >
              {icon(LUXURY_GOOD_RASTERS[m.goodId])}
            </b>
            <span className="m-name">{m.name}</span>
          </button>
        ))}
      </div>
      {/* The compass turns with the map, and a click brings back the opening view. */}
      <Tooltip
        content={
          <Tip title="Compass">
            <TipBody>
              Click it or press <kbd>0</kbd> for the opening view. With the map focused,{" "}
              <kbd>Q</kbd> and <kbd>E</kbd> turn it.
            </TipBody>
          </Tip>
        }
        triggerClassName="lm-compass-anchor"
      >
        <button
          aria-keyshortcuts="0"
          aria-label="Compass: back to the opening view"
          className="lm-compass"
          onClick={() => {
            if (!dragged()) runtime.current?.reset();
          }}
          type="button"
        >
          <b aria-hidden="true">N</b>
          <i aria-hidden="true" />
        </button>
      </Tooltip>
      {mark ? (
        <BoardTip anchor={mark.rect}>
          <Tip title={mark.scene.name}>
            <TipBody>{said(mark.scene.effect)}</TipBody>
            <TipBody>{mark.scene.cause}.</TipBody>
          </Tip>
        </BoardTip>
      ) : hover?.hint ? (
        <BoardTip anchor={hover.rect}>
          <Tip title={`${PLAYER_GLAZES[hover.hint.owner].name}'s trade`}>
            <TipBody>
              What the realm makes most beyond its needs, and what it runs short of soonest, by its
              income a turn and its stock.
            </TipBody>
            <TipLedger rows={hintRows(hover.hint)} />
          </Tip>
        </BoardTip>
      ) : hover && tip ? (
        <BoardTip anchor={hover.rect}>
          <Tip title={tip.title}>
            <TipLedger rows={tip.rows} />
          </Tip>
        </BoardTip>
      ) : null}
    </div>
  );
}

export default memo(LivingMap);
