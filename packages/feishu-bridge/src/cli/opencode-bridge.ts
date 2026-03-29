#!/usr/bin/env node

import { mkdirSync, realpathSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { ZodError } from "zod";
import { createBridgeLogger } from "../logger.js";
import type { BridgeLogger } from "../logger.js";

import {
  loadBridgeConfigFromEnv,
  validateConfigForStart,
  type BridgeConfig,
  type BridgeFeishuConfig
} from "../config/index.js";
import type { StorageDriver } from "../db/driver-port.js";
import type { SqliteBridgeRepositories } from "../db/repositories.js";
import type { TestSession, TestSessionState } from "../db/test-session-contracts.js";
import type { NormalizedResolvedReply } from "../services/reply-resolution/reply-resolution-service.js";
import type { FeishuMessageTransport } from "../feishu/message-api.js";
import { attachLongConnectionReceiver, type LongConnectionInboundEnvelope, type LongConnectionRuntime } from "../runtime/long-connection/runtime.js";

const usageText = `Usage: opencode-bridge <command> [options]

Commands:
  start                           Start the bridge server (optional: --debug-callbacks, --print-logs)
  send-session-start              Send a session start notification to Feishu
  send-session-status             Send a session status update to Feishu
  send-session-card               Send a session-scoped card (--kind authorization|single_selection|multi_selection)
  simulate-session-reply          Simulate an inbound reply for a test session (offline)
  simulate-session-authorization  Simulate an authorization decision for a test session (offline)

Options:
  --help               Show this help message
  --debug-callbacks    Print raw inbound long-connection envelopes to stdout (start only)
  --print-logs         Print human-readable logs to terminal in addition to structured stderr output (start only)
  --title              Card title (selection cards only)
  --prompt             Card prompt text (selection cards only)
  --option             Option in format label:name:description[:recommended] (repeatable, selection cards only)
  --output             Output format: json (selection cards with --wait only)

Config (environment variables):
  BRIDGE_PLUGIN_SHARED_SECRET           Required. Minimum 16 characters.
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS  Optional. Default: 300
  BRIDGE_SQLITE_PATH                    Optional. Default: .data/feishu-bridge.sqlite
  BRIDGE_BINDING_TTL_SECONDS            Optional. Default: 86400
  BRIDGE_LEDGER_TTL_SECONDS             Optional. Default: 604800
  BRIDGE_FEISHU_APP_ID                  Required for start. Feishu app ID.
  BRIDGE_FEISHU_APP_SECRET              Required for start. Feishu app secret.
  BRIDGE_FEISHU_OPEN_ID                 Optional. Default open-id for send commands.
  LOG_LEVEL                             Optional. Default: info. Controls structured log level (trace/debug/info/warn/error).

Default listen address: http://127.0.0.1:4319/plugin-ingress`;

export type BuildBridgeAppDepsOptions = {
  createStorageDriver?: (sqlitePath: string) => StorageDriver;
  createRuntime?: (config: BridgeFeishuConfig) => LongConnectionRuntime;
  onRawInboundEnvelope?: (envelope: LongConnectionInboundEnvelope) => void;
  outboundDispatch?: () => Promise<void>;
  logger?: BridgeLogger;
};

export type BuildSendCommandDepsOptions = {
  createStorageDriver?: (sqlitePath: string) => StorageDriver;
  createTransport?: (config: BridgeFeishuConfig) => FeishuMessageTransport;
  createRuntime?: (config: BridgeFeishuConfig) => LongConnectionRuntime;
  createRepositories?: (storage: StorageDriver) => Pick<SqliteBridgeRepositories, "upsertTestSession" | "getTestSession">;
  waitTimeoutMs?: number;
};

export type BuildSimulateCommandDepsOptions = {
  createStorageDriver?: (sqlitePath: string) => StorageDriver;
  createRepositories?: (storage: StorageDriver) => Pick<
    SqliteBridgeRepositories,
    "getTestSession" | "upsertTestSession" | "upsertResolvedReply" | "upsertAuthorizationResult"
  >;
};

const VALID_SESSION_STATUSES = [
  "completed",
  "success",
  "interrupted",
  "awaiting_reply",
  "awaiting_authorization"
] as const;

const VALID_AUTHORIZATION_DECISIONS = ["approve", "reject"] as const;

const VALID_SESSION_CARD_KINDS = ["authorization", "single_selection", "multi_selection"] as const;

const parseArgs = (argv: string[]): Record<string, string> => {
  const parsed: Record<string, string> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token?.startsWith("--")) {
      continue;
    }

    const key = token.slice(2);
    const value = argv[index + 1];
    if (value && !value.startsWith("--")) {
      parsed[key] = value;
      index += 1;
      continue;
    }

    parsed[key] = "";
  }

  return parsed;
};

