// Run after "node scripts/build.mjs". Exercise the actual browser entry point.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const root = new URL("../", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("dist/openclaw.plugin.json", root), "utf8"));
const { window } = new JSDOM("<main></main>", { url: "https://lens.test/", pretendToBeVisual: true });
for (const key of ["window", "document", "localStorage", "Node", "HTMLElement", "MutationObserver",
  "requestAnimationFrame", "cancelAnimationFrame"]) {
  Object.defineProperty(globalThis, key, { value: window[key], configurable: true });
}
const { default: plugin } = await import(new URL(manifest.controlUi.entry, root));

const session = { sessionKey: "test", agentId: "main" };
const saved = { ...session, messageId: "one" };
const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
function activate() {
  const actions = new Map();
  const requests = [];
  let panel, view;
  const host = {
    basePath: "/test",
    connection: { connected: true, canRead: true, canWrite: true },
    sessions: { normalizeKey: (key) => key },
    subscribe: () => () => {},
    onEvent: () => () => {},
    ui: {
      registerPanel(value) { panel = value; return () => { panel = undefined; }; },
      registerAction(action) {
        assert.ok(!actions.has(action.placement), "no duplicate shortcuts");
        actions.set(action.placement, action);
        return () => assert.ok(actions.delete(action.placement));
      },
      openPanel(id, props) {
        assert.equal(id, "reader");
        assert.deepEqual(props, session);
        view ??= panel.mount(document.querySelector("main"), { host, props });
      },
    },
    async request(method, params) {
      assert.equal(method, "answer-lens.sources");
      requests.push(params);
      return { answers: [
        { id: "one", text: "Pinned answer", revision: "a".repeat(64) },
        { id: "two", text: "Latest answer", revision: "b".repeat(64) },
      ] };
    },
  };
  const deactivate = plugin.activate(host);
  return {
    actions, requests,
    run: (placement, params) =>
      actions.get(placement).run({ ...params, host, signal: new AbortController().signal }),
    dispose() { view?.dispose(); deactivate(); assert.equal(actions.size, 0); },
  };
}

test("accepting the registration alone does not remove the fallback", async (t) => {
  const app = activate();
  t.after(() => app.dispose());
  const message = app.actions.get("message");
  message.resolve(session);
  message.resolve({ ...session, messageId: " " });
  message.resolve({ ...saved, sessionKey: "" });
  await frame();
  assert.equal(app.actions.has("session"), false);
  app.run("header", session);
  await frame();
  assert.equal(document.querySelector("article").textContent.trim(), "Latest answer");
  assert.deepEqual(app.requests, [session]);
});

test("a real answer moves Follow latest into the menu without opening the panel", async (t) => {
  const app = activate();
  t.after(() => app.dispose());
  const message = app.actions.get("message");
  message.resolve(saved);
  message.resolve({ ...session, messageId: "two" });
  await frame();
  message.resolve(saved);
  await frame();
  assert.equal(app.actions.has("header"), false);
  assert.equal(app.actions.get("session").label, "Answer Lens: Follow latest");
  assert.equal(app.actions.get("message"), message);
  assert.deepEqual(app.requests, []);
  app.run("message", saved);
  await frame();
  assert.equal(document.querySelector("article").textContent.trim(), "Pinned answer");
  app.run("session", session);
  await frame();
  assert.equal(document.querySelector("article").textContent.trim(), "Latest answer");
  assert.deepEqual(app.requests, [saved, session]);
});

test("an unloaded plugin cannot add a late menu item", async () => {
  const app = activate();
  app.actions.get("message").resolve(saved);
  app.dispose();
  await frame();
  assert.equal(app.actions.size, 0);
  window.close();
});
