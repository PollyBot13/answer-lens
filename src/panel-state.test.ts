import { describe, expect, it, vi } from "vitest";
import { createPanelState } from "./panel-state.js";

function harness() {
  const calls: {
    method: string;
    params: Record<string, unknown>;
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }[] = [];
  const request = <T>(method: string, params: Record<string, unknown>) =>
    new Promise<T>((resolve, reject) => {
      calls.push({
        method,
        params, // SAFETY: each test resolves the response shape requested by the panel.
        resolve: (value) => resolve(value as T),
        reject,
      });
    });
  const panel = createPanelState(request, vi.fn());
  panel.reset({ sessionKey: "agent:example:one", agentId: "example" }, true);
  const source = { id: "one", revision: "rev-one", text: "An immutable original answer." };
  const load = async () => {
    const pending = panel.load();
    calls.at(-1)!.resolve({ answers: [source] });
    await pending;
  };
  return { panel, calls, source, load };
}

describe("Answer Lens reading state", () => {
  it("separates language and style in the cache and resets without losing sliders", async () => {
    const { panel, load, calls } = harness();
    await load();
    panel.configure("gist", "plain");
    const style = { language: "nl", personalInstructions: "Use short sentences." } as const;
    for (const [preferences, text] of [
      [style, "Korte zinnen."], [{ ...style, language: "de" }, "Kurz."],
      [{ ...style, personalInstructions: "Use a heading." }, "# Kop"], [{}, "Short."],
    ] as const) {
      const pending = panel.applyPreferences(preferences);
      expect(calls.at(-1)!.params).toMatchObject({ coverage: "gist", wording: "plain", ...preferences });
      calls.at(-1)!.resolve({ text });
      await pending;
      expect(panel.snapshot().text).toBe(text);
    }
    expect(calls.at(-1)!.params).not.toHaveProperty("language");
    expect(calls.at(-1)!.params).not.toHaveProperty("personalInstructions");
    await panel.applyPreferences(style);
    expect(panel.snapshot().text).toBe("Korte zinnen.");
    expect(calls).toHaveLength(5);
  });

  it("restores the literal source locally and ignores late personalized results", async () => {
    const { panel, calls, source, load } = harness();
    panel.defaults("full", "original", { language: "nl" });
    await load();
    expect(calls).toHaveLength(2);
    expect(calls[0]!.params).not.toHaveProperty("language");
    expect(calls[1]!.params).toMatchObject({ language: "nl", coverage: "full", wording: "original" });
    panel.original();
    calls[1]!.resolve({ text: "Laat." });
    await Promise.resolve();
    expect(panel.snapshot()).toMatchObject({ text: source.text, derived: false, busy: false });
    await panel.adjust();
    expect(calls).toHaveLength(2);
    await panel.applyPreferences({ language: "nl" });
    expect(panel.snapshot().text).toBe("Laat.");
    await panel.applyPreferences({});
    expect(panel.snapshot()).toMatchObject({ text: source.text, derived: false });
    expect(calls).toHaveLength(2);
  });

  it("keeps personalized follow mode on a new answer but never in a read-only session", async () => {
    const { panel, load, calls, source } = harness();
    const style = { personalInstructions: "Bullets." };
    panel.defaults("full", "original", style);
    await load();
    calls.at(-1)!.resolve({ text: "- First." });
    await Promise.resolve();
    const next = panel.load();
    calls.at(-1)!.resolve({ answers: [{ ...source, id: "two" }] });
    await next;
    expect(calls.at(-1)!.params).toMatchObject({ messageId: "two", ...style });
    calls.at(-1)!.resolve({ text: "- Second." });
    await Promise.resolve();
    panel.reset({ sessionKey: "read-only" }, true, false);
    await load();
    await panel.applyPreferences({ language: "fr" });
    expect(calls).toHaveLength(5);
    expect(panel.snapshot().text).toBe(source.text);
  });

  it("does not discard a source load when settings are unavailable", async () => {
    const { panel, calls, source } = harness();
    const pending = panel.load();
    panel.configure("gist", "plain");
    calls[0]!.resolve({ answers: [source] });
    await pending;
    expect(panel.snapshot()).toMatchObject({ selected: source.id, busy: false });
  });

  it("loads originals without inference; each adjustment uses the same source identity", async () => {
    const { panel, calls, source, load } = harness();
    await load();
    expect(calls.map((c) => c.method)).toEqual(["answer-lens.sources"]);
    panel.configure("gist", "plain");
    const first = panel.adjust();
    expect(calls.at(-1)?.params).toMatchObject({
      messageId: source.id,
      revision: source.revision,
      coverage: "gist",
      wording: "plain",
    });
    calls.at(-1)!.resolve({ text: "Short reading." });
    await first;
    expect(panel.snapshot()).toMatchObject({ text: "Short reading.", derived: true });
    panel.configure("full", "technical");
    expect(panel.snapshot()).toMatchObject({ text: "Short reading.", derived: true });
    const second = panel.adjust();
    expect(calls.at(-1)?.params).toMatchObject({ messageId: source.id, revision: source.revision });
    expect(calls.at(-1)?.params).not.toHaveProperty("text");
    calls.at(-1)!.resolve({ text: "Technical reading." });
    await second;
    panel.original();
    expect(panel.snapshot()).toMatchObject({ text: source.text, derived: false });
  });

  it.each(["original", "configure", "reset", "dispose"] as const)(
    "ignores a late result after %s",
    async (action) => {
      const { panel, calls, source, load } = harness();
      await load();
      const pending = panel.adjust();
      if (action === "original") {
        panel.original();
      }
      if (action === "configure") {
        panel.configure("full", "technical");
      }
      if (action === "reset") {
        panel.reset({ sessionKey: "agent:example:two" }, true);
      }
      if (action === "dispose") {
        panel.dispose();
      }
      if (action === "original" || action === "configure") {
        expect(panel.snapshot().busy).toBe(true);
        const count = calls.length;
        await panel.adjust();
        expect(calls).toHaveLength(count);
      }
      calls.at(-1)!.resolve({ text: "A stale reading." });
      await pending;
      expect(panel.snapshot().text).not.toBe("A stale reading.");
      if (action === "original" || action === "configure") {
        expect(panel.snapshot().text).toBe(source.text);
      }
    },
  );

  it("clears private source and ignores a pending load on disconnect", async () => {
    const { panel, calls } = harness();
    const pending = panel.load();
    panel.reset({ sessionKey: "agent:example:one" }, false);
    calls[0]!.resolve({ answers: [{ id: "private", revision: "old", text: "Unavailable" }] });
    await pending;
    expect(panel.snapshot().answers).toEqual([]);
    await panel.adjust();
    expect(calls).toHaveLength(1);
  });

  it("retains the original and reports an inference error, then permits retry", async () => {
    const { panel, calls, source, load } = harness();
    await load();
    const pending = panel.adjust();
    calls.at(-1)!.reject(new Error("Model unavailable"));
    await pending;
    expect(panel.snapshot()).toMatchObject({
      text: source.text,
      error: "Model unavailable",
      busy: false,
    });
    const retry = panel.adjust();
    calls.at(-1)!.resolve({ text: "Recovered" });
    await retry;
    expect(panel.snapshot()).toMatchObject({ text: "Recovered", error: "" });
  });
});

