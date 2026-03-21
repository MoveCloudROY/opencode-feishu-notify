import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

type RequiredDoc = {
  path: string;
  headings: readonly string[];
};

export const REQUIRED_DOCS: readonly RequiredDoc[] = [
  {
    path: "docs/architecture/overview.md",
    headings: [
      "# Wave 1 Architecture Overview",
      "## Current implementation status",
      "## Architecture split",
      "## Wave 1 data flow",
      "## Constraints and non-goals"
    ]
  },
  {
    path: "docs/contracts/domain-events.md",
    headings: [
      "# Wave 1 Domain Events Contract",
      "## Canonical event types",
      "## Canonical user key",
      "## Inbound Feishu event guardrails",
      "## Correlation guardrail",
      "## Delivery state constraints"
    ]
  },
  {
    path: "docs/operations/feishu-app-setup.md",
    headings: [
      "# Feishu App Setup Prerequisites (Wave 1)",
      "## Enterprise self-built app prerequisites",
      "## Long-connection prerequisites",
      "## Bridge configuration prerequisites",
      "## Current implementation boundary"
    ]
  },
  {
    path: "README.md",
    headings: [
      "# feishu-opencode-plugin",
      "## Bridge CLI 构建",
      "## 快速开始",
      "## 当前实现边界"
    ]
  }
] as const;

const toLineSet = (markdown: string): Set<string> => {
  return new Set(markdown.split(/\r?\n/).map((line) => line.trim()));
};

export const validateDocs = async (rootDir: string): Promise<string[]> => {
  const errors: string[] = [];

  for (const requiredDoc of REQUIRED_DOCS) {
    const fullPath = resolve(rootDir, requiredDoc.path);
    let content: string;

    try {
      content = await readFile(fullPath, "utf8");
    } catch {
      errors.push(`Missing required docs file: ${requiredDoc.path}`);
      continue;
    }

    const lines = toLineSet(content);
    for (const heading of requiredDoc.headings) {
      if (!lines.has(heading)) {
        errors.push(`Missing heading in ${requiredDoc.path}: ${heading}`);
      }
    }
  }

  return errors;
};

export const ensureRequiredDocs = async (rootDir = process.cwd()): Promise<void> => {
  const errors = await validateDocs(rootDir);
  if (errors.length > 0) {
    throw new Error(`Documentation contract failed:\n- ${errors.join("\n- ")}`);
  }
};

const runCli = async (): Promise<void> => {
  await ensureRequiredDocs(process.cwd());
  console.log("docs:check OK");
};

if (import.meta.main) {
  runCli().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exitCode = 1;
  });
}
