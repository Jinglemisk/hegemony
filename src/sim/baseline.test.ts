import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { BASELINE_GAMES, baselineChanges, baselineKey } from "./baseline";

// The games themselves are played by hand (`npm run sim -- baseline`): twelve whole bot
// games are too slow for every run of the suite.
describe("master's baseline", () => {
  const stored = JSON.parse(
    readFileSync(new URL("./masterBaseline.json", import.meta.url), "utf8"),
  ) as Record<string, string>;

  it("stores a fingerprint for each of the twelve games and nothing else", () => {
    expect(Object.keys(stored)).toEqual(BASELINE_GAMES.map(baselineKey));
    expect(BASELINE_GAMES).toHaveLength(12);
    for (const fingerprint of Object.values(stored)) expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("names the games that play differently or were never stored", () => {
    const [first, second] = BASELINE_GAMES.map(baselineKey);
    expect(baselineChanges(stored, { [first]: stored[first] })).toEqual([]);
    expect(baselineChanges(stored, { [first]: stored[first], [second]: "other" })).toEqual([
      second,
    ]);
    expect(baselineChanges({}, { [first]: stored[first] })).toEqual([first]);
  });
});
