import type { StorageDriver } from "../db/driver-port.js";
import { prepareSqliteDatabase } from "../db/sqlite.js";
import type { BridgeLogger } from "../logger.js";
import { createReplyAwareLongConnectionReceiver, type ReplyAwareLongConnectionReceiverDependencies } from "../runtime/long-connection/reply-aware-receiver.js";
import {
  attachLongConnectionReceiver,
  type LongConnectionInboundEnvelope,
  type LongConnectionRuntime
} from "../runtime/long-connection/runtime.js";
import type { NodeHttpHost } from "../server/http-host.js";

export type BridgeAppDependencies = {
  storage: StorageDriver;
  ingressHandler: (request: Request) => Promise<Response>;
  longConnectionRuntime: LongConnectionRuntime;
  httpHost: NodeHttpHost;
  repositories: ReplyAwareLongConnectionReceiverDependencies["repositories"] & {
    upsertInboundEvent: ReplyAwareLongConnectionReceiverDependencies["persistInboundEvent"];
  };
  onRawInboundEnvelope?: (envelope: LongConnectionInboundEnvelope) => void;
  outboundDispatch?: () => Promise<void>;
  logger?: BridgeLogger;
};

export type BridgeApp = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

export const createBridgeApp = (deps: BridgeAppDependencies): BridgeApp => {
  return {
    start: async () => {
      prepareSqliteDatabase(deps.storage);

      const { receiver } = createReplyAwareLongConnectionReceiver({
        repositories: deps.repositories,
        persistInboundEvent: (entry) => deps.repositories.upsertInboundEvent(entry),
        enqueueNormalizedReply: async () => {},
        logger: deps.logger
      });

      attachLongConnectionReceiver(deps.longConnectionRuntime, async (envelope) => {
        deps.onRawInboundEnvelope?.(envelope);
        await receiver.handleEnvelope(envelope);
      });

      let httpHostStarted = false;
      try {
        await deps.longConnectionRuntime.start();
        await deps.outboundDispatch?.();
        await deps.httpHost.start();
        httpHostStarted = true;
      } catch (error) {
        try {
          if (httpHostStarted) {
            await deps.httpHost.stop();
          }
        } finally {
          await deps.longConnectionRuntime.stop();
        }

        deps.storage.close();

        throw error;
      }
    },
    stop: async () => {
      await deps.httpHost.stop();
      await deps.longConnectionRuntime.stop();
      deps.storage.close();
    }
  };
};
