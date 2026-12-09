import { parseArgs } from "node:util";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chatModel } from "../agent/model.mjs";
import * as store from "../store.mjs";
import { buildReport } from "../preview.mjs";
import { runDirector, resumeDirector } from "../agent/runs.mjs";
import { patchText } from "./score.mjs";
import {
  cases,
  scoreAttempt,
  summarize,
  printSummary,
  redact,
} from "./report.mjs";

const judgePrompt = readFileSync(
  new URL("./judge.md", import.meta.url),
  "utf8",
);

async function record(stream) {
  const events = [];
  for await (const event of stream) events.push(event);
  return events;
}

async function runCase(test, model, judge) {
  const originalDir = process.env.OTOME_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(), "otome-eval-"));
  process.env.OTOME_DATA_DIR = dir;
  const turns = [];
  let thread = 1;
  try {
    const { id: projectId } = store.createSampleProject();
    for (const fact of test.setup?.facts ?? []) store.addFact(projectId, fact);
    if (test.setup?.apply) store.commitManual(projectId, 1, test.setup.apply);
    for (const turn of test.turns) {
      if (turn.new_thread) thread++;
      const input = { projectId, threadId: projectId + ":" + thread, model };
      const events = await record(
        runDirector({
          ...input,
          selectedNodeId: test.selected,
          message: turn.say,
        }),
      );
      const patch = events.findLast((e) => e.type === "patch_ready")?.patch;
      const result = { say: turn.say, events };
      turns.push(result);
      if (turn.judge) {
        const reply =
          turn.judge.on === "patch_text"
            ? patchText(patch?.ops ?? [])
            : (events.findLast((e) => e.type === "assistant")?.text ?? "");
        try {
          const response = await judge.invoke(
            judgePrompt.replace(/{{(criterion|reply)}}/g, (_, field) =>
              field === "criterion" ? turn.judge.criterion : reply,
            ),
          );
          const raw = response.text
            .trim()
            .replace(/^```(?:json)?\s*|\s*```$/gi, "");
          const { pass, why } = JSON.parse(raw);
          result.judge = { pass, why, usage: response.usage_metadata };
        } catch (err) {
          result.judge = { error: safeError(err, model) };
        }
      }
      if (events.some((e) => e.type === "interrupt")) {
        const decision = turn.on_patch ?? "discard";
        result.resume = await record(
          resumeDirector({ ...input, decision, patchId: patch?.patch_id }),
        );
        const outcome = result.resume.findLast(
          (e) => e.type === "run_end",
        )?.outcome;
        if (outcome === "applied") {
          const { version, issues } = buildReport(projectId).report;
          result.afterApply = { version, ...issues };
        }
      }
    }
    return scoreAttempt(test, { turns });
  } catch (err) {
    return scoreAttempt(test, { turns, error: safeError(err, model) });
  } finally {
    if (originalDir === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = originalDir;
    rmSync(dir, { recursive: true, force: true });
  }
}
function safeError(err, model) {
  const text = String(err.message);
  return redact(text, [model.apiKey]);
}
async function main() {
  const { values } = parseArgs({
    options: {
      only: { type: "string" },
      runs: { type: "string", default: "3" },
      label: { type: "string" },
    },
  });
  const model = {
    baseUrl: process.env.MODEL_BASE_URL,
    model: process.env.MODEL_NAME,
    apiKey: process.env.MODEL_API_KEY,
  };
  if (!model.baseUrl || !model.model)
    throw new Error(
      "请设置 MODEL_BASE_URL 和 MODEL_NAME；鉴权服务还需 MODEL_API_KEY",
    );
  const runs = Number(values.runs);
  if (!Number.isSafeInteger(runs) || runs < 1)
    throw new Error("--runs 应为正整数");
  const ids = values.only?.split(",");
  if (ids?.some((id) => !cases.some((c) => c.id === id)))
    throw new Error("--only 有未知题目");
  const selected = cases.filter((c) => !ids || ids.includes(c.id));
  const judge = chatModel(model);
  judge.temperature = 0;
  const secrets = [model.apiKey];
  const label = redact(values.label ?? model.model, secrets);
  const now = new Date().toISOString();
  const outputDir = new URL("./results/", import.meta.url);
  mkdirSync(outputDir, { recursive: true });
  const filename = join(
    fileURLToPath(outputDir),
    label.replace(/[^\p{L}\p{N}._-]/gu, "_") +
      "-" +
      now.replaceAll(":", "-") +
      ".json",
  );
  const report = { model: model.model, label, date: now, runs, cases: [] };
  function save() {
    const json = JSON.stringify(
      report,
      (key, value) =>
        typeof value === "string" ? redact(value, secrets) : value,
      2,
    );
    writeFileSync(filename + ".tmp", json + "\n");
    renameSync(filename + ".tmp", filename);
  }
  for (const c of selected) {
    const entry = { id: c.id, cat: c.cat, attempts: [] };
    report.cases.push(entry);
    for (let n = 0; n < runs; n++) {
      const attempt = await runCase(c, model, judge);
      entry.attempts.push(attempt);
      console.log(c.id, n + 1 + "/" + runs, attempt.pass ? "通过" : "失败");
      save();
    }
  }
  const summary = summarize(report.cases);
  report.categories = summary.categories;
  report.acceptance = summary.acceptance;
  save();
  printSummary(summary);
  console.log(filename);
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
