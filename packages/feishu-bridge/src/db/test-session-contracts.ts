import { z } from "zod";

export const TestSessionStateSchema = z.enum([
  "started",
  "completed",
  "success",
  "interrupted",
  "awaiting_reply",
  "awaiting_authorization"
]);

export const TestSessionSchema = z.object({
  sessionId: z.string().min(1),
  openId: z.string().min(1),
  taskId: z.string().min(1).optional(),
  correlationId: z.string().min(1).optional(),
  state: TestSessionStateSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  lastProviderMessageId: z.string().min(1).optional()
});

export const AuthorizationDecisionSchema = z.enum(["approve", "reject"]);

export const AuthorizationResultSchema = z.object({
  sessionId: z.string().min(1),
  decision: AuthorizationDecisionSchema,
  decidedAt: z.string().datetime()
});

export type TestSession = z.infer<typeof TestSessionSchema>;
export type TestSessionState = z.infer<typeof TestSessionStateSchema>;
export type AuthorizationDecision = z.infer<typeof AuthorizationDecisionSchema>;
export type AuthorizationResult = z.infer<typeof AuthorizationResultSchema>;
