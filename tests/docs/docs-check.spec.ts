import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

import { describe, expect, it } from "vitest";

import { ensureRequiredDocs, REQUIRED_DOCS } from "./docs-check.js";

const writeDoc = async (rootDir: string, path: string, content: string): Promise<void> => {
  const fullPath = join(rootDir, path);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, "utf8");
};

const renderDoc = (headings: readonly string[]): string => {
  return `${headings.join("\n\n")}\n`;
};

describe("docs:check", () => {
  it("fails when required docs file is missing", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "docs-check-missing-file-"));

    try {
      const [first] = REQUIRED_DOCS;
      await writeDoc(tempDir, first.path, renderDoc(first.headings));

      await expect(ensureRequiredDocs(tempDir)).rejects.toThrow(
        `Missing required docs file: ${REQUIRED_DOCS[1]?.path}`
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("fails when a required heading is missing", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "docs-check-missing-heading-"));

    try {
      for (const doc of REQUIRED_DOCS) {
        await writeDoc(tempDir, doc.path, renderDoc(doc.headings));
      }

      // Remove the only heading (# 文档索引) from docs/index.md — a non-README doc
      const indexDoc = REQUIRED_DOCS[1];
      const headingToRemove = indexDoc.headings[0];
      await writeDoc(
        tempDir,
        indexDoc.path,
        renderDoc(indexDoc.headings.filter((heading) => heading !== headingToRemove))
      );

      await expect(ensureRequiredDocs(tempDir)).rejects.toThrow(
        `Missing heading in ${indexDoc.path}: ${headingToRemove}`
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("fails when a required README heading is missing", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "docs-check-missing-readme-heading-"));

    try {
      for (const doc of REQUIRED_DOCS) {
        await writeDoc(tempDir, doc.path, renderDoc(doc.headings));
      }

      // Remove the second heading (## 快速开始) from README.md
      const readmeDoc = REQUIRED_DOCS[0];
      const headingToRemove = readmeDoc.headings[1];
      await writeDoc(
        tempDir,
        readmeDoc.path,
        renderDoc(readmeDoc.headings.filter((heading) => heading !== headingToRemove))
      );

      await expect(ensureRequiredDocs(tempDir)).rejects.toThrow(
        `Missing heading in ${readmeDoc.path}: ${headingToRemove}`
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
