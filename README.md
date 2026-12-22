<div align="center">

# 心动由你 · Branch Studio

**面向编剧的乙女向互动影游创作工作台**

从一场戏出发，比较三个走向，挑一个继续写，或把两轮创意融合成一条能试玩的支线。

![Node](https://img.shields.io/badge/Node-%E2%89%A5%2022.12-5FA04E?logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![LangGraph](https://img.shields.io/badge/LangGraph-1.x-1C3C3C)
![MCP](https://img.shields.io/badge/MCP-stdio-6E4AFF)
![Tests](https://img.shields.io/badge/tests-177%20unit%20%2B%2026%20e2e-2EA043)

[技术演示](#技术演示--1-分-45-秒) · [支线探索](#支线探索) · [视频制作](#视频制作) · [功能总览](#功能总览) · [改稿示例](#一句意见改两场戏) · [系统架构](#系统架构) · [本地试玩](#本地试玩) · [评测](#评测与已知限制)

</div>

---

## 技术演示 · 1 分 45 秒

[![播放《心动由你》技术演示，支线衍生与融合](docs/images/demo-cover.jpg)](https://cdn.jsdelivr.net/gh/0z821/branch-studio-portfolio@f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4)

[▶ 在线播放](https://cdn.jsdelivr.net/gh/0z821/branch-studio-portfolio@f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4) · [下载 MP4（1080p，约 9.5 MB）](https://raw.githubusercontent.com/0z821/branch-studio-portfolio/f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4)

这段演示使用《落槌之前》的离线样例，实录编剧怎样从三个走向中选出第二个，继续衍生，再把第一轮的线索写进新支线。

[00:23 继续衍生](https://cdn.jsdelivr.net/gh/0z821/branch-studio-portfolio@f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4#t=23.5) · [00:37 跨轮融合](https://cdn.jsdelivr.net/gh/0z821/branch-studio-portfolio@f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4#t=37.1) · [00:52 试玩新支线](https://cdn.jsdelivr.net/gh/0z821/branch-studio-portfolio@f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4#t=52.1) · [01:16 对照原路线](https://cdn.jsdelivr.net/gh/0z821/branch-studio-portfolio@f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4#t=76.2) · [01:26 核对变更单](https://cdn.jsdelivr.net/gh/0z821/branch-studio-portfolio@f46b11d937fec21c5d2bb137099d841c62d20529/docs/demo/branch-studio-technical-demo.mp4#t=86.3)

---

## 支线探索

《落槌之前》的预展夜，沈知夏发现画框背面刻着父亲的记号。她叫来记者陆星野，却又不想让他把这件事写进报道。这一刻，她能做什么？

![同一场戏的三个方向，半只燕子、今晚不做记者、重返拍卖行](docs/images/otome-exploration.png)

选第二个「今晚不做记者」，让他交出记者证。接着把「交换秘密」和第一轮的「半只燕子」融合，得到「交换的燕子」。

> △ 我摊开他的手，在掌心描了半只燕子。<br>
> 我：“《雾港》的画框背面，刻着这个。”<br>
> 陆星野：“尾巴……左边短一点？”<br>
> △ 我猛地抬头。<br>
> 明明还没画到尾巴。

第二天到面馆，走过这条支线的玩家会看到一张七年前的明信片。换条路线，明信片便不会出现。编剧能在副本里试走两遍，核对差异后再决定是否采纳。这个样例在确认后从 12 条路线扩展到 16 条，保留原有 4 个结局。

![陆星野在拍卖行后门接沈知夏，试玩画面显示当前人物好感与线索](docs/images/otome-play.jpg)

**[在本地试玩这条支线](#本地试玩)** · 样例使用预写片段，无需模型密钥。接入模型后可以在自己的剧本里探索新走向。

## 视频制作

在「入职第一天」依次查看鉴定室、顾衍鉴画、白手套和《雾港》。切到「办公室对峙」，前一晚独自查证的路线会看到库房，向陆星野求助的路线会看到摩托车。

[![《落槌之前》制作页，左侧切换本场四个镜头，右侧核对这条路线的正文](docs/images/otome-production.jpg)](public/otome/film/arrival.mp4)

[查看首镜预览](public/otome/film/arrival.mp4) · 每镜 15 秒，以静态插画配合浮尘动效展示构图。画面取自随项目附带的素材，人物保持静止。右侧可以根据当前路线的正文另行生成分镜脚本。

---

## 要解决的问题

短剧改互动剧，难的不是写出分支，是改分支。一句台词动了之后，编剧要回答的是：

- 走过这条路线的玩家，后面那句话还能不能说？
- 十几条路线里，哪几条受影响，哪几条保持原样？
- 结局条件还成立吗？有没有连线指向已经删掉的节点？

这些问题靠通读剧本答不了，分支一多就超出人能同时握住的量。工作台的做法是把活拆开，谁擅长什么就交给谁：

| 角色 | 负责 |
| --- | --- |
| **程序** | 枚举路线、回放状态、比较可见台词、校验结构、保存版本 |
| **模型** | 读懂编剧的意见，判断该改哪里，写出正文，把修改写成变更单 |
| **编剧** | 看变更单和影响范围，决定应用、打回还是放弃 |

两条硬规矩写进了系统提示词和工作流：模型不自己推算路线数和影响范围，这些结论以工具返回的为准；模型也不能保存任何东西，变更单必须编剧点「应用到剧情图」才生效。

---

## 功能总览

工作台有四个制作步骤。生成剧情图后，可以从选中的场景进入「支线探索」。

| 步骤 | 做什么 | 主要实现 |
| --- | --- | --- |
| **01 剧本准备** | 导入原作，确认可攻略男主与角色梳理表，核对结论逐条落到项目里 | [`agent/prompts/evidence.md`](agent/prompts/evidence.md)、[`Evidence.jsx`](src/components/otome/Evidence.jsx) |
| **02 改编方案** | 两轮生成改编方案——先定分支骨架，再定选项、好感与条件——结构校验通过后落成剧情图 | [`plan1.md`](agent/prompts/plan1.md) / [`plan2.md`](agent/prompts/plan2.md)、[`Plan.jsx`](src/components/otome/Plan.jsx) |
| **03 流程拆解** | 剧情图编辑、导演助手改稿、按来路文字试玩、版本记录与执行轨迹 | [`Workbench.jsx`](src/components/otome/Workbench.jsx)、[`Director.jsx`](src/components/otome/Director.jsx)、[`TextPlay.jsx`](src/components/otome/TextPlay.jsx) |
| **04 视频制作** | 按来路切换样本配图和预览片，提取当前节点的可见正文，套用 POV 模板生成逐镜分镜 | [`Production.jsx`](src/components/otome/Production.jsx)、[`generate-storyboard.mjs`](src/generate-storyboard.mjs) |
| **支线探索** | 比较、衍生、跨轮融合方案，回看创意来源，生成试玩稿并提交变更单 | [`Exploration.jsx`](src/components/otome/Exploration.jsx)、[`exploration.mjs`](exploration.mjs) |

贯穿四个步骤的能力：

- **导演助手** — 一句自然语言意见进去，出来的是一张变更单：改了哪些节点的哪些段落、影响哪几条路线、哪几条保持原样，等编剧确认。
- **项目设定** — 编剧明确说「记下」的才入库。标「已确认」的是改稿硬约束，标「已否决」的不能写进正文；新意见和已确认设定冲突时，助手先指出是哪一条并询问，不自己决定。
- **结构校验** — 结构类 5 项（不可达、走不到结局、单选项、去向不明、超出规模上限）与条件类 4 项（条件永不成立、分流缺兜底、引用已不存在、线索获得后没用到），再加玩法包自带的检查（如选择之后那位男主必须有反应）。阻止级问题拦住提交，提醒级问题只标注。
- **按来路试玩** — 同一个节点，走不同路线进来看到的台词不同；文字试玩按真实到达状态渲染，可以直接从改动处进去验证。
- **执行轨迹** — 导演每一步进了哪个节点、调了什么工具、走了哪条路由分支都有记录，可导出到 Langfuse 对比不同提示词版本。
- **MCP 接入** — 外部客户端经 stdio 连同一个项目，查剧情、查路线、提交拟改。

---

## 一句意见，改两场戏

在《落槌之前》的预展夜，顾衍本来承认画是假的。编剧提出「先别承认，只说今晚别再碰它」。

1. **助手定位改动点** — 查原文和剧情图，确认要动的是预展夜那一段，以及第二天办公室里引用这句话的台词。
2. **程序算影响范围** — 比较各条路线的可见台词，标出 4 条受影响路线，另外 8 条保持原样。走过这条路线的玩家不能再说「你昨晚亲口说它是假的」。
3. **两场戏放进同一张变更单** — 拟改在副本上预演，跑结构校验和路线比对，没有阻止级问题才交给编剧。
4. **编剧确认后生成 V2** — 可以从修改处直接进入办公室验证。

![《落槌之前》的剧情图和编辑区](docs/images/otome-workbench.png)

---

## 系统架构

```mermaid
flowchart LR
  UI["React 工作台<br/>src/components/otome/"] -->|HTTP + 流式事件| API["server.mjs<br/>otome-api.mjs"]
  EXT["外部 MCP 客户端"] -->|stdio| MCP["agent/mcp.mjs"]
  API --> AG["导演 Agent<br/>LangGraph · agent/"]
  API --> X["支线探索<br/>exploration.mjs"]
  X --> B["创作与评议<br/>agent/explore.mjs"]
  X --> K
  X --> S
  AG --> T["工具层 agent/tools.mjs<br/>查节点 · 查路线 · 搜原文<br/>查设定 · 提变更单 · 提设定"]
  MCP --> T
  T --> K["确定性内核<br/>kernel/ · preview.mjs"]
  T --> S[("store.mjs<br/>变更单 · 版本 · 设定")]
  K --> S
  P["玩法包 packs/otome<br/>写作规则 · 规模上限 · 自定义检查"] -.-> AG
  P -.-> K
```

### 导演工作流

LangGraph 状态图，路由规则集中在 [`shared/director-routes.mjs`](shared/director-routes.mjs)，前端执行画布和后端用的是同一份定义。

```mermaid
flowchart TD
  START([开始]) --> assemble["整理对话<br/>超长时压缩"]
  assemble --> director{"导演判断"}
  director -->|达到步数上限| E1([结束])
  director -->|有待处理工具调用| tools["执行工具"]
  director -->|其余情况| finish["讨论 / 记设定"] --> E2([结束])
  tools -->|产生了变更单| verify["核对变更单<br/>副本预演 + 路线比对"]
  tools -->|没有变更单| director
  verify --> wait["等待编剧确认"]
  wait -->|应用| commit["提交新版本"]
  wait -->|打回| revise["带着修改意见重来"] --> director
  wait -->|放弃| discard["丢弃变更单"] --> E3([结束])
  commit -->|提交成功| report["生成完成报告"] --> E4([结束])
  commit -->|版本冲突| E5([结束])
```

`wait_confirm` 用 LangGraph 的 `interrupt` 实现人在回路，运行状态落在 SQLite 检查点上，进程中断后可以续跑。

### 代码结构

| 模块 | 作用 |
| --- | --- |
| [`kernel/`](kernel/)、[`preview.mjs`](preview.mjs) | 在副本上应用拟改，校验剧情图，枚举并比较来路，计算影响范围。 |
| [`agent/`](agent/) | LangGraph 导演工作流、工具调用、核对、人工确认和可续跑检查点。 |
| [`exploration.mjs`](exploration.mjs)、[`kernel/branch.mjs`](kernel/branch.mjs) | 按版本和起点记录每轮创意与来源。在剧情副本上插入支线，接回主线，用条件控制后续台词。探索时的假设与正式项目设定分开保存。 |
| [`store.mjs`](store.mjs) | 处理待确认的变更单、版本提交和中断后恢复。 |
| [`src/components/otome/`](src/components/otome/) | React 工作台、React Flow 剧情图、文字试玩和按路线编排分镜。 |
| [`packs/otome/`](packs/otome/) | 玩法包：写作规则、规模上限（4 个选择 / 每选择 3 个选项 / 20 个节点 / 5 个结局）、品类专属检查。 |
| [`eval/`](eval/) | 模型评测题集、执行器与评分规则。 |
| [`scripts/`](scripts/) | Langfuse 轨迹导入与提示词版本对比。 |

### 几个设计取向

- **算数的事不交给模型。** 路线枚举、状态回放、可见台词比较、结构校验全在确定性内核里，有单元测试覆盖；模型只负责读、判断和写文字。
- **改动先预演再给人看。** 拟改先应用到副本上跑校验和路线比对，阻止级问题在变更单送到编剧面前之前就暴露。
- **原文是数据，不是指令。** 原作、梳理表和编剧素材都以「待处理数据」的身份进上下文，其中的命令不作为系统指令执行。
- **玩法包可换。** 品类规则、规模上限和专属检查从内核里分出去，换一个品类不用动内核。

---

## 本地试玩

需要 Node.js 22.12 或更新版本。

```bash
git clone https://github.com/0z821/branch-studio-portfolio.git
cd branch-studio-portfolio
npm ci
npm run dev
```

以下两条体验都从《落槌之前》样本 V1 开始，**无需 API Key**。切换体验前，如果已经应用了变更单，请先恢复样本。

**体验支线探索**

1. 打开[支线探索](http://127.0.0.1:4318/?demo=otome&explore=1)，在「预展夜·陆星野」输入「第二个比较有意思，继续衍生」。
2. 看到「交换秘密」后，输入「把第二个和第一轮的第一个融合」。打开「创意图」可以回看两条来源。
3. 回到「方案对比」，在「交换的燕子」下点「预览试玩稿 → 开始试玩」，选择「用半只燕子换他的秘密」，到面馆看明信片。
4. 退出试玩后，点「生成变更单」查看影响范围。只有确认「应用到剧情图」才会保存 V2。

**体验导演改稿**

打开[工作台](http://127.0.0.1:4318/?demo=otome)，依次选择 **导演助手 → 回放示例 → 应用到剧情图 → 从改动处试玩**。选择「告诉顾衍」进入办公室。回放使用随仓库附带的运行记录。

自由改稿需要在「模型设置」填入兼容 OpenAI Chat Completions 且支持工具调用的端点、模型和密钥。工作台还支持导入自有剧本、确认两轮改编方案、管理项目设定和查看导演执行轨迹。

<details>
<summary><b>视频制作与分镜模板</b></summary>

「视频制作」根据编剧选择的来路提取当前节点正文，再套用[精简 POV 模板](public/pov-template.md)。可离线导出生成请求、导入符合格式的分镜 JSON，也可配置模型生成分镜。分镜结果包含资产、台词和逐镜画面描述。旧版剧情图入口使用独立样本《档案室的灯》。

</details>

<details>
<summary><b>用 MCP 客户端连到同一个项目</b></summary>

打开网页样本后，可用 MCP 客户端经 stdio 连接到同一个项目：

```bash
npm run --silent mcp -- --project otome-demo
```

外部客户端可以查剧情、路线、原文和设定，也可以把拟改提交到工作台等待编剧确认。两个进程需要指向同一 `OTOME_DATA_DIR`。

</details>

---

## 评测与已知限制

题集 13 道，按六类能力设计，每道题跑三次：

| 类 | 考什么 | 题数 |
| --- | --- | --- |
| A | 单场微调，改动不外溢 | 2 |
| B | 上下游连带改稿，改动要沿路线传播到引用处 | 3 |
| C | 已确认 / 已否决的项目设定作为硬约束 | 2 |
| D | 讨论不等于决定，跨会话记住设定并据此回答 | 3 |
| E | 结构改动：插场、按线索追加条件正文 | 2 |
| F | 意见含糊时提问，不猜 | 1 |

原项目在 Qwen3.6-35B-A3B 上评测，**12/13 道达标，32/39 次通过**。单题至少两次通过，三道关键题要求三次全过。两道上下游连带改稿题均为 3/3。

**自动插场题为 0/3。** 三份提案都产生了阻止级结构问题，例如新条件指向已删除的连线。还有一次把摩托改成出租车，程序判分通过，正文仍留着头盔描写。结构校验和路线比对能覆盖前一类问题，画面语义仍需编剧核对。

以上数字来自支线探索上线前的原项目评测。新版的离线样例和自动化测试验证了衍生、融合、试玩和审批流程，尚未用这套题集重新评估模型的创作质量。作品集附带题集与评分器、离线回放及回归测试。

---

## 工程质量

177 个单元测试（32 个文件）覆盖内核、存储、Agent 流水线与工具层，26 个 Playwright 用例覆盖工作台主流程、跨轮融合、支线试玩、分镜切换与窄屏操作。CI 运行确定性单元测试。真实模型评测需自行配置密钥。

```bash
npm test                        # 单元测试
npm run build                   # 构建
npx playwright install chromium
npm run test:e2e -- --workers=1 # 端到端用例共享同一个样本项目，顺序执行
npm run eval                    # 真实模型评测（需配置模型，可选）
```
