import type { PlayerId } from "../../../game/types";

/**
 * Whose ending the screen tells. A defeat is only the people's: every one of them lost to
 * a bot. A person who won at a shared screen is a triumph for everyone looking, since the
 * screen cannot say "you lost" to one of them alone, and a table of bots celebrates its
 * winner. `you` is the one person at the table, whom the words may address; with several
 * people, or none, the seats go by their names.
 */
export function endingFor(
  winner: PlayerId,
  humans: readonly PlayerId[],
): { mood: "triumph" | "defeat"; you: PlayerId | null } {
  return {
    mood: humans.length > 0 && !humans.includes(winner) ? "defeat" : "triumph",
    you: humans.length === 1 ? humans[0] : null,
  };
}
