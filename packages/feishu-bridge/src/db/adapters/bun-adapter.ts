import { Database } from "bun:sqlite";

import type { StorageDriver } from "../driver-port.js";

export const createBunStorageDriver = (sqlitePath: string): StorageDriver => {
  const db = new Database(sqlitePath, { create: true, strict: true });

  return {
    exec(sql: string): void {
      db.exec(sql);
    },
    query<Row, Params extends unknown[]>(sql: string) {
      const statement = db.query<Row, Params>(sql);
      return {
        all(...params: Params): Row[] {
          return statement.all(...params);
        },
        get(...params: Params): Row | null {
          return statement.get(...params) ?? null;
        },
        run(...params: Params): { changes: number } {
          const result = statement.run(...params);
          return { changes: result.changes };
        }
      };
    },
    transaction<T>(fn: () => T): () => T {
      return db.transaction(fn);
    },
    close(): void {
      db.close();
    }
  };
};
