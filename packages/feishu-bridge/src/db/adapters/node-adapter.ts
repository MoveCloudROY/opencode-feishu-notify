import BetterSqlite3 from "better-sqlite3";

import type { StorageDriver } from "../driver-port.js";

export const createNodeStorageDriver = (sqlitePath: string): StorageDriver => {
  const db = new BetterSqlite3(sqlitePath);

  return {
    exec(sql: string): void {
      db.exec(sql);
    },
    query<Row, Params extends unknown[]>(sql: string) {
      const statement = db.prepare(sql);
      return {
        all(...params: Params): Row[] {
          return statement.all(...params) as Row[];
        },
        get(...params: Params): Row | null {
          return (statement.get(...params) as Row | undefined) ?? null;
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
