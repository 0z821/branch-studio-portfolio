import React, { useState } from "react";
const portraits = { zhixia: "heroine", guyan: "expert", lu: "press" };
const roles = {
  heroine: "女主",
  love_interest: "可攻略角色",
  other: "其他角色",
};
const fields = {
  identity: "身份",
  address: "称呼",
  voice: "口吻",
  wont: "不会做",
  secret: "秘密",
};
const statuses = {
  confirmed: "已确认",
  rejected: "已否决",
  overridden: "已被变更单修改",
};
const sourceLabel = {
  source: "原作",
  plan: "改编方案",
  chat: "对话",
  manual: "手动",
};
export default function Facts({ projectId, server, onRefresh, onClose }) {
  const { characters = [], facts = [] } = server.facts ?? {};
  const [filter, setFilter] = useState(""),
    [edit, setEdit] = useState(null),
    [character, setCharacter] = useState(null),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState(null);
  async function save(path, method, data) {
    try {
      const res = await fetch(
        "/api/projects/" +
          encodeURIComponent(projectId) +
          (path.startsWith("/proposal/")
            ? "/fact-proposals/" + path.slice(10)
            : "/facts" + path),
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: data ? JSON.stringify(data) : undefined,
        },
      );
      if (!res.ok) {
        const body = await res.json();
        if (body.conflictWith) {
          setConflict({
            other: body.existingFact,
            path,
            method,
            data,
          });
          return;
        }
        throw Error(body.message || body.error || "保存失败");
      }
      await onRefresh();
      setEdit(null);
      setCharacter(null);
      setConflict(null);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  const graph = server.graph;
  const scopeText = (s) =>
    s?.type === "node"
      ? (graph?.nodes.find((n) => n.id === s.node)?.data.title ?? s.node)
      : s?.type === "route"
        ? (s.edges ?? [])
            .map((id) => graph?.edges.find((e) => e.id === id)?.label ?? id)
            .join("、")
        : "全局";
  const shown = facts
    .filter((f) => !filter || filter === f.status)
    .sort(
      (a, b) =>
        Number(a.status === "overridden") - Number(b.status === "overridden"),
    );
  return (
    <section
      role="dialog"
      aria-label="项目设定"
      className="o-drawer o-facts"
    >
      <header className="o-tools">
        <h2 className="o-title">项目设定</h2>
        <span className="o-spacer" />
        <button className="o-btn" onClick={onClose}>关闭</button>
      </header>
      {conflict?.other && (
        <section role="alert" className="o-card">
          <h3>冲突待处理</h3>
          <p>
            {conflict.other.text} · {statuses[conflict.other.status]} · {scopeText(conflict.other.scope)}
          </p>
          <button
            className="o-btn"
            onClick={() => {
              setConflict(null);
              setEdit(null);
            }}
          >
            保留原设定
          </button>
          <p>
            {conflict.data.text} · {statuses[conflict.data.status]} · {scopeText(conflict.data.scope)}
          </p>
          <button
            className="o-btn"
            onClick={() =>
              save(conflict.path, conflict.method, {
                ...conflict.data,
                replaceConflict: conflict.other,
              })
            }
          >
            保留本次设定
          </button>
        </section>
      )}
      {characters.map((c) => (
        <article
          key={c.id}
          className="o-char"
          data-c={
            c.role === "heroine"
              ? "me"
              : c.role === "love_interest"
                ? (server.meta.loveInterests.indexOf(c.name) % 4) + 1
                : undefined
          }
        >
          <div className="o-char-head">
            {projectId === "otome-demo" && portraits[c.id] ? (
              <img className="o-portrait" alt="" src={`/otome/${portraits[c.id]}.webp`} />
            ) : (
              <span className="o-char-mono">{c.name.slice(-1)}</span>
            )}
            <strong>{c.name}</strong>
            <small>{roles[c.role]}</small>
            <button className="o-btn" onClick={() => setCharacter({ ...c })}>
              编辑角色
            </button>
          </div>
          {character?.id === c.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save(
                  "/characters/" + c.id,
                  "PATCH",
                  Object.fromEntries(
                    Object.keys(fields).map((key) => [
                      key,
                      character[key] ?? "",
                    ]),
                  ),
                );
              }}
            >
              {Object.entries(fields).map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    className="o-input"
                    value={character[k] ?? ""}
                    onChange={(e) =>
                      setCharacter({ ...character, [k]: e.target.value })
                    }
                  />
                </label>
              ))}
              <button className="o-btn primary">保存角色</button>
            </form>
          ) : (
            <dl>
              {Object.entries(fields).map(([k, label]) => (
                <React.Fragment key={k}>
                  <dt>{label}</dt>
                  <dd>{c[k] || "—"}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}
        </article>
      ))}
      {server.factProposals?.length > 0 && (
        <section>
          <h3>外部提议</h3>
          {server.factProposals.map((p) => (
            <div className="o-fact" key={p.id}>
              <span>
                {p.text} · {statuses[p.status]} · {scopeText(p.scope)}
              </span>
              <button
                className="o-btn"
                onClick={() => save("", "POST", { ...p, proposalId: p.id })}
              >
                记入设定
              </button>
              <button
                className="o-btn"
                onClick={() =>
                  save("/proposal/" + encodeURIComponent(p.id), "DELETE")
                }
              >
                忽略
              </button>
            </div>
          ))}
        </section>
      )}
      <h3>编剧决定</h3>
      <select
        aria-label="筛选设定状态"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      >
        <option value="">全部状态</option>
        {Object.entries(statuses).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <button
        className="o-btn"
        onClick={() =>
          setEdit({
            text: "",
            status: "confirmed",
            scope: { type: "global" },
            source: { type: "manual" },
          })
        }
      >
        新增设定
      </button>
      {shown.map((f) => (
        <div key={f.id} className={"o-fact " + f.status}>
          <span className="id">{f.id}</span>
          <div>
            <span className="txt">{f.text}</span>
            <p>
              {statuses[f.status]} · {scopeText(f.scope)} ·{" "}
              {sourceLabel[f.source?.type]}
            </p>
          </div>
          <button className="o-btn" onClick={() => setEdit({ ...f })}>
            编辑
          </button>
        </div>
      ))}
      {edit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(
              edit.id ? "/" + edit.id : "",
              edit.id ? "PATCH" : "POST",
              edit,
            );
          }}
        >
          <label>
            设定内容
            <textarea
              required
              className="o-input"
              value={edit.text}
              onChange={(e) => setEdit({ ...edit, text: e.target.value })}
            />
          </label>
          <label>
            状态
            <select
              value={edit.status}
              onChange={(e) => setEdit({ ...edit, status: e.target.value })}
            >
              {Object.entries(statuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            范围
            <select
              value={edit.scope.type}
              onChange={(e) =>
                setEdit({
                  ...edit,
                  scope: {
                    type: e.target.value,
                    ...(e.target.value === "route"
                      ? { edges: [] }
                      : e.target.value === "node"
                        ? { node: graph?.nodes[0]?.id }
                        : {}),
                  },
                })
              }
            >
              <option value="global">全局</option>
              <option value="route">走过选项的路线</option>
              <option value="node">某个节点</option>
            </select>
          </label>
          {edit.scope.type === "node" && (
            <select
              aria-label="范围节点"
              value={edit.scope.node}
              onChange={(e) =>
                setEdit({
                  ...edit,
                  scope: { type: "node", node: e.target.value },
                })
              }
            >
              {graph?.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.data.title}
                </option>
              ))}
            </select>
          )}
          {edit.scope.type === "route" &&
            graph?.edges
              .filter((e) => e.data.kind === "option")
              .map((edge) => (
                <label key={edge.id}>
                  <input
                    type="checkbox"
                    checked={edit.scope.edges.includes(edge.id)}
                    onChange={(e) =>
                      setEdit({
                        ...edit,
                        scope: {
                          type: "route",
                          edges: e.target.checked
                            ? [...edit.scope.edges, edge.id]
                            : edit.scope.edges.filter((id) => id !== edge.id),
                        },
                      })
                    }
                  />
                  {edge.label}
                </label>
              ))}
          {edit.id && server.factNodes?.[edit.id]?.length > 0 && (
            <p>
              受影响的节点：
              {server.factNodes[edit.id]
                .map((id) => graph.nodes.find((n) => n.id === id)?.data.title)
                .join("、")}
            </p>
          )}
          <button className="o-btn primary">保存设定</button>{" "}
          <button type="button" className="o-btn" onClick={() => setEdit(null)}>
            取消
          </button>
          {edit.id && (
            <button
              type="button"
              className="o-btn"
              onClick={() =>
                window.confirm("删除这条设定？") &&
                save("/" + edit.id, "DELETE")
              }
            >
              删除设定
            </button>
          )}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