const parseMultiArg = (argv: string[], flag: string): string[] => {
  const key = flag.replace(/^--/, "");
  const results: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${key}` && i + 1 < argv.length && !argv[i + 1]?.startsWith("--")) {
      results.push(argv[i + 1] as string);
      i++;
    }
  }

  return results;
};

type ParsedSelectionOption = {
  label: string;
  name: string;
  description: string;
  recommended: boolean;
};

const parseSelectionOption = (raw: string): ParsedSelectionOption | null => {
  const parts = raw.split(":");
  if (parts.length < 3) return null;
  const [label, name, description, recommended] = parts;
  if (!label || !name || !description) return null;
  return {
    label,
    name,
    description,
    recommended: Boolean(recommended),
  };
};

const requireArg = (args: Record<string, string>, flag: string): null | string => {
  const key = flag.replace(/^--/, "");
  const value = args[key];

  if (!value) {
    process.stderr.write(`Missing required argument: ${flag}\n`);
    return null;
  }

  return value;
};

const resolveTargetOpenId = (args: Record<string, string>, config: BridgeConfig): string | null => {
  const flagValue = args["open-id"];
  if (flagValue) return flagValue;

  const envValue = config.BRIDGE_FEISHU_OPEN_ID;
  if (envValue) return envValue;

  process.stderr.write("Missing required open-id: provide --open-id flag or set BRIDGE_FEISHU_OPEN_ID env var\n");
  return null;
};

const loadConfigForNonStartCommand = (): void => {
  try {
    loadBridgeConfigFromEnv();
  } catch {
    // Intentionally ignore: env vars may not be set for non-start commands
  }
};

const resolveOfflineSqlitePath = (): string => {
  try {
    return loadBridgeConfigFromEnv().BRIDGE_SQLITE_PATH;
  } catch {
    return process.env.BRIDGE_SQLITE_PATH?.trim() || ".data/feishu-bridge.sqlite";
  }
};

const createDefaultRuntime = async (config: BridgeFeishuConfig, logger?: BridgeLogger): Promise<LongConnectionRuntime> => {
  const { createFeishuLongConnectionRuntime } = await import("../runtime/long-connection/feishu-runtime.js");
  return createFeishuLongConnectionRuntime(config, logger);
};

const toFeishuConfig = (config: BridgeConfig): BridgeFeishuConfig => {
  return validateConfigForStart(config);
};

const DEFAULT_TEST_SESSION_TTL_SECONDS = 24 * 60 * 60;

const toExpiryIso = (from: Date): string => {
  return new Date(from.getTime() + DEFAULT_TEST_SESSION_TTL_SECONDS * 1000).toISOString();
};

const loadValidatedConfigForSendCommand = (): BridgeConfig | null => {
  let config: BridgeConfig;

  try {
    config = loadBridgeConfigFromEnv();
  } catch (error) {
    if (error instanceof ZodError) {
      process.stderr.write(`${error.message}\n`);
      return null;
    }

    process.stderr.write(`Failed to load bridge config: ${String(error)}\n`);
    return null;
  }

  try {
    validateConfigForStart(config);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return null;
  }

  return config;
};

const buildSessionRecord = (options: {
  existing: TestSession | null;
  sessionId: string;
  openId: string;
  taskId?: string;
  state: TestSessionState;
  nowIso: string;
}): TestSession => {
  const createdAt = options.existing?.createdAt ?? options.nowIso;
  const expiresAt = options.existing?.expiresAt ?? toExpiryIso(new Date(options.nowIso));

  return {
    sessionId: options.sessionId,
    openId: options.openId,
    taskId: options.taskId ?? options.existing?.taskId,
    correlationId: options.existing?.correlationId,
    state: options.state,
    createdAt,
    updatedAt: options.nowIso,
    expiresAt,
    lastProviderMessageId: options.existing?.lastProviderMessageId
  };
};

const persistSentMessageId = (options: {
  repositories: Pick<SqliteBridgeRepositories, "upsertTestSession">;
  session: TestSession;
  messageId: string;
}): void => {
  options.repositories.upsertTestSession({
    ...options.session,
    updatedAt: new Date().toISOString(),
    lastProviderMessageId: options.messageId
  });
};

export const buildSendCommandDeps = async (
  config: BridgeConfig,
  options: BuildSendCommandDepsOptions = {}
) => {
  const [{ createNodeStorageDriver }, { prepareSqliteDatabase }, { createSqliteBridgeRepositories }, { createFeishuHttpTransport }] = await Promise.all([
    import("../db/adapters/node-adapter.js"),
    import("../db/sqlite.js"),
    import("../db/repositories.js"),
    import("../feishu/http-transport.js")
  ]);

  const storage = options.createStorageDriver
    ? options.createStorageDriver(config.BRIDGE_SQLITE_PATH)
    : createNodeStorageDriver(config.BRIDGE_SQLITE_PATH);
  prepareSqliteDatabase(storage);

  const repositories = options.createRepositories
    ? options.createRepositories(storage)
    : createSqliteBridgeRepositories(storage);

  const feishuConfig = toFeishuConfig(config);
  const transport = options.createTransport
    ? options.createTransport(feishuConfig)
    : createFeishuHttpTransport(feishuConfig);

  return {
    storage,
    repositories,
    transport,
    feishuConfig
  };
};

export const buildSimulateCommandDeps = async (
  sqlitePath: string,
  options: BuildSimulateCommandDepsOptions = {}
) => {
  const [{ createNodeStorageDriver }, { prepareSqliteDatabase }, { createSqliteBridgeRepositories }] = await Promise.all([
    import("../db/adapters/node-adapter.js"),
    import("../db/sqlite.js"),
    import("../db/repositories.js")
  ]);

  if (!options.createStorageDriver && sqlitePath !== ":memory:") {
    mkdirSync(dirname(sqlitePath), { recursive: true });
  }

  const storage = options.createStorageDriver
    ? options.createStorageDriver(sqlitePath)
    : createNodeStorageDriver(sqlitePath);
  prepareSqliteDatabase(storage);

  const repositories = options.createRepositories
    ? options.createRepositories(storage)
    : createSqliteBridgeRepositories(storage);

  return {
    storage,
    repositories
  };
};


export const buildBridgeAppDeps = async (
  config: BridgeConfig,
  options: BuildBridgeAppDepsOptions = {}
) => {
  const [{ createBridgeApp }, { createSqliteBridgeRepositories }, { createBridgeReplyResolutionRuntime },
    { createPluginIngressHandler }, { createNodeHttpHost },
    { createNodeStorageDriver }, { createFeishuHttpTransport }, { createOutboundDispatcher, createOutboundDeliveryService }] = await Promise.all([
    import("../app/index.js"),
    import("../db/repositories.js"),
    import("../services/reply-resolution/runtime-seams.js"),
    import("../server/plugin-ingress/handler.js"),
    import("../server/http-host.js"),
    import("../db/adapters/node-adapter.js"),
    import("../feishu/http-transport.js"),
    import("../services/outbound/index.js")
  ]);

  const storage = options.createStorageDriver
    ? options.createStorageDriver(config.BRIDGE_SQLITE_PATH)
    : createNodeStorageDriver(config.BRIDGE_SQLITE_PATH);
  const repositories = createSqliteBridgeRepositories(storage);
  const replyResolution = createBridgeReplyResolutionRuntime({ repositories, logger: options.logger });
  const ingressHandler = createPluginIngressHandler({
    config,
    repositories,
    replyResolution,
    logger: options.logger
  });
  const httpHost = createNodeHttpHost({ handler: ingressHandler });
  const feishuConfig = toFeishuConfig(config);
  const longConnectionRuntime = options.createRuntime?.(feishuConfig) ?? await createDefaultRuntime(feishuConfig, options.logger);
  const outboundDispatch = options.outboundDispatch
    ?? (async () => {
      const transport = createFeishuHttpTransport(feishuConfig);
      const ledger = {
        recordOutboundDeliveryAttempt: repositories.recordOutboundDeliveryAttempt.bind(repositories)
      };
      const deliveryService = createOutboundDeliveryService({ transport, ledger, logger: options.logger });
      const dispatcher = createOutboundDispatcher({
        transport,
        ledger,
        deliveryService,
        dispatchLedger: {
          listPendingOutboundDeliveries: repositories.listPendingOutboundDeliveries.bind(repositories),
          markOutboundDeliveryProcessing: repositories.markOutboundDeliveryProcessing.bind(repositories)
        },
        logger: options.logger
      });
      dispatcher.start();
    });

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
    },
    onRawInboundEnvelope: options.onRawInboundEnvelope,
    outboundDispatch,
    logger: options.logger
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

const runStart = async (argv: string[]): Promise<null | number> => {
  const args = parseArgs(argv);
  const debugCallbacks = "debug-callbacks" in args;
  const printLogs = "print-logs" in args;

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

  try {
    const feishuConfig = validateConfigForStart(config);
    config = {
      ...config,
      ...feishuConfig
    };
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  const logger = createBridgeLogger({ printLogs });
  const { app, httpHost } = await buildBridgeAppDeps(config, {
    logger,
    ...(debugCallbacks
      ? {
          onRawInboundEnvelope: (envelope) => {
            const payload = envelope.payload as Record<string, unknown> | null | undefined;
            const header = payload?.header as Record<string, unknown> | null | undefined;
            const eventType = (header?.event_type as string | undefined) ?? "unknown";
            process.stdout.write(`[${eventType}] ${envelope.receivedAt}\n  raw: ${JSON.stringify(envelope.payload, null, 2)}\n`);
          }
        }
      : {})
  });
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
  logger.info({ event: "bridge_started", host: address.host, port: address.port }, "Bridge started");
  process.stdout.write(`Bridge running at http://${address.host}:${address.port}${address.path}\n`);

  return null;
};

