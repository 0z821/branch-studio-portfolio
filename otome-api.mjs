import { isDeepStrictEqual } from "node:util";
import { workbenchTrace } from "./scripts/langfuse-workbench.mjs";
import * as store from "./store.mjs";
import { buildReport, previewPatch, projectIssues } from "./preview.mjs";
import { enumerateRoutes, impact, arrivals } from "./kernel/replay.mjs";
import { summarizePatch, PatchError } from "./kernel/story.mjs";
import {
  checkedEvidence,
  checkedPlan,
  invalidRows,
  StageInputError,
} from "./agent/plan-validation.mjs";

class RequestError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const requireInput = (condition, message = "请求参数无效") => {
  if (!condition) throw new RequestError(400, message);
};
const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const string = (x) => typeof x === "string" && x.trim().length > 0;

function stats(g) {
  if (!g) return {};
  const count = (kind) => g.nodes.filter((n) => n.data.kind === kind).length;
  return {
    nodes: g.nodes.length,
    edges: g.edges.length,
    choices: count("choice"),
    merges: count("merge"),
    endings: count("ending"),
    pending: g.nodes.filter((n) => n.data.pending).length,
    routes: enumerateRoutes(g).length,
  };
}
function factInput(body, partial = false) {
  if (!partial || body.text !== undefined)
    requireInput(string(body.text), "设定正文不能为空");
  if (body.status !== undefined)
    requireInput(["confirmed", "rejected", "overridden"].includes(body.status));
  if (body.scope !== undefined)
    requireInput(["global", "node", "route"].includes(body.scope?.type));
}
function conflictingFact(id, fact, ignore) {
  return store
    .listFacts(id)
    .find(
      (x) =>
        x.id !== ignore &&
        x.text === fact.text &&
        ((x.status === "confirmed" && fact.status === "rejected") ||
          (x.status === "rejected" &&
            (fact.status ?? "confirmed") === "confirmed")),
    );
}
function checkThread(id, threadId) {
  requireInput(
    typeof threadId === "string" &&
      threadId.startsWith(id + ":") &&
      /^[a-z0-9]{1,32}$/.test(threadId.slice(id.length + 1)),
    "对话编号无效",
  );
}

function checkModel(model) {
  requireInput(
    object(model) && string(model.model) && string(model.baseUrl),
    "请先在顶部模型设置中填写服务地址和模型名称",
  );
  let url;
  try {
    url = new URL(model.baseUrl);
  } catch {
    throw new RequestError(400, "模型服务地址无效");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  requireInput(
    (url.protocol === "https:" || (local && url.protocol === "http:")) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    "模型服务地址无效",
  );
  requireInput(
    model.apiKey === undefined || typeof model.apiKey === "string",
    "API Key 格式无效",
  );
}

async function streamRun(res, events, trace) {
  for await (const event of events) {
    trace?.(event);
    if (event.type === "model_input" || event.type === "model_output") continue;
    // Keep consuming after the browser closes: the graph persists every event.
    if (res.destroyed) continue;
    if (!res.headersSent)
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      });
    res.write("data: " + JSON.stringify(event) + "\n\n");
  }
  if (!res.destroyed) res.end();
}

