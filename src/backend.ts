import { dispatchGatewayMethod } from "openclaw/plugin-sdk/gateway-method-runtime";
import { personalized, readPreferences } from "./preferences.js";
import type { GatewayRequestHandlerOptions } from "openclaw/plugin-sdk/gateway-runtime";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import {
  answerLensPrompt,
  answerLensRevision,
  readAnswerLensSource,
  record,
  type AnswerLensSettings,
} from "./answer.js";

type Request = Pick<GatewayRequestHandlerOptions, "params" | "signal" | "sessionAccessAuthority">;
type Answer = { id: string; revision: string; text: string };
export type AnswerLensReasoning = "auto" | "off" | "minimal" | "low" | "default";
export type AnswerLensConfig = {
  model?: string;
  reasoning?: AnswerLensReasoning;
};

const AUTO_REASONING_FALLBACK = ["off", "minimal", "low", undefined] as const;

export function readAnswerLensConfig(raw: unknown): AnswerLensConfig {
  const config = record(raw);
  if (!config) {
    return {};
  }
  const model =
    typeof config.model === "string" && config.model.trim() ? config.model.trim() : undefined;
  const reasoning =
    typeof config.reasoning === "string" &&
    ["auto", "off", "minimal", "low", "default"].includes(config.reasoning)
      ? (config.reasoning as AnswerLensReasoning)
      : undefined;
  return {
    ...(model ? { model } : {}),
    ...(reasoning ? { reasoning } : {}),
  };
}

function isUnsupportedThinkingLevelError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = "code" in error ? (error as { code?: unknown }).code : undefined;
  return code === "LLM_ISOLATED_INPUT_REJECTED" && /thinking level/i.test(error.message);
}

