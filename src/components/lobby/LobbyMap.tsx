import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { HegemonyState } from "../../game/types";
import { LUXURY_GOOD_RASTERS } from "../../ui/iconRegistry";
import { rasterIcon } from "../../ui/icons/art";
import { ResBadge } from "../frame/map3d/ResBadge";
import type { MapModel } from "../frame/map3d/mapModel";
import { badgeTiles, createOpening } from "../frame/map3d/opening";
import type { Opening, OpeningCues } from "../frame/map3d/opening";
import { loadPlates } from "../frame/map3d/plates";

/**
 * The board the lobby would open on, in the game's own 3D world, behind the whole screen;
 * this box is the room it is framed in, and its description. Over it each tile's slots
 * and resource, as the game's own badge, and the luxury goods: what a player weighs a deal
 * by. As the game begins it is where the shot into the game starts (opening.ts).
 */
export default function LobbyMap({
  G,
  label,
  leaving,
  cues,
}: {
  G: HegemonyState;
  label: string;
  /** The game has begun: fly. */
  leaving: boolean;
  cues: OpeningCues;
}) {
  const room = useRef<HTMLDivElement | null>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const opening = useRef<Opening | null>(null);
  /** The board that is laid, which trails the one asked for while the last one sinks. */
  const [laid, setLaid] = useState<MapModel | null>(null);
  const [look] = useState(() => loadPlates().look);

  useLayoutEffect(() => {
    const made = createOpening(room.current!, setLaid);
    opening.current = made;
    return () => made.dispose();
  }, []);

  useEffect(() => opening.current?.setBoard(G), [G]);
  useLayoutEffect(() => {
    if (laid) opening.current?.setLabels(laid, layer.current!);
  }, [laid]);

  const begin = useEffectEvent(() => opening.current?.begin(cues));
  useEffect(() => {
    if (leaving) begin();
  }, [leaving]);

  return (
    <div aria-label={label} className="lb-map" ref={room} role="img">
      <div className="lm-overlay lb-marks" ref={layer}>
        {laid &&
          badgeTiles(laid).map((tile) => (
            <div className="lm-tag" key={tile.id}>
              <ResBadge look={look} tile={tile} />
            </div>
          ))}
        {laid?.moorings.map((good) => (
          <div className="lm-moor" key={good.vertexId}>
            <b>
              <img alt="" src={rasterIcon(LUXURY_GOOD_RASTERS[good.goodId])} />
            </b>
          </div>
        ))}
      </div>
    </div>
  );
}
