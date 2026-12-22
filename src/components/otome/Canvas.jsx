import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  Controls,
  ControlButton,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  applyNodeChanges,
  useReactFlow,
  useStore,
} from "@xyflow/react";
import {
  Heart, HeartCrack, Moon, KeyRound, GitFork, GitMerge, Split,
  Sparkle, Scan, LocateFixed,
} from "lucide-react";
import { describeCond, describeEffects } from "../../../kernel/story.mjs";
import { startNode } from "../../../kernel/replay.mjs";
import { sceneArt } from "./art.mjs";
import "./storymap.css";

export const kinds = {
  scene: "剧情",
  choice: "选择",
  branch: "分流",
  merge: "汇流",
  ending: "结局",
};
const symbols = {
  HE: Heart, BE: HeartCrack, OE: Moon, choice: GitFork, branch: Split, merge: GitMerge,
};
function Orbit() {
  return (
    <svg className="o-orbit" width="752" height="206" viewBox="-376 -103 752 206" fill="none" aria-hidden="true">
      <g transform="rotate(-8)">
        <ellipse rx="328" ry="63" stroke="currentColor" opacity=".38" />
        <ellipse rx="354" ry="73" stroke="currentColor" strokeDasharray="1 6" opacity=".55" />
        <circle cx="-328" r="3" fill="currentColor" />
        <circle cx="274" cy="35" r="3" fill="currentColor" />
        {[-1, 1].map((side) => (
          <path key={side} transform={`translate(${side * 228} ${side * -45}) rotate(8)`}
            d="M 0 -13 Q 1 -1 10 0 Q 1 1 0 13 Q -1 1 -10 0 Q -1 -1 0 -13" fill="currentColor" />
        ))}
      </g>
    </svg>
  );
}

function Card({ data, selected }) {
  const compact = useStore((s) => s.transform[2] < 0.6);
  const ending = data.ending?.type,
    Icon = symbols[ending || data.kind] || (data.start && Sparkle),
    conditional = data.segments.filter((s) => s.when).length;
  return (
    <article
      data-c={data.color}
      data-kind={data.kind}
      className={[
        "o-node",
        data.start ? "start" : "",
        selected ? "selected focus" : data.highlight ? "focus" : "",
        compact ? "compact" : "",
        ending ? "ending" : "",
        data.badge ? "changed" : "",
        data.pending ? "pending" : "",
      ].join(" ")}
      title={data.title}
    >
      {data.start && <Orbit />}
      <Handle type="target" position={Position.Top} />
      <div className="o-shot">
        <img src={data.art} alt="" draggable={false} />
        <div className="o-node-top">
          <span className="o-shot-mark">
            <b>{data.number}</b>
            {Icon && <Icon size={14} />}
            {ending || (data.start && data.kind === "scene" ? "起点" : kinds[data.kind])}
          </span>
          {conditional > 0 && <span className="o-tag lilac">条件台词 {conditional}</span>}
          {data.pending && <span className="o-tag warn">待写正文</span>}
        </div>
        <b className="o-node-title">{data.title}</b>
        <div className="o-node-text">{data.content}</div>
      </div>
      {data.badge && <span className="o-tag gold o-corner">{data.badge}</span>}
      <Handle type="source" position={Position.Bottom} />
    </article>
  );
}

// Fan out before the captions so each choice sits over its destination.
function route(props, shift) {
  const { sourceX: sx, sourceY: sy, targetX: tx, targetY: ty } = props;
  if (!shift && ty <= sy) return getBezierPath(props);
  const x = tx + shift, y = (sy + ty) / 2;
  if (shift) {
    return [`M${sx} ${sy} C${sx} ${y} ${x} ${sy} ${x} ${y} S${tx} ${y} ${tx} ${ty}`, x, y];
  }
  return [`M${sx} ${sy} C${sx} ${sy + 4} ${tx} ${sy} ${tx} ${ty}`, x, y];
}

