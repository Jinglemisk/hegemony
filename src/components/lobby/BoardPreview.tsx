import { luxuryEligibleVertices } from "../../game/mapTopology";
import type { HegemonyBoard, Terrain } from "../../game/types";
import { hexCenter, luxuryMarkerPosition } from "../../ui/hexGeometry";
import { LUXURY_GOOD_RASTERS, RESOURCE_RASTERS } from "../../ui/iconRegistry";
import { rasterIcon } from "../../ui/icons/art";
import { GLAZE, SEA } from "../frame/map3d/palette";

const css = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;
const FILL: Record<Terrain, string> = Object.fromEntries(
  Object.entries(GLAZE).map(([terrain, colour]) => [terrain, css(colour)]),
) as Record<Terrain, string>;

/** One frame for every board and seed, so a hex is the same size whatever is dealt:
 *  every board is laid round the origin, and the Archipelago's islands keep within six
 *  hexes of it (its generator's map radius), the widest any board reaches. */
const FRAME = "-11.6 -10.4 23.2 20.8";

function corners(x: number, y: number, size: number): string {
  return Array.from({ length: 6 }, (_, k) => {
    const angle = (Math.PI / 180) * (60 * k - 30);
    return `${(x + size * Math.cos(angle)).toFixed(3)},${(y + size * Math.sin(angle)).toFixed(3)}`;
  }).join(" ");
}

/**
 * The board a seed deals, flat, in the living map's terrain glazes: each tile with what
 * it makes and its slots, the Oracle, and the luxury goods at their moorings. It draws
 * the engine's own board, so the preview is the game's.
 */
export function BoardPreview({ board, label }: { board: HegemonyBoard; label: string }) {
  const centres = board.tiles.map((tile) => hexCenter(tile.q, tile.r, 1));
  const vertices = new Map(luxuryEligibleVertices(board.tiles).map((v) => [v.id, v]));

  return (
    <svg
      aria-label={label}
      className="lb-map"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      viewBox={FRAME}
    >
      {board.tiles.map((tile, i) => {
        const { x, y } = centres[i];
        const raster = tile.resource ? rasterIcon(RESOURCE_RASTERS[tile.resource.type]) : null;
        return (
          <g key={tile.id}>
            <polygon
              fill={FILL[tile.terrain]}
              points={corners(x, y, 0.97)}
              stroke={css(SEA.grout)}
              strokeWidth={0.05}
            />
            {tile.terrain === "oracle" ? (
              <image
                height={1.1}
                href={rasterIcon("terrain/oracle")}
                width={1.1}
                x={x - 0.55}
                y={y - 0.55}
              />
            ) : (
              <>
                {raster ? (
                  <image height={0.62} href={raster} width={0.62} x={x - 0.31} y={y - 0.62} />
                ) : null}
                <text
                  className="lb-map-slots"
                  fontSize={0.46}
                  x={x}
                  y={raster ? y + 0.44 : y + 0.16}
                >
                  {tile.slots}
                </text>
              </>
            )}
          </g>
        );
      })}
      {board.luxuries.map((good) => {
        const vertex = vertices.get(good.vertexId);
        if (!vertex) return null;
        const at = luxuryMarkerPosition(vertex, 1, 0.3);
        return (
          <image
            height={0.6}
            href={rasterIcon(LUXURY_GOOD_RASTERS[good.goodId])}
            key={good.id}
            width={0.6}
            x={at.x - 0.3}
            y={at.y - 0.3}
          />
        );
      })}
    </svg>
  );
}
