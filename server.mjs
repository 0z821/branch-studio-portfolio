import { handleProjects } from "./otome-api.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL(".", import.meta.url));
const json = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
};
async function readBody(req) {
  let size = 0,
    body = "";
  for await (const c of req) {
    size += c.length;
    if (size > 1024 * 1024) throw new Error("请求过大，请拆分剧情节点后重试");
    body += c;
  }
  return JSON.parse(body);
}
async function generate(req, res) {
  const origin = req.headers.origin;
  if (
    req.headers["sec-fetch-site"] === "cross-site" ||
    (origin && origin !== `http://${req.headers.host}`)
  )
    return json(res, 403, { error: "只允许本地工作台发起请求" });
  if (!req.headers["content-type"]?.startsWith("application/json"))
    return json(res, 415, { error: "请求必须为 JSON" });
  let body, url;
  try {
    body = await readBody(req);
    if (
      !body ||
      typeof body.model !== "string" ||
      !body.model.trim() ||
      typeof body.prompt !== "string" ||
      !body.prompt.trim() ||
      typeof body.baseUrl !== "string"
    )
      throw new Error("请填写服务地址、模型名称和生成请求");
    url = new URL(body.baseUrl);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !(url.protocol === "http:" && local)) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error(
        "服务地址必须为 HTTPS，或本机 HTTP 地址，且不能包含认证信息、参数或锚点",
      );
    if (body.apiKey !== undefined && typeof body.apiKey !== "string")
      throw new Error("API Key 格式无效");
    url.pathname = url.pathname.replace(/\/$/, "") + "/chat/completions";
  } catch (error) {
    return json(res, 400, {
      error: error instanceof SyntaxError ? "请求不是合法 JSON" : error.message,
    });
  }
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 120000);
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on("close", onClose);
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(body.apiKey?.trim()
          ? { Authorization: `Bearer ${body.apiKey.trim()}` }
          : {}),
      },
      body: JSON.stringify({
        model: body.model.trim(),
        messages: [{ role: "user", content: body.prompt }],
        stream: false,
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return json(res, 502, {
        error: `模型服务返回 HTTP ${response.status}。请检查地址、模型、密钥或服务配额。`,
      });
    }
    let raw = "",
      length = 0;
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > 4 * 1024 * 1024)
        throw new Error("模型输出超过 4 MB，请缩小节点范围");
      raw += decoder.decode(chunk, { stream: true });
    }
    raw += decoder.decode();
    const result = JSON.parse(raw),
      content = result.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim())
      return json(res, 502, {
        error: "模型未返回文字内容，请确认该服务兼容 Chat Completions 接口",
      });
    json(res, 200, { content });
  } catch (error) {
    json(res, 502, {
      error: controller.signal.aborted
        ? "生成已超时或取消，请缩小节点范围后重试"
        : error instanceof SyntaxError
          ? "模型服务返回了非 JSON 响应"
          : error.message === "fetch failed"
            ? "无法连接模型服务，请检查地址与网络"
            : error.message,
    });
  } finally {
    clearTimeout(timer);
    res.off("close", onClose);
  }
}
let directorRuntime;
async function director() {
  return (directorRuntime ??= await import("./agent/runs.mjs"));
}
export async function createAppServer({
  serveUI = true,
  production = process.env.NODE_ENV === "production",
} = {}) {
  let vite;
  if (serveUI && !production) {
    const { createServer: createViteServer } = await import("vite");
    vite = await createViteServer({
      root,
      server: {
        middlewareMode: true,
        hmr:
          process.env.NODE_ENV === "test"
            ? false
            : { port: (Number(process.env.PORT) || 4318) + 10000 },
      },
      appType: "spa",
    });
  }
  const server = createServer(async (req, res) => {
    if (req.url === "/api/generate") {
      if (req.method !== "POST")
        return json(res, 405, { error: "仅支持 POST 请求" });
      return generate(req, res);
    }
    if (/^\/api\/projects(?:[/?]|$)/.test(req.url))
      return handleProjects(req, res, {
        json,
        readBody,
        director,
        projectRunning: (id) => directorRuntime?.projectRunning(id) ?? false,
      });
    if (req.url === "/api/health") return json(res, 200, { ok: true });
    if (vite)
      return vite.middlewares(req, res, () =>
        json(res, 404, { error: "页面不存在" }),
      );
    if (!serveUI) return json(res, 404, { error: "页面不存在" });
    try {
      const pathname = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
      const file = path.resolve(
        root,
        "dist",
        "." + (pathname === "/" ? "/index.html" : pathname),
      );
      if (!file.startsWith(path.resolve(root, "dist") + path.sep))
        return json(res, 403, { error: "路径不可访问" });
      const data = await readFile(file);
      const ext = path.extname(file);
      const mime = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".webp": "image/webp",
        ".mp4": "video/mp4",
        ".txt": "text/plain",
        ".md": "text/plain",
      };
      res.writeHead(200, {
        "Content-Type": `${mime[ext] || "application/octet-stream"}; charset=utf-8`,
      });
      res.end(data);
    } catch {
      json(res, 404, { error: "文件不存在，请先执行 npm run build" });
    }
  });
  server.on("close", () => vite?.close());
  return server;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const server = await createAppServer();
  const port = Number(process.env.PORT) || 4318;
  server.listen(port, "127.0.0.1", () =>
    console.log(`剧情图工作台 http://127.0.0.1:${port}`),
  );
}
