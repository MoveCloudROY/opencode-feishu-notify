import { describe, expect, it, vi } from "vitest";

import { createBridgeApp, type BridgeAppDependencies } from "../app/index.js";
import { createNodeStorageDriver } from "../db/adapters/node-adapter.js";
import type { StorageDriver } from "../db/driver-port.js";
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

const createRepositoriesStub = (): BridgeAppDependencies["repositories"] => ({
  listBindings: vi.fn(() => []),
  upsertBinding: vi.fn(),
  listAwaitingPromptAnchors: vi.fn(() => []),
  hasSeenDedupeKey: vi.fn(() => false),
  markDedupeKeySeen: vi.fn(),
  upsertResolvedReply: vi.fn(),
  getResolvedReplyByCorrelation: vi.fn(() => null),
  upsertRejection: vi.fn(),
  getRejectionByCorrelation: vi.fn(() => null),
  upsertInboundEvent: vi.fn(() => true)
});

describe("createBridgeApp", () => {
  it("starts and stops subsystems in deterministic order", async () => {
    const callOrder: string[] = [];
    const storage = createTrackedStorageDriver(callOrder);

    const repositories = createRepositoriesStub();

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

    const httpHost = {
      start: vi.fn(async () => {
        callOrder.push("http.start");
      }),
      stop: vi.fn(async () => {
        callOrder.push("http.stop");
      }),
      address: vi.fn(() => ({ host: "127.0.0.1", port: 4319, path: "/plugin-ingress" }))
    };

    const app = createBridgeApp({
      storage,
      ingressHandler: async () => new Response(null, { status: 204 }),
      longConnectionRuntime,
      httpHost,
      repositories
    });

    await app.start();
    await app.stop();

    const attachIndex = callOrder.indexOf("runtime.attach");
    const runtimeStartIndex = callOrder.indexOf("runtime.start");
    const httpStartIndex = callOrder.indexOf("http.start");
    const httpStopIndex = callOrder.indexOf("http.stop");
    const runtimeStopIndex = callOrder.indexOf("runtime.stop");
    const storageCloseIndex = callOrder.indexOf("storage.close");

    expect(attachIndex).toBeGreaterThan(-1);
    expect(runtimeStartIndex).toBeGreaterThan(attachIndex);
    expect(httpStartIndex).toBeGreaterThan(runtimeStartIndex);
    expect(httpStopIndex).toBeGreaterThan(httpStartIndex);
    expect(runtimeStopIndex).toBeGreaterThan(httpStopIndex);
    expect(storageCloseIndex).toBeGreaterThan(runtimeStopIndex);

    expect(callOrder.slice(0, attachIndex).some((entry) => entry.startsWith("storage."))).toBe(true);
  });

  it("rolls back started subsystems when start fails", async () => {
    const callOrder: string[] = [];
    const storage = createTrackedStorageDriver(callOrder);
    const startupError = new Error("runtime start failed");

    const repositories = createRepositoriesStub();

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

    const httpHost = {
      start: vi.fn(async () => {
        callOrder.push("http.start");
      }),
      stop: vi.fn(async () => {
        callOrder.push("http.stop");
      }),
      address: vi.fn(() => ({ host: "127.0.0.1", port: 4319, path: "/plugin-ingress" }))
    };

    const app = createBridgeApp({
      storage,
      ingressHandler: async () => new Response(null, { status: 204 }),
      longConnectionRuntime,
      httpHost,
      repositories
    });

    await expect(app.start()).rejects.toThrow("runtime start failed");

    const runtimeStartIndex = callOrder.indexOf("runtime.start");
    const httpStopIndex = callOrder.indexOf("http.stop");
    const runtimeStopIndex = callOrder.indexOf("runtime.stop");
    const storageCloseIndex = callOrder.indexOf("storage.close");

    expect(runtimeStartIndex).toBeGreaterThan(-1);
    expect(httpStopIndex).toBeGreaterThan(runtimeStartIndex);
    expect(runtimeStopIndex).toBeGreaterThan(runtimeStartIndex);
    expect(storageCloseIndex).toBeGreaterThan(runtimeStopIndex);
  });
});
