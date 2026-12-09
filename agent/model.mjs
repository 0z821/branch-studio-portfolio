import { ChatOpenAI } from "@langchain/openai";

export function chatModel({ model, apiKey, baseUrl }) {
  const url = new URL(baseUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    !model?.trim() ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && local)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("请检查模型名称和服务地址");
  return new ChatOpenAI({
    model,
    apiKey: apiKey || "local",
    configuration: { baseURL: baseUrl },
    // A local inference server can queue several route checks on the same GPU.
    // Allow those requests to complete while keeping the remote SDK default.
    ...(local && { timeout: 30 * 60 * 1000 }),
    temperature: 0.3,
    maxRetries: 0,
  });
}
