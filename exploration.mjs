import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { draftTag, loadProject, readExploration, saveExploration } from "./store.mjs";
import { previewPatch } from "./preview.mjs";
import { branchTargets, buildBranch } from "./kernel/branch.mjs";
import { sampleIdeas, sampleBranch } from "./data/sample/exploration.mjs";
import { InvalidCreation, generateIdeas, writeBranch } from "./agent/explore.mjs";
import { chatModel } from "./agent/model.mjs";
import { verifyPatch } from "./agent/verify.mjs";

export class ExplorationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireState(ok, message, status = 409) {
  if (!ok) throw new ExplorationError(status, message);
}

function findIdea(state, id) {
  const round = state.rounds.find((r) => r.ideas.some((i) => i.id === id));
  requireState(round, "找不到这份创意，请刷新后重试");
  return { round, idea: round.ideas.find((i) => i.id === id) };
}

async function createWithModel(model, work) {
  requireState(model, "请先配置模型，或从样本预展夜体验离线创意", 400);
  try {
    return await work(chatModel(model));
  } catch (error) {
    // Do not forward provider errors (which can contain credentials).
    if (!(error instanceof InvalidCreation))
      throw new ExplorationError(502, "模型请求失败，请检查服务和模型设置后重试");
    throw new ExplorationError(422, error.message.slice(0, 240));
  }
}

export async function explore(project, action, body) {
  const { id, createdAt, currentVersion: version } = project.meta;
  const { nodeId, ideaId, parents = [], demo = false, deep = false, request = "" } = body;
  requireState(
    project.graph && createdAt === body.createdAt && version === body.version,
    "项目已重置或剧情图已更新，请刷新后重新探索",
  );
  const state = readExploration(id);
  // After awaiting a model, append to the latest history rather than overwriting a sibling round.
  function latest() {
    const now = loadProject(id);
    requireState(
      now.meta.createdAt === createdAt &&
        now.meta.currentVersion === version &&
        isDeepStrictEqual(now.facts, project.facts),
      "剧情或设定已变化，请刷新后重新推演",
    );
    return readExploration(id);
  }
  if (action === "preferences") {
    requireState(
      typeof body.preferences === "string" && body.preferences.length <= 1000,
      "创作偏好最多 1000 字",
      400,
    );
    state.preferences = body.preferences.trim();
    saveExploration(id, state);
    return { preferences: state.preferences };
  }
  if (action === "star") {
    findIdea(state, ideaId);
    const favorites = new Set(state.favorites);
    if (body.favorite) favorites.add(ideaId);
    else favorites.delete(ideaId);
    state.favorites = [...favorites];
    saveExploration(id, state);
    return { favorites: state.favorites };
  }
  const atScene = (key) => {
    const { round, idea } = findIdea(state, key);
    requireState(
      round.version === version && round.nodeId === nodeId,
      "请使用同一剧情版本、同一起点的方案",
    );
    return { round, idea };
  };
  if (action === "generate") {
    requireState(
      Array.isArray(parents) &&
        parents.length <= 3 &&
        new Set(parents).size === parents.length &&
        typeof request === "string" &&
        request.length <= 3000 &&
        typeof demo === "boolean" &&
        typeof deep === "boolean",
      "请选择最多三个不同的创意，指令最多 3000 字",
      400,
    );
    const sources = parents.map(atScene);
    requireState(
      !demo ||
        (id === "otome-demo" &&
          version === 1 &&
          nodeId === "n4" &&
          sources.every(({ round }) => round.demo)),
      "离线样例仅支持样本 V1 的预展夜·陆星野",
      400,
    );
    const node = project.graph.nodes.find((n) => n.id === nodeId);
    requireState(
      node && branchTargets(project.graph, nodeId, project.facts).length,
      "请换一个有完整后续、能汇合且原连线未被设定占用的起点",
      400,
    );
    const context = {
      project,
      nodeId,
      request,
      deep,
      preferences: state.preferences,
      parents: sources.map(({ round, idea }) => ({ ...idea, request: round.request })),
      previous: state.rounds
        .filter((r) => r.nodeId === nodeId && r.version === version)
        .flatMap((r) => r.ideas.map((i) => i.title)),
    };
    const output = demo
      ? sampleIdeas(context)
      : await createWithModel(body.model, (model) => generateIdeas({ ...context, model }));
    const round = {
      id: randomUUID(),
      nodeId,
      scene: node.data.title,
      version,
      parents,
      request,
      deep,
      demo,
      analysis: output.analysis,
      recommendation: output.recommendation,
      ideas: output.ideas.map((i) => ({ ...i, id: randomUUID() })),
    };
    const current = latest();
    current.rounds.push(round);
    saveExploration(id, current);
    return { round };
  }
  requireState(action === "draft" || action === "propose", "未知的探索操作", 404);
  const { round, idea } = atScene(ideaId);
  let cached = state.drafts[ideaId];
  const factsTag = draftTag(project.facts);
  if (cached?.factsTag !== factsTag) cached = null;
  if (action === "propose") {
    requireState(cached && cached.id === body.draftId, "试玩稿或项目设定已变化，请重新打开试玩稿");
    const { input } = buildBranch(project, nodeId, cached.draft);
    const { checked, failed } = cached.coverage;
    const review = checked
      ? `连续性抽查 ${checked} 条，未能解析 ${failed} 条`
      : "已检查结构和路线，未调用模型核对连续性";
    const result = await previewPatch(
      id,
      {
        ...input,
        request: "探索支线 · " + idea.title,
        ideaId,
        draftId: cached.id,
        review,
        factsTag,
      },
      {
        source: "exploration",
        verify: async () => cached.checks,
      },
    );
    requireState(result.error !== "pending", "请先在导演助手处理已有的待确认变更单");
    requireState(result.ok, "剧情图已更新，请重新试算");
    return { patch: result.patch };
  }

  const draft =
    cached?.draft ??
    (round.demo
      ? sampleBranch(idea)
      : await createWithModel(body.model, (model) =>
          writeBranch({
            project,
            nodeId,
            idea,
            request: round.request,
            preferences: state.preferences,
            model,
          }),
        ));
  let trial;
  try {
    trial = buildBranch(project, nodeId, draft);
  } catch (error) {
    throw new ExplorationError(422, "试算未通过。" + error.message);
  }
  if (!cached) {
    const coverage = { checked: 0, failed: 0 };
    const checks = round.demo
      ? []
      : await createWithModel(body.model, (model) =>
          verifyPatch({
            oldGraph: project.graph,
            newGraph: trial.graph,
            impact: trial.impact,
            facts: project.facts,
            evidence: project.evidence,
            model,
            emit(type) {
              if (type === "model_call") coverage.checked++;
              if (type === "verify_failed") coverage.failed++;
            },
          }),
        );
    const current = latest();
    requireState(
      isDeepStrictEqual(current.drafts[ideaId], state.drafts[ideaId]),
      "另一页已生成试玩稿，请重新打开",
    );
    cached = { id: randomUUID(), draft, checks, coverage, factsTag };
    current.drafts[ideaId] = cached;
    saveExploration(id, current);
  }
  return {
    draftId: cached.id,
    graph: trial.graph,
    startId: trial.startId,
    impact: trial.impact,
    issues: [...trial.issues, ...cached.checks],
    coverage: cached.coverage,
    draft,
  };
}
