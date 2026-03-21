import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

type RequiredDoc = {
  path: string;
  headings: readonly string[];
};

export const REQUIRED_DOCS: readonly RequiredDoc[] = [
  {
    path: "README.md",
    headings: [
      "# feishu-opencode-plugin",
      "## 快速开始",
      "## 使用流程",
      "## 开发与测试",
      "## 文档索引"
    ]
  },
  {
    path: "docs/index.md",
    headings: ["# 文档索引"]
  },
  {
    path: "docs/getting-started.md",
    headings: ["# 快速入门指南"]
  },
  {
    path: "docs/core-concepts.md",
    headings: ["# 核心概念"]
  },
  {
    path: "docs/architecture.md",
    headings: ["# 架构说明"]
  },
  {
    path: "docs/features/overview.md",
    headings: ["# 功能总览"]
  },
  {
    path: "docs/apis/overview.md",
    headings: ["# 接口总览"]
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
