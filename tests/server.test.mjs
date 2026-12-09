import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createAppServer } from "../server.mjs";
async function listen(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${server.address().port}`;
}
const post = (url, body, headers = {}) =>
  fetch(url + "/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
test("proxy forwards model request and parses actual response", async (t) => {
  let seen;
  const upstream = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    seen = {
      url: req.url,
      auth: req.headers.authorization,
      body: JSON.parse(raw),
    };
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({ choices: [{ message: { content: '[{"sbid":1}]' } }] }),
    );
  });
  const up = await listen(upstream),
    app = await createAppServer({ serveUI: false }),
    url = await listen(app);
  t.after(() => {
    app.close();
    upstream.close();
  });
  const response = await post(url, {
    baseUrl: up + "/v1",
    apiKey: "test-key",
    model: "test-model",
    prompt: "仅本节点",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).content, '[{"sbid":1}]');
  assert.equal(seen.url, "/v1/chat/completions");
  assert.equal(seen.auth, "Bearer test-key");
  assert.equal(seen.body.messages.at(-1).content, "仅本节点");
});
test("invalid config and cross-origin requests fail without calling provider", async (t) => {
  const app = await createAppServer({ serveUI: false }),
    url = await listen(app);
  t.after(() => app.close());
  assert.equal(
    (
      await post(url, {
        baseUrl: "file:///etc/passwd",
        model: "x",
        prompt: "x",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await post(url, {
        baseUrl: "https://provider.example/v1",
        model: "",
        prompt: "x",
      })
    ).status,
    400,
  );
  assert.equal(
    (await post(url, {}, { origin: "https://malicious.example" })).status,
    403,
  );
});
test("upstream failure is visible and empty content is not success", async (t) => {
  const upstream = createServer((req, res) =>
      res.end(JSON.stringify({ choices: [] })),
    ),
    up = await listen(upstream),
    app = await createAppServer({ serveUI: false }),
    url = await listen(app);
  t.after(() => {
    upstream.close();
    app.close();
  });
  const r = await post(url, { baseUrl: up, model: "test", prompt: "test" });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /内容/);
});
