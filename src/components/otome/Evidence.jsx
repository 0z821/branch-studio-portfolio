import React, { useEffect, useState } from "react";
import { BookOpen, FilePlus2, ScanLine } from "lucide-react";
import { useDraft } from "./useDraft.jsx";
const tables = {
  events: "事件",
  causes: "因果",
  knowledge: "知情",
  characters: "角色",
};
export function Upload({ initial, onCreate, onClose }) {
  const [form, setForm] = useState({
    title: initial.meta.title,
    source: Array.isArray(initial.source)
      ? initial.source.join("\n")
      : initial.source,
    heroine: initial.meta.heroine,
    loveInterests: initial.meta.loveInterests.join("、"),
    keep: initial.meta.keep.join("\n"),
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <dialog
      open
      className="o-form-dialog o-upload"
      aria-label="从原作开始一个新项目"
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!form.source.includes(form.heroine.trim())) {
            setError("原文中没有找到『" + form.heroine + "』，请检查角色名");
            return;
          }
          if (!form.loveInterests.split(/[、，,\n]/).some((s) => s.trim())) {
            setError("请填写至少一位可攻略男主");
            return;
          }
          setBusy(true);
          try {
            await onCreate({
              ...form,
              loveInterests: form.loveInterests
                .split(/[、，,\n]/)
                .map((x) => x.trim())
                .filter(Boolean),
              keep: form.keep
                .split("\n")
                .map((x) => x.trim())
                .filter(Boolean),
            });
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 className="o-title">从原作开始一个新项目</h2>
        <label>
          上传原文
          <input
            type="file"
            accept=".txt,.md,.markdown,text/plain,text/markdown"
            onChange={async (e) => {
              const file = e.target.files[0];
              if (!file) return;
              try {
                if (!/\.(?:txt|md|markdown)$/i.test(file.name))
                  throw Error("请上传 UTF-8 的 TXT 或 Markdown 文件");
                const source = new TextDecoder("utf-8", { fatal: true }).decode(
                  await file.arrayBuffer(),
                );
                setForm((old) => ({ ...old, source }));
                setError("");
              } catch (err) {
                setError(err.message);
              }
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {Object.entries({
          title: "项目名称",
          source: "原文",
          heroine: "女主",
          loveInterests: "可攻略角色",
          keep: "必须保留的事实",
        }).map(([k, label]) => (
          <label
            key={k}
            className={
              k === "heroine" || k === "loveInterests" ? "o-cast-field" : ""
            }
          >
            {label}
            {k === "source" || k === "keep" ? (
              <textarea
                aria-label={label}
                className="o-input"
                rows={k === "source" ? 8 : 2}
                required={k === "source"}
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              />
            ) : (
              <input
                aria-label={label}
                className="o-input"
                required={k !== "loveInterests"}
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              />
            )}
          </label>
        ))}
        <div className="o-tools">
          <button type="submit" className="o-btn primary" disabled={busy}>
            创建项目
          </button>
          <button type="button" className="o-btn" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}
const columns = {
  events: { episode: "集数", text: "事件", lines: "原文行号" },
  causes: { from: "起因事件", to: "结果事件", text: "因果" },
  knowledge: {
    who: "角色",
    what: "知道的事",
    episode: "集数",
    note: "说明",
    lines: "原文行号",
  },
  characters: {
    name: "姓名",
    identity: "身份",
    relation: "与女主的关系",
    voice: "口吻",
    sample_line: "原文台词",
    lines: "原文行号",
  },
};
export default function Evidence({
  projectId,
  server,
  onUpload,
  generateStage,
  pipeline,
  onError,
}) {
  const [tab, setTab] = useState("events"),
    [range, setRange] = useState([]),
    [attempted, setAttempted] = useState(false);
  useEffect(() => {
    if (pipeline?.stage === "evidence") setAttempted(true);
  }, [pipeline?.stage]);
  const [evidence, save] = useDraft(projectId, "evidence", server, onError);
  const locked = !!evidence?.confirmed || !!server.graph;
  const invalid = Object.keys(tables).some((k) =>
    evidence?.[k]?.some((r) => r.invalid),
  );
  function locate(row) {
    const lines =
      row.lines ?? evidence.events?.find((e) => e.id === row.from)?.lines;
    setRange(lines ?? []);
    if (lines)
      document
        .getElementById("o-source-" + lines[0])
        ?.scrollIntoView({ block: "center" });
  }
  function edit(i, field, text) {
    save((draft) => {
      const row = draft[tab][i];
      row[field] =
        field === "lines"
          ? text
            ? text
                .trim()
                .split(/\s*[-–—,，]\s*/)
                .map(Number)
            : null
          : field === "episode" && text
            ? Number(text)
            : text;
      row.edited = true;
    }).catch(() => {});
  }
  return (
    <main className="o-reading">
      <header className="o-stage-heading">
        <h2 className="o-title">
          <BookOpen aria-hidden="true" />
          剧本准备
        </h2>
        <div className="o-tools">
          <select
            aria-label="任务选择"
            value="otome"
            onChange={(e) => {
              if (e.target.value === "interactive") location.assign("/");
            }}
          >
            <option value="interactive">已有互动剧本</option>
            <option value="otome">短剧改编互动影游</option>
          </select>
          <button
            className="o-btn primary"
            disabled={!!pipeline}
            onClick={onUpload}
          >
            <FilePlus2 size={15} aria-hidden="true" />
            从原作开始一个新项目
          </button>
        </div>
      </header>
      <section className="o-manuscript">
        <header className={projectId === "otome-demo" ? "o-gallery" : ""}>
          <h3 className="o-title">{server.meta.title}</h3>
          <span>原文 · {server.source.length} 行</span>
        </header>
        <article aria-label="原作正文">
          {server.source.map((txt, i) => (
            <p
              key={i}
              id={"o-source-" + (i + 1)}
              className={
                "o-line " +
                (/^第.+?集/.test(txt)
                  ? "o-episode "
                  : /^【/.test(txt)
                    ? "o-location "
                    : "") +
                (i + 1 >= range[0] && i + 1 <= range[1] ? "o-highlight" : "")
              }
            >
              <small>{i + 1}</small>
              {txt}
            </p>
          ))}
        </article>
      </section>
      <section className="o-evidence">
        <header className="o-tools">
          <h2 className="o-title">原作梳理</h2>
          {locked && <span className="o-tag ok">已确认</span>}
          {!locked && (
            <button
              className={"o-btn" + (evidence ? "" : " primary")}
              disabled={!!pipeline}
              onClick={() => generateStage("evidence")}
            >
              {attempted || evidence ? "重新梳理" : "梳理原作"}
            </button>
          )}
        </header>
        <div className="o-cast">
          <p>
            视角女主 <strong>{server.meta.heroine}</strong>
          </p>
          <p>
            可攻略角色 <strong>{server.meta.loveInterests.join("、")}</strong>
          </p>
        </div>
        {server.meta.keep?.length > 0 && (
          <p>必须保留 · {server.meta.keep.join("；")}</p>
        )}
        {!evidence && (
          <p className="o-review-prompt">
            梳理后可对照原文，核对事件、因果、角色知情范围和人物关系。
          </p>
        )}
        {evidence && (
          <>
            <nav aria-label="梳理分类">
              {Object.entries(tables).map(([id, label]) => (
                <button
                  aria-pressed={tab === id}
                  key={id}
                  onClick={() => setTab(id)}
                >
                  {label}
                  <small aria-hidden="true">{evidence[id].length}</small>
                </button>
              ))}
            </nav>
            {!evidence[tab].length && (
              <p className="o-review-prompt">暂无{tables[tab]}记录</p>
            )}
            {evidence[tab].map((row, i) => (
              <article
                className={"o-evidence-row" + (row.invalid ? " o-invalid" : "")}
                key={row.id ?? i}
                onClick={() => locate(row)}
              >
                <button className="o-source-link">
                  <b>{row.id || row.name}</b>
                  <ScanLine size={14} aria-hidden="true" />
                  {row.lines?.join("–") ||
                    (tab === "causes" ? row.from : "原文未说明")}
                </button>
                {locked && tab === "events" ? (
                  <p>
                    {row.episode && <small>第 {row.episode} 集</small>}
                    {row.text}
                  </p>
                ) : (
                  Object.entries(columns[tab])
                    .filter(
                      ([key]) =>
                        !locked ||
                        (key !== "lines" &&
                          (key !== "name" || row.id) &&
                          row[key] != null),
                    )
                    .map(([key, label]) => (
                      <label key={key}>
                        {label}
                        {locked ? (
                          <span>{row[key]}</span>
                        ) : (
                          <input
                            key={String(row[key])}
                            aria-label={label}
                            className="o-input"
                            defaultValue={
                              Array.isArray(row[key])
                                ? row[key].join("–")
                                : (row[key] ?? "")
                            }
                            disabled={!!pipeline}
                            onBlur={(e) => {
                              if (e.target.value !== e.target.defaultValue)
                                edit(i, key, e.target.value);
                            }}
                          />
                        )}
                      </label>
                    ))
                )}
                {row.invalid && (
                  <p role="alert">这一行找不到原文依据，请改写或删除</p>
                )}
                {row.edited && <small>已人工修改</small>}
                {!locked && (
                  <button
                    className="o-btn ghost sm"
                    disabled={!!pipeline}
                    onClick={() =>
                      save((d) => d[tab].splice(i, 1)).catch(() => {})
                    }
                  >
                    删除
                  </button>
                )}
              </article>
            ))}
            {!locked && (
              <button
                className="o-btn primary"
                disabled={invalid || !!pipeline}
                onClick={() =>
                  generateStage("plan1", { save, confirm: "evidence" })
                }
              >
                确认梳理结果
              </button>
            )}
            {locked && !server.plan && (
              <button
                className="o-btn primary"
                disabled={!!pipeline}
                onClick={() => generateStage("plan1")}
              >
                生成故事基准
              </button>
            )}
          </>
        )}
      </section>
    </main>
  );
}
