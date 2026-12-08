export type LlmProvider = "openai" | "anthropic";

export type LlmConfiguration = {
  provider: LlmProvider;
  modelName: string;
  apiKey: string;
};

export function getLlmConfiguration(env: NodeJS.ProcessEnv = process.env): LlmConfiguration {
  const rawProvider = env.LLM_PROVIDER?.trim().toLowerCase() || "openai";
  if (rawProvider !== "openai" && rawProvider !== "anthropic") {
    throw new Error("LLM_PROVIDER must be either openai or anthropic.");
  }
  if (rawProvider === "openai") {
    const apiKey = env.OPENAI_API_KEY?.trim();
    const modelName = env.LLM_MODEL?.trim();
    if (!apiKey || !modelName) throw new Error("OpenAI requires OPENAI_API_KEY and LLM_MODEL.");
    return { provider: rawProvider, apiKey, modelName };
  }
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  const modelName = env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5";
  if (!apiKey) throw new Error("Anthropic requires ANTHROPIC_API_KEY.");
  return { provider: rawProvider, apiKey, modelName };
}
