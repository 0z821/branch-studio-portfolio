import { parseArgs } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadProject, saveFactProposal } from "../store.mjs";
import { registry, toolsFor } from "./tools.mjs";
import { chatModel } from "./model.mjs";
import { verifyPatch } from "./verify.mjs";

const { values: { project: projectId } } = parseArgs({
  options: { project: { type: "string" } },
});
if (!projectId) throw new Error("请通过 --project 指定项目编号");
loadProject(projectId);

const { MODEL_BASE_URL: baseUrl, MODEL_NAME: modelName, MODEL_API_KEY: apiKey,
  VERIFY_MODEL_NAME: verifyName } = process.env;
if ((baseUrl || modelName || verifyName) && !(baseUrl && modelName))
  throw new Error("核对变更单需要同时设置 MODEL_BASE_URL 和 MODEL_NAME");
const model = baseUrl ? chatModel({ model: verifyName || modelName, baseUrl, apiKey }) : null;
const ctx = {
  projectId,
  source: "mcp",
  emit(type, payload) {
    if (type === "fact_proposed")
      saveFactProposal(projectId, { ...payload.proposal, id: payload.proposal_id });
    if (type === "verify_failed")
      console.error("路线核对未返回有效结果：" + payload.routeKey);
  },
  verify: model && (input => verifyPatch({ ...input, model, emit: ctx.emit })),
};

const server = new McpServer({ name: "otome-workbench", version: "1.0.0" });
const tools = toolsFor("revise");
for (const definition of registry.filter(t => t.level === "read" || t.level === "propose")) {
  const tool = tools.find(t => t.name === definition.name);
  server.registerTool(definition.name, {
    description: definition.description,
    inputSchema: definition.schema,
  }, async (args) => {
    const result = await tool.invoke(args, { configurable: { ctx } });
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  });
}
await server.connect(new StdioServerTransport());