export async function handleProjects(
  req,
  res,
  { json, readBody, director, projectRunning },
) {
  try {
    if (
      req.headers["sec-fetch-site"] === "cross-site" ||
      (req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host)
    )
      throw new RequestError(403, "只允许本地工作台发起请求");
    const url = new URL(req.url, "http://localhost"),
      method = req.method;
    const [id, action, key, sub, ...extra] = url.pathname
      .replace(/^\/api\/projects\/?/, "")
      .split("/");
    if (extra.length) throw new RequestError(404, "接口不存在");
    let body = {};
    if (!["GET", "DELETE"].includes(method)) {
      if (!req.headers["content-type"]?.startsWith("application/json"))
        throw new RequestError(415, "请求必须为 JSON");
      try {
        body = await readBody(req);
      } catch (e) {
        throw new RequestError(
          400,
          e instanceof SyntaxError ? "请求不是合法 JSON" : e.message,
        );
      }
      requireInput(object(body));
    }
    const ok = (data) => json(res, 200, data);
    if (!id) {
      if (method === "GET") return ok({ projects: store.listProjects() });
      if (method === "POST") {
        if (body.sample === true) {
          if (projectRunning("otome-demo"))
            throw new RequestError(409, "请等当前运行结束后再重置样本");
          return ok({ id: store.createSampleProject().id });
        }
        requireInput(
          string(body.title) &&
            string(body.source) &&
            string(body.heroine) &&
            Array.isArray(body.loveInterests) &&
            body.loveInterests.every(string),
          "请填写项目名、原作和角色",
        );
        return ok({ id: store.createProject(body).id });
      }
      throw new RequestError(405, "请求方法不支持");
    }
    if (!/^[a-z0-9-]+$/.test(id)) throw new RequestError(404, "项目不存在");
    if (method === "GET" && action === "external-proposals" && !key) {
      const pending = store.pendingPatch(id);
      return ok({
        pendingPatch: pending?.source === "mcp" ? pending : null,
        factProposals: store.factProposals(id),
      });
    }
    const preparation =
      (method === "POST" && ["pipeline", "confirm"].includes(action)) ||
      (method === "PUT" && ["evidence", "plan"].includes(action));
    const pipeline = preparation ? await import("./agent/pipeline.mjs") : null;
    const exploration = action === "exploration" && method === "POST"
      ? await import("./exploration.mjs") : null;
    const p = store.loadProject(id);
    if (pipeline?.pipelineRunning(id))
      throw new RequestError(409, "项目正在生成");
    const version = (v) => {
      const n = Number(v);
      requireInput(Number.isSafeInteger(n) && n >= 1, "版本号无效");
      return n;
    };
    if (!action && method === "GET") {
      const project =
        p.pendingPatch?.source === "agent" && p.pendingPatch.thread_id
          ? await (await director()).recoverPendingProject(p)
          : p;
      return ok({
        ...project,
        draftTags: { evidence: store.draftTag(project.evidence), plan: store.draftTag(project.plan) },
        source: store.sourceLines(id),
        issues: projectIssues(id).filter((i) => !project.acks.includes(i.id)),
        stats: stats(project.graph),
        factNodes: store.factNodes(id, project),
        factProposals: store.factProposals(id),
        ...store.projectActivity(id),
      });
    }
    if (method === "GET" && action === "versions" && !sub) {
      const v = version(key),
        graph = store.loadGraph(id, v);
      return ok({
        graph,
        issues: projectIssues(id, v).filter((i) => !p.acks.includes(i.id)),
        stats: stats(graph),
      });
    }
    if (method === "GET" && action === "diff") {
      const a = store.loadGraph(id, version(url.searchParams.get("from"))),
        b = store.loadGraph(id, version(url.searchParams.get("to")));
      return ok({
        summary: summarizePatch(a, b, {
          nodes: new Set(a.nodes.map((n) => n.id)),
          edges: new Set(a.edges.map((e) => e.id)),
        }),
        impact: impact(a, b),
      });
    }
    if (method === "GET" && ["routes", "arrivals"].includes(action)) {
      const v = version(
          url.searchParams.get("version") ?? p.meta.currentVersion,
        ),
        g = store.loadGraph(id, v);
      const label = (e) => g.edges.find((x) => x.id === e)?.label ?? e;
      if (action === "arrivals")
        return ok({
          arrivals: arrivals(g, url.searchParams.get("node")).map((a) => ({
            ...a,
            label: a.choices.map((c) => c.label).join(" → ") || "起点",
          })),
        });
      const played = new Set(
        store
          .projectActivity(id)
          .plays.filter((r) => r.version === v)
          .map((r) => r.routeKey),
      );
      return ok({
        routes: enumerateRoutes(g).map((r) => ({
          key: r.key,
          choices: r.choices.map(label),
          ending: r.ending,
          played: played.has(r.key),
        })),
      });
    }
    if (action === "exploration" && !sub) {
      if (method === "GET" && !key) {
        const { rounds, preferences, favorites } = store.readExploration(id);
        return ok({ rounds, preferences, favorites });
      }
      if (method === "POST" && key) {
        if (body.model !== undefined) checkModel(body.model);
        if (key === "propose" && projectRunning(id))
          throw new RequestError(409, "导演正在改稿，请等当前运行结束再送审");
        const { explore, ExplorationError } = exploration;
        try {
          return ok(await explore(p, key, body));
        } catch (error) {
          if (error instanceof ExplorationError)
            throw new RequestError(error.status, error.message);
          throw error;
        }
      }
    }
    if (action === "threads" && method === "GET" && key && !sub) {
      let threadId;
      try {
        threadId = decodeURIComponent(key);
      } catch {
        throw new RequestError(400, "对话编号无效");
      }
      checkThread(id, threadId);
      return ok(await (await director()).threadState(p, threadId));
    }
    if (
      action === "runs" &&
      method === "POST" &&
      (!key || key === "resume") &&
      !sub
    ) {
      checkThread(id, body.threadId);
      checkModel(body.model);
      if (key === "resume") {
        requireInput(
          ["apply", "revise", "discard"].includes(body.decision),
          "请选择如何处理变更单",
        );
        requireInput(
          body.patchId === undefined || string(body.patchId),
          "变更单编号无效",
        );
        requireInput(body.note === undefined || typeof body.note === "string");
        requireInput(
          body.ackConflicts === undefined ||
            (Array.isArray(body.ackConflicts) &&
              body.ackConflicts.every(string)),
        );
      } else {
        requireInput(string(body.message), "请填写给导演助手的意见");
        requireInput(
          body.selectedNodeId == null || string(body.selectedNodeId),
        );
      }
      const runtime = await director();
      if (runtime.threadRunning(body.threadId))
        throw new RequestError(409, "对话正在运行");
      const start =
        key === "resume" ? runtime.resumeDirector : runtime.runDirector;
      const trace = workbenchTrace(body);
      await streamRun(
        res,
        start({ ...body, projectId: id, captureModelIO: Boolean(trace) }),
        trace,
      );
      return;
    }
    if (method === "POST" && action === "pipeline" && !key) {
      const { stage, notes, nodeIds, model } = body;
      requireInput(
        ["evidence", "plan1", "plan2", "draft"].includes(stage),
        "生成阶段无效",
      );
      checkModel(model);
      requireInput(
        notes === undefined ||
          (Array.isArray(notes) &&
            notes.every(
              (n) => object(n) && string(n.target) && string(n.text),
            )),
        "意见格式无效",
      );
      requireInput(
        nodeIds === undefined ||
          (Array.isArray(nodeIds) && nodeIds.length && nodeIds.every(string)),
        "待写节点无效",
      );
      const input = { projectId: id, model };
      const events =
        stage === "evidence"
          ? pipeline.runEvidence(input)
          : stage === "draft"
            ? pipeline.runDraft({ ...input, nodeIds })
            : pipeline.runPlan({
                ...input,
                round: stage === "plan1" ? 1 : 2,
                notes,
              });
      await streamRun(res, events);
      return;
    }
    if (method === "POST" && action === "manual")
      return ok(store.commitManual(id, body.base_version, body.ops));
    if (method === "POST" && action === "acks") {
      requireInput(string(body.issueId));
      store.addAck(id, body.issueId);
      return ok({ ok: true });
    }
    if (method === "POST" && action === "plays") {
      requireInput(string(body.routeKey));
      store.addPlay(id, {
        version: version(body.version),
        routeKey: body.routeKey,
      });
      return ok({ ok: true });
    }
    if (method === "PUT" && action === "layout") {
      requireInput(
        object(body.positions) &&
          Object.values(body.positions).every(
            (pos) =>
              object(pos) && Number.isFinite(pos.x) && Number.isFinite(pos.y),
          ),
      );
      store.saveLayout(id, body.positions);
      return ok({ ok: true });
    }
    if (method === "PUT" && action === "production" && key) {
      requireInput(
        p.graph?.nodes.some((n) => n.id === key) &&
          Array.isArray(body.groups) &&
          string(body.textHash) &&
          string(body.routeKey),
      );
      if (version(body.version) !== p.meta.currentVersion)
        throw new RequestError(409, "剧情图已更新，请刷新后重新生成分镜");
      store.saveProduction(id, key, body);
      return ok({ ok: true });
    }
    if (
      action === "facts" &&
      key === "characters" &&
      sub &&
      method === "PATCH"
    ) {
      let character;
      try {
        character = store.updateCharacter(id, sub, body);
      } catch (error) {
        if (error instanceof TypeError)
          throw new RequestError(400, error.message);
        throw error;
      }
      if (!character) throw new RequestError(404, "角色不存在");
      return ok({ character });
    }
    if (action === "fact-proposals" && method === "DELETE" && key && !sub) {
      store.dismissProposal(id, key);
      return ok({ ok: true });
    }
    if (action === "facts" && !sub) {
      const existing = key && p.facts.facts.find((f) => f.id === key);
      if (key && !existing) throw new RequestError(404, "设定不存在");
      if ((!key && method === "POST") || (key && method === "PATCH")) {
        const { replaceConflict, proposalId, ...changes } = body;
        let fact = { ...existing, ...changes };
        if (proposalId) {
          const proposal = store
            .factProposals(id)
            .find((row) => row.id === proposalId);
          if (!proposal || key) throw new RequestError(409, "外部提议已处理");
          fact = {
            text: proposal.text,
            scope: proposal.scope,
            status: proposal.status,
            source: { type: "manual" },
          };
        }
        factInput(fact);
        const other = conflictingFact(id, fact, key);
        if (other && !isDeepStrictEqual(replaceConflict, other))
          throw new RequestError(409, "与已有设定冲突", {
            conflictWith: other.id,
            existingFact: other,
          });
        if (!other && replaceConflict)
          throw new RequestError(409, "设定已更新，请刷新");
        const alreadySaved =
          proposalId &&
          p.facts.facts.find(
            (row) =>
              row.text === fact.text &&
              row.status === fact.status &&
              JSON.stringify(row.scope) === JSON.stringify(fact.scope),
          );
        let saved;
        if (other)
          saved = store.resolveFactConflict(
            id,
            key || other.id,
            other.id,
            fact,
          );
        else if (alreadySaved) saved = alreadySaved;
        else
          saved = key
            ? store.updateFact(id, key, changes)
            : store.addFact(id, fact);
        if (proposalId) store.dismissProposal(id, proposalId);
        return ok({ fact: saved });
      }
      if (key && method === "DELETE") {
        store.removeFact(id, key);
        return ok({ ok: true });
      }
    }
    if (method === "PUT" && ["evidence", "plan"].includes(action)) {
      const current = p[action], expected = req.headers["if-match"];
      const currentTag = store.draftTag(current);
      if (expected !== undefined && expected !== currentTag)
        throw new RequestError(409, "其他窗口已更新草稿，已载入最新内容。请重新填写本次修改。", {
          code: "draft_conflict", current, draftTag: currentTag,
        });
      if (isDeepStrictEqual(body, current))
        return ok({ [action]: current, draftTag: currentTag });
      if (p.meta.currentVersion)
        throw new RequestError(409, "剧情图已生成，修改请在导演助手里提出");
      if (action === "evidence" && p.evidence?.confirmed)
        throw new RequestError(409, "梳理结果已确认");
      if (
        action === "plan" &&
        (p.plan?.round2?.confirmed ||
          (p.plan?.round1?.confirmed &&
            (!body.round2 || !isDeepStrictEqual(body.round1, p.plan.round1))))
      )
        throw new RequestError(409, "方案已更新，请刷新后重试");
      const value =
        action === "plan"
          ? checkedPlan(body, p.meta.loveInterests)
          : checkedEvidence(body, store.sourceLines(id));
      if (action === "evidence") value.confirmed = false;
      else {
        if (!p.evidence?.confirmed)
          throw new RequestError(409, "请先确认梳理结果");
        if (value.round2 && !p.plan?.round1.confirmed)
          throw new RequestError(409, "请先确认故事基准");
        if (p.plan?.round1.confirmed) value.round1 = p.plan.round1;
        else value.round1.confirmed = false;
        if (value.round2) value.round2.confirmed = false;
      }
      store.putDraft(id, action, value);
      return ok({ [action]: value, draftTag: store.draftTag(value) });
    }
    if (method === "POST" && action === "confirm") {
      requireInput(["evidence", "plan1", "plan2"].includes(body.what));
      const isEvidence = body.what === "evidence";
      const saved = isEvidence
        ? p.evidence
        : p.plan?.[body.what === "plan1" ? "round1" : "round2"];
      const stages = ["uploaded", "evidence", "plan1", "plan2", "graph"];
      if (
        p.meta.currentVersion ||
        (saved?.confirmed &&
          stages.indexOf(p.meta.stage) >= stages.indexOf(body.what))
      )
        return ok({ stage: p.meta.stage });
      if (!isEvidence && !p.evidence?.confirmed)
        throw new RequestError(409, "请先确认梳理结果");
      if (body.what === "plan2" && !p.plan?.round1.confirmed)
        throw new RequestError(409, "请先确认故事基准");
      requireInput(isEvidence ? p.evidence : p.plan, "请先保存草稿");
      const value = isEvidence
        ? checkedEvidence(p.evidence, store.sourceLines(id))
        : checkedPlan(p.plan, p.meta.loveInterests);
      const round = isEvidence
        ? value
        : value[body.what === "plan1" ? "round1" : "round2"];
      requireInput(round, "请先保存该轮方案");
      const invalid = invalidRows(round);
      if (invalid.length)
        throw new RequestError(422, "还有无效条目", { invalid });
      return ok({ stage: store.confirmStage(id, body.what, value) });
    }
    if (method === "POST" && action === "replay-patch") {
      if (p.pendingPatch?.source === "exploration")
        throw new RequestError(409, "请先处理待确认的支线变更单");
      if (id !== "otome-demo" || p.meta.currentVersion !== 1)
        throw new RequestError(
          409,
          "回放示例只能在样本项目的 V1 上演示，可点『重置样本』",
        );
      const result = previewPatch(
        id,
        { request: body.request, ops: body.ops, base_version: 1 },
        { source: "replay" },
      );
      if (!result.ok)
        throw new RequestError(422, "回放变更单无法应用", {
          code: result.error,
        });
      return ok({ patch: result.patch });
    }
    if (method === "POST" && action === "patches" && /^p-\d+$/.test(key)) {
      const patch = store.getPatch(id, key);
      if ((patch.source === "exploration" || body.draftId !== undefined) &&
          (patch.draftId !== body.draftId || p.meta.createdAt !== body.createdAt))
        throw new store.CommitError("not_pending");
      if (patch.source === "agent" && patch.thread_id)
        throw new RequestError(409, "请在对应对话中确认导演助手的变更单");
      if (sub === "discard") {
        if (patch.status !== "pending")
          throw new store.CommitError("not_pending");
        store.setPatchStatus(id, key, "discarded");
        return ok({ ok: true });
      }
      if (sub === "commit") {
        if (body.ackConflicts !== undefined)
          requireInput(
            Array.isArray(body.ackConflicts) && body.ackConflicts.every(string),
          );
        const result = store.commitPatch(id, key, body);
        return ok({ ...result, ...buildReport(id, result.version) });
      }
    }
    if (method === "GET" && action === "runs" && key && !sub) {
      const events = store.readRun(id, key);
      if (!events.length) throw new RequestError(404, "运行记录不存在");
      return ok({ events });
    }
    throw new RequestError(404, "接口不存在");
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    if (error instanceof StageInputError)
      return json(res, 400, { error: error.message });
    if (error instanceof RequestError)
      return json(res, error.status, { error: error.message, ...error.extra });
    if (error instanceof store.CommitError && error.code === "facts_changed")
      return json(res, 409, { error: "项目设定已变化，请返回支线探索重新生成试玩稿" });
    if (error instanceof store.CommitError)
      return json(res, 409, {
        error:
          error.code === "not_pending"
            ? "变更单已更新，请刷新对话后重试"
            : "变更单暂时无法提交",
        code: error.code,
        current: error.current,
      });
    if (error instanceof PatchError)
      return json(res, 422, {
        error: "变更单操作无效",
        code: error.code,
        op_index: error.opIndex,
        detail: error.detail,
      });
    if (error.code === "ENOENT")
      return json(res, 404, { error: "项目或记录不存在" });
    return json(res, 500, { error: "未能读取或保存项目" });
  }
}
