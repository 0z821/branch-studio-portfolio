import { test, expect } from "@playwright/test";
import fs from "node:fs";
const sample = (name) =>
  JSON.parse(
    fs.readFileSync(
      new URL("../data/sample/" + name + ".json", import.meta.url),
    ),
  );
const api = "/api/projects";
async function configure(page) {
  await page.getByRole("button", { name: "模型设置" }).click();
  await page.getByLabel("API Base URL").fill("http://127.0.0.1:14890/v1");
  await page.getByLabel("模型名称").fill("ui-fixture");
  await page.getByRole("button", { name: "保存设置" }).click();
}
test("梳理行定位、两轮改写和确认使用同一项目已保存的数据", async ({
  page,
  request,
}) => {
  const source = fs.readFileSync(
    new URL("../data/sample/source.txt", import.meta.url),
    "utf8",
  );
  const { id } = await (
    await request.post(api, {
      data: {
        title: "流程表单验收",
        source,
        heroine: "沈知夏",
        loveInterests: ["顾衍", "陆星野"],
        keep: [],
      },
    })
  ).json();
  const path = api + "/" + id;
  const stages = [];
  await page.route("**" + path + "/pipeline", async (route) => {
    const { stage, notes } = route.request().postDataJSON();
    stages.push(stage);
    const project = await (await request.get(path)).json();
    if (stage === "evidence") {
      await request.put(path + "/evidence", {
        data: { ...sample("evidence"), confirmed: false },
      });
    } else if (stage === "plan1") {
      expect(
        project.facts.characters.find((c) => c.name === "顾衍").voice,
      ).toBe("修改过的口吻");
      await request.put(path + "/plan", {
        data: { round1: { ...sample("plan").round1, confirmed: false } },
      });
    } else if (stage === "plan2" && !notes) {
      expect(
        project.facts.facts.some((f) => f.text === "新的不可改事实"),
      ).toBeTruthy();
      const round2 = { ...sample("plan").round2, confirmed: false };
      // An incomplete sketch must still leave the regeneration button accessible.
      if (stages.filter((s) => s === "plan2").length === 1) {
        round2.links[0].to = "missing";
        delete round2.nodes[0].title;
      }
      await request.put(path + "/plan", {
        data: { round1: project.plan.round1, round2 },
      });
    } else if (stage === "plan2") {
      expect(notes).toEqual([
        { target: "choices.0.options.0", text: "保留这一次改写" },
      ]);
      expect(project.plan.round2.choices[0].options[0]).toMatchObject({
        immediate: "我把纸条收好",
        edited: true,
      });
    } else {
      expect(project.plan.round2.confirmed).toBeTruthy();
      expect(project.plan.round2.choices[0].options[0].immediate).toBe(
        "我把纸条收好",
      );
    }
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"type":"step","label":"正在处理"}\n\ndata: {"type":"run_end","outcome":"ok"}\n\n',
    });
  });
  await page.goto("/?demo=otome&project=" + id);
  await configure(page);
  await page.getByRole("button", { name: "梳理原作", exact: true }).click();
  await page.getByRole("button", { name: "角色", exact: true }).click();
  const row = page
    .locator(".o-evidence-row")
    .filter({ has: page.getByRole("button", { name: /顾衍/ }) });
  await row.getByRole("button", { name: /顾衍/ }).click();
  await row.getByLabel("口吻").fill("修改过的口吻");
  await row.getByLabel("口吻").press("Tab");
  await expect(page.locator(".o-highlight").first()).toBeVisible();
  await page.getByRole("button", { name: "确认梳理结果" }).click();
  await page.getByLabel("不可改事实 1", { exact: true }).fill("新的不可改事实");
  await page.getByRole("button", { name: "确认故事基准" }).click();
  const regenerate = page.getByRole("button", { name: "重新生成路线与结局" });
  await expect(regenerate).toBeVisible();
  await expect(
    page.getByRole("button", { name: "确认方案，生成剧情图" }),
  ).toBeDisabled();
  page.once("dialog", (dialog) => dialog.dismiss());
  await regenerate.click();
  expect(stages.filter((s) => s === "plan2")).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
  await regenerate.click();
  await expect(regenerate).toHaveCount(0);

  await page
    .getByLabel("立刻发生", { exact: true })
    .first()
    .fill("我把纸条收好");
  await page
    .getByLabel("调整意见 choices.0.options.0", { exact: true })
    .fill("保留这一次改写");
  await page.getByRole("button", { name: "按意见调整" }).click();
  await expect(
    page.getByLabel("调整意见 choices.0.options.0", { exact: true }),
  ).toHaveValue("");
  await page.getByRole("button", { name: "确认方案，生成剧情图" }).click();
  await expect
    .poll(() => stages.join(","))
    .toBe("evidence,plan1,plan2,plan2,plan2,draft");
});

