#!/usr/bin/env node

import { BridgeConfigEnvSchema } from "../config/schema.js";
import { SHARED_WORKSPACE_MARKER } from "@feishu-opencode/shared";

const usageText = `Usage: opencode-bridge [options]

Options:
  --help     Show this help message

Commands:
  start      Reserved for Task 8 (not implemented yet)`;

const configKeys = Object.keys(BridgeConfigEnvSchema.shape).join(", ");

if (process.argv.includes("--help") || process.argv.length <= 2) {
  process.stdout.write(
    `${usageText}\n\nConfig keys: ${configKeys}\nShared marker: ${SHARED_WORKSPACE_MARKER}\n`
  );
  process.exit(0);
}

process.stderr.write("Only --help is implemented in this build.\n");
process.exit(1);
