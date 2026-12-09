// Ordered like the router: the first matching rule chooses the next node.
export const directorRoutes = {
  __start__: [{ target: "assemble" }],
  assemble: [{ target: "director" }],
  director: [
    { target: "__end__", label: 'outcome === "limit"', matches: v => v.outcome === "limit" },
    { target: "tools", label: "待处理工具调用数 > 0", matches: v => v.callCount > 0 },
    { target: "finish", label: "其余情况" },
  ],
  tools: [
    { target: "verify", label: "pendingPatchId 有值", matches: v => Boolean(v.pendingPatchId) },
    { target: "director", label: "pendingPatchId 无值" },
  ],
  verify: [{ target: "wait_confirm" }],
  wait_confirm: ["apply", "revise", "discard"].map((decision, i) => ({
    target: ["commit", "revise", "discard"][i],
    label: 'decision === "' + decision + '"',
    matches: v => v.decision === decision,
  })),
  revise: [{ target: "director" }],
  discard: [{ target: "__end__" }],
  commit: [
    { target: "completion_report", label: "committedVersion 有值", matches: v => Boolean(v.committedVersion) },
    { target: "__end__", label: "committedVersion 无值" },
  ],
  completion_report: [{ target: "__end__" }],
  finish: [{ target: "__end__" }],
};
