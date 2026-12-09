import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runDirector } from "../agent/graph.mjs";
import { createSampleProject } from "../store.mjs";
import { langfuseClient } from "./langfuse-client.mjs";

const original = readFileSync(new URL("../agent/prompts/revise.md", import.meta.url), "utf8").trimEnd();
const revision = original + "\n\n## 台词微调\n用称呼和措辞体现疏离，保留原句交代的信息。提出变更单之前，逐字核对新旧台词确实不同。";
const message = "把顾衍对我说的第一句话改得更冷一点，只改这一句。";
const model = { baseUrl: "http://127.0.0.1:14890/v1", model: "Qwen3.6-35B-A3B" };
const configDir = process.argv[2];
const outputDir = process.env.OTOME_COMPARE_OUTPUT || configDir;

let prompts = [{ prompt: original }, { prompt: revision }];
if (process.argv.includes("--managed")) {
  const api = langfuseClient(configDir);
  const versions = await Promise.all(["baseline", process.argv.includes("--latest") ? "latest" : "candidate"].map(label =>
    api("v2/prompts/director-revise?label=" + label)
  ));
  prompts = versions.map(({ prompt, type, version }) => {
    if (type !== "text" || typeof prompt !== "string")
      throw new Error("director-revise 必须是 Text 类型的提示词");
    return { prompt, version };
  });
}
for (const [index, { prompt, version }] of prompts.entries()) {
  process.env.OTOME_DATA_DIR = mkdtempSync(join(tmpdir(), "otome-langfuse-run-"));
  const { id: projectId } = createSampleProject();
  const events = [];
  try {
    for await (const event of runDirector({
      projectId,
      threadId: projectId + ":comparison",
      message,
      selectedNodeId: "n1",
      model,
      revisePrompt: prompt,
      captureModelIO: true,
    })) {
      events.push(event);
      if (["edge_taken", "error", "run_end"].includes(event.type))
        console.log(index + 1, event.type, event.node ?? event.outcome ?? event.message);
    }
  } finally {
    rmSync(process.env.OTOME_DATA_DIR, { recursive: true, force: true });
  }
  writeFileSync(join(outputDir, `director-run-${index + 1}.json`),
    JSON.stringify({ message, model: model.model, prompt, promptVersion: version, events }), { mode: 0o600 });
}
