// Run after "node scripts/build.mjs". Exercise the actual Solid event batching,
// not just the panel state with already-normalized preferences.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { JSDOM } from "jsdom";

test("Apply uses the current selection even before the next render", async (t) => {
  const root = new URL("../", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("dist/openclaw.plugin.json", root), "utf8"));
  const { window } = new JSDOM("<main></main>", { url: "https://lens.test/", pretendToBeVisual: true });
  t.after(() => window.close());
  for (const key of ["window", "document", "localStorage", "Node", "HTMLElement", "MutationObserver",
    "requestAnimationFrame", "cancelAnimationFrame"]) {
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true });
  }
  const { default: plugin } = await import(new URL(manifest.controlUi.entry, root));
  const styleKey = "answer-lens-defaults:/test:style";
  localStorage.setItem(styleKey, JSON.stringify({ language: "nl" }));
  let panel;
  const rewrites = [];
  const source = { id: "one", revision: "a".repeat(64), text: "The issue is fixed." };
  const host = {
    basePath: "/test",
    connection: { connected: true, canRead: true, canWrite: true },
    sessions: { normalizeKey: (key) => key },
    subscribe: () => () => {},
    onEvent: () => () => {},
    redact: (text) => text,
    ui: {
      registerPanel: (value) => { panel = value; return () => {}; },
      registerAction: () => () => {},
    },
    async request(method, params) {
      if (method === "answer-lens.sources") return { answers: [source] };
      assert.equal(method, "answer-lens.transform");
      rewrites.push(params);
      return { text: params.language === "nl" ? "Opgelost." : "Fixed." };
    },
  };
  const deactivate = plugin.activate(host);
  const view = panel.mount(document.querySelector("main"), { host, props: { sessionKey: "test" } });
  t.after(() => { view.dispose(); deactivate(); });
  const flush = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
  await flush();
  const options = document.querySelector("details");
  const language = options.querySelector("select");
  const apply = options.querySelector(".lens-apply");
  const reading = () => document.querySelector("article").textContent.trim();
  assert.equal(language.value, "nl");
  assert.equal(reading(), "Opgelost.");
  const choose = (value) => {
    language.value = value;
    language.dispatchEvent(new window.Event("input", { bubbles: true }));
    language.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  options.open = true;
  choose("");
  apply.click(); // Deliberately do not yield between selection and Apply.
  await flush();
  assert.equal(localStorage.getItem(styleKey), null);
  assert.equal(language.value, "");
  assert.equal(reading(), source.text);
  assert.equal(rewrites.length, 1, "Full + Source returns locally");

  options.open = true;
  choose("nl");
  apply.click();
  await flush();
  assert.equal(reading(), "Opgelost.");
  options.open = true;
  choose("");
  await flush();
  options.open = false;
  await flush();
  assert.equal(language.value, "nl", "dismissed choices must not look applied");
  assert.equal(reading(), "Opgelost.");
});
