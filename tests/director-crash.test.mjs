import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

async function startApp(dir) {
  const entry = new URL("../server.mjs", import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { createAppServer } from ${JSON.stringify(entry)};
    const server = await createAppServer({ serveUI: false });
    server.listen(0, "127.0.0.1", () => process.send(server.address().port));
  `,
    ],
    {
      env: { ...process.env, OTOME_DATA_DIR: dir },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );
  const [port] = await once(child, "message");
  return {
    projects: "http://127.0.0.1:" + port + "/api/projects",
    async kill() {
      const exit = once(child, "exit");
      child.kill("SIGKILL");
      await exit;
    },
  };
}

test(
  "检查时硬中断后回收未核对的变更单，已经暂停待确认的单可跨进程应用",
  { timeout: 20000 },
  async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), "director-crash-"));
    let app;
    let atVerifier;
    const modelServer = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const director = JSON.parse(Buffer.concat(chunks)).tools?.length;
      if (!director && atVerifier) {
        atVerifier.resolve();
        return;
      }
      const message = director
        ? {
            role: "assistant",
            content: "",
            tool_calls: [
              {
                id: "proposal",
                type: "function",
                function: {
                  name: "propose_patch",
                  arguments: JSON.stringify({
                    base_version: 1,
                    request: "换一句台词",
                    ops: [
                      {
                        op: "replace_text",
                        node: "n3",
                        segment: "s2",
                        before: "今晚别再碰它",
                        after: "今夜别再碰它",
                      },
                    ],
                  }),
                },
              },
            ],
          }
        : { role: "assistant", content: "[]" };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "test",
          model: "test",
          object: "chat.completion",
          choices: [
            {
              index: 0,
              finish_reason: director ? "tool_calls" : "stop",
              message,
            },
          ],
        }),
      );
    });
    t.after(async () => {
      if (app) await app.kill();
      modelServer.closeAllConnections();
      await new Promise((resolve) => modelServer.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    });
    modelServer.listen(0, "127.0.0.1");
    await once(modelServer, "listening");
    const model = {
      model: "test",
      baseUrl: "http://127.0.0.1:" + modelServer.address().port,
    };
    const post = (url, body) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    app = await startApp(dir);
    const { id } = await (await post(app.projects, { sample: true })).json();
    const project = () => app.projects + "/" + id;
    const threadId = id + ":restart";
    const thread = () => project() + "/threads/" + encodeURIComponent(threadId);
    const get = async (url) => (await fetch(url)).json();
    const run = () =>
      post(project() + "/runs", { threadId, model, message: "换一句台词" });

    for (const firstRead of [project, thread]) {
      atVerifier = Promise.withResolvers();
      const response = await run();
      const disconnected = response.text().then(
        () => {},
        () => {},
      );
      await atVerifier.promise;
      const active = await get(project());
      const key = active.pendingPatch.patch_id;
      assert.equal((await get(thread())).status, "running");
      assert.equal(
        (await post(project() + "/patches/" + key + "/commit", {})).status,
        409,
      );
      await app.kill();
      await disconnected;
      app = await startApp(dir);
      await get(firstRead());
      const file = path.join(dir, "projects", id, "patches", key + ".json");
      assert.equal(JSON.parse(readFileSync(file)).status, "discarded");
      assert.equal((await get(project())).pendingPatch, null);
      assert.equal((await get(thread())).status, "idle");
    }

    atVerifier = null;
    assert.match(await (await run()).text(), /"outcome":"patch"/);
    const key = (await get(thread())).pendingPatch.patch_id;
    await app.kill();
    app = await startApp(dir);
    assert.equal((await get(project())).pendingPatch.patch_id, key);
    assert.equal((await get(thread())).pendingPatch.patch_id, key);
    const resumed = await post(project() + "/runs/resume", {
      threadId,
      model,
      patchId: key,
      decision: "apply",
    });
    assert.match(await resumed.text(), /"outcome":"applied"/);
    assert.equal((await get(project())).meta.currentVersion, 2);
  },
);