const runSendSessionStart = async (argv: string[]): Promise<number> => {
  const args = parseArgs(argv);
  const sessionId = requireArg(args, "--session-id");
  if (!sessionId) {
    return 1;
  }

  const config = loadValidatedConfigForSendCommand();
  if (!config) {
    return 1;
  }

  const openId = resolveTargetOpenId(args, config);
  if (!openId) {
    return 1;
  }

  const taskId = args["task-id"];

  const { renderFeishuMessageForSessionTestMessage } = await import("../services/outbound/message-renderer.js");
  const deps = await buildSendCommandDeps(config);

  try {
    const existingSession = deps.repositories.getTestSession(sessionId);
    const nowIso = new Date().toISOString();
    const nextSession = buildSessionRecord({
      existing: existingSession,
      sessionId,
      openId,
      taskId,
      state: "started",
      nowIso
    });

    deps.repositories.upsertTestSession(nextSession);

    const rendered = renderFeishuMessageForSessionTestMessage({
      kind: "session_start",
      sessionId,
      openId,
      taskId: nextSession.taskId
    });

    const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
    if (!sendResult.ok) {
      process.stderr.write(`Failed to send session start message: ${sendResult.failure.message}\n`);
      return 1;
    }

    persistSentMessageId({
      repositories: deps.repositories,
      session: nextSession,
      messageId: sendResult.response.messageId
    });

    process.stdout.write(`Session ${sessionId} start message sent.\n`);
    return 0;
  } finally {
    deps.storage.close();
  }
};