export function createAnswerLensHandlers(
  complete: OpenClawPluginApi["runtime"]["llm"]["complete"],
  dispatch = dispatchGatewayMethod,
  config: AnswerLensConfig = {},
  permitted?: (id: string) => boolean,
) {
  const reasoningMode: AnswerLensReasoning = config.reasoning ?? "auto";
  const modelOverride = config.model?.trim() || undefined;

  async function completeRewrite(
    baseRequest: Parameters<OpenClawPluginApi["runtime"]["llm"]["complete"]>[0],
    assertCurrent: () => void,
    selected: string | undefined,
  ) {
    const candidates: ReadonlyArray<"off" | "minimal" | "low" | undefined> =
      reasoningMode === "auto"
        ? AUTO_REASONING_FALLBACK
        : reasoningMode === "default"
          ? [undefined]
          : [reasoningMode];
    let lastError: unknown;
    for (const reasoning of candidates) {
      assertCurrent();
      try {
        return await complete({
          ...baseRequest,
          ...(selected ? { model: selected } : { useUtilityModel: true }),
          ...(reasoning ? { reasoning } : {}),
        });
      } catch (error) {
        if (reasoningMode === "auto" && reasoning !== undefined && isUnsupportedThinkingLevelError(error)) {
          lastError = error;
          continue;
        }
        throw error;
      }
    }
    throw lastError;
  }
  // Use the caller's session and permissions, never a global provider inventory.
  async function discover(sessionKey: string): Promise<string[]> {
    if (!permitted) return [];
    const result = await dispatch("models.list", { sessionKey });
    const rows = result.ok ? record(result.payload)?.models : undefined;
    if (!Array.isArray(rows)) return [];
    const ids = new Set<string>();
    for (const value of rows) {
      const row = record(value);
      if (row?.available !== true || typeof row.provider !== "string" ||
          typeof row.id !== "string" || !row.provider || !row.id || row.provider.includes("/")) continue;
      const id = row.provider + "/" + row.id;
      if (!/[@\s]/.test(id) && permitted(id)) ids.add(id);
    }
    return [...ids];
  }

  async function history({ params, signal }: Request) {
    if (
      typeof params.sessionKey !== "string" ||
      !params.sessionKey.trim() ||
      (params.agentId !== undefined && typeof params.agentId !== "string")
    ) {
      throw new Error("Select an existing conversation before opening Answer Lens.");
    }
    signal?.throwIfAborted();
    const response = await dispatch("chat.history", {
      sessionKey: params.sessionKey,
      ...(params.agentId === undefined ? {} : { agentId: params.agentId }),
      ...(params.messageId === undefined ? {} : { messageId: params.messageId }),
      limit: 100,
      maxChars: 32_000,
      maxBytes: 400_000,
    });
    signal?.throwIfAborted();
    if (!response.ok) {
      throw new Error(response.error?.message ?? "This conversation is no longer accessible.");
    }
    const page = record(response.payload);
    if (!page || typeof page.sessionId !== "string" || !Array.isArray(page.messages)) {
      throw new Error("Conversation history is unavailable. Reopen the conversation and retry.");
    }
    const answers: Answer[] = [];
    for (const value of page.messages) {
      const message = record(value);
      const metadata = record(message?.["__openclaw"]);
      const text = readAnswerLensSource(message);
      if (text && typeof metadata?.id === "string" && metadata.truncated !== true) {
        answers.push({ id: metadata.id, revision: answerLensRevision(text), text });
      }
    }
    return { answers, sessionId: page.sessionId, sessionKey: params.sessionKey };
  }

  async function sources(options: Request) {
    const { answers, sessionId, sessionKey } = await history(options);
    // Catalog failures must not hide the source or block Automatic.
    const models = await discover(sessionKey).catch(() => []);
    options.signal?.throwIfAborted();
    return { answers, sessionId, ...(models.length ? { models } : {}) };
  }

  async function transform(options: Request) {
    const { params, sessionAccessAuthority: access } = options;
    if (
      typeof params.messageId !== "string" ||
      !params.messageId ||
      typeof params.revision !== "string" ||
      !/^[a-f0-9]{64}$/.test(params.revision) ||
      typeof params.coverage !== "string" ||
      !["gist", "condensed", "full"].includes(params.coverage) ||
      typeof params.wording !== "string" ||
      !["plain", "clearer", "technical", "original"].includes(params.wording)
    ) {
      throw new Error("Select an answer, length, and wording before applying Answer Lens.");
    }
    const preferences = readPreferences(params);
    const selected = params.model ?? modelOverride;
    if (params.model !== undefined && (typeof params.model !== "string" || !permitted?.(params.model))) {
      throw new Error("Model unavailable. Choose Automatic or another permitted model.");
    }
    if (!access) {
      throw new Error("Answer Lens requires write access to a non-incognito conversation.");
    }
    access.assertCurrent();
    const retained = access.retain();
    // Native panel requests time out after 30 seconds; stop this work before the viewer gives up.
    const signal = AbortSignal.any([
      retained.signal,
      AbortSignal.timeout(25_000),
      ...(options.signal ? [options.signal] : []),
    ]);
    const assertCurrent = () => {
      signal.throwIfAborted();
      access.assertCurrent();
      retained.assertCurrent();
    };
    const readSource = async () => {
      assertCurrent();
      const page = await history({ ...options, signal });
      assertCurrent();
      const answer = page.answers.find((candidate) => candidate.id === params.messageId);
      if (
        page.sessionId !== access.target.sessionId ||
        !answer ||
        answer.revision !== params.revision
      ) {
        throw new Error("The source answer changed or is unavailable. Refresh Answer Lens.");
      }
      return answer;
    };
    try {
      const answer = await readSource();
      if (typeof params.model === "string") {
        const current = await discover(access.target.sessionKey);
        assertCurrent();
        if (!current.includes(params.model)) {
          throw new Error("Model unavailable. Choose Automatic or another permitted model.");
        }
      }
      if (params.coverage === "full" && params.wording === "original" && !personalized(preferences)) {
        return { text: answer.text };
      }
      const settings: AnswerLensSettings = {
        ...preferences,
        coverage: params.coverage as AnswerLensSettings["coverage"],
        wording: params.wording as AnswerLensSettings["wording"],
      };
      assertCurrent();
      const result = await completeRewrite(
        {
          messages: [{
            role: "user",
            content: JSON.stringify({
              source: answer.text,
              personalInstructions: preferences.personalInstructions,
            }),
          }],
          systemPrompt: answerLensPrompt(settings, answer.text),
          purpose: "answer-lens",
          signal,
          execution: { mode: "isolated-agent-runtime", timeoutMs: 25_000 },
        },
        assertCurrent,
        selected as string | undefined,
      );
      assertCurrent();
      // The answer can be edited while inference runs; never attach an old rewrite to new prose.
      await readSource();
      if (!result.text.trim() || result.stopReason === "length" || result.stopReason === "error" || result.stopReason === "aborted") {
        throw new Error("The model did not return a completed explanation. Try again.");
      }
      return { text: result.text, model: result.model, provider: result.provider };
    } finally {
      retained.release();
    }
  }

  return { sources, transform };
}
