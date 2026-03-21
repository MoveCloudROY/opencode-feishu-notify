import { describe, expect, it, vi } from "vitest";

import { createBridgeApp } from "../app/index.js";
import { createNodeStorageDriver } from "../db/adapters/node-adapter.js";
import type { StorageDriver } from "../db/driver-port.js";
import type { LongConnectionReceiver } from "../runtime/long-connection/receiver.js";
import type { LongConnectionRuntime } from "../runtime/long-connection/runtime.js";

const createTrackedStorageDriver = (callOrder: string[]): StorageDriver => {
  const driver = createNodeStorageDriver(":memory:");

  return {
    exec(sql) {
      callOrder.push("storage.exec");
      driver.exec(sql);
    },
    query(sql) {
      callOrder.push("storage.query");
      return driver.query(sql);
    },
    transaction(fn) {
      callOrder.push("storage.transaction");
      return driver.transaction(fn);
    },
    close() {
      callOrder.push("storage.close");
      driver.close();
    }
  };
};

describe("createBridgeApp", () => {
  it("starts and stops subsystems in deterministic order", async () => {
    const callOrder: string[] = [];
    const storage = createTrackedStorageDriver(callOrder);

    const inboundReceiver: LongConnectionReceiver = {
      handleEnvelope: vi.fn(async () => ({
        status: "accepted" as const,
        ackLatencyMs: 0,
        ackWithinDeadline: true,
        dedupeKey: "message:test"
      }))
    };

    const longConnectionRuntime: LongConnectionRuntime = {
      setInboundHandler: vi.fn(() => {
        callOrder.push("runtime.attach");
      }),
      start: vi.fn(async () => {
        callOrder.push("runtime.start");
      }),
      stop: vi.fn(async () => {
        callOrder.push("runtime.stop");
      })
    };

    const app = createBridgeApp({
      storage,
      ingressHandler: async () => new Response(null, { status: 204 }),
      longConnectionRuntime,
      inboundReceiver
    });

    await app.start();
    await app.stop();

    const attachIndex = callOrder.indexOf("runtime.attach");
    const runtimeStartIndex = callOrder.indexOf("runtime.start");
    const runtimeStopIndex = callOrder.indexOf("runtime.stop");
    const storageCloseIndex = callOrder.indexOf("storage.close");

    expect(attachIndex).toBeGreaterThan(-1);
    expect(runtimeStartIndex).toBeGreaterThan(attachIndex);
    expect(runtimeStopIndex).toBeGreaterThan(runtimeStartIndex);
    expect(storageCloseIndex).toBeGreaterThan(runtimeStopIndex);

    expect(callOrder.slice(0, attachIndex).some((entry) => entry.startsWith("storage."))).toBe(true);
  });

  it("rolls back started subsystems when start fails", async () => {
    const callOrder: string[] = [];
    const storage = createTrackedStorageDriver(callOrder);
    const startupError = new Error("runtime start failed");

    const inboundReceiver: LongConnectionReceiver = {
      handleEnvelope: vi.fn(async () => ({
        status: "accepted" as const,
        ackLatencyMs: 0,
        ackWithinDeadline: true,
        dedupeKey: "message:test"
      }))
    };

    const longConnectionRuntime: LongConnectionRuntime = {
      setInboundHandler: vi.fn(() => {
        callOrder.push("runtime.attach");
      }),
      start: vi.fn(async () => {
        callOrder.push("runtime.start");
        throw startupError;
      }),
      stop: vi.fn(async () => {
        callOrder.push("runtime.stop");
      })
    };

    const app = createBridgeApp({
      storage,
      ingressHandler: async () => new Response(null, { status: 204 }),
      longConnectionRuntime,
      inboundReceiver
    });

    await expect(app.start()).rejects.toThrow("runtime start failed");

    const runtimeStartIndex = callOrder.indexOf("runtime.start");
    const runtimeStopIndex = callOrder.indexOf("runtime.stop");
    const storageCloseIndex = callOrder.indexOf("storage.close");

    expect(runtimeStartIndex).toBeGreaterThan(-1);
    expect(runtimeStopIndex).toBeGreaterThan(runtimeStartIndex);
    expect(storageCloseIndex).toBeGreaterThan(runtimeStopIndex);
  });
});