const runSendSessionStatus = async (argv: string[]): Promise<number> => {
  const args = parseArgs(argv);
  const sessionId = requireArg(args, "--session-id");
  if (!sessionId) {
    return 1;
  }

  const status = requireArg(args, "--status");
  if (!status) {
    return 1;
  }

  if (!VALID_SESSION_STATUSES.includes(status as (typeof VALID_SESSION_STATUSES)[number])) {
    process.stderr.write(
      `Invalid status: ${status}. Must be one of: ${VALID_SESSION_STATUSES.join(", ")}\n`
    );
    return 1;
  }

  const config = loadValidatedConfigForSendCommand();
  if (!config) {
    return 1;
  }

  const openId = resolveTargetOpenId(args, config);
  if (!openId) {
    return 1;
  }

  const { renderFeishuMessageForSessionTestMessage } = await import("../services/outbound/message-renderer.js");
  const deps = await buildSendCommandDeps(config);

  try {
    const existingSession = deps.repositories.getTestSession(sessionId);
    const nowIso = new Date().toISOString();
    const statusState = status as (typeof VALID_SESSION_STATUSES)[number];
    const nextSession = buildSessionRecord({
      existing: existingSession,
      sessionId,
      openId,
      state: statusState,
      nowIso
    });

    deps.repositories.upsertTestSession(nextSession);

    const rendered = renderFeishuMessageForSessionTestMessage({
      kind: "session_status",
      sessionId,
      openId,
      taskId: nextSession.taskId,
      status: statusState
    });

    const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
    if (!sendResult.ok) {
      process.stderr.write(`Failed to send session status message: ${sendResult.failure.message}\n`);
      return 1;
    }

    persistSentMessageId({
      repositories: deps.repositories,
      session: nextSession,
      messageId: sendResult.response.messageId
    });

    process.stdout.write(`Session ${sessionId} status message sent.\n`);
    return 0;
  } finally {
    deps.storage.close();
  }
};

