import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import { createNodeStorageDriver } from "./adapters/node-adapter.js";
import type { StorageDriver } from "./driver-port.js";
import { SQLITE_MIGRATIONS } from "./migrations.js";

const SQLITE_TIMESTAMP = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const ensureParentDir = async (sqlitePath: string): Promise<void> => {
  await mkdir(dirname(sqlitePath), { recursive: true });
};

const applyPragmas = (db: StorageDriver): void => {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA foreign_keys = ON;");
};

const ensureMigrationTable = (db: StorageDriver): void => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bridge_schema_migrations (
      version INTEGER PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
};

const getAppliedMigrationVersions = (db: StorageDriver): Set<number> => {
  const rows = db
    .query<{ version: number }, []>("SELECT version FROM bridge_schema_migrations")
    .all();
  return new Set(rows.map((row) => row.version));
};

const applyMigrations = (db: StorageDriver): void => {
  ensureMigrationTable(db);
  const applied = getAppliedMigrationVersions(db);

  for (const migration of SQLITE_MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }

    db.transaction(() => {
      db.exec(migration.sql);
      db
        .query("INSERT INTO bridge_schema_migrations (version, description, applied_at) VALUES (?, ?, " + SQLITE_TIMESTAMP + ")")
        .run(migration.version, migration.description);
    })();
  }
};

export const prepareSqliteDatabase = <T extends StorageDriver>(db: T): T => {
  applyPragmas(db);
  applyMigrations(db);
  return db;
};

export const initializeSqliteDatabase = async (sqlitePath: string): Promise<StorageDriver> => {
  await ensureParentDir(sqlitePath);
  const db = createNodeStorageDriver(sqlitePath);
  return prepareSqliteDatabase(db);
};

export const initializeInMemorySqliteDatabase = (): StorageDriver => {
  const db = createNodeStorageDriver(":memory:");
  return prepareSqliteDatabase(db);
};
