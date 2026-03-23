import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
const bridgePackageRoot = join(workspaceRoot, "packages/feishu-bridge");

function run(command: string, args: string[], cwd: string): string {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe"
  });
}

function readPackedTarballName(packOutput: string): string {
  const jsonStart = packOutput.indexOf("[\n");
  if (jsonStart === -1) {
    throw new Error(`Could not parse npm pack output: ${packOutput}`);
  }

  const [{ filename }] = JSON.parse(packOutput.slice(jsonStart)) as Array<{ filename: string }>;
  return filename;
}

describe("feishu bridge package bin smoke", () => {
  it("exposes a runnable opencode-bridge bin in packed tarball", () => {
    const tmpInstallRoot = mkdtempSync(join(tmpdir(), "bridge-pack-smoke-"));
    let tarballPath: string | undefined;

    try {
      const packJson = run("npm", ["pack", "--json"], bridgePackageRoot);
      const filename = readPackedTarballName(packJson);
      tarballPath = join(bridgePackageRoot, filename);

      run("npm", ["install", tarballPath], tmpInstallRoot);

      const binPath = join(tmpInstallRoot, "node_modules/.bin/opencode-bridge");
      const helpOutput = run("node", [binPath, "--help"], tmpInstallRoot);

      expect(helpOutput).toContain("Usage: opencode-bridge");
      expect(helpOutput).toContain("send-session-start");
      expect(helpOutput).toContain("send-session-status");
      expect(helpOutput).toContain("simulate-session-reply");
      expect(helpOutput).toContain("simulate-session-authorization");
    } finally {
      rmSync(tmpInstallRoot, { recursive: true, force: true });
      if (tarballPath) {
        rmSync(tarballPath, { force: true });
      }
    }
  }, 120_000);
});
