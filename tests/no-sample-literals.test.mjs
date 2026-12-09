import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

test("通用内核、导演代码、提示词和品类包不含样本内容", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  for (const dir of ["kernel", "agent", "packs"]) {
    for (const entry of fs.readdirSync(path.join(root, dir), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      assert.doesNotMatch(
        fs.readFileSync(file, "utf8"),
        /顾衍|陆星野|知夏|雾港|落槌|otome-demo/,
        path.relative(root, file),
      );
    }
  }
});