const DEFAULT_WAIT_FOR_AUTH_TIMEOUT_MS = 30_000;

const runSelectionCard = async (
  argv: string[],
  kind: "single_selection" | "multi_selection",
  options: BuildSendCommandDepsOptions = {}
): Promise<number> => {
  const args = parseArgs(argv);
  const rawOptions = parseMultiArg(argv, "--option");

  const sessionId = requireArg(args, "--session-id");
  if (!sessionId) return 1;

  const title = requireArg(args, "--title");
  if (!title) return 1;

  const prompt = requireArg(args, "--prompt");
  if (!prompt) return 1;

  if (rawOptions.length === 0) {
    process.stderr.write("Missing required argument: --option (at least one required)\n");
    return 1;
  }

  const parsedOptions = rawOptions.map(parseSelectionOption);
  if (parsedOptions.some((o) => o === null)) {
    process.stderr.write("Invalid --option format. Expected: label:name:description[:recommended]\n");
    return 1;
  }

  const selectionOptions = parsedOptions as ParsedSelectionOption[];
  const shouldWait = "wait" in args;
  const outputFormat = args["output"] ?? "text";

  const config = loadValidatedConfigForSendCommand();
  if (!config) return 1;

  const openId = resolveTargetOpenId(args, config);
  if (!openId) return 1;

  const taskId = args["task-id"];

  const { renderFeishuMessageForSelectionCard, renderSelectionCardAckResponse,
          formatSelectionResultAsText, formatSelectionResultAsJson } =
    await import("../services/outbound/message-renderer.js");

  const deps = await buildSendCommandDeps(config, options);

  try {
    const existingSession = deps.repositories.getTestSession(sessionId);
    const nowIso = new Date().toISOString();
    const nextSession = buildSessionRecord({
      existing: existingSession,
      sessionId,
      openId,
      taskId,
      state: "awaiting_authorization",
      nowIso,
    });
    deps.repositories.upsertTestSession(nextSession);

    const cardMessage = {
      kind,
      sessionId,
      openId,
      taskId: nextSession.taskId,
      title,
      prompt,
      options: selectionOptions,
    };

    if (!shouldWait) {
      const rendered = renderFeishuMessageForSelectionCard(cardMessage);
      const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
      if (!sendResult.ok) {
        process.stderr.write(`Failed to send selection card: ${sendResult.failure.message}\n`);
        return 1;
      }
      persistSentMessageId({ repositories: deps.repositories, session: nextSession, messageId: sendResult.response.messageId });
      process.stdout.write(`Session ${sessionId} selection card sent.\n`);
      return 0;
    }

    // --wait mode
    const waitTimeoutMs = options.waitTimeoutMs ?? DEFAULT_WAIT_FOR_AUTH_TIMEOUT_MS;
    const runtime = options.createRuntime?.(deps.feishuConfig) ?? await createDefaultRuntime(deps.feishuConfig);
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    let resolveResult: ((result: { labels: string[]; customText?: string } | "timeout") => void) | null = null;
    const selectedLabels = new Set<string>();

    const resultPromise = new Promise<{ labels: string[]; customText?: string } | "timeout">((resolve) => {
      resolveResult = resolve;
      timeoutHandle = setTimeout(() => resolve("timeout"), waitTimeoutMs);
    });

    attachLongConnectionReceiver(runtime, async (envelope) => {
      const payload = envelope.payload as Record<string, unknown> | null | undefined;
      const header = payload?.header as Record<string, unknown> | null | undefined;
      const event = payload?.event as Record<string, unknown> | null | undefined;
      const action = event?.action as Record<string, unknown> | null | undefined;
      const value = action?.value as Record<string, unknown> | null | undefined;

      if (header?.event_type !== "card.action.trigger") return;
      if (value?.sessionId !== sessionId) return;

      const rawAction = value?.action;

      if (rawAction === "select_option") {
        const optionLabel = value?.optionLabel as string | undefined;
        if (!optionLabel) return;

        if (kind === "single_selection") {
          if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
          const cardAck = renderSelectionCardAckResponse(cardMessage, [optionLabel]);
          Promise.resolve().then(() => resolveResult?.({ labels: [optionLabel] }));
          return { data: cardAck };
        } else {
          if (selectedLabels.has(optionLabel)) {
            selectedLabels.delete(optionLabel);
          } else {
            selectedLabels.add(optionLabel);
          }
          const refreshedCard = renderFeishuMessageForSelectionCard(cardMessage, selectedLabels);
          return {
            data: {
              toast: { type: "info", content: `\u5df2\u9009: ${[...selectedLabels].join(",")}`, i18n: { zh_cn: `\u5df2\u9009: ${[...selectedLabels].join(",")}` } },
              card: { type: "raw" as const, data: JSON.parse(refreshedCard.request.content) },
            },
          };
        }
      }

      if (rawAction === "confirm_selection" && kind === "multi_selection") {
        if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
        const labels = [...selectedLabels];
        const cardAck = renderSelectionCardAckResponse(cardMessage, labels);
        Promise.resolve().then(() => resolveResult?.({ labels }));
        return { data: cardAck };
      }

      if (rawAction === "submit_custom") {
        const formValues = action?.form_value as Record<string, unknown> | undefined;
        const customText = (formValues?.custom_answer as string) ?? "";
        if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
        const cardAck = renderSelectionCardAckResponse(cardMessage, [], customText || undefined);
        Promise.resolve().then(() => resolveResult?.({ labels: [], customText: customText || undefined }));
        return { data: cardAck };
      }
    });

    await runtime.start();
    const rendered = renderFeishuMessageForSelectionCard(cardMessage);
    const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
    if (!sendResult.ok) {
      process.stderr.write(`Failed to send selection card: ${sendResult.failure.message}\n`);
      if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
      await runtime.stop();
      return 1;
    }
    persistSentMessageId({ repositories: deps.repositories, session: nextSession, messageId: sendResult.response.messageId });

    const selectionResult = await resultPromise;
    if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
    await runtime.stop();

    if (selectionResult === "timeout") {
      process.stderr.write(`Timed out waiting for selection for session ${sessionId}\n`);
      return 1;
    }

    const resolvedSelections = selectionResult.customText
      ? [{ label: "custom", name: "custom", description: selectionResult.customText }]
      : selectionResult.labels.map((lbl) => {
          const opt = selectionOptions.find((o) => o.label === lbl);
          return { label: lbl, name: opt?.name ?? lbl, description: opt?.description ?? "" };
        });

    const fullResult = { sessionId, selections: resolvedSelections };

    if (outputFormat === "json") {
      process.stdout.write(formatSelectionResultAsJson(fullResult) + "\n");
    } else {
      process.stdout.write(formatSelectionResultAsText(fullResult));
    }

    return 0;
  } finally {
    deps.storage.close();
  }
};

