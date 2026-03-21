#!/usr/bin/env node

import { pathToFileURL } from "node:url";
import { ZodError } from "zod";

import { loadBridgeConfigFromEnv, type BridgeConfig } from "../config/index.js";
import type { StorageDriver } from "../db/driver-port.js";

const usageText = `Usage: opencode-bridge <command> [options]

Commands:
  start    Start the bridge server

Options:
  --help   Show this help message

Config (environment variables):
  BRIDGE_PLUGIN_SHARED_SECRET           Required. Minimum 16 characters.
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS  Optional. Default: 300
  BRIDGE_SQLITE_PATH                    Optional. Default: .data/feishu-bridge.sqlite
  BRIDGE_BINDING_TTL_SECONDS            Optional. Default: 86400
  BRIDGE_LEDGER_TTL_SECONDS             Optional. Default: 604800

Default listen address: http://127.0.0.1:4319/plugin-ingress`;

export type BuildBridgeAppDepsOptions = {
  createStorageDriver?: (sqlitePath: string) => StorageDriver;
};

const createDefaultNodeStorageDriver = async (sqlitePath: string): Promise<StorageDriver> => {
  const { default: BetterSqlite3 } = await import("better-sqlite3");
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

export const buildBridgeAppDeps = async (
  config: BridgeConfig,
  options: BuildBridgeAppDepsOptions = {}
) => {
  const [{ createBridgeApp }, { createSqliteBridgeRepositories }, { createBridgeReplyResolutionRuntime },
    { createPluginIngressHandler }, { createNodeHttpHost }, { InMemoryLongConnectionRuntime }] = await Promise.all([
    import("../app/index.js"),
    import("../db/repositories.js"),
    import("../services/reply-resolution/runtime-seams.js"),
    import("../server/plugin-ingress/handler.js"),
    import("../server/http-host.js"),
    import("../runtime/long-connection/in-memory-runtime.js")
  ]);

  const storage = options.createStorageDriver
    ? options.createStorageDriver(config.BRIDGE_SQLITE_PATH)
    : await createDefaultNodeStorageDriver(config.BRIDGE_SQLITE_PATH);
  const repositories = createSqliteBridgeRepositories(storage);
  const replyResolution = createBridgeReplyResolutionRuntime({ repositories });
  const ingressHandler = createPluginIngressHandler({
    config,
    repositories,
    replyResolution
  });
  const httpHost = createNodeHttpHost({ handler: ingressHandler });
  const longConnectionRuntime = new InMemoryLongConnectionRuntime();

  const app = createBridgeApp({
    storage,
    ingressHandler,
    longConnectionRuntime,
    httpHost,
    repositories: {
      listBindings: repositories.listBindings.bind(repositories),
      upsertBinding: repositories.upsertBinding.bind(repositories),
      listAwaitingPromptAnchors: repositories.listAwaitingPromptAnchors.bind(repositories),
      hasSeenDedupeKey: repositories.hasSeenDedupeKey.bind(repositories),
      markDedupeKeySeen: repositories.markDedupeKeySeen.bind(repositories),
      upsertResolvedReply: repositories.upsertResolvedReply.bind(repositories),
      getResolvedReplyByCorrelation: repositories.getResolvedReplyByCorrelation.bind(repositories),
      upsertRejection: repositories.upsertRejection.bind(repositories),
      getRejectionByCorrelation: repositories.getRejectionByCorrelation.bind(repositories),
      upsertInboundEvent: repositories.upsertInboundEvent.bind(repositories)
    }
  });

  return {
    app,
    storage,
    repositories,
    ingressHandler,
    replyResolution,
    httpHost,
    longConnectionRuntime
  };
};

const printUsage = (): void => {
  process.stdout.write(`${usageText}\n`);
};

const runStart = async (): Promise<null | number> => {
  let config: BridgeConfig;
  try {
    config = loadBridgeConfigFromEnv();
  } catch (error) {
    if (error instanceof ZodError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }

    process.stderr.write(`Failed to load bridge config: ${String(error)}\n`);
    return 1;
  }

  const { app, httpHost } = await buildBridgeAppDeps(config);
  let stopping = false;

  const stopAndExit = async () => {
    if (stopping) {
      return;
    }

    stopping = true;
    await app.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void stopAndExit();
  });
  process.on("SIGTERM", () => {
    void stopAndExit();
  });

  await app.start();

  const address = httpHost.address();
  process.stdout.write(`Bridge running at http://${address.host}:${address.port}${address.path}\n`);

  return null;
};

export const runCli = async (argv: string[]): Promise<null | number> => {
  if (argv.length === 0 || argv.includes("--help")) {
    printUsage();
    return 0;
  }

  const [subcommand] = argv;
  if (subcommand === "start") {
    return runStart();
  }

  process.stderr.write(`Unknown command: ${subcommand}\n`);
  printUsage();
  return 1;
};

const isDirectExecution = (): boolean => {
  const entrypoint = process.argv[1];
  if (!entrypoint) {
    return false;
  }

  return import.meta.url === pathToFileURL(entrypoint).href;
};

const main = async (): Promise<void> => {
  const result = await runCli(process.argv.slice(2));
  if (typeof result === "number") {
    process.exit(result);
  }
};

if (isDirectExecution()) {
  void main();
}
