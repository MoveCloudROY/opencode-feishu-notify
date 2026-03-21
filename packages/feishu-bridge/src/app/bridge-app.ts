import type { StorageDriver } from "../db/driver-port.js";
import { prepareSqliteDatabase } from "../db/sqlite.js";
import type { LongConnectionReceiver } from "../runtime/long-connection/receiver.js";
import {
  attachLongConnectionReceiver,
  type LongConnectionRuntime
} from "../runtime/long-connection/runtime.js";

export type BridgeAppDependencies = {
  storage: StorageDriver;
  ingressHandler: (request: Request) => Promise<Response>;
  longConnectionRuntime: LongConnectionRuntime;
  inboundReceiver: LongConnectionReceiver;
  outboundDispatch?: () => Promise<void>;
};

export type BridgeApp = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

export const createBridgeApp = (deps: BridgeAppDependencies): BridgeApp => {
  return {
    start: async () => {
      prepareSqliteDatabase(deps.storage);
      attachLongConnectionReceiver(deps.longConnectionRuntime, async (envelope) => {
        await deps.inboundReceiver.handleEnvelope(envelope);
      });

      try {
        await deps.longConnectionRuntime.start();
      } catch (error) {
        try {
          await deps.longConnectionRuntime.stop();
        } finally {
          deps.storage.close();
        }

        throw error;
      }
    },
    stop: async () => {
      await deps.longConnectionRuntime.stop();
      deps.storage.close();
    }
  };
};
