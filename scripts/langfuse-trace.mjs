import { createHash } from "node:crypto";

const hash = (text, length) => createHash("sha256").update(text).digest("hex").slice(0, length);
const attr = (key, value) => ({ key, value: { stringValue: typeof value === "string" ? value : JSON.stringify(value) } });
const nanos = event => String(BigInt(Date.parse(event.t)) * 1000000n);
const names = { assemble:"整理对话", director:"导演判断", tools:"执行工具", verify:"检查变更", wait_confirm:"等待确认", finish:"结束", revise:"接收修改意见", discard:"放弃变更", commit:"提交版本", completion_report:"生成报告" };
const promptName = "director-revise";

export async function uploadRun(api, { events, message, model, prompt, promptVersion, rootName, sessionId, variant }) {
  if (events.at(-1)?.type !== "run_end")
    throw new Error("运行还没有结束，等工作台返回后再导入。");
  const traceId = hash(events[0].runId, 32);
  const rootId = hash(traceId, 16);
  const groups = [];
  for (const event of events) {
    if (event.type === "node_enter") groups.push({ event, records: [] });
    else groups.at(-1)?.records.push(event);
  }
  const patch = events.findLast(event => event.type === "patch_ready")?.patch;
  const result = {
    outcome: events.at(-1).outcome,
    ops: patch?.ops,
    issues: patch?.preview?.issues,
    patch: patch?.patch_id,
    changeList: patch,
    reply: patch ? undefined : events.findLast(event => event.type === "assistant")?.text,
  };
  const rootAttributes = [
    attr("langfuse.trace.name",rootName),
    attr("langfuse.trace.input",{message, model, ...(promptVersion && {prompt: promptName, version:promptVersion})}),
    attr("langfuse.trace.output",result),
    attr("langfuse.trace.session_id",sessionId),
    attr("session.id",sessionId),
    attr("langfuse.observation.input",{message,model,prompt}),
    attr("langfuse.observation.output",result)
  ];
  const spans = [{
    traceId, spanId: rootId, name:rootName, kind:1,
    startTimeUnixNano:nanos(events[0]), endTimeUnixNano:nanos(events.at(-1)),
    attributes:rootAttributes,
  }];
  for (const [step, { event, records }] of groups.entries()) {
    const exit = records.find(record => record.type === "node_exit");
    const evidence = records.filter(record => !["node_exit", "run_end"].includes(record.type));
    const summary = evidence.map(({ seq, t, threadId, runId, ...data }) => data);
    const input = evidence.find(record => record.type === "model_input")?.messages;
    const started = nanos(event);
    const ended = nanos(records.at(-1) ?? event);
    const spanId = hash(traceId + ":" + step, 16);
    spans.push({
      traceId, spanId, parentSpanId:rootId, kind:1,
      name:(names[event.node] ?? event.node) + " · " + event.node,
      startTimeUnixNano:started, endTimeUnixNano:ended,
      attributes:[
        attr("langfuse.observation.input",{state:event.input, ...(input && {messages:input})}),
        attr("langfuse.observation.output",{update:exit?.update, events:summary}),
      ]
    });
    for (const call of evidence.filter(record => record.type === "model_input")) {
      const reply = evidence.find(record => record.type === "model_output" &&
        record.routeKey === call.routeKey && record.attempt === call.attempt);
      spans.push({
        traceId, spanId:hash(spanId + ":llm:" + call.seq,16), parentSpanId:spanId, kind:1,
        name:call.routeKey ? "路线检查 · " + call.routeKey : event.node === "assemble" ? "对话摘要" : "导演模型",
        startTimeUnixNano:nanos(call), endTimeUnixNano:reply ? nanos(reply) : ended,
        attributes:[
          attr("langfuse.observation.type","generation"),
          ...((call.model ?? model) ? [attr("langfuse.observation.model.name", call.model ?? model)] : []),
          ...(promptVersion && event.node === "director" ? [
            attr("langfuse.observation.prompt.name", promptName),
            { key:"langfuse.observation.prompt.version", value:{intValue:String(promptVersion)} },
          ] : []),
          attr("langfuse.observation.input", call.options ? { messages: call.messages, options: call.options } : call.messages),
          ...(reply ? [attr("langfuse.observation.output",reply.message)] : []),
        ]
      });
    }
  }
  const resultIngest = await api("otel/v1/traces",{resourceSpans:[{resource:{attributes:[attr("service.name","otome-director")]},scopeSpans:[{scope:{name:"otome-director"},spans}]}]});
  if (Number(resultIngest.partialSuccess?.rejectedSpans ?? 0)) throw new Error(JSON.stringify(resultIngest));
  return { traceId, rootId, timestamp: events[0].t, session: sessionId, variant, promptVersion, spans: spans.length, result };
}