export const runSendSessionCard = async (
  argv: string[],
  options: BuildSendCommandDepsOptions = {}
): Promise<number> => {
  const args = parseArgs(argv);
  const shouldWaitForAuthorization = "wait" in args;
  const kind = requireArg(args, "--kind");
  if (!kind) {
    return 1;
  }

  if (!VALID_SESSION_CARD_KINDS.includes(kind as (typeof VALID_SESSION_CARD_KINDS)[number])) {
    process.stderr.write(`Unsupported card kind: ${kind}. Must be one of: ${VALID_SESSION_CARD_KINDS.join(", ")}\n`);
    return 1;
  }

  if (kind === "single_selection" || kind === "multi_selection") {
    return runSelectionCard(argv, kind, options);
  }

  const sessionId = requireArg(args, "--session-id");
  if (!sessionId) {
    return 1;
  }

  const requiredOperation = requireArg(args, "--required-operation");
  if (!requiredOperation) {
    return 1;
  }


  const config = loadValidatedConfigForSendCommand();
  if (!config) {
    return 1;
  }

  const openId = resolveTargetOpenId(args, config);
  if (!openId) {
    return 1;
  }

  const taskId = args["task-id"];

  const { renderFeishuMessageForSessionCard, renderAuthorizationCardAckResponse } = await import("../services/outbound/message-renderer.js");
  const deps = await buildSendCommandDeps(config, options);

  try {
    const existingSession = deps.repositories.getTestSession(sessionId);
    const nowIso = new Date().toISOString();
    const nextSession = buildSessionRecord({
      existing: existingSession,
      sessionId,
      openId,
      taskId,
      state: "awaiting_authorization",
      nowIso
    });

    deps.repositories.upsertTestSession(nextSession);

    const cardMessage = {
      kind: "authorization" as const,
      sessionId,
      openId,
      taskId: nextSession.taskId,
      requiredOperation
    };
    const rendered = renderFeishuMessageForSessionCard(cardMessage);

    if (!shouldWaitForAuthorization) {
      const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
      if (!sendResult.ok) {
        process.stderr.write(`Failed to send session card message: ${sendResult.failure.message}\n`);
        return 1;
      }

      persistSentMessageId({
        repositories: deps.repositories,
        session: nextSession,
        messageId: sendResult.response.messageId
      });

      process.stdout.write(`Session ${sessionId} session card sent.\n`);
      return 0;
    }

    const waitTimeoutMs = options.waitTimeoutMs ?? DEFAULT_WAIT_FOR_AUTH_TIMEOUT_MS;
    const runtime = options.createRuntime?.(deps.feishuConfig) ?? await createDefaultRuntime(deps.feishuConfig);
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    let resolveAuthorizationDecision: ((decision: "approve_once" | "approve_always" | "reject" | "timeout") => void) | null = null;

    const authorizationDecisionPromise = new Promise<"approve_once" | "approve_always" | "reject" | "timeout">((resolve) => {
      resolveAuthorizationDecision = resolve;
      timeoutHandle = setTimeout(() => {
        resolve("timeout");
      }, waitTimeoutMs);
    });

    attachLongConnectionReceiver(runtime, async (envelope) => {
      if (process.env["FEISHU_RUNTIME_DEBUG"] === "1") { process.stderr.write(`[send-session-card] envelope received, payload: ${JSON.stringify(envelope.payload, null, 2)}\n`); }
      const payload = envelope.payload as Record<string, unknown> | null | undefined;
      const header = payload?.header as Record<string, unknown> | null | undefined;
      const event = payload?.event as Record<string, unknown> | null | undefined;
      const action = event?.action as Record<string, unknown> | null | undefined;
      const value = action?.value as Record<string, unknown> | null | undefined;

      const eventType = header?.event_type;
      if (eventType !== "card.action.trigger") {
        return;
      }

      const incomingSessionId = value?.sessionId;
      const rawAction = value?.action;
      if (incomingSessionId !== sessionId) {
        return;
      }

      const decision: "approve_once" | "approve_always" | "reject" | null =
        rawAction === "accept_once"
          ? "approve_once"
          : rawAction === "accept_always"
            ? "approve_always"
            : rawAction === "reject"
              ? "reject"
              : null;
      if (!decision) {
        return;
      }

      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      const cardAck = renderAuthorizationCardAckResponse(cardMessage, decision);
      // Defer resolving the decision promise until after this handler returns,
      // so feishu-runtime.ts can send the ACK frame before runtime.stop() is called.
      Promise.resolve().then(() => resolveAuthorizationDecision?.(decision));
      return { data: cardAck };
    });

    await runtime.start();
    const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
    if (!sendResult.ok) {
      process.stderr.write(`Failed to send session card message: ${sendResult.failure.message}\n`);
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      await runtime.stop();
      return 1;
    }

    persistSentMessageId({
      repositories: deps.repositories,
      session: nextSession,
      messageId: sendResult.response.messageId
    });

    const authorizationDecision = await authorizationDecisionPromise;
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
    await runtime.stop();

    if (authorizationDecision === "timeout") {
      process.stderr.write(`Timed out waiting for authorization decision for session ${sessionId}\n`);
      return 1;
    }

    process.stdout.write(`Authorization result for session ${sessionId}: ${authorizationDecision}\n`);
    return 0;
  } finally {
    deps.storage.close();
  }
};

