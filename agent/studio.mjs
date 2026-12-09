import { fileURLToPath } from "node:url";
import { coerceMessageLikeToMessage } from "@langchain/core/messages";
import { buildDirectorGraph } from "./graph.mjs";
import { chatModel } from "./model.mjs";
import { createSampleProject, listProjects } from "../store.mjs";

// The Studio server runs in its own process and edits only its private sample.
process.env.OTOME_DATA_DIR = fileURLToPath(new URL("../.langgraph_api/otome/", import.meta.url));
const projectId = (listProjects()[0] ?? createSampleProject()).id;

export const director = buildDirectorGraph({
  studioAdapter: {
    input(state) {
      const messages = (state.messages ?? []).map(message =>
        typeof message.getType === "function" ? message : coerceMessageLikeToMessage(message)
      );
      if (!messages.length) throw new Error("请在 messages 中输入一条编剧意见");
      return { messages, projectId, proposals: state.proposals ?? [], pendingPatchId: null };
    },
    context(config) {
      const model = chatModel({
        baseUrl: process.env.MODEL_BASE_URL,
        model: process.env.MODEL_NAME,
        apiKey: process.env.MODEL_API_KEY,
      });
      return { model, threadId: config.configurable.thread_id, runId: config.configurable.run_id,
        emit(type, payload) { config.writer?.({ type, ...payload }); } };
    },
  },
});
