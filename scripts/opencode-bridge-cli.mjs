#!/usr/bin/env node

import { access } from "node:fs/promises";
import { constants, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const cliEntrypoint = resolve(repoRoot, "packages/feishu-bridge/dist/cli/opencode-bridge.js");

const run = async () => {
  try {
    await access(cliEntrypoint, constants.F_OK);
  } catch {
    process.stderr.write("Bridge CLI 尚未构建。请先执行: bun run build:bridge\n");
    process.exit(1);
  }
  const dotenvPath = resolve(repoRoot, ".env");
  const nodeArgs = existsSync(dotenvPath)
    ? [`--env-file=${dotenvPath}`, cliEntrypoint, ...process.argv.slice(2)]
    : [cliEntrypoint, ...process.argv.slice(2)];

  const child = spawn(process.execPath, nodeArgs, {
    stdio: "inherit",
    env: process.env
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }

    process.exit(code ?? 0);
  });
};

void run();
