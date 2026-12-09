import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { uploadRun } from "./langfuse-trace.mjs";
import { langfuseClient } from "./langfuse-client.mjs";

const directory = process.argv[2];
const api = langfuseClient(directory);
const promptName = "director-revise";
const variants = ["原版", "修改版"];
const session = process.env.OTOME_COMPARE_SESSION || "director-ab-" + randomUUID();



if (process.argv[3] === "--run") {
  const records = readFileSync(process.argv[4], "utf8").trim().split("\n").map(line => JSON.parse(line));
  const start = records.find(event => event.type === "run_start");
  const message = start?.message ?? "继续处理变更单";
  const imported = await uploadRun(api, {
    events: records,
    message,
    rootName: "工作台对话 · " + message,
    sessionId: start?.threadId ?? records[0]?.runId,
  });
  console.log(JSON.stringify(imported));
} else {
  for (const [index, variant] of variants.entries()) {
    if (process.argv[3] && Number(process.argv[3]) !== index + 1) continue;
    const { prompt, promptVersion, message, model, events } = JSON.parse(readFileSync(join(process.env.OTOME_COMPARE_OUTPUT || directory, `director-run-${index + 1}.json`), "utf8"));
    const label = index === 0 ? "baseline" : "candidate";
    const selector = promptVersion ? "version=" + promptVersion : "label=" + label;
    const saved = await api(`v2/prompts/${promptName}?${selector}`).catch(error => {
      if (!error.message.includes(" 404 ")) throw error;
      return null;
    });
    if (promptVersion && saved?.prompt !== prompt) throw new Error("已选提示词版本和运行记录不一致");
    const version = saved?.prompt === prompt ? saved : await api("v2/prompts", { name:promptName, type:"text", prompt, labels:[label] });
    const imported = await uploadRun(api, {
      events, message, model, prompt, variant,
      promptVersion: version.version,
      rootName: variant + "提示词 · " + message,
      sessionId: session,
    });
    console.log(JSON.stringify(imported));
  }
}
