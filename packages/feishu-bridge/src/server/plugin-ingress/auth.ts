import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PREFIX = "sha256=";

export const computePluginIngressSignature = (
  sharedSecret: string,
  unixTimestampSeconds: string,
  rawBody: string
): string => {
  const digest = createHmac("sha256", sharedSecret)
    .update(`${unixTimestampSeconds}.${rawBody}`)
    .digest("hex");

  return `${SIGNATURE_PREFIX}${digest}`;
};

export const verifyPluginIngressSignature = (
  sharedSecret: string,
  unixTimestampSeconds: string,
  rawBody: string,
  providedSignature: string
): boolean => {
  const expected = computePluginIngressSignature(sharedSecret, unixTimestampSeconds, rawBody);

  const provided = Buffer.from(providedSignature);
  const expectedBuffer = Buffer.from(expected);

  if (provided.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(provided, expectedBuffer);
};

export const isSignatureWithinTolerance = (
  unixTimestampSeconds: string,
  nowMs: number,
  toleranceSeconds: number
): boolean => {
  const parsedTimestamp = Number.parseInt(unixTimestampSeconds, 10);
  if (!Number.isFinite(parsedTimestamp)) {
    return false;
  }

  const diffSeconds = Math.abs(Math.floor(nowMs / 1000) - parsedTimestamp);
  return diffSeconds <= toleranceSeconds;
};
