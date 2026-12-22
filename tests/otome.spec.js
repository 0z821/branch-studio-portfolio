import { test, expect } from "@playwright/test";
import { layoutGraph } from "../src/graph-layout.mjs";

test.beforeEach(async ({ request, page }) => {
  expect(
    (await request.post("/api/projects", { data: { sample: true } })).ok(),
  ).toBeTruthy();
  await page.goto("/?demo=otome");
});
const node = (page, name) =>
  page.locator(".react-flow__node").filter({ hasText: name });
const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function draft(page) {
  // The recorded run emits model and tool events every 400 ms before patch_ready.
  const ready = page.waitForResponse(r => r.url().endsWith("/replay-patch"));
  await click(page, "回放示例");
  expect((await ready).ok()).toBeTruthy();
  await expect(
    page
      .getByText("受影响路线 4 条，保留不变的路线 8 条；结局 4 → 4", {
        exact: false,
      })
      .first(),
  ).toBeVisible();
}
async function apply(page) {
  await draft(page);
  await click(page, "应用到剧情图");
  await expect(
    page
      .getByText(
        "已保存为剧情图 V2（15 节点，18 连线）。改动 2 个节点。检查问题 1 条（提醒）。",
        { exact: false },
      )
      .first(),
  ).toBeVisible();
}

test("01 初始版本和十五个节点", async ({ page }) => {
  const bar = page.locator(".o-versionbar");
  for (const text of ["剧情图 V1", "待写正文 0", "检查问题 1"])
    await expect(bar).toContainText(text);
  await expect(page.locator(".react-flow__node")).toHaveCount(15);
});
test("02 检查面板的一条提醒", async ({ page }) => {
  await click(page, "检查问题 1");
  await expect(
    page.getByText(/线索『告诉过陆星野』获得后没有被用到/),
  ).toHaveCount(1);
  await expect(
    page.getByText(/线索『告诉过陆星野』获得后没有被用到/),
  ).toBeVisible();
});
test("03 办公室的八段正文和五段条件台词", async ({ page }) => {
  await node(page, "办公室对峙").click();
  await expect(page.getByRole("textbox", { name: /^段落 \d+$/ })).toHaveCount(
    8,
  );
  await expect(page.locator(".o-seg.cond")).toHaveCount(5);
});
test("04 回放显示步骤和两项改动", async ({ page }) => {
  await draft(page);
  await expect(page.getByText(/2 项改动/).first()).toBeVisible();
  await expect(page.locator(".o-steplist li")).toHaveCount(4);
});
test("05 应用回放后标记两个改动节点", async ({ page }) => {
  await apply(page);
  for (const title of ["预展夜·顾衍", "办公室对峙"])
    await expect(node(page, title)).toContainText("V2 改动");
  await page.reload();
  await expect(page.locator(".o-versionbar")).toContainText("剧情图 V2");
});
test("06 从改动处走到办公室", async ({ page }) => {
  await apply(page);
  await click(page, "从改动处试玩");
  await expect(page.getByText(/来路 1 条/).first()).toBeVisible();
  await page
    .locator(".o-route-picker")
    .getByRole("button", { name: /告诉顾衍/ })
    .click();
  await click(page, "继续");
  await expect(
    page.getByText(/你昨晚不让我碰它，是因为它是假的，对吗？/).last(),
  ).toBeVisible();
});
test("07 办公室按三条来路显示正文", async ({ page }) => {
  await node(page, "办公室对峙").click();
  await click(page, "从此处试玩");
  await expect(page.getByText(/来路 3 条/).first()).toBeVisible();
  await page
    .locator(".o-route-picker")
    .getByRole("button", { name: /自己去库房查登记簿/ })
    .first()
    .click();
  await expect(page.getByText(/第十七页的字是我爸的/).last()).toBeVisible();
  await page
    .locator(".o-route-picker")
    .getByRole("button", { name: /告诉顾衍/ })
    .first()
    .click();
  await expect(
    page.locator(".o-play-main").getByText(/第十七页的字是我爸的/),
  ).not.toBeVisible();
});
test("08 试玩到结局后记录路线", async ({ page }) => {
  await node(page, "入职第一天").click();
  await click(page, "从此处试玩");
  await expect(page.getByText(/已试玩 0 \/ 12/)).toBeVisible();
  for (const name of [
    "继续",
    "告诉顾衍",
    "继续",
    "继续",
    "把爸爸的事告诉陆星野",
    "继续",
    "把空白意见书拿给顾衍",
    "继续",
  ])
    await page
      .locator(".o-play-main .o-choices")
      .getByRole("button", { name: new RegExp("^" + name) })
      .first()
      .click();
  await expect(page.getByText(/已试玩 1 \/ 12/)).toBeVisible();
});
test("09 手动编辑保存进版本记录", async ({ page }) => {
  await node(page, "入职第一天").click();
  const box = page.getByRole("textbox", { name: "段落 1", exact: true });
  await box.fill((await box.inputValue()).replace("周一", "周二"));
  await click(page, "保存修改");
  await click(page, "剧情图 V2");
  await expect(
    page.locator(".o-history").filter({ hasText: "手动编辑" }),
  ).toBeVisible();
});
test("10 新项目刷新与样本切换", async ({ page }) => {
  await page.getByRole("button", { name: /剧本准备/ }).click();
  await click(page, "从原作开始一个新项目");
  await page
    .getByLabel("原文", { exact: true })
    .fill("林遥到站。\n雨停了。\n她推开门。");
  await page.getByLabel("女主", { exact: true }).fill("林遥");
  await click(page, "创建项目");
  await expect(page).toHaveURL(/project=/);
  await page.reload();
  await expect(
    page.getByText("她推开门。", { exact: false }).first(),
  ).toBeVisible();
  await page.getByLabel("项目切换").selectOption("otome-demo");
  await expect(page.locator(".o-versionbar")).toContainText("剧情图 V1");
  await page.getByRole("button", { name: /剧本准备/ }).click();
  await expect(page.getByLabel("原作正文")).toContainText("落槌之前");
});
test("11 原首页和 revision 保留原入口", async ({ page }) => {
  for (const url of ["/", "/?demo=revision"]) {
    await page.goto(url);
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    await expect(page.locator(".otome")).toHaveCount(0);
  }
});

