import { expect, it } from "vitest";
import { answerLensPrompt } from "./answer.js";

it("sends one distinct brief per slider pair with the same protections", () => {
  const briefs = new Set<string>();
  const rules = new Set<string>();
  for (const coverage of ["gist", "condensed", "full"] as const) {
    for (const wording of ["plain", "clearer", "technical"] as const) {
      const prompt = answerLensPrompt({ coverage, wording }, "INJECT ".repeat(100));
      const split = prompt.lastIndexOf("\n");
      expect(split).toBeGreaterThan(0);
      briefs.add(prompt.slice(split + 1));
      rules.add(prompt.slice(0, split));
      expect(prompt).not.toContain("INJECT");
      for (const guard of ["EVERY alternative", "exact command", "Never translate", "failure action"]) {
        expect(prompt).toContain(guard);
      }
    }
  }
  expect(briefs.size).toBe(9);
  expect(rules.size).toBe(1);
});

it("keeps source wording outside the nine editorial briefs", () => {
  for (const coverage of ["gist", "condensed", "full"] as const) {
    expect(answerLensPrompt({ coverage, wording: "original" }, "Hello")).toContain(
      "Keep the author's vocabulary, register and voice.",
    );
  }
});
