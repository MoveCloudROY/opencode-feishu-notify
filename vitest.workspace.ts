import { defineWorkspace } from "vitest/config";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

export default defineWorkspace([
  {
    resolve: {
      alias: {
        "@feishu-opencode/shared": `${rootDir}/packages/shared/src/index.ts`,
        "@feishu-opencode/opencode-feishu-plugin/sdk": `${rootDir}/packages/opencode-feishu-plugin/src/sdk/index.ts`,
        "@feishu-opencode/opencode-feishu-plugin": `${rootDir}/packages/opencode-feishu-plugin/src/index.ts`,
        "@feishu-opencode/feishu-bridge": `${rootDir}/packages/feishu-bridge/src/index.ts`
      }
    },
    test: {
      name: "workspace",
      include: [
        "tests/workspace/**/*.spec.ts",
        "tests/harness/**/*.spec.ts",
        "tests/docs/**/*.spec.ts"
      ]
    }
  },
  {
    resolve: {
      alias: {
        "@feishu-opencode/shared": `${rootDir}/packages/shared/src/index.ts`
      }
    },
    test: {
      name: "packages",
      include: [
        "packages/**/__tests__/**/*.spec.ts",
        "packages/**/__tests__/**/*.test.ts"
      ]
    }
  }
]);
