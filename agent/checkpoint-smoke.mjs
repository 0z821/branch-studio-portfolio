import assert from "node:assert/strict";
import { appendFileSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  Annotation,
  StateGraph,
  START,
  END,
  Command,
  interrupt,
} from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { tool } from "@langchain/core/tools";
import { z } from "zod";

const [phase, dir] = process.argv.slice(2);
if (!phase) {
  const temp = mkdtempSync(join(tmpdir(), "otome-checkpoint-"));
  try {
    for (const action of ["start", "resume"])
      execFileSync(
        process.execPath,
        [fileURLToPath(import.meta.url), action, temp],
        { stdio: "inherit" },
      );
    assert.equal(readFileSync(join(temp, "calls"), "utf8"), "lookup\n");
    console.log("PASS: two processes, one tool invocation");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
} else {
  const lookup = tool(
    async ({ title }) => {
      appendFileSync(join(dir, "calls"), "lookup\n");
      return title;
    },
    {
      name: "lookup",
      description: "Read the selected scene",
      schema: z.object({ title: z.string() }),
    },
  );
  const state = Annotation.Root({
    scene: Annotation(),
    decision: Annotation(),
  });
  const graph = new StateGraph(state)
    .addNode("lookup", async () => ({
      scene: await lookup.invoke({ title: "办公室对峙" }),
    }))
    .addNode("review", (s) => ({ decision: interrupt(s.scene) }))
    .addEdge(START, "lookup")
    .addEdge("lookup", "review")
    .addEdge("review", END)
    .compile({
      checkpointer: SqliteSaver.fromConnString(join(dir, "state.sqlite")),
    });
  const config = { configurable: { thread_id: "otome-c-smoke" } };
  const result = await graph.invoke(
    phase === "start" ? { decision: "" } : new Command({ resume: "apply" }),
    config,
  );
  if (phase === "start")
    assert.equal(result.__interrupt__[0].value, "办公室对峙");
  else {
    assert.equal(result.scene, "办公室对峙");
    assert.equal(result.decision, "apply");
    assert.deepEqual((await graph.getState(config)).next, []);
  }
  console.log(phase, process.pid, result.scene, result.decision);
}
