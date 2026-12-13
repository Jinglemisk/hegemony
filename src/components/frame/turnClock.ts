import { useEffect, useEffectEvent, useState } from "react";

/**
 * A turn's clock: the seconds left of the turn named by `key`, counted from the moment
 * the key appears (in hotseat, when its seat begins at the turn notice), or null while
 * no turn is timed. At zero it calls `onExpire` once for that turn.
 */
export function useTurnClock(
  key: string | null,
  seconds: number | null,
  onExpire: () => void,
): number | null {
  const [left, setLeft] = useState<{ key: string; seconds: number } | null>(null);
  const expire = useEffectEvent(onExpire);
  useEffect(() => {
    if (!key || !seconds) return;
    const at = Date.now();
    const tick = window.setInterval(() => {
      const remaining = Math.max(0, seconds - Math.floor((Date.now() - at) / 1000));
      setLeft({ key, seconds: remaining });
      if (remaining === 0) {
        window.clearInterval(tick);
        expire();
      }
    }, 250);
    return () => window.clearInterval(tick);
  }, [key, seconds]);
  if (!key || !seconds) return null;
  return left?.key === key ? left.seconds : seconds;
}
