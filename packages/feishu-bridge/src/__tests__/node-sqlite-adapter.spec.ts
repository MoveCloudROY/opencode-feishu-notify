import { access, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createSqliteBridgeRepositories } from "../db/repositories.js";
import { createNodeStorageDriver } from "../db/adapters/node-adapter.js";
import { prepareSqliteDatabase } from "../db/sqlite.js";

describe("node sqlite adapter", () => {
  it("creates parent directory for file-based sqlite path", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "bridge-sqlite-"));
    const sqlitePath = join(tempRoot, "nested", "bridge.sqlite");

    try {
      const db = createNodeStorageDriver(sqlitePath);
      prepareSqliteDatabase(db);
      db.close();

      await access(sqlitePath);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("runs migrations and supports repository round-trip CRUD", () => {
    const db = createNodeStorageDriver(":memory:");
    prepareSqliteDatabase(db);

    const repositories = createSqliteBridgeRepositories(db);
    repositories.upsertBinding({
      correlationId: "corr-node-1",
      taskId: "task-node-1",
      openId: "ou_node_1",
      state: "awaiting_human_reply",
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:05:00.000Z"
    });

    expect(repositories.listBindings("ou_node_1")).toEqual([
      {
        correlationId: "corr-node-1",
        taskId: "task-node-1",
        openId: "ou_node_1",
        state: "awaiting_human_reply",
        createdAt: "2026-03-21T08:00:00.000Z",
        expiresAt: "2026-03-21T08:05:00.000Z"
      }
    ]);

    db.close();
  });
});

const collectSourceFiles = async (root: string): Promise<string[]> => {
  const entries = await readdir(root, { withFileTypes: true });
  const nested = await Promise.all(
    entries
      .filter((entry) => !entry.name.startsWith("."))
      .map(async (entry) => {
        const absolutePath = join(root, entry.name);
        if (entry.isDirectory()) {
          return collectSourceFiles(absolutePath);
        }

        if (entry.isFile() && absolutePath.endsWith(".ts")) {
          return [absolutePath];
        }

        return [];
      })
  );

  return nested.flat();
};

describe("bun:sqlite import guard", () => {
  it("allows bun:sqlite imports only in db adapters", async () => {
    const srcRoot = join(import.meta.dirname, "..");
    const files = await collectSourceFiles(srcRoot);
    const importRegex = /from\s+["']bun:sqlite["']/;
    const offenders: string[] = [];

    for (const filePath of files) {
      const normalized = filePath.replaceAll("\\", "/");
      const allowList = ["/db/adapters/bun-adapter.ts"];
      if (allowList.some((allowedPath) => normalized.endsWith(allowedPath))) {
        continue;
      }

      const content = await readFile(filePath, "utf-8");
      if (importRegex.test(content)) {
        offenders.push(normalized);
      }
    }

    expect(offenders).toEqual([]);
  });
});