test("按实际来路生成分镜，仅该来路的可见正文变更时报过期", async ({
  page,
  request,
}) => {
  await request.post(api, { data: { sample: true } });
  await page.goto("/?demo=otome");
  await configure(page);
  const production = page.getByRole("button", { name: /视频制作/ });
  await production.click();
  await page.getByLabel("制作节点").selectOption({ label: "办公室对峙" });
  const generate = page.getByRole("button", { name: "生成分镜", exact: true });
  await expect(generate).toBeDisabled();
  await page
    .getByRole("group", { name: "制作来路" })
    .getByRole("button", { name: /自己去库房/ })
    .click();
  await expect(page.locator(".o-production-text").first()).toContainText(
    "第十七页",
  );
  let call;
  await page.route("**/api/generate", async (route) => {
    call = route.request().postDataJSON();
    const g = {
      sbid: 1,
      duration: 5,
      description: "片刻停顿",
      originalText: "我停在门边。",
      pace_tier: "慢",
      animationPrompt: "c01,5s,视线转向门边",
      characters: [],
      scenes: [],
      items: [],
      dialogues: [],
    };
    await route.fulfill({ json: { content: JSON.stringify([g]) } });
  });
  await generate.click();
  await expect(page.getByText("分镜 1 · 5 秒")).toBeVisible();
  expect(call.prompt).toContain("第十七页的字是我爸的");
  expect(call.prompt).toContain("女主本人不入镜");
  const path = api + "/otome-demo",
    g = sample("graph-v1");
  const node = g.nodes.find((n) => n.data.title === "办公室对峙");
  const line = node.data.segments.find(
    (s) => s.when && !s.text.includes("第十七页"),
  );
  async function edit(version, s) {
    const r = await request.post(path + "/manual", {
      data: {
        base_version: version,
        ops: [
          {
            op: "replace_text",
            node: node.id,
            segment: s.id,
            before: s.text,
            after: s.text + "……",
          },
        ],
      },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    await page.reload();
    await production.click();
    await page.getByLabel("制作节点").selectOption(node.id);
  }
  await edit(1, line);
  await expect(page.getByText("分镜 1 · 5 秒")).toBeVisible();
  await expect(page.getByText(/正文已在 V2 更新/)).toHaveCount(0);
  await edit(
    2,
    node.data.segments.find((s) => s.text.includes("第十七页的字")),
  );
  await expect(page.getByText("正文已在 V3 更新，分镜基于 V1")).toBeVisible();
});

test("只有制作备注的节点显示模板提示并保留页面", async ({ page, request }) => {
  await request.post(api, { data: { sample: true } });
  const path = api + "/otome-demo";
  const project = await (await request.get(path)).json();
  const n = project.graph.nodes[0];
  const response = await request.post(path + "/manual", {
    data: {
      base_version: 1,
      ops: n.data.segments.map((s) => ({
        op: "replace_text",
        node: n.id,
        segment: s.id,
        before: s.text,
        after: "【制作备注】",
      })),
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  await page.goto("/?demo=otome");
  await page.getByRole("button", { name: /视频制作/ }).click();
  await expect(page.getByRole("alert")).toContainText("没有可生成的视频正文");
  await expect(
    page.getByRole("button", { name: "生成分镜", exact: true }),
  ).toBeDisabled();
});

test("两窗口编辑不同字段时拒绝过期草稿，载入最新内容后可以重填", async ({
  page,
  context,
  request,
}) => {
  const { id } = await (
    await request.post(api, {
      data: {
        title: "双窗",
        source: "小北与小南登船。",
        heroine: "小北",
        loveInterests: ["小南"],
      },
    })
  ).json();
  const path = api + "/" + id,
    field = (view) => view.getByLabel("事件", { exact: true });
  const evidence = {
    events: ["出门", "登船"].map((text, i) => ({
      id: "E" + (i + 1),
      episode: 1,
      text,
      lines: [1, 1],
    })),
    causes: [],
    knowledge: [],
    characters: [],
  };
  expect(
    (await request.put(path + "/evidence", { data: evidence })).ok(),
  ).toBeTruthy();
  const other = await context.newPage(),
    url = "/?demo=otome&project=" + id;
  await Promise.all([page.goto(url), other.goto(url)]);
  await expect(field(page).first()).toHaveValue("出门");
  await expect(field(other).last()).toHaveValue("登船");
  async function edit(view, index, text) {
    const result = view.waitForResponse(
      (r) =>
        r.url().endsWith(path + "/evidence") && r.request().method() === "PUT",
    );
    await field(view).nth(index).fill(text);
    await field(view).nth(index).press("Tab");
    return (await result).status();
  }
  expect(await edit(page, 0, "关门")).toBe(200);
  expect(await edit(other, 1, "点灯")).toBe(409);
  await expect(other.getByRole("alert")).toContainText("已载入最新内容");
  await expect(field(other).first()).toHaveValue("关门");
  await expect(field(other).last()).toHaveValue("登船");
  expect(await edit(other, 1, "点灯")).toBe(200);
  const final = await (await request.get(path)).json();
  expect(final.evidence.events.map((row) => row.text)).toEqual([
    "关门",
    "点灯",
  ]);
});

test("视频制作切换分镜与来路时，主画面、缩略图和影片保持一致", async ({ page, request }) => {
  await request.post(api, { data: { sample: true } });
  await page.goto("/?demo=otome");
  await page.getByRole("button", { name: /视频制作/ }).click();
  const video = page.locator(".film-screen video");
  const strip = page.locator(".film-versions");
  const frame = async (name) => {
    const image = "/otome/" + name + ".webp";
    await expect(strip.locator("button[aria-pressed=true] img")).toHaveAttribute("src", image);
    await expect(video).toHaveAttribute("poster", image);
    await expect(video).toHaveAttribute("src", "/otome/film/" + name + ".mp4");
    await expect.poll(() => video.evaluate((el) => el.readyState)).toBeGreaterThan(1);
  };
  await frame("arrival");
  await strip.getByRole("button").nth(2).click();
  await frame("gloves");
  await page.getByLabel("制作节点").selectOption("n6");
  const routes = page.getByRole("group", { name: "制作来路" });
  await routes.getByRole("button", { name: /自己去库房/ }).click();
  await frame("office");
  await strip.getByRole("button").nth(2).click();
  await frame("archive");
  await routes.getByRole("button", { name: /发消息给陆星野/ }).click();
  await frame("office");
  await expect(strip.locator('img[src*="archive"]')).toHaveCount(0);
  await strip.getByRole("button").nth(2).click();
  await frame("rider");
});