const runSimulateSessionReply = async (argv: string[]): Promise<number> => {
  const args = parseArgs(argv);
  const sessionId = requireArg(args, "--session-id");
  if (!sessionId) {
    return 1;
  }

  const replyText = requireArg(args, "--reply-text");
  if (!replyText) {
    return 1;
  }

  loadConfigForNonStartCommand();

  const deps = await buildSimulateCommandDeps(resolveOfflineSqlitePath());
  try {
    const session = deps.repositories.getTestSession(sessionId);
    if (!session) {
      process.stderr.write(`Session not found: ${sessionId}\n`);
      return 1;
    }

    const receivedAt = new Date().toISOString();
    const resolvedReply: NormalizedResolvedReply = {
      sourceEventType: "im.message.receive_v1",
      dedupeKey: `simulate:reply:${sessionId}:${Date.now()}`,
      openId: session.openId,
      taskId: session.taskId ?? sessionId,
      correlationId: session.correlationId ?? `sim-${sessionId}`,
      receivedAt,
      replyText,
      body: {}
    };

    deps.repositories.upsertResolvedReply({
      correlationId: resolvedReply.correlationId,
      state: "accepted",
      dedupeKey: resolvedReply.dedupeKey,
      openId: resolvedReply.openId,
      reply: resolvedReply
    });
    deps.repositories.upsertTestSession({
      ...session,
      state: "completed",
      updatedAt: receivedAt
    });

    process.stdout.write(`Reply simulated for session ${sessionId}.\n`);
    return 0;
  } finally {
    deps.storage.close();
  }
};

