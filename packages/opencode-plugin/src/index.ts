export async function plugin(_input: {
  config: Record<string, string>;
}): Promise<{ tool: Record<string, unknown> }> {
  return { tool: {} };
}
