import { createHash } from "node:crypto";

import { resolveBridgeSharedSecret } from "../bridge-config.js";
import { DEFAULT_BRIDGE_INGRESS_URL } from "../bridge-publisher.js";

export { DEFAULT_BRIDGE_INGRESS_URL };

export const resolveRuntimeConfig = (input: {
  bridgeIngressUrl?: string;
  bridgeSharedSecret?: string;
}): { bridgeIngressUrl: string; bridgeSharedSecret: string } => {
  return {
    bridgeIngressUrl: input.bridgeIngressUrl ?? DEFAULT_BRIDGE_INGRESS_URL,
    bridgeSharedSecret: resolveBridgeSharedSecret({
      bridgeSharedSecret: input.bridgeSharedSecret,
      env: process.env
    })
  };
};

export const resolveRuntimeWrapperInputs = (input: {
  context: { sessionID: string };
  timeoutMs: number;
  nowFn: () => Date;
  correlationId?: string;
}): {
  taskId: string;
  observedAt: string;
  expiresAt: string;
  correlationId: string;
} => {
  const observedDate = input.nowFn();
  const taskId = input.context.sessionID;
  const observedAt = observedDate.toISOString();
  const expiresAt = new Date(observedDate.getTime() + input.timeoutMs).toISOString();
  const correlationId =
    input.correlationId ??
    createHash("sha256")
      .update(`${taskId}:${observedAt}`)
      .digest("hex")
      .slice(0, 36);

  return {
    taskId,
    observedAt,
    expiresAt,
    correlationId
  };
};
