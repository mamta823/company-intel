import "server-only";

/** Reads API keys on the server. Keys never reach the browser. */
export function getEnv() {
  return {
    firecrawlKey: process.env.FIRECRAWL_API_KEY?.trim() || "",
    crustdataKey: process.env.CRUSTDATA_API_KEY?.trim() || "",
    serpApiKey: process.env.SERPAPI_API_KEY?.trim() || "",
    anthropicKey: process.env.ANTHROPIC_API_KEY?.trim() || "",
    openaiKey: process.env.OPENAI_API_KEY?.trim() || "",
    openaiModel: process.env.OPENAI_MODEL?.trim() || "",
    useMock: process.env.USE_MOCK_DATA === "true",
  };
}

export function missingKeys(env: ReturnType<typeof getEnv>): string[] {
  const missing: string[] = [];
  if (!env.firecrawlKey) missing.push("FIRECRAWL_API_KEY");
  if (!env.crustdataKey) missing.push("CRUSTDATA_API_KEY");
  if (!env.serpApiKey) missing.push("SERPAPI_API_KEY");
  return missing;
}
