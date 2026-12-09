import { validateOutput } from "./domain.mjs";

export async function generateStoryboard(settings, prompt, maxDuration) {
  const response = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...settings, prompt }),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "模型请求失败");
  const groups = JSON.parse(
    data.content.replace(/^\s*```(?:json)?\s*/, "").replace(/\s*```\s*$/, ""),
  );
  const errors = validateOutput(groups, maxDuration);
  if (errors.length) throw Error(errors.join("；"));
  return groups;
}