const runSimulateSessionAuthorization = async (argv: string[]): Promise<number> => {
  const args = parseArgs(argv);
  const sessionId = requireArg(args, "--session-id");
  if (!sessionId) {
    return 1;
  }

  const decision = requireArg(args, "--decision");
  if (!decision) {
    return 1;
  }

  if (!VALID_AUTHORIZATION_DECISIONS.includes(decision as (typeof VALID_AUTHORIZATION_DECISIONS)[number])) {
    process.stderr.write("Invalid decision. Must be one of: approve, reject\n");
    return 1;
  }

  loadConfigForNonStartCommand();

  const deps = await buildSimulateCommandDeps(resolveOfflineSqlitePath());
  try {
    const session = deps.repositories.getTestSession(sessionId);
    if (!session) {
      process.stderr.write(`Session not found: ${sessionId}\n`);
      return 1;
    }

    const decidedAt = new Date().toISOString();

    deps.repositories.upsertAuthorizationResult({
      sessionId,
      decision: decision as "approve" | "reject",
      decidedAt
    });
    deps.repositories.upsertTestSession({
      ...session,
      state: "completed",
      updatedAt: decidedAt
    });

    process.stdout.write(`Authorization simulated for session ${sessionId}: ${decision}.\n`);
    return 0;
  } finally {
    deps.storage.close();
  }
};

export const runCli = async (argv: string[]): Promise<null | number> => {
  if (argv.length === 0 || argv.includes("--help")) {
    printUsage();
    return 0;
  }

  const [subcommand, ...subcommandArgs] = argv;
  if (subcommand === "start") {
    return runStart(subcommandArgs);
  }

  if (subcommand === "send-session-start") {
    return runSendSessionStart(subcommandArgs);
  }

  if (subcommand === "send-session-status") {
    return runSendSessionStatus(subcommandArgs);
  }

  if (subcommand === "send-session-card") {
    return runSendSessionCard(subcommandArgs);
  }

  if (subcommand === "simulate-session-reply") {
    return runSimulateSessionReply(subcommandArgs);
  }

  if (subcommand === "simulate-session-authorization") {
    return runSimulateSessionAuthorization(subcommandArgs);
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

  try {
    const realEntrypoint = realpathSync(entrypoint);
    return import.meta.url === pathToFileURL(realEntrypoint).href;
  } catch {
    return import.meta.url === pathToFileURL(entrypoint).href;
  }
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
