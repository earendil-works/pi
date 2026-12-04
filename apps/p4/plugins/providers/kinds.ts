// pi-ai's built-in providers, by id and name, as the providers plugin declares a kind for each (`providers.<id>`), with
// the labels of the ways each signs in: a constant list, so the page, a session's worker and the server declare the
// kinds and list their sign-in flows without loading pi-ai's providers and their model data (a provider is loaded at
// its first sign-in, request or account read). A test pins it to pi-ai's `builtinProviders()` both ways.

/**
 * Each built-in provider's id (pi-ai's), its name as people read it, and the labels of its sign-in methods: `oauth`
 * when it signs in by OAuth, `apiKey` when its API key has a login (pi-ai's own texts).
 */
export type BuiltInProvider = {
	readonly id: string;
	readonly name: string;
	readonly oauth?: string;
	readonly apiKey?: string;
};

/** pi-ai's built-in providers (see `BuiltInProvider`), in pi-ai's order. */
export const BUILT_IN_PROVIDERS = [
	{ id: "amazon-bedrock", name: "Amazon Bedrock", apiKey: "AWS credentials or bearer token" },
	{ id: "ant-ling", name: "Ant Ling", apiKey: "Ant Ling API key" },
	{ id: "anthropic", name: "Anthropic", oauth: "Anthropic (Claude Pro/Max)", apiKey: "Anthropic API key" },
	{ id: "azure", name: "Azure", apiKey: "Azure OpenAI API key" },
	{ id: "baseten", name: "Baseten", apiKey: "Baseten API key" },
	{ id: "cerebras", name: "Cerebras", apiKey: "Cerebras API key" },
	{ id: "cloudflare-ai-gateway", name: "Cloudflare AI Gateway", apiKey: "Cloudflare API key" },
	{ id: "cloudflare-workers-ai", name: "Cloudflare Workers AI", apiKey: "Cloudflare API key" },
	{ id: "deepseek", name: "DeepSeek", apiKey: "DeepSeek API key" },
	{ id: "fireworks", name: "Fireworks", apiKey: "Fireworks API key" },
	{ id: "github-copilot", name: "GitHub Copilot", oauth: "GitHub Copilot", apiKey: "GitHub Copilot token" },
	{ id: "google", name: "Google", apiKey: "Gemini API key" },
	{ id: "google-vertex", name: "Google Vertex AI", apiKey: "Google Cloud credentials" },
	{ id: "groq", name: "Groq", apiKey: "Groq API key" },
	{ id: "huggingface", name: "Hugging Face", apiKey: "Hugging Face token" },
	{ id: "kimi-coding", name: "Kimi For Coding", oauth: "Sign in with Kimi Code", apiKey: "Kimi API key" },
	{ id: "meta", name: "Meta", oauth: "Sign in with Meta", apiKey: "Meta Model API key" },
	{ id: "minimax", name: "MiniMax", apiKey: "MiniMax API key" },
	{ id: "minimax-cn", name: "MiniMax CN", apiKey: "MiniMax CN API key" },
	{ id: "mistral", name: "Mistral", apiKey: "Mistral API key" },
	{ id: "moonshotai", name: "Moonshot AI", apiKey: "Moonshot AI API key" },
	{ id: "moonshotai-cn", name: "Moonshot AI CN", apiKey: "Moonshot AI API key" },
	{ id: "nvidia", name: "NVIDIA", apiKey: "NVIDIA API key" },
	{ id: "openai", name: "OpenAI", oauth: "Sign in with ChatGPT", apiKey: "OpenAI API key" },
	{ id: "openai-codex", name: "OpenAI Codex", oauth: "OpenAI (ChatGPT Plus/Pro)" },
	{ id: "opencode", name: "OpenCode Zen", apiKey: "OpenCode API key" },
	{ id: "opencode-go", name: "OpenCode Go", apiKey: "OpenCode API key" },
	{ id: "openrouter", name: "OpenRouter", oauth: "Sign in with OpenRouter", apiKey: "OpenRouter API key" },
	{ id: "qwen-token-plan", name: "Qwen Token Plan Team", apiKey: "Qwen Token Plan Team API key" },
	{ id: "qwen-token-plan-cn", name: "Qwen Token Plan Team CN", apiKey: "Qwen Token Plan Team CN API key" },
	{
		id: "qwen-token-plan-individual",
		name: "Qwen Token Plan Individual",
		apiKey: "Qwen Token Plan Individual API key",
	},
	{
		id: "qwen-token-plan-individual-cn",
		name: "Qwen Token Plan Individual CN",
		apiKey: "Qwen Token Plan Individual CN API key",
	},
	{ id: "radius", name: "Radius", oauth: "Radius", apiKey: "Radius API key" },
	{ id: "together", name: "Together", apiKey: "Together API key" },
	{ id: "typesafe", name: "TypeSafe", apiKey: "TypeSafe API key" },
	{ id: "vercel-ai-gateway", name: "Vercel AI Gateway", apiKey: "Vercel AI Gateway API key" },
	{ id: "xai", name: "xAI", oauth: "Sign in with SuperGrok or X Premium", apiKey: "xAI API key" },
	{ id: "xiaomi", name: "Xiaomi", apiKey: "Xiaomi API key" },
	{ id: "xiaomi-token-plan-ams", name: "Xiaomi Token Plan AMS", apiKey: "Xiaomi Token Plan AMS API key" },
	{ id: "xiaomi-token-plan-cn", name: "Xiaomi Token Plan CN", apiKey: "Xiaomi Token Plan CN API key" },
	{ id: "xiaomi-token-plan-sgp", name: "Xiaomi Token Plan SGP", apiKey: "Xiaomi Token Plan SGP API key" },
	{ id: "zai", name: "Z.AI", apiKey: "Z.AI API key" },
	{ id: "zai-coding-cn", name: "Z.AI Coding CN", apiKey: "Z.AI Coding CN API key" },
] as const satisfies readonly BuiltInProvider[];

/** A built-in provider's id. */
export type BuiltInProviderId = (typeof BUILT_IN_PROVIDERS)[number]["id"];
