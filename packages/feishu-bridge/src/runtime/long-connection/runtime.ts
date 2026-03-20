export type LongConnectionInboundEnvelope = {
  ingressId: string;
  receivedAt: string;
  signature: string;
  payload: unknown;
  ack: () => void | Promise<void>;
};

export type LongConnectionInboundHandler = (
  envelope: LongConnectionInboundEnvelope
) => Promise<void>;

export type LongConnectionRuntime = {
  setInboundHandler: (handler: LongConnectionInboundHandler) => void;
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

export const attachLongConnectionReceiver = (
  runtime: LongConnectionRuntime,
  handler: LongConnectionInboundHandler
): LongConnectionRuntime => {
  runtime.setInboundHandler(handler);
  return runtime;
};