describe("live discussion following", () => {
  it("keeps an adjusted reading on unchanged events and follows the latest source with the same settings", async () => {
    const { panel, calls, source, load } = harness();
    await load();
    panel.configure("gist", "plain");
    const adjustment = panel.adjust();
    calls.at(-1)!.resolve({ text: "Adjusted one" });
    await adjustment;
    const refresh = panel.load();
    calls.at(-1)!.resolve({ answers: [source] });
    await refresh;
    expect(panel.snapshot()).toMatchObject({ text: "Adjusted one", derived: true, busy: false });
    expect(calls.filter((c) => c.method === "answer-lens.transform")).toHaveLength(1);
    const next = panel.load();
    calls
      .at(-1)!
      .resolve({ answers: [source, { id: "two", revision: "r2", text: "New original" }] });
    await next;
    expect(panel.snapshot()).toMatchObject({ selected: "two", text: "New original", busy: true });
    expect(calls.at(-1)!.params).toMatchObject({
      messageId: "two",
      coverage: "gist",
      wording: "plain",
    });
    calls.at(-1)!.resolve({ text: "Adjusted two" });
    await Promise.resolve();
    expect(panel.snapshot()).toMatchObject({ text: "Adjusted two", busy: false });
  });

  it("queues a source event during inference and reconciles after settlement", async () => {
    const { panel, calls, source, load } = harness();
    await load();
    panel.configure("gist", "plain");
    const adjustment = panel.adjust();
    await panel.load();
    await panel.load();
    expect(calls).toHaveLength(2);
    calls.at(-1)!.resolve({ text: "First adjusted" });
    await adjustment;
    expect(calls.at(-1)!.method).toBe("answer-lens.sources");
    calls.at(-1)!.resolve({ answers: [source, { id: "two", revision: "r2", text: "Second" }] });
    await Promise.resolve();
    expect(calls.at(-1)!.params).toMatchObject({ messageId: "two" });
    calls.at(-1)!.resolve({ text: "Second adjusted" });
    await Promise.resolve();
    expect(panel.snapshot().text).toBe("Second adjusted");
  });

  it("does not retry a failed transformation on an unchanged source event", async () => {
    const { panel, calls, source, load } = harness();
    await load();
    panel.configure("gist", "plain");
    const adjustment = panel.adjust();
    calls.at(-1)!.reject(new Error("Unavailable"));
    await adjustment;
    const refresh = panel.load();
    calls.at(-1)!.resolve({ answers: [source] });
    await refresh;
    expect(calls.filter((c) => c.method === "answer-lens.transform")).toHaveLength(1);
  });

  it("uses defaults on opening and does not infer without write authority", async () => {
    const { panel, calls, source } = harness();
    panel.defaults("gist", "plain");
    panel.reset({ sessionKey: "agent:example:one" }, true, false);
    const pending = panel.load();
    calls.at(-1)!.resolve({ answers: [source] });
    await pending;
    expect(panel.snapshot()).toMatchObject({ text: source.text, busy: false });
    expect(calls).toHaveLength(1);
  });
});