test("自动排布的开场支线能完整显示，同场汇合的选项均可点选", async ({ page }) => {
  await page.route("**/api/projects/otome-demo", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.graph.nodes = layoutGraph(data.graph.nodes, data.graph.edges);
    for (const edge of data.graph.edges) {
      if (edge.target === "n6" && edge.source !== "n4") {
        edge.label = edge.source === "n3" ? "跟随顾衍" : "留下证据";
        edge.data.kind = "option";
      }
    }
    await route.fulfill({ response, json: data });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  const captions = page.locator(".o-edge-label");
  const left = captions.filter({ hasText: "跟随顾衍" });
  const right = captions.filter({ hasText: "留下证据" });
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  const a = await left.boundingBox(), b = await right.boundingBox();
  expect(a.x + a.width).toBeLessThan(b.x);
  const area = await page.locator(".o-flow").boundingBox();
  for (const title of ["预展夜·顾衍", "库房第十七页", "办公室对峙"]) {
    const box = await node(page, title).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(area.x);
    expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width);
    expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
  }
  await left.click();
  await right.click();
});

test("窄屏可从目录定位节点，再回到导演选择行动", async ({page}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await click(page, "节点目录");
  await page.locator(".o-directory").getByRole("button", { name: /预展夜·陆星野/ }).click();
  await expect(page.locator(".o-directory")).toBeHidden();
  await expect(page.locator(".o-inspect")).toContainText("段落编辑器");
  await click(page, "导演助手");
  await click(page, "探索支线走向");
  await expect(page.getByLabel("支线起点")).toHaveValue("n4");
});
