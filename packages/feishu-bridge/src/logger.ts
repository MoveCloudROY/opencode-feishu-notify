import pino from "pino";

export type BridgeLogger = {
  level: string;
  info(obj: Record<string, unknown>, msg?: string): void;
  info(msg: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  warn(msg: string): void;
  debug(obj: Record<string, unknown>, msg?: string): void;
  debug(msg: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
  error(msg: string): void;
  child(bindings: Record<string, unknown>): BridgeLogger;
};

export type CreateBridgeLoggerOptions = {
  /** When true, also pretty-print to stdout (pino-pretty). Default: false. */
  printLogs?: boolean;
};

export const createBridgeLogger = (options: CreateBridgeLoggerOptions = {}): BridgeLogger => {
  const level = process.env["LOG_LEVEL"] ?? "info";

  if (options.printLogs) {
    // JSON → stderr AND pretty → stdout (both via transport targets)
    const transport = pino.transport({
      targets: [
        { target: "pino/file", options: { destination: 2 } },     // JSON to stderr
        { target: "pino-pretty", options: { destination: 1 } }    // pretty to stdout
      ]
    });
    return pino({ level }, transport) as unknown as BridgeLogger;
  }

  // Default: JSON to stderr only
  return pino({ level }, pino.destination(2)) as unknown as BridgeLogger;
};
