import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createAnswerLensHandlers, readAnswerLensConfig } from "./src/backend.js";

export default definePluginEntry({
  id: "answer-lens",
  name: "Answer Lens",
  description:
    "Adjust an answer's length and wording in a sidebar without changing the conversation.",
  register(api) {
    const config = readAnswerLensConfig(api.pluginConfig);
    const policy = api.config.plugins?.entries?.["answer-lens"]?.llm;
    const permitted = policy?.allowModelOverride === true
      ? (id: string) => [policy.allowedModels, policy.allowedCompletionModels].every(
          (list) => !list || list.includes(id),
        )
      : undefined;
    const handlers = createAnswerLensHandlers((params) => api.runtime.llm.complete(params), undefined, config, permitted);
    api.registerGatewayMethod("answer-lens.sources", handlers.sources, { scope: "operator.read" });
    api.registerGatewayMethod("answer-lens.transform", handlers.transform, {
      scope: "operator.write",
      sessionAccess: { mode: "write" },
    });
  },
});
