import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page, request }) => {
  await request.post("/api/projects", { data: { sample: true } });
  await page.goto("/?demo=otome");
  await page.getByRole("button", { name: "支线探索", exact: true }).click();
});

test("从第二个方案衍生，跨轮融合后试玩，再确认正式版本", async ({ page, request }) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const prompt = page.getByRole("textbox", { name: "探索指令" });
  await expect(page.getByRole("heading", { name: "半只燕子" })).toBeVisible();
  await prompt.fill("第二个比较有意思，继续衍生");
  await prompt.press("Enter");
  await expect(page.getByRole("heading", { name: "交换秘密" })).toBeVisible();
  await prompt.fill("把第二个和第一轮的第一个融合");
  await prompt.press("Enter");
  await expect(page.getByRole("heading", { name: "交换的燕子" })).toBeVisible();
  await button("创意图").click();
  await expect(page.locator(".x-map .react-flow__node")).toHaveCount(8);
  await button("方案对比").click();
  await button("收藏交换的燕子").click();
  await expect(button("取消收藏交换的燕子")).toBeVisible();
  await page.reload();
  await button("支线探索").click();
  await expect(button("取消收藏交换的燕子")).toBeVisible();
  await button("预览试玩稿").click();
  await expect(page.getByText("16 条", { exact: false }).first()).toBeVisible();
  const context = page.locator(".x-context");
  await context.locator("summary").click();
  await expect(context).toContainText("旧摩托");
  await button("开始试玩").click();
  await expect(page.getByText("支线试演", { exact: true })).toBeVisible();
  await page.locator(".o-choices .o-choice").last().click();
  await expect(page.locator(".o-stage")).toContainText("记者证");
  for (let i = 0; i < 4 && (await button("继续").isVisible()); i++) await button("继续").click();
  await expect(page.locator(".o-stage")).toContainText("明信片");
  await page.locator(".o-choices .o-choice").first().click();
  await button("继续").click();
  await page.locator(".o-choices .o-choice").first().click();
  await button("继续").click();
  await expect(page.locator(".o-ending")).toBeVisible();
  await button("退出试玩").click();
  const project = async () => (await request.get("/api/projects/otome-demo")).json();
  const before = await project();
  expect(before.pendingPatch).toBeNull();
  expect(before.plays).toEqual([]);
  expect(before.meta.currentVersion).toBe(1);
  await button("生成变更单").click();
  await expect(button("应用到剧情图")).toBeVisible();
  expect((await project()).meta.currentVersion).toBe(1);
  await button("应用到剧情图").click();
  await expect(page.locator(".o-versionbar")).toContainText("剧情图 V2");
  expect((await project()).stats.routes).toBe(16);
});

test("跨轮点选、旧方案保护和窄屏", async ({ page }) => {
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("选择半只燕子参与融合");
  await page.locator(".x-card").nth(1).getByRole("button", { name: "继续衍生" }).click();
  await click("选择交换秘密参与融合");
  await click("融合 2 个方案");
  await expect(page.getByRole("heading", { name: "交换的燕子" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "预览试玩稿" })).toBeVisible();
  expect(await page.locator(".x-space").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test("选中第二个后可以口头追问，也能一口气融合当前三张", async ({ page }) => {
  const prompt = page.getByRole("textbox", { name: "探索指令" });
  const send = async (text) => {
    await prompt.fill(text);
    await prompt.press("Enter");
  };
  await expect(page.getByRole("heading", { name: "半只燕子" })).toBeVisible();
  await send("第二个比较有意思");
  await expect(page.getByText("基于 · 今晚不做记者")).toBeVisible();
  await send("继续往下衍生");
  await expect(page.getByRole("heading", { name: "交换秘密" })).toBeVisible();
  await send("把这三个方案都融合一下");
  await expect(page.locator(".x-card")).toHaveCount(1);
  await expect(page.locator(".x-heading button.o-btn.sm")).toHaveCount(3);
});

test("导演的支线请求携带当前起点与深度模式，模型报错保留输入", async ({ page }) => {
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name: "半只燕子" })).toBeVisible();
  await click("剧情图");
  await click("模型设置");
  await page.getByLabel("API Base URL").fill("http://127.0.0.1:14890/v1");
  await page.getByLabel("模型名称").fill("ui-fixture");
  await click("保存设置");
  const calls = [];
  await page.route("**/exploration/generate", async (route) => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ status: 502, json: { error: "模型暂时无法连接" } });
  });
  const question = "帮我深度探索一下，在这里加一条支线，有什么好玩的？";
  await page.getByLabel("向导演助手提问").fill(question);
  await click("发送");
  await expect(page.getByText("模型暂时无法连接")).toBeVisible();
  await expect(page.getByLabel("探索指令")).toHaveValue(question);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    deep: true,
    demo: false,
    nodeId: "n4",
    request: question,
    parents: [],
  });
});

test("融合默认多做一轮评议，切回快速模式后保留所选来源", async ({ page }) => {
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name: "半只燕子" })).toBeVisible();
  await click("接入模型");
  await page.getByLabel("API Base URL").fill("http://127.0.0.1:14890/v1");
  await page.getByLabel("模型名称").fill("ui-fixture");
  await click("保存设置");
  const calls = [];
  await page.route("**/exploration/generate", async (route) => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ status: 502, json: { error: "暂时无法连接" } });
  });
  await click("选择今晚不做记者参与融合");
  await click("选择半只燕子参与融合");
  await click("融合 2 个方案");
  await expect(page.getByRole("alert")).toContainText("暂时无法连接");
  await page.getByLabel("推演模式").selectOption("quick");
  await click("融合 2 个方案");
  await expect.poll(() => calls.length).toBe(2);
  expect(calls.map((c) => c.deep)).toEqual([true, false]);
  expect(calls[0].parents).toEqual(calls[1].parents);
});

test("手机从历史定位指定卡片，衍生后保留新场景插画", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const cards = page.locator(".x-card");
  const covers = cards.locator(".x-cover img");
  await expect(covers).toHaveCount(3);
  await expect.poll(() => covers.evaluateAll(images =>
    new Set(images.filter(i => i.naturalWidth).map(i => i.src)).size,
  )).toBe(3);
  await page.locator(".x-history .x-link").filter({ hasText: "今晚不做记者" }).click();
  await expect(cards.nth(1).getByRole("heading")).toBeInViewport();
  await cards.nth(1).getByRole("button", { name: "继续衍生" }).click();
  await expect(cards.nth(1)).toContainText("交换秘密");
  await cards.nth(1).getByRole("button", { name: "预览试玩稿" }).click();
  await page.getByRole("button", { name: "开始试玩" }).click();
  await page.locator(".o-choices .o-choice").last().click();
  await expect(page.locator(".o-play-art")).toHaveAttribute("src", "/otome/press.webp");
  await page.getByRole("button", { name: "继续", exact: true }).click();
  await expect(page.locator(".o-play-art")).toHaveAttribute("src", "/otome/secret.webp");
});
