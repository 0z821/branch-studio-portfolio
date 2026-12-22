import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import {
  applyPatch,
  summarizePatch,
  GraphSchema,
  PatchError,
} from "./kernel/story.mjs";
import { enumerateRoutes } from "./kernel/replay.mjs";
import { checkGraph } from "./kernel/check.mjs";

const data = fileURLToPath(new URL("./data/", import.meta.url));
const now = () => new Date().toISOString();
function component(id) {
  if (
    typeof id !== "string" ||
    !id ||
    /[/\\\x00]/.test(id) ||
    id === "." ||
    id === ".."
  )
    throw new Error("Invalid file identifier");
  return id;
}
const location = (id, name = "") =>
  path.join(
    process.env.OTOME_DATA_DIR || data,
    "projects",
    component(id),
    name,
  );
function atomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, content, { flag: "wx" });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
const read = (id, name) =>
  JSON.parse(fs.readFileSync(location(id, name), "utf8"));
const write = (id, name, value) =>
  atomic(location(id, name), JSON.stringify(value, null, 2) + "\n");
const snapshot = (version) => {
  if (!Number.isSafeInteger(version) || version < 1)
    throw new Error("Invalid graph version");
  return "versions/v" + version + ".json";
};
function recordFor(graph, request, patchId, summary) {
  const routes = enumerateRoutes(graph);
  return {
    version: graph.graphVersion,
    at: now(),
    request,
    patchId,
    summary,
    counts: {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      routes: routes.length,
      endings: new Set(routes.map((route) => route.ending).filter(Boolean))
        .size,
    },
  };
}
function initialize(
  id,
  { title, source, heroine, loveInterests, keep },
  directory = location(id),
) {
  const put = (name, value) =>
    atomic(path.join(directory, name), JSON.stringify(value, null, 2) + "\n");
  const meta = {
    id,
    title,
    pack: "otome",
    createdAt: now(),
    currentVersion: 0,
    heroine,
    loveInterests,
    keep,
    stage: "uploaded",
  };
  for (const dir of ["patches", "versions", "runs"])
    fs.mkdirSync(path.join(directory, dir), { recursive: true });
  atomic(path.join(directory, "source.txt"), source);
  put("meta.json", meta);
  put("facts.json", { nextId: 1, characters: [], facts: [] });
  for (const [name, value] of Object.entries({
    versions: [],
    acks: [],
    production: {},
    plays: [],
    evidence: null,
    plan: null,
  }))
    put(name + ".json", value);
  return meta;
}
export function createProject(input) {
  let timestamp = Date.now();
  let id = "p-" + timestamp.toString(36);
  while (fs.existsSync(location(id))) id = "p-" + (++timestamp).toString(36);
  const destination = location(id);
  const projects = path.dirname(destination);
  fs.mkdirSync(projects, { recursive: true });
  const temporary = fs.mkdtempSync(
    path.join(path.dirname(projects), ".creating-"),
  );
  try {
    const meta = initialize(id, input, temporary);
    fs.renameSync(temporary, destination);
    return meta;
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}
export function createSampleProject() {
  const id = "otome-demo";
  const sample = (name) =>
    fs.readFileSync(path.join(data, "sample", name), "utf8");
  const graph = JSON.parse(sample("graph-v1.json"));
  const facts = JSON.parse(sample("facts.json"));
  fs.rmSync(location(id), { recursive: true, force: true });
  initialize(id, {
    title: graph.title,
    source: sample("source.txt"),
    heroine: facts.characters.find((c) => c.role === "heroine").name,
    loveInterests: facts.characters
      .filter((c) => c.role === "love_interest")
      .map((c) => c.name),
    keep: [],
  });
  for (const file of ["evidence.json", "plan.json", "facts.json"])
    atomic(location(id, file), sample(file));
  saveGraphV1(id, graph);
  return read(id, "meta.json");
}
export function loadGraph(id, version = read(id, "meta.json").currentVersion) {
  return version === 0 ? null : read(id, snapshot(version));
}
function patches(id) {
  return fs
    .readdirSync(location(id, "patches"))
    .filter((f) => /^p-\d+\.json$/.test(f))
    .map((f) => f.slice(0, -5));
}
export function pendingPatch(id) {
  const keys = patches(id);
  if (!keys.length) return null;
  // Creating a newer patch supersedes every older patch, even if its writer
  // hasn't yet updated the status of the previous file.
  const latest = keys.reduce((a, b) =>
    Number(a.slice(2)) > Number(b.slice(2)) ? a : b,
  );
  const patch = getPatch(id, latest);
  return patch.status === "pending" ? patch : null;
}

export function loadProject(id) {
  repair(id);
  return {
    meta: read(id, "meta.json"),
    graph: loadGraph(id),
    versions: read(id, "versions.json"),
    facts: read(id, "facts.json"),
    evidence: read(id, "evidence.json"),
    plan: read(id, "plan.json"),
    acks: read(id, "acks.json"),
    pendingPatch: pendingPatch(id),
  };
}
export function draftTag(value) {
  return '"' + createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex") + '"';
}
// 探索草稿独立于版本、导演对话、设定与待确认单。旧项目首次探索时才建文件。
export function readExploration(id) {
  return fs.existsSync(location(id, "exploration.json"))
    ? read(id, "exploration.json")
    : { rounds: [], favorites: [], drafts: {}, preferences: "" };
}
export function saveExploration(id, state) {
  write(id, "exploration.json", state);
}
export function sourceLines(id) {
  const lines = fs
    .readFileSync(location(id, "source.txt"), "utf8")
    .split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}
function stage(id, value) {
  write(id, "meta.json", { ...read(id, "meta.json"), stage: value });
}
export function saveEvidence(id, evidence) {
  write(id, "evidence.json", evidence);
  stage(id, "evidence");
}
export function savePlan(id, plan) {
  write(id, "plan.json", plan);
  stage(id, plan.round2 ? "plan2" : "plan1");
}
export function saveGraphV1(id, graph) {
  repair(id);
  const meta = read(id, "meta.json");
  if (meta.currentVersion !== 0) throw new Error("V1 already exists");
  const initial = { ...graph, graphVersion: 1 };
  GraphSchema.parse(initial);
  const summary = summarizePatch(initial, initial, {
    nodes: new Set(),
    edges: new Set(),
  });
  const record = recordFor(initial, "初始版本", null, summary);
  const journal = { version: 1, record, overrideFacts: [] };
  write(id, "commit.json", journal);
  write(id, snapshot(1), initial);
  finish(id, journal);
  fs.unlinkSync(location(id, "commit.json"));
}
export function listFacts(id, filter = {}) {
  return read(id, "facts.json").facts.filter((f) =>
    Object.entries(filter).every(
      ([key, value]) => JSON.stringify(f[key]) === JSON.stringify(value),
    ),
  );
}
export function addFact(id, fact) {
  const doc = read(id, "facts.json");
  const added = {
    status: "confirmed",
    scope: { type: "global" },
    source: { type: "manual" },
    ...fact,
    id: "F" + doc.nextId++,
    at: fact.at ?? now(),
  };
  doc.facts.push(added);
  write(id, "facts.json", doc);
  return added;
}
export function updateFact(id, factId, patch) {
  const doc = read(id, "facts.json"),
    fact = doc.facts.find((f) => f.id === factId);
  if (!fact) throw new Error("Unknown fact");
  Object.assign(fact, patch, { id: factId });
  write(id, "facts.json", doc);
  return fact;
}
export function resolveFactConflict(id, keptId, replacedId, fact) {
  const doc = read(id, "facts.json");
  const kept = doc.facts.find((f) => f.id === keptId);
  if (keptId !== replacedId)
    doc.facts = doc.facts.filter((f) => f.id !== replacedId);
  Object.assign(kept, fact, { id: keptId });
  write(id, "facts.json", doc);
  return kept;
}

export function factProposals(id) {
  try {
    return read(id, "fact-proposals.json");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export function saveFactProposal(id, { id: proposalId, text, status, scope }) {
  const row = { id: component(proposalId), text, status, scope };
  const proposals = factProposals(id);
  const existing = proposals.find((proposal) => proposal.id === row.id);
  if (existing) return existing;
  write(id, "fact-proposals.json", [...proposals, row]);
  return row;
}

export function dismissProposal(id, key) {
  write(
    id,
    "fact-proposals.json",
    factProposals(id).filter((p) => p.id !== key),
  );
}

export function updateCharacter(id, characterId, patch) {
  const doc = read(id, "facts.json");
  const character = doc.characters.find((c) => c.id === characterId);
  if (!character) return null;
  const editable = ["identity", "address", "voice", "wont", "secret"];
  if (
    !Object.keys(patch).length ||
    !Object.entries(patch).every(
      ([k, v]) => editable.includes(k) && typeof v === "string",
    )
  )
    throw new TypeError("角色卡字段无效");
  Object.assign(character, patch);
  write(id, "facts.json", doc);
  return character;
}
export function removeFact(id, factId) {
  const doc = read(id, "facts.json");
  doc.facts = doc.facts.filter((f) => f.id !== factId);
  write(id, "facts.json", doc);
}
const patchFile = (key) => "patches/" + component(key) + ".json";
export function getPatch(id, key) {
  return read(id, patchFile(key));
}
export function setPatchStatus(id, key, status) {
  write(id, patchFile(key), { ...getPatch(id, key), status });
}
function validIssues(issues) {
  return (
    Array.isArray(issues) &&
    issues.every(
      (issue) =>
        issue &&
        ["block", "warn"].includes(issue.level) &&
        (issue.factId === undefined ||
          (typeof issue.factId === "string" && issue.factId.length > 0)) &&
        (issue.code !== "fact_conflict" ||
          (issue.level === "block" && issue.factId)),
    )
  );
}

// Publishing a higher sequence number commits the replacement. Any earlier
// pending file is stale, even if the process died before updating its status.
function recoverPending(id) {
  const keys = patches(id);
  const latest = keys.reduce((n, k) => Math.max(n, Number(k.slice(2))), 0);
  for (const key of keys) {
    if (Number(key.slice(2)) < latest && getPatch(id, key).status === "pending")
      setPatchStatus(id, key, "superseded");
  }
}
export function savePendingPatch(id, patch, preview) {
  if (!validIssues(preview?.issues))
    throw new PatchError("bad_shape", null, "Invalid preview issues");
  const keys = patches(id),
    seq = keys.reduce((n, k) => Math.max(n, Number(k.slice(2))), 0) + 1;
  const key = "p-" + String(seq).padStart(4, "0");
  const { idMap, summary, impact, issues } = preview;
  write(id, patchFile(key), {
    thread_id: null,
    run_id: null,
    source: "agent",
    ...patch,
    patch_id: key,
    created_at: now(),
    status: "pending",
    preview: { idMap, summary, impact, issues },
  });
  recoverPending(id);
  return key;
}
export function addPreviewIssues(id, key, issues) {
  const patch = getPatch(id, key);
  if (patch.status !== "pending") throw new CommitError("not_pending");
  const keyOf = (i) =>
    i.quote && i.basis ? JSON.stringify([i.nodeId, i.quote, i.basis]) : i.id;
  const seen = new Set(patch.preview.issues.map(keyOf));
  for (const issue of issues)
    if (!seen.has(keyOf(issue))) {
      patch.preview.issues.push(issue);
      seen.add(keyOf(issue));
    }
  write(id, patchFile(key), patch);
}
export class CommitError extends Error {
  constructor(code, current) {
    super(code);
    this.name = "CommitError";
    this.code = code;
    if (current !== undefined) this.current = current;
  }
}
function finish(id, { version, record, overrideFacts }) {
  const records = read(id, "versions.json");
  if (!records.some((r) => r.version === version))
    write(id, "versions.json", [...records, record]);
  if (overrideFacts.length) {
    const doc = read(id, "facts.json");
    for (const fact of doc.facts)
      if (overrideFacts.includes(fact.id) && fact.status !== "overridden")
        Object.assign(fact, {
          status: "overridden",
          overriddenBy: record.patchId,
        });
    write(id, "facts.json", doc);
  }
  const meta = read(id, "meta.json");
  if (meta.currentVersion < version)
    write(id, "meta.json", {
      ...meta,
      currentVersion: version,
      ...(version === 1 ? { stage: "graph" } : {}),
    });
  if (record.patchId) setPatchStatus(id, record.patchId, "applied");
}
export function repair(id) {
  recoverPending(id);
  const log = location(id, "commit.json");
  if (fs.existsSync(log)) {
    const journal = read(id, "commit.json");
    if (fs.existsSync(location(id, snapshot(journal.version))))
      finish(id, journal);
    fs.unlinkSync(log);
    return;
  }
  let version = read(id, "meta.json").currentVersion + 1;
  while (fs.existsSync(location(id, snapshot(version)))) {
    const graph = loadGraph(id, version),
      old = version === 1 ? graph : loadGraph(id, version - 1);
    const touched = {
      nodes: new Set(old.nodes.map((n) => n.id)),
      edges: new Set(old.edges.map((e) => e.id)),
    };
    const record = recordFor(
      graph,
      version === 1 ? "初始版本" : "中断后恢复",
      null,
      summarizePatch(old, graph, touched),
    );
    finish(id, { version, record, overrideFacts: [] });
    version++;
  }
}
function commit(id, old, result, request, patchId, overrideFacts) {
  const graph = result.graph,
    version = old.graphVersion + 1;
  graph.graphVersion = version;
  const record = recordFor(
    graph,
    request,
    patchId,
    summarizePatch(old, graph, result.touched),
  );
  const journal = { version, record, overrideFacts };
  write(id, "commit.json", journal);
  write(id, snapshot(version), graph);
  finish(id, journal);
  fs.unlinkSync(location(id, "commit.json"));
  return version;
}
export function commitPatch(id, key, { ackConflicts = [] } = {}) {
  repair(id);
  const patch = getPatch(id, key),
    current = read(id, "meta.json").currentVersion;
  if (patch.status === "applied")
    return {
      version: read(id, "versions.json").find((r) => r.patchId === key).version,
      already: true,
    };
  if (patch.status !== "pending") throw new CommitError("not_pending");
  if (patch.base_version !== current) {
    setPatchStatus(id, key, "expired");
    throw new CommitError("expired", current);
  }
  if (patch.source === "exploration" && patch.factsTag !== draftTag(read(id, "facts.json"))) {
    setPatchStatus(id, key, "expired");
    throw new CommitError("facts_changed");
  }
  if (!validIssues(patch.preview?.issues)) throw new CommitError("blocked");
  const old = loadGraph(id, current),
    result = applyPatch(old, patch);
  const existing = new Set(
    checkGraph(old)
      .filter((i) => i.level === "block")
      .map((i) => i.id),
  );
  if (
    checkGraph(result.graph).some(
      (i) => i.level === "block" && !existing.has(i.id),
    )
  )
    throw new CommitError("blocked");
  const conflicts = new Set(
    patch.preview.issues
      .filter((i) => i.level === "block" && i.factId)
      .map((i) => i.factId),
  );
  const overrideFacts = listFacts(id)
    .filter((f) => conflicts.has(f.id) && f.status === "confirmed")
    .map((f) => f.id);
  if (overrideFacts.some((f) => !ackConflicts.includes(f)))
    throw new CommitError("blocked");
  return {
    version: commit(id, old, result, patch.request, key, overrideFacts),
    already: false,
  };
}
export function commitManual(id, baseVersion, ops) {
  repair(id);
  const current = read(id, "meta.json").currentVersion;
  if (baseVersion !== current) throw new CommitError("expired", current);
  const old = loadGraph(id, current),
    request = "手动编辑";
  const result = applyPatch(old, { base_version: baseVersion, request, ops });
  return { version: commit(id, old, result, request, null, []) };
}
// 提示词正文按指纹存档，整个数据目录共用一份。同样的正文只存一次，运行记录里只留版本号。
const promptArchive = (version) =>
  path.join(
    process.env.OTOME_DATA_DIR || data,
    "prompts",
    component(version) + ".md",
  );
export function archivePrompt(version, text) {
  const file = promptArchive(version);
  if (fs.existsSync(file)) return file;
  atomic(file, text);
  return file;
}
export function readArchivedPrompt(version) {
  const file = promptArchive(version);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}
export function appendRunEvent(id, runId, event) {
  const file = location(id, "runs/" + component(runId) + ".jsonl");
  atomic(
    file,
    (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "") +
      JSON.stringify(event) +
      "\n",
  );
}
export function readRun(id, runId) {
  const file = location(id, "runs/" + component(runId) + ".jsonl");
  return fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
}
export function readThreadEvents(id, threadId) {
  return fs
    .readdirSync(location(id, "runs"))
    .filter((name) => name.endsWith(".jsonl"))
    .map((name) => readRun(id, name.slice(0, -6)))
    .filter((events) => events[0]?.threadId === threadId)
    .sort((a, b) => a[0].t.localeCompare(b[0].t))
    .flat();
}
export function saveLayout(id, positions) {
  const graph = loadGraph(id);
  for (const node of graph.nodes)
    if (Object.hasOwn(positions, node.id)) node.position = positions[node.id];
  write(id, snapshot(graph.graphVersion), graph);
}
export function saveProduction(id, nodeId, entry) {
  write(id, "production.json", {
    ...read(id, "production.json"),
    [nodeId]: entry,
  });
}
export function addPlay(id, { version, routeKey }) {
  write(id, "plays.json", [
    ...read(id, "plays.json"),
    { version, routeKey, at: now() },
  ]);
}
export function addAck(id, issueId) {
  const acks = read(id, "acks.json");
  if (!acks.includes(issueId)) write(id, "acks.json", [...acks, issueId]);
}

export function listProjects() {
  const dir = path.join(process.env.OTOME_DATA_DIR || data, "projects");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isDirectory())
    .flatMap((f) => {
      let meta;
      try {
        meta = read(f.name, "meta.json");
      } catch {
        // Another project can still be listed if this directory is incomplete.
        return [];
      }
      if (meta?.id !== f.name || typeof meta.createdAt !== "string") return [];
      const { id, title, stage, currentVersion, createdAt } = meta;
      return [{ id, title, stage, currentVersion, createdAt }];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function projectActivity(id) {
  return {
    production: read(id, "production.json"),
    plays: read(id, "plays.json"),
  };
}
export function putDraft(id, what, value) {
  if (!["evidence", "plan"].includes(what)) throw new Error("未知的草稿");
  write(id, what + ".json", value);
}
export function reopenPlan2(id, plan) {
  if (read(id, "meta.json").currentVersion) throw new Error("剧情图已生成");
  write(id, "plan.json", {
    ...plan,
    round2: { ...plan.round2, confirmed: false },
  });
  stage(id, "plan1");
}
export function confirmStage(id, what, value) {
  const meta = read(id, "meta.json");
  if (what === "evidence") {
    const facts = read(id, "facts.json");
    let maxId = facts.characters.reduce(
      (max, c) => Math.max(max, Number(/^c(\d+)$/.exec(c.id)?.[1] ?? 0)),
      0,
    );
    for (const c of value.characters) {
      const existing = facts.characters.find((card) => card.name === c.name);
      const role =
        c.name === meta.heroine
          ? "heroine"
          : meta.loveInterests.includes(c.name)
            ? "love_interest"
            : "other";
      if (existing) {
        Object.assign(existing, { role, source: c.lines });
      } else {
        facts.characters.push({
          id: "c" + ++maxId,
          name: c.name,
          identity: c.identity,
          voice: c.voice,
          address: c.relation,
          role,
          source: c.lines,
          wont: "",
          secret: "",
        });
      }
    }
    write(id, "facts.json", facts);
    write(id, "evidence.json", { ...value, confirmed: true });
  } else {
    if (what === "plan1") {
      const facts = read(id, "facts.json");
      for (const row of value.round1.fixed.filter((r) => r.checked !== false)) {
        if (
          !facts.facts.some(
            (f) => f.source?.type === "plan" && f.text === row.text,
          )
        ) {
          facts.facts.push({
            id: "F" + facts.nextId++,
            text: row.text,
            status: "confirmed",
            scope: { type: "global" },
            source: { type: "plan", round: 1 },
            at: now(),
          });
        }
      }
      write(id, "facts.json", facts);
    }
    value[what === "plan1" ? "round1" : "round2"].confirmed = true;
    write(id, "plan.json", value);
  }
  const stages = ["uploaded", "evidence", "plan1", "plan2", "graph"];
  const next =
    stages[Math.max(stages.indexOf(meta.stage), stages.indexOf(what))];
  stage(id, next);
  return next;
}

export function factNodes(id, project) {
  const existing = new Set(project.graph?.nodes.map((n) => n.id));
  const byFact = new Map();
  for (const version of project.versions) {
    if (!version.patchId) continue;
    const patch = getPatch(id, version.patchId);
    for (const factId of patch.cites ?? []) {
      if (!byFact.has(factId)) byFact.set(factId, new Set());
      for (const node of [
        ...version.summary.changedNodes,
        ...version.summary.addedNodes,
      ])
        if (existing.has(node)) byFact.get(factId).add(node);
    }
  }
  return Object.fromEntries([...byFact].map(([id, nodes]) => [id, [...nodes]]));
}