it.each([true, false])(
  "retries failed source reads without needing a selection (has answers: %s)",
  async (hasAnswers) => {
    const { panel, calls, source } = harness();
    const first = panel.load();
    calls.at(-1)!.reject(new Error("Temporary read failure"));
    await first;
    const retry = panel.retry();
    expect(calls.at(-1)!.method).toBe("answer-lens.sources");
    calls.at(-1)!.resolve({ answers: hasAnswers ? [source] : [] });
    await retry;
    expect(panel.snapshot()).toMatchObject({
      selected: hasAnswers ? source.id : "",
      error: "",
      busy: false,
    });
  },
);

it("drains source events with adjusted defaults but read-only authority", async () => {
  const { panel, calls, source } = harness();
  panel.defaults("gist", "plain");
  panel.reset({ sessionKey: "agent:example:one" }, true, false);
  const first = panel.load();
  await panel.load();
  calls.at(-1)!.resolve({ answers: [source] });
  await first;
  expect(calls).toHaveLength(2);
  expect(calls.at(-1)!.method).toBe("answer-lens.sources");
  calls.at(-1)!.resolve({ answers: [source, { id: "two", revision: "r2", text: "Latest" }] });
  await Promise.resolve();
  expect(panel.snapshot()).toMatchObject({ text: "Latest", busy: false });
});

