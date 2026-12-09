import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("导演卡片过期或提交受阻时，重新核对当前卡片后再审批", async ({ page }) => {
  const meta = {
    id: "otome-demo",
    stage: "graph",
    title: "审查样本",
    createdAt: "2026-01-01",
  };
  const graph = JSON.parse(
    readFileSync(new URL("../data/sample/graph-v1.json", import.meta.url)),
  );
  const card = (patch_id) => ({
    patch_id,
    source: "agent",
    thread_id: "otome-demo:test",
    base_version: 1,
    ops: [{ op: "update_node", node: "n1", set: { title: patch_id } }],
    preview: {
      impact: {
        affected: [],
        unchanged: 12,
        endingsBefore: 4,
        endingsAfter: 4,
      },
      issues: [],
    },
  });
  let pending = card("p-0001");
  const decisions = [];
  let savedFact;
  const events = [
    {
      type: "run_start",
      message: "这是实时对话的原始意见",
      runId: "first",
      seq: 1,
    },
    {
      type: "resume",
      runId: "editor",
      seq: 1,
      decision: "revise",
      note: "她在社交场合不说谎",
    },
    {
      type: "fact_proposed",
      runId: "editor",
      seq: 2,
      proposal: {
        text: "社交场合必须说真话",
        status: "confirmed",
        scope: { type: "global" },
      },
    },
  ];
  await page.route(/\/api\/projects(?:\/|$)/, async (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (data) => route.fulfill({ json: data });
    if (pathname.endsWith("/projects")) return json({ projects: [meta] });
    if (pathname.endsWith("/otome-demo"))
      return json({
        meta,
        graph,
        facts: { characters: [], facts: savedFact ? [savedFact] : [] },
        acks: [],
        issues: [],
        versions: [
          {
            version: 1,
            summary: { changedNodes: [], addedNodes: [], removedNodes: [] },
          },
        ],
        pendingPatch: pending,
      });
    if (pathname.endsWith("/facts")) {
      savedFact = { ...route.request().postDataJSON(), id: "F2" };
      return json({ fact: savedFact });
    }
    if (pathname.includes("/threads/"))
      return json({
        pendingPatch: pending,
        messages: [],
        events,
        status: pending ? "pending" : "idle",
      });
    if (pathname.endsWith("/runs/resume")) {
      decisions.push(route.request().postDataJSON());
      if (decisions.length === 1) {
        pending = card("p-0002");
        return route.fulfill({
          status: 409,
          json: { error: "变更单已更新，请刷新对话后重试" },
        });
      }
      const blocked = decisions.length === 2;
      if (blocked)
        pending.preview.issues = [
          {
            id: "conflict",
            code: "fact_conflict",
            level: "block",
            factId: "F1",
            message: "确认修改设定",
          },
        ];
      else pending = null;
      const stream = [
        { type: "resume", decision: decisions.at(-1).decision },
        { type: "run_end", outcome: blocked ? "blocked" : "discarded" },
      ].map((e, i) => ({
        ...e,
        seq: i + 1,
        runId: "resume" + decisions.length,
      }));
      events.push(...stream);
      return route.fulfill({
        contentType: "text/event-stream",
        body: stream.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""),
      });
    }
    if (pathname.endsWith("/replay-patch")) {
      pending = { ...card("p-0003"), source: "replay", thread_id: null };
      return json({ patch: pending });
    }
    return route.abort();
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/?demo=otome");
  await button("模型设置").click();
  await page.getByLabel("API Base URL").fill("http://localhost/v1");
  await page.getByLabel("模型名称").fill("fixture");
  await button("保存设置").click();
  await button("记入设定").click();
  await expect(button("已记入设定")).toBeDisabled();
  expect(savedFact.source).toEqual({
    type: "chat",
    threadId: "otome-demo:test",
    quote: "她在社交场合不说谎",
  });
  await expect(page.locator(".o-patch")).toContainText("p-0001");
  await button("应用到剧情图").click();
  await expect(page.locator(".o-patch")).toContainText("p-0002");
  await button("应用到剧情图").click();
  await expect(
    page.getByRole("checkbox", { name: "我确认修改这条设定" }),
  ).toBeVisible();
  await expect(button("应用到剧情图")).toBeDisabled();
  await button("放弃").click();
  await expect(page.locator(".o-patch")).toHaveCount(0);
  expect(decisions.map((d) => [d.patchId, d.decision])).toEqual([
    ["p-0001", "apply"],
    ["p-0002", "apply"],
    ["p-0002", "discard"],
  ]);
  await button("回放示例").click();
  await button("返回当前对话").click();
  await expect(page.getByText("这是实时对话的原始意见")).toBeVisible();
});