function Link({ id, data, selected, markerEnd, ...props }) {
  const g = data.graph;
  const [line, x, y] = data.caption || data.shift
    ? route(props, data.shift)
    : getBezierPath(props);
  return (
    <>
      <BaseEdge
        id={id}
        path={line}
        markerEnd={markerEnd}
        className={data.lit ? "lit" : ""}
      />
      {(data.caption || data.badge) && (
        <EdgeLabelRenderer>
          <button
            className={[
              "nodrag nopan o-edge-label",
              data.kind === "auto" ? "auto" : "",
              selected ? "selected" : "",
            ].join(" ")}
            style={{ transform: `translate(-50%,-50%) translate(${x}px,${y}px)` }}
            title={[data.caption, describeEffects(data.effects, g)].filter(Boolean).join(" · ")}
            onClick={() => data.select(id)}
          >
            {data.caption && <span className="o-edge-caption">{data.caption}</span>}
            {!!data.effects?.length && (
              <span className="o-effects">
                {data.effects.map((fx, i) => (
                  <span
                    className="fx"
                    key={i}
                    data-c={fx.aff ? (g.state.affinities.findIndex((a) => a.id === fx.aff) % 4) + 1 : undefined}
                  >
                    {fx.flag ? <KeyRound size={13} /> : <Heart size={13} />}
                    {describeEffects([fx], g)}
                  </span>
                ))}
              </span>
            )}
            {data.badge && <span className="o-tag gold o-corner">{data.badge}</span>}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

function MapControls({ start }) {
  const flow = useReactFlow();
  const width = useStore((s) => s.width), height = useStore((s) => s.height);
  const percent = useStore((s) => Math.round(s.transform[2] * 100));
  function goToStart() {
    const first = flow.getNode(start);
    if (!first) return;
    // The authored sample and automatically laid out graphs have different spacing.
    const narrow = width < 670;
    const positions = flow.getNodes().map(n => n.position).filter(p => p.y >= first.position.y);
    const rows = [...new Set(positions.map(p => p.y))].sort((a, b) => a - b).slice(0, 4);
    const opening = positions.filter(p => rows.includes(p.y));
    const span = Math.max(...opening.map(p => Math.abs(p.x - first.position.x)));
    const frameWidth = Math.max(324, 2 * span + 268);
    const frameHeight = Math.max(166, rows.at(-1) - first.position.y + 142);
    const zoom = narrow
      ? Math.min(0.92, (width - 78) / 324, Math.max(0.78, (height - 32) / 362))
      : Math.max(0.62, Math.min(1.2, (width - 40) / frameWidth, (height - 55) / frameHeight));
    flow.setViewport({
      x: width / 2 - (narrow ? 24 : 0) - (first.position.x + 134) * zoom,
      y: Math.min(36, height * 0.05) - first.position.y * zoom,
      zoom,
    });
  }
  useLayoutEffect(() => {
    if (!flow.viewportInitialized || !width || !height) return;
    const selected = flow.getNodes().find((n) => n.selected);
    if (selected && selected.id !== start)
      flow.setCenter(selected.position.x + 134, selected.position.y + 71, { zoom: 1 });
    else goToStart();
  }, [width, height, flow.viewportInitialized, start]);
  return (
    <Controls orientation="horizontal" showFitView={false}>
      <span className="o-zoom">{percent}%</span>
      <ControlButton
        className="o-view-button react-flow__controls-fitview"
        aria-label="全图"
        title="适应全部节点"
        onClick={() => flow.fitView({
          padding: width < 670
            ? { left: "20px", right: "60px", y: "20px" }
            : { x: "32px", top: "20px", bottom: "68px" },
        })}
      >
        <Scan /> 全图
      </ControlButton>
      <ControlButton className="o-view-button" aria-label="起点" title="回到起点" onClick={goToStart}>
        <LocateFixed /> 起点
      </ControlButton>
    </Controls>
  );
}

const nodeTypes = { story: Card },
  edgeTypes = { otome: Link };
export default function Canvas({
  graph,
  projectId,
  selected,
  edgeId,
  selectNode,
  selectEdge,
  manual,
  saveLayout,
  summary,
  instance,
}) {
  const start = startNode(graph) ?? graph.nodes[0]?.id;
  const focus = selected || (!edgeId && start);
  const nodes = useMemo(
    () =>
      graph.nodes.map((n, index) => ({
        ...n,
        selected: n.id === selected,
        data: {
          ...n.data,
          art: sceneArt(projectId, n),
          start: n.id === start,
          number: String(index + 1).padStart(2, "0"),
          highlight: n.id === focus,
          color: n.data.ending?.target
            ? (graph.state.affinities.findIndex(
                (a) => a.id === n.data.ending.target,
              ) %
                4) +
              1
            : undefined,
          badge: [
            ...(summary.changedNodes || []),
            ...(summary.addedNodes || []),
          ].includes(n.id)
            ? "V" + graph.graphVersion + " 改动"
            : "",
        },
      })),
    [graph, selected, summary, projectId, start, focus],
  );
  const [view, setView] = useState(nodes);
  useEffect(() => setView(nodes), [nodes]);
  // Captions land just above their destination, including options from different sources.
  const sourceX = new Map(graph.nodes.map(n => [n.id, n.position.x]));
  const changed = new Set([...(summary.changedEdges || []), ...(summary.addedEdges || [])]);
  const incoming = new Map();
  for (const edge of graph.edges) {
    if (!edge.label && edge.data.kind !== "auto" && !changed.has(edge.id)) continue;
    if (!incoming.has(edge.target)) incoming.set(edge.target, []);
    incoming.get(edge.target).push(edge);
  }
  for (const group of incoming.values())
    group.sort((a, b) => sourceX.get(a.source) - sourceX.get(b.source));
  const edges = graph.edges.map((e) => {
    const group = incoming.get(e.target);
    return {
      ...e,
      type: "otome",
      selected: e.id === edgeId,
      data: {
        ...e.data,
        graph,
        select: selectEdge,
        lit: e.source === focus || e.target === focus,
        shift: group?.includes(e) ? (group.indexOf(e) - (group.length - 1) / 2) * 248 : 0,
        caption:
          e.data.kind === "auto"
            ? e.data.default
              ? "其他情况"
              : describeCond(e.data.when, graph)
            : e.label,
        badge: changed.has(e.id) ? "V" + graph.graphVersion + " 改动" : "",
      },
    };
  });
  return (
    <div className="o-flow o-canvas">
      <ReactFlow
        nodes={view}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onInit={(ref) => (instance.current = ref)}
        onNodesChange={(c) => setView((v) => applyNodeChanges(c, v))}
        onNodeClick={(_, n) => selectNode(n.id)}
        onEdgeClick={(_, e) => selectEdge(e.id)}
        onNodeDragStop={(_, n) => saveLayout({ [n.id]: n.position })}
        onConnect={({ source, target }) =>
          manual([{ op: "add_edge", source, target, kind: "next" }])
        }
        deleteKeyCode={null}
        minZoom={0.03}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={{
          "controls.ariaLabel": "剧情图视野",
          "controls.zoomIn.ariaLabel": "放大",
          "controls.zoomOut.ariaLabel": "缩小",
          "controls.interactive.ariaLabel": "切换节点锁定",
        }}
      >
        <MapControls start={start} />
      </ReactFlow>
    </div>
  );
}
