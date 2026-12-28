/** @jsxImportSource @solidjs/web */
import { render } from "@solidjs/web";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { defineControlUiPlugin, type ControlUiPanel } from "openclaw/plugin-sdk/control-ui";
import { createMemo, createSignal, For, Show } from "solid-js";
import { attachReadingGestures, type GesturePreview } from "./gestures.js";
import { createPanelState, type Length, type Wording, type PanelState } from "./panel-state.js";
import { instructionLimit, languages, personalized, readPreferences, type Preferences } from "./preferences.js";
import "./control-ui.css";

const lengths: { value: Length; label: string }[] = [
  { value: "gist", label: "Short" },
  { value: "condensed", label: "Concise" },
  { value: "full", label: "Full" },
];
const wordings: { value: Wording; label: string }[] = [
  { value: "plain", label: "Plain" },
  { value: "clearer", label: "Clearer" },
  { value: "technical", label: "Technical" },
];

// openPanel carries only session identity. Keep selection local to this plugin activation.
type Selection = { key: string; messageId?: string };
type Reader = { selection?: Selection; sync: Set<() => void> };
const createMount = (reader: Reader): ControlUiPanel["mount"] => (container, initialContext) => {
  let context = initialContext;
  const host = context.host;
  const [view, setView] = createSignal<PanelState>({
    answers: [],
    selected: "",
    text: "",
    derived: false,
    busy: false,
    error: "",
    coverage: "condensed",
    wording: "clearer",
  });
  const defaultsKey = `answer-lens-defaults:${host.basePath}`;
  let initialDefaults: { coverage: Length; wording: Wording; gestures: boolean } = {
    coverage: "full",
    wording: "original",
    gestures: true,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(defaultsKey) ?? "null");
    if (
      saved &&
      lengths.some((option) => option.value === saved.coverage) &&
      [...wordings.map((option) => option.value), "original"].includes(saved.wording) &&
      typeof saved.gestures === "boolean"
    ) {
      initialDefaults = saved;
    }
  } catch {
    /* Storage may be unavailable; built-in defaults still work. */
  }
  let savedDefaults = initialDefaults;
  const [settingsError, setSettingsError] = createSignal("");
  const [gesturePreview, setGesturePreview] = createSignal<GesturePreview | null>(null);
  const gestures = () => initialDefaults.gestures;
  let detachGestures = () => {};
  const state = createPanelState((method, params) => host.request(method, params), setView);
  const modelKey = defaultsKey + ":model";
  let savedModel = "";
  try { savedModel = localStorage.getItem(modelKey) ?? ""; state.prefer(savedModel); } catch { /* optional storage */ }
  const styleKey = defaultsKey + ":style";
  let savedStyle: Preferences = {};
  try {
    savedStyle = readPreferences(JSON.parse(localStorage.getItem(styleKey) ?? "{}"));
  } catch {
    // Older, damaged or inaccessible storage must not block reading the original.
  }
  state.defaults(initialDefaults.coverage, initialDefaults.wording, savedStyle);

  // Don't mount the potentially long model list while just reading an answer.
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [model, setModel] = createSignal(savedModel);
  // The searchable picker has no native select.value. Keep the pending click
  // synchronous even when the displayed model name hasn't rendered yet.
  let pendingModel: string | undefined;
  const currentModel = () => view().models?.includes(model()) ? model() : "";
  const matches = createMemo(() => {
    const terms = query().toLowerCase().trim().split(/\s+/);
    return (view().models ?? []).filter(id => terms.every(term => id.toLowerCase().includes(term)));
  });
  const closePicker = () => {
    const picker = options.querySelector<HTMLDetailsElement>(".lens-picker");
    if (picker?.open) {
      picker.open = false;
      picker.querySelector("summary")?.focus();
    }
  };
  const chooseModel = (id: string) => {
    pendingModel = id;
    setModel(id);
    closePicker();
  };
  const showStyle = (style: Preferences) => {
    languageField.value = style.language ?? "";
    instructionsField.value = style.personalInstructions ?? "";
  };
  const restoreFields = () => {
    showStyle(savedStyle);
    lengthField.value = savedDefaults.coverage;
    depthField.value = savedDefaults.wording;
    gestureField.checked = savedDefaults.gestures;
    pendingModel = undefined;
    setModel(savedModel);
    const picker = options.querySelector<HTMLDetailsElement>(".lens-picker");
    if (picker) picker.open = false;
    scroller.scrollTop = 0;
  };
  const closeSettings = () => {
    options.open = false;
    options.querySelector("summary")?.focus();
  };
  const applySettings = () => {
    if (state.snapshot().busy) return;
    // Solid may batch the final change with Apply. Read the actual fields,
    // including the empty language that explicitly clears a previous choice.
    const style = readPreferences({
      language: languageField.value, personalInstructions: instructionsField.value,
    });
    const defaults = {
      coverage: lengthField.value as Length,
      wording: depthField.value as Wording,
      gestures: gestureField.checked,
    };
    const defaultsChanged = defaults.coverage !== savedDefaults.coverage ||
      defaults.wording !== savedDefaults.wording || defaults.gestures !== savedDefaults.gestures;
    const styleChanged = style.language !== savedStyle.language ||
      style.personalInstructions !== savedStyle.personalInstructions;
    const chosenModel = pendingModel ?? state.model();
    const modelChanged = chosenModel !== state.model();
    if (modelChanged && (!canAdjust() ||
      (chosenModel && !state.snapshot().models?.includes(chosenModel)))) {
      setSettingsError("This model is no longer available. Cancel and reopen settings to choose again.");
      return;
    }
    setSettingsError("");
    try {
      if (defaultsChanged) localStorage.setItem(defaultsKey, JSON.stringify(defaults));
      if (styleChanged) {
        if (personalized(style)) localStorage.setItem(styleKey, JSON.stringify(style));
        else localStorage.removeItem(styleKey);
      }
      if (modelChanged) localStorage.setItem(modelKey, chosenModel);
    } catch {
      setSettingsError("Couldn’t save settings in this browser. Check site storage and try again.");
      return;
    }
    savedDefaults = defaults;
    savedStyle = style;
    if (modelChanged) {
      savedModel = chosenModel;
      state.prefer(savedModel);
    }
    closeSettings();
    // Defaults take effect on the next mount. A combined change needs only
    // one rewrite; Apply with no changes resumes preferences after Original.
    if (styleChanged || modelChanged || !defaultsChanged) void state.applyPreferences(style);
  };
  const canAdjust = () => Boolean(view().selected) && !view().busy && host.connection.canWrite;
  const apply = (coverage: Length, wording: Wording) => {
    if (!canAdjust()) {
      return;
    }
    state.configure(coverage, wording);
    void state.adjust();
  };
  let identity = "";
  const sync = () => {
    const key = host.sessions.normalizeKey(context.props.sessionKey);
    const messageId = reader.selection?.key === key ? reader.selection.messageId : undefined;
    const nextIdentity = JSON.stringify([
      messageId,
      context.props.sessionKey,
      context.props.agentId,
      host.connection.connected,
      host.connection.canRead,
      host.connection.canWrite,
    ]);
    if (identity === nextIdentity) {
      return;
    }
    identity = nextIdentity;
    state.reset(
      { ...context.props, ...(messageId ? { messageId } : {}) },
      host.connection.connected && host.connection.canRead,
      host.connection.canWrite,
    );
    void state.load();
  };
  reader.sync.add(sync);
  const unsubscribe = host.subscribe(sync);
  const refreshFromEvent = (payload: unknown) => {
    if (
      !payload ||
      typeof payload !== "object" ||
      !("sessionKey" in payload) ||
      typeof payload.sessionKey !== "string"
    ) {
      return;
    }
    if (
      "agentId" in payload &&
      payload.agentId !== undefined &&
      context.props.agentId &&
      payload.agentId !== context.props.agentId
    ) {
      return;
    }
    const assistantMessage =
      "message" in payload &&
      payload.message &&
      typeof payload.message === "object" &&
      "role" in payload.message &&
      payload.message.role === "assistant";
    const historyReset = "phase" in payload && payload.phase === "message";
    if (!assistantMessage && !historyReset) {
      return;
    }
    if (
      host.sessions.normalizeKey(payload.sessionKey) ===
      host.sessions.normalizeKey(context.props.sessionKey)
    ) {
      void state.load();
    }
  };
  const unsubscribeMessages = host.onEvent("session.message", refreshFromEvent);
  const unsubscribeChanges = host.onEvent("sessions.changed", refreshFromEvent);
  sync();
  const disposeRender = render(() => {
    const renderReading = (text: string) =>
      DOMPurify.sanitize(marked.parse(text, { async: false }), {
        ALLOWED_TAGS: [
          "p",
          "br",
          "hr",
          "h1",
          "h2",
          "h3",
          "h4",
          "ul",
          "ol",
          "li",
          "strong",
          "em",
          "del",
          "blockquote",
          "pre",
          "code",
          "a",
          "table",
          "thead",
          "tbody",
          "tr",
          "th",
          "td",
        ],
        ALLOWED_ATTR: ["href", "title", "start"],
        ALLOW_DATA_ATTR: false,
        ALLOWED_URI_REGEXP: /^(?:https?:\/\/|mailto:)/i,
      });
    const html = createMemo(() => renderReading(view().text));
    const status = createMemo(() => {
      const reading = view();
      if (reading.busy) {
        if (!reading.selected) return "Working…";
        const length = lengths.find((o) => o.value === reading.coverage)?.label;
        const depth = wordings.find((o) => o.value === reading.wording)?.label ?? "Source";
        return ["Working…", length, depth].join(" · ");
      }
      if (reading.error) return "Reading failed";
      if (!reading.selected) return "Waiting for an answer";
      if (!reading.derived) return "Original answer";
      return reading.used ? "Adjusted reading · " + reading.used : "Adjusted reading";
    });
    return (
      <section class="answer-lens" aria-label="Answer Lens">
        <div class="answer-lens-toolbar">
          <span class="answer-lens-status" role="status" title={status()}>
            <span class="answer-lens-sr-only">{status()}</span>
            <Show when={view().busy}>
              <svg class="answer-lens-working" width="16" height="16" viewBox="0 0 16 16"
                fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
                <circle cx="8" cy="8" r="7" opacity=".2" />
                <circle cx="8" cy="8" r="7" pathLength="100" stroke-dasharray="26 74" stroke-linecap="round" />
              </svg>
            </Show>
            <Show when={!view().busy && view().selected && !view().error}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m5 12 4.5 4.5L19 7" />
              </svg>
            </Show>
          </span>
          <div class="answer-lens-controls">
            <label>
              <input
                type="range"
                min="0"
                max="2"
                step="1"
                aria-label="Length"
                aria-valuetext={lengths.find((option) => option.value === view().coverage)?.label}
                value={lengths.findIndex((option) => option.value === view().coverage)}
                disabled={!canAdjust()}
                onChange={(e) => apply(lengths[Number(e.currentTarget.value)]!.value, view().wording)}
              />
              <small class="answer-lens-endpoints">
                <span>Short</span>
                <span>Full</span>
              </small>
            </label>
            <label>
              <input
                type="range"
                min="0"
                max="2"
                step="1"
                aria-label="Technical depth"
                aria-valuetext={
                  wordings.find((option) => option.value === view().wording)?.label ??
                  "Source wording"
                }
                value={
                  view().wording === "original"
                    ? 1
                    : wordings.findIndex((option) => option.value === view().wording)
                }
                disabled={!canAdjust()}
                onChange={(e) =>
                  apply(view().coverage, wordings[Number(e.currentTarget.value)]!.value)
                }
              />
              <small class="answer-lens-endpoints">
                <span>Plain</span>
                <span>Technical</span>
              </small>
            </label>
          </div>
          <button
            type="button"
            class="answer-lens-refresh"
            aria-label="Refresh rewrite"
            title="Generate another rewrite with the same settings"
            disabled={!canAdjust() || !view().derived}
            onClick={() => void state.adjust(true)}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20 5v6h-6M20 11a8 8 0 1 0-2 6" />
            </svg>
          </button>
          <button type="button" disabled={!view().selected} onClick={() => state.original()}>
            Original
          </button>
          <details class="answer-lens-options" onToggle={(event) => {
            if (event.target !== event.currentTarget) return;
            setSettingsOpen(event.currentTarget.open);
            if (event.currentTarget.open) {
              setSettingsError("");
              fitSettings();
            } else {
              restoreFields();
            }
          }}>
            <summary aria-label="Reading settings" title="Reading settings">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M10 2h4l.5 2.4 1.65.7 2.05-1.35 2.8 2.8-1.35 2.05.7 1.65 2.15.45v3.6l-2.15.45-.7 1.65L21 18.45l-2.8 2.8-2.05-1.35-1.65.7L14 23h-4l-.5-2.4-1.65-.7-2.05 1.35-2.8-2.8 1.35-2.05-.7-1.65-2.15-.45v-3.6l2.15-.45.7-1.65L3 6.55l2.8-2.8L7.85 5.1l1.65-.7Z" />
                <circle cx="12" cy="12.5" r="3.6" />
              </svg>
            </summary>
            <div class="answer-lens-menu" role="group" aria-label="Reading settings">
              <div class="lens-settings-body">
                <div class="lens-style" role="group" aria-label="Language and style">
                  <div class="lens-section-title">
                    Language &amp; style
                    <button type="button" class="lens-reset" aria-label="Reset language &amp; style"
                      title="Clear the language and instructions" onClick={() => showStyle({})}>
                      Reset
                    </button>
                  </div>
                  <label class="lens-row">
                    Output language
                    <select aria-label="Output language" value={savedStyle.language ?? ""}>
                      <option value="">Same as original</option>
                      <For each={Object.entries(languages).slice(0, 4)}>
                        {([code, name]) => <option value={code}>{name}</option>}
                      </For>
                      <optgroup label="More languages">
                        <For each={Object.entries(languages).slice(4)}>
                          {([code, name]) => <option value={code}>{name}</option>}
                        </For>
                      </optgroup>
                    </select>
                  </label>
                  <label>
                    <span class="lens-label">Personal instructions <span>Optional</span></span>
                    <textarea rows={2} maxLength={instructionLimit} dir="auto"
                      aria-label="Personal instructions" value={savedStyle.personalInstructions ?? ""}
                      placeholder="Use short sentences. Keep technical terms in English." />
                  </label>
                  <p>Sent to the model with each rewrite. Leave out private details.</p>
                </div>
                <Show when={settingsOpen() && view().models?.length}>
                  <details class="lens-picker" onToggle={event => {
                    const search = event.currentTarget.querySelector("input")!;
                    search.value = "";
                    setQuery("");
                    if (event.currentTarget.open) search.focus();
                  }}>
                    <summary class="lens-row" title={currentModel() || "Automatic"}>
                      Rewrite model
                      <span class="lens-model-value">
                        <span>{currentModel() || "Automatic"}</span>
                        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                          <path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.6"
                            stroke-linecap="round" stroke-linejoin="round" fill="none" />
                        </svg>
                      </span>
                    </summary>
                    <div class="lens-choices">
                      <input type="search" placeholder="Search provider or model"
                        aria-label="Search provider or model"
                        onInput={e => setQuery(e.currentTarget.value)} />
                      <div class="lens-results">
                        <button type="button" disabled={!canAdjust()} aria-pressed={currentModel() ? "false" : "true"}
                          onClick={() => chooseModel("")}>Automatic</button>
                        <For each={matches()}>{id =>
                          <button type="button" disabled={!canAdjust()} aria-pressed={currentModel() === id ? "true" : "false"}
                            onClick={() => chooseModel(id)}>{id}</button>
                        }</For>
                        <Show when={!matches().length}><p role="status">No matching models.</p></Show>
                      </div>
                    </div>
                  </details>
                </Show>
                <div class="lens-defaults" role="group" aria-label="Startup defaults">
                  <div class="lens-section-title">When Answer Lens opens</div>
                  <div class="lens-defaults-pair">
                    <label>
                      Length
                      <select aria-label="Default length" value={savedDefaults.coverage}>
                        <For each={lengths}>
                          {(option) => <option value={option.value}>{option.label}</option>}
                        </For>
                      </select>
                    </label>
                    <label>
                      Depth
                      <select aria-label="Default depth" value={savedDefaults.wording}>
                        <For each={wordings}>
                          {(option) => <option value={option.value}>{option.label}</option>}
                        </For>
                        <option value="original">Source wording</option>
                      </select>
                    </label>
                  </div>
                  <label class="answer-lens-toggle">
                    <span>Touch gestures
                      <small>Pinch for length, swipe for depth.</small>
                    </span>
                    <input type="checkbox" role="switch" aria-label="Touch gestures"
                      title="Turn off to use browser pinch zoom in the reading"
                      checked={savedDefaults.gestures} />
                  </label>
                </div>
              </div>
              <div class="lens-settings-footer">
                <Show when={settingsError()}><p role="alert">{settingsError()}</p></Show>
                <button type="button" onClick={closeSettings}>Cancel</button>
                <button type="button" class="lens-apply" disabled={view().busy}
                  onClick={applySettings}>Apply</button>
              </div>
            </div>
          </details>
        </div>
        <Show when={gestures() && gesturePreview()}>
          <p class="answer-lens-hint answer-lens-preview">
            {(() => {
              const preview = gesturePreview();
              if (!preview) {
                return null;
              }
              if (preview.axis === "length") {
                const index = lengths.findIndex((o) => o.value === view().coverage);
                const next = lengths[Math.max(0, Math.min(2, index + preview.direction))]!;
                return next.value === view().coverage
                  ? `Already at ${next.label}`
                  : `Release for ${next.label}`;
              }
              const index =
                view().wording === "original"
                  ? 1
                  : wordings.findIndex((o) => o.value === view().wording);
              const next = wordings[Math.max(0, Math.min(2, index + preview.direction))]!;
              return next.value === view().wording
                ? `Already at ${next.label}`
                : `Release for ${next.label}`;
            })()}
          </p>
        </Show>
        <Show when={view().error}>
          <p role="alert" class="answer-lens-error">
            {host.redact(view().error)}{" "}
            <button
              type="button"
              disabled={view().busy || !host.connection.canRead}
              onClick={() => void state.retry()}
            >
              Retry reading
            </button>
          </p>
        </Show>
        <Show when={!view().selected && !view().busy && !view().error}>
          <p class="answer-lens-hint">
            Waiting for the next completed answer. This panel follows the discussion automatically.
          </p>
        </Show>
        <article
          dir="auto"
          ref={(element) => {
            detachGestures = attachReadingGestures(
              element,
              () => gestures() && canAdjust(),
              (axis, direction) => {
                if (axis === "length") {
                  const index = lengths.findIndex((option) => option.value === view().coverage);
                  const next = lengths[Math.max(0, Math.min(2, index + direction))]!.value;
                  if (next !== view().coverage) {
                    apply(next, view().wording);
                  }
                } else {
                  const index =
                    view().wording === "original"
                      ? 1
                      : wordings.findIndex((option) => option.value === view().wording);
                  const next = wordings[Math.max(0, Math.min(2, index + direction))]!.value;
                  if (next !== view().wording) {
                    apply(view().coverage, next);
                  }
                }
              },
              setGesturePreview,
            );
          }}
          class={["answer-lens-reading", { "answer-lens-gestures": gestures() }]}
          aria-label="Answer reading"
          aria-busy={view().busy ? "true" : "false"}
          // oxlint-disable-next-line solid/no-innerhtml -- DOMPurify above owns this HTML sink with an explicit tag and URL allowlist.
          innerHTML={html()}
        />
      </section>
    );
  }, container);
  const options = container.querySelector<HTMLDetailsElement>(".answer-lens-options")!;
  const languageField = options.querySelector<HTMLSelectElement>(".lens-style select")!;
  const instructionsField = options.querySelector<HTMLTextAreaElement>(".lens-style textarea")!;
  const lengthField = options.querySelector<HTMLSelectElement>('[aria-label="Default length"]')!;
  const depthField = options.querySelector<HTMLSelectElement>('[aria-label="Default depth"]')!;
  const gestureField = options.querySelector<HTMLInputElement>(".answer-lens-toggle input")!;
  const menu = options.querySelector<HTMLElement>(".answer-lens-menu")!;
  const scroller = options.querySelector<HTMLElement>(".lens-settings-body")!;
  const panel = options.closest<HTMLElement>(".answer-lens")!;
  // The host can give the sidebar less height than the browser viewport.
  const fitSettings = () => {
    if (!options.open) return;
    const bottom = Math.min(panel.getBoundingClientRect().bottom, window.innerHeight);
    const room = bottom - menu.getBoundingClientRect().top - 10;
    menu.style.maxHeight = Math.max(168, room) + "px";
  };
  const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fitSettings);
  resize?.observe(panel);
  resize?.observe(options.parentElement!);
  const doc = options.ownerDocument;
  const dismiss = (event: Event) => {
    if (options.open && !event.composedPath().includes(options)) options.open = false;
  };
  const escape = (event: KeyboardEvent) => {
    if (options.open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (options.querySelector(".lens-picker[open]")) closePicker();
      else closeSettings();
    }
  };
  doc.addEventListener("click", dismiss, true);
  doc.addEventListener("keydown", escape, true);
  return {
    update(next) {
      context = next;
      sync();
    },
    dispose() {
      doc.removeEventListener("click", dismiss, true);
      doc.removeEventListener("keydown", escape, true);
      resize?.disconnect();
      detachGestures();
      reader.sync.delete(sync);
      state.dispose();
      unsubscribe();
      unsubscribeMessages();
      unsubscribeChanges();
      disposeRender();
    },
  };
};

