declare module "bun:sqlite" {
  export type QueryRunResult = {
    changes: number;
    lastInsertRowid?: number | bigint;
  };

  export interface Statement<Row = unknown, Params extends unknown[] = unknown[]> {
    all(...params: Params): Row[];
    get(...params: Params): Row | undefined;
    run(...params: Params): QueryRunResult;
  }

  export class Database {
    public constructor(
      filename: string,
      options?: {
        create?: boolean;
        strict?: boolean;
      }
    );

    public exec(sql: string): void;
    public query<Row = unknown, Params extends unknown[] = unknown[]>(sql: string): Statement<Row, Params>;
    public transaction<T extends (...args: never[]) => unknown>(fn: T): T;
    public close(throwOnError?: boolean): void;
  }
}
