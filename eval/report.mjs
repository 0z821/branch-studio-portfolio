import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { score } from "./score.mjs";

export const cases = JSON.parse(
  readFileSync(new URL("./cases.json", import.meta.url)),
);

export function redact(value, secrets) {
  for (const secret of secrets.filter(Boolean))
    value = value.replaceAll(secret, () => "[已隐藏]");
  return value;
}

export function scoreAttempt(test, attempt) {
  let modelCalls = 0,
    tokens = 0;
  const complete = attempt.turns.length === test.turns.length;
  for (const [index, turn] of attempt.turns.entries()) {
    const spec = test.turns[index];
    if (!spec || spec.say !== turn.say)
      throw new Error(test.id + " 的评测记录与题面不一致");
    turn.failures = score(spec.expect, turn.events, turn.afterApply);
    if (
      spec.judge &&
      (turn.judge?.pass !== true ||
        typeof turn.judge?.why !== "string" ||
        !turn.judge.why.trim())
    )
      turn.failures.push("judge");
    const paused = turn.events.some((e) => e.type === "interrupt");
    if (paused) {
      const expected = spec.on_patch === "apply" ? "applied" : "discarded";
      if (turn.resume?.at(-1)?.outcome !== expected)
        turn.failures.push("resume");
    } else if (turn.events.at(-1)?.outcome === "patch") {
      turn.failures.push("interrupt");
    }
    for (const e of [...turn.events, ...(turn.resume ?? [])].filter(
      (e) => e.type === "run_end",
    )) {
      modelCalls += e.modelCalls;
      tokens += e.tokens.in + e.tokens.out;
    }
  }
  attempt.pass =
    complete &&
    !attempt.error &&
    attempt.turns.every((turn) => turn.failures.length === 0);
  attempt.modelCalls = modelCalls;
  attempt.tokens = tokens;
  return attempt;
}

export function summarize(entries) {
  const rows = [],
    categories = {};
  for (const { id, cat, attempts } of entries) {
    const n = attempts.length;
    const wins = attempts.filter((a) => a.pass).length;
    const avg = (key) =>
      n ? +(attempts.reduce((sum, a) => sum + a[key], 0) / n).toFixed(1) : 0;
    rows.push({
      题目: id,
      "通过/次数": wins + "/" + n,
      平均模型调用次数: avg("modelCalls"),
      平均token: avg("tokens"),
    });
    const stats = (categories[cat] ??= { passed: 0, count: 0 });
    if (wins > n / 2) stats.passed++;
    stats.count++;
  }
  const complete = cases.every(
    (c) => entries.find((e) => e.id === c.id)?.attempts.length === 3,
  );
  let acceptance;
  if (complete) {
    const passed = Object.values(categories).reduce(
      (sum, stat) => sum + stat.passed,
      0,
    );
    const mandatoryAllPassed = ["B1", "D1", "D2"].every((id) =>
      entries.find((e) => e.id === id).attempts.every((a) => a.pass),
    );
    acceptance = {
      passed,
      mandatoryAllPassed,
      demoReady: passed >= 11 && mandatoryAllPassed,
    };
  }
  return { rows, categories, acceptance };
}

export function printSummary({ rows, categories, acceptance }) {
  console.table(rows);
  console.log(
    "各类通过题数",
    Object.entries(categories)
      .map(([cat, s]) => cat + " " + s.passed + "/" + s.count)
      .join("  "),
  );
  if (acceptance)
    console.log(acceptance.demoReady ? "达到演示门槛" : "未达到演示门槛");
}

export function replayReports(reports) {
  const entries = new Map();
  const runIds = new Set();
  for (const report of reports) {
    if (report.model !== reports[0].model)
      throw new Error("不能合并不同模型的评测");
    for (const { id, attempts } of report.cases) {
      const test = cases.find((c) => c.id === id);
      if (!test) throw new Error("未知题目 " + id);
      const entry = entries.get(id) ?? { id, cat: test.cat, attempts: [] };
      entries.set(id, entry);
      for (const attempt of attempts) {
        for (const turn of attempt.turns) {
          for (const e of [...turn.events, ...(turn.resume ?? [])].filter(
            (e) => e.type === "run_start",
          )) {
            if (runIds.has(e.runId))
              throw new Error("包含重复的运行记录 " + e.runId);
            runIds.add(e.runId);
          }
        }
        entry.attempts.push(scoreAttempt(test, attempt));
      }
    }
  }
  return summarize([...entries.values()]);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const files = process.argv.slice(2);
    if (!files.length)
      throw new Error("用法：node eval/report.mjs <一个或多个评测 JSON 文件>");
    printSummary(
      replayReports(files.map((file) => JSON.parse(readFileSync(file)))),
    );
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
