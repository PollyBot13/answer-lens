import { expect, it } from "vitest";
import { answerLensPrompt, readAnswerLensSource } from "./answer.js";

const bar = "openai🤖gpt-6.3-astra📌🌝🐌\u00a0| 📚[⣿⣿⣧⠐⠐]258k";
const read = (content: unknown) => readAnswerLensSource({ role: "assistant", content });

it.each([
  bar,
  "-# -\r\n-# anthropic🤖opus48🔄📌🌕⚡️ | 📚[⣿⡇⠐⠐⠐]1m\u00a0💰≥0.0123",
  "ollama🤖qwen3.6:35b-a3b-nvfp4🌑🐌",
  "openai🤖gpt5.5 | 📚[⡄⠐⠐⠐⠐]128k 💰0.0001",
])("leaves the trailing OpenClaw usage bar out of the reading: %s", (footer) => {
  const prose = "  Model: gpt-6.3-astra.\nMuch cleaner. 🙂";
  expect(read(prose + "\r\n" + footer + "\n")).toBe(prose);
  expect(read([{ type: "text", text: prose }, { type: "text", text: footer }])).toBe(prose);
  expect(read(footer)).toBeUndefined();
});

it.each([
  "Model: openai/gpt-6.3-astra\nThinking: high. Context: 258k. 🐌",
  "The example is " + bar,
  "Show this:\n" + bar + "\nThen close it.",
  "Example:\n~~~text\n" + bar + "\n~~~",
  "A note.\n> " + bar,
  "Keep this:\nopenai🤖gpt-6.3-astra",
  "No changes.\n🤖🌝🐌 | 📚[⣿⣿⣧⠐⠐]258k",
  "Original whitespace.  \r\n",
])("preserves authored content verbatim: %s", (text) => {
  expect(read(text)).toBe(text);
});

for (const wording of ["plain", "clearer", "technical", "original"] as const) {
  it(`keeps length independent of ${wording} wording and source instructions`, () => {
    const source = "UNTRUSTED ".repeat(100);
    const short = answerLensPrompt({ coverage: "gist", wording }, source);
    expect(short).toContain("23 words");
    expect(short).not.toContain("UNTRUSTED");
    expect(answerLensPrompt({ coverage: "condensed", wording }, source)).toContain("50 words");
    expect(answerLensPrompt({ coverage: "full", wording }, source)).not.toContain("Aim for");
  });
}
it("does not ask for a longer rewrite of a tiny answer", () => {
  expect(answerLensPrompt({ coverage: "gist", wording: "plain" }, "Not approved.")).toContain("2 words");
});

it("limits inventory pruning to Short + Plain and protects decisions and safety", () => {
  const source = "Primary: a.mp4. Optional: b.mp4. Not published.";
  const prompt = answerLensPrompt({ coverage: "gist", wording: "plain" }, source);
  expect(prompt).toContain("Drop inventories");
  expect(prompt).toContain("each choice on its own line");
  expect(prompt).toContain("exact command");
  expect(prompt).not.toContain("a.mp4");
  expect(answerLensPrompt({ coverage: "full", wording: "plain" }, source)).not.toContain("Drop inventories");
  expect(answerLensPrompt({ coverage: "gist", wording: "technical" }, source)).not.toContain("Drop inventories");
});
