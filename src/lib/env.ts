import "server-only";

/** Reads API keys on the server. Keys never reach the browser. */
export function getEnv() {
  return {
    firecrawlKey: process.env.FIRECRAWL_API_KEY?.trim() || "",
    apolloKey: process.env.APOLLO_API_KEY?.trim() || "",
    serpApiKey: process.env.SERPAPI_API_KEY?.trim() || "",
    useMock: process.env.USE_MOCK_DATA === "true",
  };
}

export function missingKeys(env: ReturnType<typeof getEnv>): string[] {
  const missing: string[] = [];
  if (!env.firecrawlKey) missing.push("FIRECRAWL_API_KEY");
  if (!env.apolloKey) missing.push("APOLLO_API_KEY");
  if (!env.serpApiKey) missing.push("SERPAPI_API_KEY");
  return missing;
}
