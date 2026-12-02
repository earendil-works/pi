// pi-ai's built-in providers, by id and name, as the providers plugin declares a kind for each (`providers.<id>`): a
// constant list, so the page and a session's worker declare the kinds without loading pi-ai's providers and their model
// data. A test pins it to pi-ai's `builtinProviders()` both ways, ids and names.

/** Each built-in provider's id (pi-ai's) and its name as people read it. */
export const BUILT_IN_PROVIDERS = [
	{ id: "amazon-bedrock", name: "Amazon Bedrock" },
	{ id: "ant-ling", name: "Ant Ling" },
	{ id: "anthropic", name: "Anthropic" },
	{ id: "azure", name: "Azure" },
	{ id: "baseten", name: "Baseten" },
	{ id: "cerebras", name: "Cerebras" },
	{ id: "cloudflare-ai-gateway", name: "Cloudflare AI Gateway" },
	{ id: "cloudflare-workers-ai", name: "Cloudflare Workers AI" },
	{ id: "deepseek", name: "DeepSeek" },
	{ id: "fireworks", name: "Fireworks" },
	{ id: "github-copilot", name: "GitHub Copilot" },
	{ id: "google", name: "Google" },
	{ id: "google-vertex", name: "Google Vertex AI" },
	{ id: "groq", name: "Groq" },
	{ id: "huggingface", name: "Hugging Face" },
	{ id: "kimi-coding", name: "Kimi For Coding" },
	{ id: "meta", name: "Meta" },
	{ id: "minimax", name: "MiniMax" },
	{ id: "minimax-cn", name: "MiniMax CN" },
	{ id: "mistral", name: "Mistral" },
	{ id: "moonshotai", name: "Moonshot AI" },
	{ id: "moonshotai-cn", name: "Moonshot AI CN" },
	{ id: "nvidia", name: "NVIDIA" },
	{ id: "openai", name: "OpenAI" },
	{ id: "openai-codex", name: "OpenAI Codex" },
	{ id: "opencode", name: "OpenCode Zen" },
	{ id: "opencode-go", name: "OpenCode Go" },
	{ id: "openrouter", name: "OpenRouter" },
	{ id: "qwen-token-plan", name: "Qwen Token Plan Team" },
	{ id: "qwen-token-plan-cn", name: "Qwen Token Plan Team CN" },
	{ id: "qwen-token-plan-individual", name: "Qwen Token Plan Individual" },
	{ id: "qwen-token-plan-individual-cn", name: "Qwen Token Plan Individual CN" },
	{ id: "radius", name: "Radius" },
	{ id: "together", name: "Together" },
	{ id: "typesafe", name: "TypeSafe" },
	{ id: "vercel-ai-gateway", name: "Vercel AI Gateway" },
	{ id: "xai", name: "xAI" },
	{ id: "xiaomi", name: "Xiaomi" },
	{ id: "xiaomi-token-plan-ams", name: "Xiaomi Token Plan AMS" },
	{ id: "xiaomi-token-plan-cn", name: "Xiaomi Token Plan CN" },
	{ id: "xiaomi-token-plan-sgp", name: "Xiaomi Token Plan SGP" },
	{ id: "zai", name: "Z.AI" },
	{ id: "zai-coding-cn", name: "Z.AI Coding CN" },
] as const;

/** A built-in provider's id. */
export type BuiltInProviderId = (typeof BUILT_IN_PROVIDERS)[number]["id"];