describe("view-local reading cache and Original short-circuit", () => {
  it("reuses a cached reading for the same answer revision without another RPC", async () => {
    const { panel, calls, source, load } = harness();
    await load();
    panel.configure("gist", "plain");
    const first = panel.adjust();
    calls.at(-1)!.resolve({ text: "Short plain reading." });
    await first;
    expect(calls.filter((c) => c.method === "answer-lens.transform")).toHaveLength(1);

    panel.original();
    expect(panel.snapshot()).toMatchObject({ text: source.text, derived: false });

    panel.configure("gist", "plain");
    await panel.adjust();
    expect(panel.snapshot()).toMatchObject({
      text: "Short plain reading.",
      derived: true,
      busy: false,
    });
    expect(calls.filter((c) => c.method === "answer-lens.transform")).toHaveLength(1);
  });

  it("invalidates cache when source revision changes or session resets", async () => {
    const { panel, calls, load } = harness();
    await load();
    panel.configure("gist", "plain");
    const first = panel.adjust();
    calls.at(-1)!.resolve({ text: "First revision reading." });
    await first;

    const edited = { id: "one", revision: "rev-two", text: "Edited original answer." };
    const reload = panel.load();
    calls.at(-1)!.resolve({ answers: [edited] });
    await reload;
    expect(calls.at(-1)!.method).toBe("answer-lens.transform");
    calls.at(-1)!.resolve({ text: "Second revision reading." });
    await Promise.resolve();
    expect(panel.snapshot().text).toBe("Second revision reading.");
  });

  it("restores full + original locally without a transform RPC", async () => {
    const { panel, calls, source, load } = harness();
    await load();
    panel.configure("condensed", "original");
    const first = panel.adjust();
    calls.at(-1)!.resolve({ text: "Shorter reading." });
    await first;
    expect(calls.filter((c) => c.method === "answer-lens.transform")).toHaveLength(1);

    panel.configure("full", "original");
    await panel.adjust();
    expect(panel.snapshot()).toMatchObject({ text: source.text, derived: false, busy: false });
    expect(calls.filter((c) => c.method === "answer-lens.transform")).toHaveLength(1);
  });
});

it("isolates readings by model and restores the actual provider on a cache hit", async () => {
  const { panel, calls, source } = harness();
  const loading = panel.load();
  calls.at(-1)!.resolve({ answers: [source], models: ["local/a", "local/b"] });
  await loading;
  panel.configure("condensed", "plain");
  for (const model of ["a", "b"]) {
    panel.prefer("local/" + model);
    const pending = panel.adjust();
    expect(calls.at(-1)!.params.model).toBe("local/" + model);
    calls.at(-1)!.resolve({ text: model, provider: "local", model });
    await pending;
  }
  panel.prefer("local/a");
  await panel.adjust();
  expect(calls).toHaveLength(3);
  expect(panel.snapshot()).toMatchObject({ text: "a", used: "local/a" });
  panel.prefer("other/blocked");
  expect(panel.model()).toBe("");
});

describe("Message action targeting", () => {
  it("keeps the clicked answer across refresh and never substitutes the latest", async () => {
    const { panel, calls, source } = harness();
    const newer = { id: "two", text: "Later answer", revision: "two" };
    panel.reset({ sessionKey: "s", messageId: source.id }, true);
    for (const answers of [[source], [source, newer], [newer]]) {
      const reading = panel.load();
      expect(calls.at(-1)?.params).toEqual({ sessionKey: "s", messageId: "one" });
      calls.at(-1)!.resolve({ answers });
      await reading;
      expect(panel.snapshot().text).toBe(answers.includes(source) ? source.text : "");
    }
    expect(panel.snapshot().error).toContain("unavailable");
    expect(calls).toHaveLength(3);
  });

  it("ignores a late response from a previous click and resets to header mode", async () => {
    const { panel, calls, source } = harness();
    const other = { id: "two", text: "Later answer", revision: "two" };
    panel.reset({ sessionKey: "s", messageId: other.id }, true);
    const stale = panel.load();
    panel.reset({ sessionKey: "s", messageId: source.id }, true);
    const current = panel.load();
    calls[1]!.resolve({ answers: [source, other] });
    await current;
    calls[0]!.resolve({ answers: [other] });
    await stale;
    expect(panel.snapshot().text).toBe(source.text);
    panel.reset({ sessionKey: "s" }, true);
    const latest = panel.load();
    calls[2]!.resolve({ answers: [source, other] });
    await latest;
    expect(panel.snapshot().text).toBe(other.text);
  });
});

it("refreshes once with identical settings and replaces the cached rewrite", async () => {
  const { panel, calls, load } = harness();
  await load();
  panel.configure("gist", "plain");
  const first = panel.adjust();
  calls[1]!.resolve({ text: "First" });
  await first;
  const refresh = panel.adjust(true);
  await panel.adjust(true);
  expect(calls).toHaveLength(3);
  expect(calls[2]!.params).toEqual(calls[1]!.params);
  calls[2]!.resolve({ text: "Fresh" });
  await refresh;
  panel.original();
  panel.configure("gist", "plain");
  await panel.adjust();
  expect(panel.snapshot().text).toBe("Fresh");
  expect(calls).toHaveLength(3);
});
