import { test, expect } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createAppServer } from "../server.mjs";
import { createSampleProject } from "../store.mjs";

test("工作台打开期间收到 MCP 提案，编剧可记入、忽略和应用变更单", async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "otome-external-ui-"));
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  const client = new Client({ name: "studio-browser-test", version: "1" });
  const backend = await createAppServer({ serveUI: false });
  try {
    const { id } = createSampleProject();
    await new Promise((resolve) => backend.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + backend.address().port;
    // Keep browser assets on Playwright's configured origin and use a fresh
    // data directory shared only by the real HTTP server and stdio process.
    await page.route(/\/api\/projects(?:\/|$)/, async (route) => {
      const req = route.request();
      const response = await route.fetch({
        url: origin + new URL(req.url()).pathname,
        headers: { ...req.headers(), origin },
      });
      await route.fulfill({ response });
    });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          fileURLToPath(new URL("../agent/mcp.mjs", import.meta.url)),
          "--project",
          id,
        ],
        env: { OTOME_DATA_DIR: dir },
        stderr: "pipe",
      }),
    );
    async function call(name, args) {
      const r = await client.callTool({ name, arguments: args });
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      return JSON.parse(r.content[0].text);
    }
    await page.goto("/?demo=otome");
    await page.getByRole("button", { name: "项目设定" }).click();
    const facts = page.getByRole("dialog", { name: "项目设定" });
    for (const text of ["她只在黎明开窗", "她只在傍晚投信"]) {
      const p = await call("propose_fact", {
        text,
        status: "confirmed",
        scope: { type: "global" },
        explicit: true,
        quote: text,
      });
      expect(p.saved).toBe(false);
    }
    const proposed = (text) =>
      facts.locator(".o-fact").filter({ hasText: text });
    await proposed("她只在黎明开窗")
      .getByRole("button", { name: "记入设定" })
      .click();
    await proposed("她只在傍晚投信")
      .getByRole("button", { name: "忽略" })
      .click();
    await expect(facts.getByText("外部提议")).toHaveCount(0);
    await expect(proposed("她只在黎明开窗")).toContainText("已确认");
    await expect(proposed("她只在傍晚投信")).toHaveCount(0);
    await facts.getByRole("button", { name: "关闭" }).click();
    const card = page.getByLabel("待确认变更单");
    const patch = (text) =>
      call("propose_patch", {
        request: "加一句心声",
        base_version: 1,
        ops: [{ op: "add_segment", node: "n1", after: "s1", text }],
      });
    expect((await patch("我摸了摸空口袋。")).ok).toBeTruthy();
    await expect(card).toContainText("我摸了摸空口袋。");
    await card.getByRole("button", { name: "放弃" }).click();
    await expect(card).toHaveCount(0);
    const pending = await patch("我在门口停了一下。");
    await expect(card).toContainText("我在门口停了一下。");
    await expect(card.getByRole("button", { name: "继续修改" })).toHaveCount(0);
    const committed = page.waitForResponse((r) =>
      r.url().endsWith("/patches/" + pending.patch_id + "/commit"),
    );
    await card.getByRole("button", { name: "应用到剧情图" }).click();
    expect((await committed).ok()).toBeTruthy();
    await expect(
      page.getByRole("status").filter({ hasText: "已保存为剧情图 V2" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "从改动处试玩" }),
    ).toBeVisible();
    await expect(card).toHaveCount(0);
  } finally {
    await page.close();
    await client.close();
    await new Promise((resolve) => {
      backend.close(resolve);
      backend.closeAllConnections();
    });
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
