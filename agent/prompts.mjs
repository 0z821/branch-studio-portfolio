import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// 提示词的版本号是正文的指纹：正文一个字都没动，版本号就不变；动了一个字，版本号立刻变。
// 不需要人去维护编号，也就不会出现「编号没改但正文改了」这种查不出来的情况。
export const fingerprint = (text) =>
  createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);

const sources = {
  system: new URL("./prompts/system.md", import.meta.url),
  compact: new URL("./prompts/compact.md", import.meta.url),
  evidence: new URL("./prompts/evidence.md", import.meta.url),
  plan1: new URL("./prompts/plan1.md", import.meta.url),
  plan2: new URL("./prompts/plan2.md", import.meta.url),
  draft: new URL("./prompts/draft.md", import.meta.url),
  revise: new URL("./prompts/revise.md", import.meta.url),
  verify: new URL("./prompts/verify.md", import.meta.url),
  "pack:otome": new URL("../packs/otome/rules.md", import.meta.url),
};

// 进程启动时读一次。同一次运行里，文件被改了也不会改变已经跑着的这一趟。
export const registry = new Map(
  Object.entries(sources).map(([name, url]) => {
    const text = readFileSync(url, "utf8").trimEnd();
    return [name, Object.freeze({ name, text, version: fingerprint(text) })];
  }),
);

export const promptNames = [...registry.keys()];

// 取一条提示词。给了 override 就用传进来的正文，版本号照样按正文算，并标记它不是仓库里的那一版。
export function promptEntry(name, override) {
  const base = registry.get(name);
  if (!base) throw new Error("未知的提示词：" + name);
  if (override === undefined || override === null) return base;
  const text = String(override).trimEnd();
  if (text === base.text) return base;
  return Object.freeze({
    name,
    text,
    version: fingerprint(text),
    override: true,
  });
}

// 清单只记名字和版本号，正文另外存档，避免把整段提示词重复写进每一条运行记录。
export const manifest = (entries) =>
  entries.map(({ name, version, override }) => ({
    name,
    version,
    ...(override ? { override: true } : {}),
  }));
