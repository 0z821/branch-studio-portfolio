import { readFileSync } from "node:fs";
import { join } from "node:path";

export function langfuseClient(directory) {
  const base = "http://localhost:4355";
  const config = Object.fromEntries(readFileSync(join(directory, ".env"), "utf8").trim().split("\n")
    .map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
  const token = Buffer.from(config.LANGFUSE_INIT_PROJECT_PUBLIC_KEY + ":" + config.LANGFUSE_INIT_PROJECT_SECRET_KEY).toString("base64");

  return async function api(path, body) {
    const response = await fetch(base + "/api/public/" + path, {
      method: body ? "POST" : "GET",
      headers: { authorization: "Basic " + token, "content-type": "application/json", "x-langfuse-ingestion-version": "4" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(path + " " + response.status + " " + (await response.text()).slice(0, 500));
    return response.json();
  };
}
