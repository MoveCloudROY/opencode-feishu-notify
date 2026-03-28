import { computeBridgeIngressSignature } from "./bridge-publisher.js";

export type SignedBridgeTransportDeps = {
  bridgeIngressUrl: string;
  bridgeSharedSecret: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  requestIdFactory?: () => string;
};

export type SignedBridgeOperationRequest<TOperation> = {
  operation: TOperation;
  sentAt?: string;
  requestId?: string;
};

export const createSignedBridgeTransport = (deps: SignedBridgeTransportDeps) => {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  let requestCounter = 0;

  const postOperation = async <TOperation>(
    input: SignedBridgeOperationRequest<TOperation>
  ): Promise<Response> => {
    const sentAtDate = input.sentAt ? new Date(input.sentAt) : now();
    const sentAt = sentAtDate.toISOString();
    const unixTimestampSeconds = String(Math.floor(sentAtDate.getTime() / 1000));
    const requestId = input.requestId ?? deps.requestIdFactory?.() ?? `plugin-request-${++requestCounter}`;

    const body = JSON.stringify({
      requestId,
      sentAt,
      operation: input.operation
    });
    const signature = computeBridgeIngressSignature(
      deps.bridgeSharedSecret,
      unixTimestampSeconds,
      body
    );

    return fetchImpl(deps.bridgeIngressUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-feishu-plugin-timestamp": unixTimestampSeconds,
        "x-feishu-plugin-signature": signature
      },
      body
    });
  };

  return {
    postOperation
  };
};
