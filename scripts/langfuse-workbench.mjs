import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { langfuseClient } from "./langfuse-client.mjs";
import { uploadRun } from "./langfuse-trace.mjs";

export function workbenchTrace({ model, message, decision, note, threadId }) {
  if (process.env.NODE_TEST_CONTEXT) return;
  const directory = join(homedir(), ".local", "share", "otome-langfuse");
  if (!existsSync(join(directory, ".env"))) return;

  const events = [];
  const title = message ?? note ?? ({ apply: "应用变更单", revise: "修改变更单", discard: "放弃变更单" })[decision];

  async function send() {
    for (const delayMs of [0, 1_000, 5_000, 15_000]) {
      if (delayMs) await delay(delayMs, undefined, { ref: false });
      try {
        await uploadRun(langfuseClient(directory), {
          events, message: title, model: model.model,
          rootName: "工作台对话 · " + title, sessionId: threadId,
        });
        return;
      } catch {
        // The workbench has already persisted the full run in its own log.
      }
    }
    console.warn("[Langfuse] 本机同步失败，工作台运行记录已保存。", events[0].runId);
  }

  return (event) => {
    events.push(event);
    if (event.type === "run_end") void send();
  };
}
