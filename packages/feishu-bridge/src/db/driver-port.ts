export type StorageStatement<Row = unknown, Params extends unknown[] = unknown[]> = {
  all(...params: Params): Row[];
  get(...params: Params): Row | null;
  run(...params: Params): { changes: number };
};

export type StorageDriver = {
  exec(sql: string): void;
  query<Row = unknown, Params extends unknown[] = unknown[]>(sql: string): StorageStatement<Row, Params>;
  transaction<T>(fn: () => T): () => T;
  close(): void;
};
