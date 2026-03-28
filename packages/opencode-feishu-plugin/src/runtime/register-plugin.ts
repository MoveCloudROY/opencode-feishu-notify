import { computeBridgeIngressSignature } from "../sdk/bridge-publisher.js";

export type RegisterPluginDeps = {
  bridgeIngressUrl: string;
  bridgeSharedSecret: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

export const sendRegisterPlugin = async (deps: RegisterPluginDeps): Promise<void> => {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const sentAtDate = now();
  const sentAt = sentAtDate.toISOString();
  const unixTimestampSeconds = String(Math.floor(sentAtDate.getTime() / 1000));
  const requestId = `plugin-register-${unixTimestampSeconds}`;

  const body = JSON.stringify({
    requestId,
    sentAt,
    operation: { operation: "register_plugin" }
  });

  const signature = computeBridgeIngressSignature(
    deps.bridgeSharedSecret,
    unixTimestampSeconds,
    body
  );

  try {
    await fetchImpl(deps.bridgeIngressUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-feishu-plugin-timestamp": unixTimestampSeconds,
        "x-feishu-plugin-signature": signature
      },
      body
    });
  } catch {}
};