export default defineControlUiPlugin({
  id: "answer-lens",
  activate(host) {
    const reader: Reader = { sync: new Set() };
    const mount = createMount(reader);
    const panel = host.ui.registerPanel({ id: "reader", label: "Answer Lens", mount });
    const registerLatest = (placement: "header" | "session") =>
      host.ui.registerAction({
        id: placement === "header" ? "open-reader" : "follow-latest",
        label: placement === "header" ? "Answer Lens" : "Answer Lens: Follow latest",
        placement,
        run: ({ sessionKey, agentId, host: scoped }) => {
          (scoped ?? host).ui.openPanel("reader", { sessionKey, agentId });
          reader.selection = undefined;
          reader.sync.forEach((sync) => sync());
        },
      });
    let removeLatest: (() => void) | undefined = registerLatest("header");
    let hasMessageActions = false;
    const message = host.ui.registerAction({
      id: "read-answer",
      placement: "message",
      label: "Answer Lens",
      icon: "search",
      resolve: ({ sessionKey, messageId }) => {
        // Older clients accept the registration but never resolve it for an answer.
        // Move the shortcut once, outside the host's render, and only while active.
        if (!hasMessageActions && sessionKey?.trim() && messageId?.trim()) {
          hasMessageActions = true;
          queueMicrotask(() => {
            if (!removeLatest) return;
            const removeHeader = removeLatest;
            removeLatest = registerLatest("session");
            removeHeader();
          });
        }
        return {};
      },
      run: ({ sessionKey, agentId, messageId, host: scoped, signal }) => {
        if (!messageId?.trim() || signal.aborted) return;
        const key = host.sessions.normalizeKey(sessionKey);
        const previous = reader.selection;
        reader.selection = { key, messageId };
        try {
          scoped.ui.openPanel("reader", { sessionKey, agentId });
        } catch (error) {
          reader.selection = previous;
          throw error;
        }
        reader.sync.forEach((sync) => sync());
      },
    });
    return () => {
      message();
      removeLatest?.();
      removeLatest = undefined;
      panel();
    };
  },
});
