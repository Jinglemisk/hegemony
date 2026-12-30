import { expect, it } from "vitest";
import { endingFor } from "./ending";

it("tells a lone person's win and loss as theirs", () => {
  expect(endingFor("0", ["0"])).toEqual({ mood: "triumph", you: "0" });
  expect(endingFor("2", ["0"])).toEqual({ mood: "defeat", you: "0" });
});

it("tells nobody at a shared screen they lost while another of them won", () => {
  expect(endingFor("1", ["0", "1"])).toEqual({ mood: "triumph", you: null });
  expect(endingFor("3", ["0", "1"])).toEqual({ mood: "defeat", you: null });
});

it("celebrates the winner of a table of bots", () => {
  expect(endingFor("3", [])).toEqual({ mood: "triumph", you: null });
});
