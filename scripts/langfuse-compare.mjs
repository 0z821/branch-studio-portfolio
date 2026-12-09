import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const exec = promisify(execFile);
const directory = process.argv[2];
const session = "director-ab-" + randomUUID();
const output = join(directory, "comparisons", session);
mkdirSync(output, { recursive: true });
const env = { ...process.env, OTOME_COMPARE_OUTPUT: output, OTOME_COMPARE_SESSION: session };
const run = (path, ...args) => exec(process.execPath,
  [fileURLToPath(new URL(path, import.meta.url)), directory, ...args], { env });

await run("./langfuse-director.mjs", "--managed", "--latest");
const { stdout } = await run("./langfuse-import.mjs");
process.stdout.write(stdout);
