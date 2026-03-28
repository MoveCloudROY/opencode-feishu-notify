import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

type RequiredDoc = {
  path: string;
  headings: readonly string[];
};

type RequiredContent = {
  path: string;
  strings: readonly string[];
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

export const REQUIRED_CONTENT: readonly RequiredContent[] = [
  {
    path: "README.md",
    strings: [
      "feishu.awaitHumanReply",
      "feishu.awaitSelection",
      "permission.ask",
      "session_event",
      "feishuOpenId"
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

  for (const req of REQUIRED_CONTENT) {
    const fullPath = resolve(rootDir, req.path);
    let content: string;

    try {
      content = await readFile(fullPath, "utf8");
    } catch {
      errors.push(`Missing required docs file: ${req.path}`);
      continue;
    }

    for (const str of req.strings) {
      if (!content.includes(str)) {
        errors.push(`Missing required string in ${req.path}: ${str}`);
      }
    }
  }

  const BANNED_CONTENT_PATTERNS = [
    ["@feishu-opencode", "opencode-plugin"].join("/"),
    ["packages", "opencode-plugin"].join("/")
  ] as const;
  const BANNED_CONTENT_EXCLUDES = [
    "tests/docs/"
  ] as const;

  const walkDir = async (dir: string): Promise<string[]> => {
    const files: string[] = [];
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".sisyphus") {
          continue;
        }
        files.push(...(await walkDir(fullPath)));
      } else if (/\.(ts|tsx|js|json|md)$/.test(entry.name)) {
        files.push(fullPath);
      }
    }
    return files;
  };

  const allFiles = await walkDir(rootDir);
  for (const filePath of allFiles) {
    const rel = filePath.replace(rootDir + "/", "");
    if (BANNED_CONTENT_EXCLUDES.some((exc) => rel.startsWith(exc))) {
      continue;
    }
    const content = await readFile(filePath, "utf8");
    for (const banned of BANNED_CONTENT_PATTERNS) {
      if (content.includes(banned)) {
        errors.push(`Stale package name "${banned}" found in ${rel}`);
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
