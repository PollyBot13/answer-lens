import { personalized, type Preferences } from "./preferences.js";

export type Answer = { id: string; revision: string; text: string };
export type Length = "gist" | "condensed" | "full";
export type Wording = "plain" | "clearer" | "technical" | "original";
export type Target = { sessionKey: string; agentId?: string; messageId?: string };
export type PanelState = {
  answers: Answer[];
  models?: string[];
  used?: string;
  selected: string;
  text: string;
  derived: boolean;
  busy: boolean;
  error: string;
  coverage: Length;
  wording: Wording;
};

/** View-local reading state. No result or preference is written to the conversation. */
export function createPanelState(
  request: <T>(method: string, params: Record<string, unknown>) => Promise<T>,
  publish: (state: PanelState) => void,
) {
  const MAX_CACHE_ENTRIES = 32;
  type Reading = { text: string; model?: string; provider?: string };
  const cache = new Map<string, Reading>();
  let preferred = "";
  let preferences: Preferences = {};
  const choice = () => state.models?.includes(preferred) ? preferred : "";
  const display = (r: Reading) => update({
    text: r.text, derived: true, error: "",
    used: r.model ? [r.provider, r.model].filter(Boolean).join("/") : undefined,
  });
  let target: Target = { sessionKey: "" };
  let generation = 0;
  let resetEpoch = 0;
  let pending: number | undefined;
  let active = true;
  let canTransform = true;
  let refreshQueued = false;
  let loadFailed = false;
  let followAdjusted = false;
  const cacheKey = (source: Answer, coverage: Length, wording: Wording) =>
    JSON.stringify([source.id, source.revision, coverage, wording, choice(),
      preferences.language, preferences.personalInstructions]);
  const readCache = (key: string) => {
    const hit = cache.get(key);
    if (hit !== undefined) {
      cache.delete(key);
      cache.set(key, hit);
    }
    return hit;
  };
  const writeCache = (key: string, text: Reading) => {
    cache.delete(key);
    cache.set(key, text);
    if (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        cache.delete(oldest);
      }
    }
  };
  let state: PanelState = {
    answers: [],
    selected: "",
    text: "",
    derived: false,
    busy: false,
    error: "",
    coverage: "condensed",
    wording: "clearer",
  };
  const update = (patch: Partial<PanelState>) => {
    state = { ...state, ...patch };
    publish(state);
  };
  const current = (id: number) => active && generation === id;
  const original = () => {
    followAdjusted = false;
    ++generation;
    update({
      text: state.answers.find((a) => a.id === state.selected)?.text ?? "",
      derived: false,
      coverage: "full",
      wording: "original",
      error: "",
    });
  };
  const panel = {
    model: choice,
    prefer(id: string) { preferred = id; },
    snapshot: () => state,
    reset(next: Target, available: boolean, writable = true) {
      ++generation;
      ++resetEpoch;
      cache.clear();
      pending = undefined;
      refreshQueued = false;
      loadFailed = false;
      target = next;
      active = available;
      canTransform = writable;
      update({
        answers: [],
        selected: "",
        text: "",
        derived: false,
        busy: false,
        error: available ? "" : "Connect to the Gateway to read answers.",
      });
    },
    async load() {
      if (!active) {
        return;
      }
      if (state.busy) {
        refreshQueued = true;
        return;
      }
      const id = ++generation;
      pending = id;
      update({ busy: true });
      let changed = false;
      try {
        const result = await request<{ answers: Answer[]; models?: string[] }>("answer-lens.sources", target);
        if (!current(id)) {
          return;
        }
        const recovered = loadFailed;
        loadFailed = false;
        const selected = target.messageId
          ? result.answers.find((answer) => answer.id === target.messageId)
          : result.answers.at(-1);
        if (target.messageId && !selected) {
          throw new Error("This answer is unavailable or incomplete. Retry or open Answer Lens from the header for the latest answer.");
        }
        const previous = state.answers.find((a) => a.id === state.selected);
        changed = selected?.id !== previous?.id || selected?.revision !== previous?.revision;
        update({
          answers: result.answers,
          models: result.models ?? [],
          ...(recovered ? { error: "" } : {}),
          selected: selected?.id ?? "",
          ...(changed ? { text: selected?.text ?? "", derived: false, error: "" } : {}),
        });
      } catch (error) {
        if (current(id)) {
          loadFailed = true;
          update({
            answers: [],
            selected: "",
            text: "",
            derived: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      } finally {
        if (active && pending === id) {
          pending = undefined;
          update({ busy: false });
          if (changed && followAdjusted && canTransform && state.selected && !state.error) {
            void panel.adjust();
          } else if (refreshQueued) {
            refreshQueued = false;
            void panel.load();
          }
        }
      }
    },
    defaults(coverage: Length, wording: Wording, saved: Preferences = {}) {
      preferences = saved;
      followAdjusted = coverage !== "full" || wording !== "original" || personalized(saved);
      update({ coverage, wording });
    },
    applyPreferences(next: Preferences) {
      if (state.busy) return;
      preferences = next;
      followAdjusted = personalized(next) || state.coverage !== "full" || state.wording !== "original";
      if (!state.selected || !canTransform) return;
      // On failure never present an older translation as the new reading.
      update({
        text: state.answers.find((a) => a.id === state.selected)?.text ?? "",
        derived: false, used: undefined, error: "",
      });
      return panel.adjust();
    },
    select(id: string) {
      update({ selected: id });
      original();
    },
    configure(coverage: Length, wording: Wording) {
      if (!state.selected) {
        return;
      }
      ++generation;
      followAdjusted = true;
      update({
        coverage,
        wording,
        error: "",
      });
    },
    original,
    retry() {
      return loadFailed ? panel.load() : panel.adjust(true);
    },
    async adjust(forceRefresh = false) {
      const source = state.answers.find((a) => a.id === state.selected);
      if (!active || !canTransform || state.busy || !source) {
        return;
      }
      const requestedCoverage = state.coverage;
      const requestedWording = state.wording;
      // Original temporarily bypasses even saved preferences until another adjustment.
      if (requestedCoverage === "full" && requestedWording === "original" &&
          (!followAdjusted || !personalized(preferences))) {
        ++generation;
        followAdjusted = false;
        update({ text: source.text, derived: false, error: "" });
        return;
      }
      const key = cacheKey(source, requestedCoverage, requestedWording);
      const cached = forceRefresh ? undefined : readCache(key);
      if (cached !== undefined) {
        ++generation;
        display(cached);
        return;
      }
      const id = ++generation;
      const epoch = resetEpoch;
      pending = id;
      update({ busy: true, error: "" });
      try {
        const result = await request<Reading>("answer-lens.transform", {
          ...target,
          ...preferences,
          ...(choice() ? { model: choice() } : {}),
          messageId: source.id,
          revision: source.revision,
          coverage: requestedCoverage,
          wording: requestedWording,
        });
        if (active && resetEpoch === epoch) {
          writeCache(key, result);
        }
        if (current(id)) {
          display(result);
        }
      } catch (error) {
        if (current(id)) {
          update({ error: error instanceof Error ? error.message : String(error) });
        }
      } finally {
        if (active && pending === id) {
          pending = undefined;
          update({ busy: false });
          if (refreshQueued) {
            refreshQueued = false;
            void panel.load();
          }
        }
      }
    },
    dispose() {
      active = false;
      ++generation;
      ++resetEpoch;
      cache.clear();
    },
  };
  return panel;
}
