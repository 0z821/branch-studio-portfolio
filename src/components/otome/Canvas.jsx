import React, { useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  Controls,
  Panel,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  applyNodeChanges,
} from "@xyflow/react";
import { Heart, HeartCrack, Moon, KeyRound } from "lucide-react";
import { describeCond, describeEffects } from "../../../kernel/story.mjs";
export const kinds = {
  scene: "剧情",
  choice: "选择",
  branch: "分流",
  merge: "汇流",
  ending: "结局",
};
function Card({ data, selected }) {
  const ending = data.ending?.type,
    Icon = ending === "HE" ? Heart : ending === "BE" ? HeartCrack : Moon,
    conditional = data.segments.filter((s) => s.when).length;
  return (
    <article
      data-c={data.color}
      className={[
        "o-node",
        selected ? "selected" : "",
        ending ? "ending" : "",
        data.badge ? "changed" : "",
        data.pending ? "pending" : "",
      ].join(" ")}
    >
      <Handle type="target" position={Position.Top} />
      <div className="o-node-top">
        <span className="o-tag" data-c={data.color}>
          {ending ? <Icon size={12} /> : null}
          {ending || kinds[data.kind]}
        </span>
        <b className="o-node-title">{data.title}</b>
      </div>
      <div className="o-node-text">{data.content}</div>
      {(conditional > 0 || data.pending) && (
        <div className="o-node-foot">
          {conditional > 0 && (
            <span className="o-tag lilac">条件台词 {conditional}</span>
          )}
          {data.pending && <span className="o-tag warn">待写正文</span>}
        </div>
      )}
      {data.badge && <span className="o-tag gold o-corner">{data.badge}</span>}
      <Handle type="source" position={Position.Bottom} />
    </article>
  );
}
function Link({ id, data, selected, markerEnd, ...props }) {
  const [line, x, y] = getBezierPath(props);
  const g = data.graph;
  const shift = data.shift || 0;
  return (
    <>
      <BaseEdge
        id={id}
        path={line}
        markerEnd={markerEnd}
        style={{ stroke: selected ? "var(--o-rose)" : "var(--o-edge)" }}
      />
      {(data.caption || data.badge) && (
        <EdgeLabelRenderer>
          <button
            className={
              "nodrag nopan o-edge-label " +
              (data.kind === "auto" ? "auto" : "")
            }
            style={{
              position: "absolute",
              transform:
                "translate(-50%,-50%) translate(" +
                x +
                "px," +
                (y + shift) +
                "px)",
              pointerEvents: "all",
            }}
            onClick={() => data.select(id)}
          >
            {data.caption}
            {data.effects?.map((fx, i) => (
              <span
                className="fx"
                key={i}
                data-c={
                  fx.aff
                    ? (g.state.affinities.findIndex((a) => a.id === fx.aff) %
                        4) +
                      1
                    : undefined
                }
              >
                {fx.flag ? <KeyRound size={13} /> : <Heart size={13} />}{" "}
                {describeEffects([fx], g)}
              </span>
            ))}
            {data.badge && <span className="o-tag gold">{data.badge}</span>}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
const nodeTypes = { story: Card },
  edgeTypes = { otome: Link };
export default function Canvas({
  graph,
  selected,
  edgeId,
  selectNode,
  selectEdge,
  manual,
  saveLayout,
  summary,
  children,
  instance,
}) {
  const nodes = useMemo(
    () =>
      graph.nodes.map((n) => ({
        ...n,
        selected: n.id === selected,
        data: {
          ...n.data,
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
    [graph, selected, summary],
  );
  const [view, setView] = useState(nodes);
  useEffect(() => setView(nodes), [nodes]);
  const edges = graph.edges.map((e) => {
    const parallel = graph.edges.filter(
      (x) => x.source === e.source && x.target === e.target,
    );
    return {
      ...e,
      type: "otome",
      selected: e.id === edgeId,
      data: {
        ...e.data,
        graph,
        select: selectEdge,
        shift:
          parallel.length > 1
            ? (parallel.indexOf(e) - (parallel.length - 1) / 2) * 36
            : 0,
        caption:
          e.data.kind === "auto"
            ? e.data.default
              ? "其他情况"
              : describeCond(e.data.when, graph)
            : e.label,
        badge: [
          ...(summary.changedEdges || []),
          ...(summary.addedEdges || []),
        ].includes(e.id)
          ? "V" + graph.graphVersion + " 改动"
          : "",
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
        fitView
        minZoom={0.15}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Controls />
        <Panel position="top-left">{children}</Panel>
      </ReactFlow>
    </div>
  );
}
