// pi-ai's built-in providers by id and name, with the labels of the ways each signs in, a kind declared for each.
// A constant list, so the page, a session's worker and the server declare the kinds and list their sign-in flows
// without loading pi-ai's providers and their model data. A test pins it both ways to pi-ai's `builtinProviders()` and
// the Google AI Ultra plan's, which pi-ai leaves out of them (it needs the app's own Google client).

import type { ProviderTypeId } from "./contract.ts";

/**
 * Each built-in provider's id (pi-ai's: `providerType`), its name as people read it, and the labels of its sign-in
 * methods: `oauth` when it signs in by OAuth, `apiKey` when its API key has a login (pi-ai's own texts); `deviceCode`
 * when its OAuth shows a device code only, never the provider's page first (the sign-in form opens no tab for it).
 */
export type BuiltInProvider = {
	readonly providerType: string;
	readonly name: string;
	readonly oauth?: string;
	readonly apiKey?: string;
	readonly deviceCode?: true;
};

/** pi-ai's built-in providers (see `BuiltInProvider`), in pi-ai's order, the Google AI Ultra plan's after Google's. */
export const BUILT_IN_PROVIDERS = [
	{ providerType: "amazon-bedrock", name: "Amazon Bedrock", apiKey: "AWS credentials or bearer token" },
	{ providerType: "ant-ling", name: "Ant Ling", apiKey: "Ant Ling API key" },
	{
		providerType: "anthropic",
		name: "Anthropic",
		oauth: "Anthropic (Claude Pro/Max)",
		apiKey: "Anthropic API key",
	},
	{ providerType: "azure", name: "Azure", apiKey: "Azure OpenAI API key" },
	{ providerType: "baseten", name: "Baseten", apiKey: "Baseten API key" },
	{ providerType: "cerebras", name: "Cerebras", apiKey: "Cerebras API key" },
	{ providerType: "cloudflare-ai-gateway", name: "Cloudflare AI Gateway", apiKey: "Cloudflare API key" },
	{ providerType: "cloudflare-workers-ai", name: "Cloudflare Workers AI", apiKey: "Cloudflare API key" },
	{ providerType: "deepseek", name: "DeepSeek", apiKey: "DeepSeek API key" },
	{ providerType: "fireworks", name: "Fireworks", apiKey: "Fireworks API key" },
	{
		providerType: "github-copilot",
		name: "GitHub Copilot",
		oauth: "GitHub Copilot",
		apiKey: "GitHub Copilot token",
		deviceCode: true,
	},
	{ providerType: "google", name: "Google", apiKey: "Gemini API key" },
	{ providerType: "google-ai-ultra", name: "Google AI Ultra plan", oauth: "Sign in with Google (AI Ultra)" },
	{ providerType: "google-vertex", name: "Google Vertex AI", apiKey: "Google Cloud credentials" },
	{ providerType: "groq", name: "Groq", apiKey: "Groq API key" },
	{ providerType: "huggingface", name: "Hugging Face", apiKey: "Hugging Face token" },
	{
		providerType: "kimi-coding",
		name: "Kimi For Coding",
		oauth: "Sign in with Kimi Code",
		apiKey: "Kimi API key",
		deviceCode: true,
	},
	{ providerType: "matilda", name: "Matilda", oauth: "Matilda", apiKey: "Matilda API key" },
	{ providerType: "meta", name: "Meta", oauth: "Sign in with Meta", apiKey: "Meta Model API key", deviceCode: true },
	{ providerType: "minimax", name: "MiniMax", apiKey: "MiniMax API key" },
	{ providerType: "minimax-cn", name: "MiniMax CN", apiKey: "MiniMax CN API key" },
	{ providerType: "mistral", name: "Mistral", apiKey: "Mistral API key" },
	{ providerType: "moonshotai", name: "Moonshot AI", apiKey: "Moonshot AI API key" },
	{ providerType: "moonshotai-cn", name: "Moonshot AI CN", apiKey: "Moonshot AI API key" },
	{ providerType: "nvidia", name: "NVIDIA", apiKey: "NVIDIA API key" },
	{ providerType: "openai", name: "OpenAI", oauth: "Sign in with ChatGPT", apiKey: "OpenAI API key" },
	{ providerType: "openai-codex", name: "OpenAI Codex", oauth: "OpenAI (ChatGPT Plus/Pro)" },
	{ providerType: "opencode", name: "OpenCode Zen", apiKey: "OpenCode API key" },
	{ providerType: "opencode-go", name: "OpenCode Go", apiKey: "OpenCode API key" },
	{ providerType: "openrouter", name: "OpenRouter", oauth: "Sign in with OpenRouter", apiKey: "OpenRouter API key" },
	{ providerType: "qwen-token-plan", name: "Qwen Token Plan Team", apiKey: "Qwen Token Plan Team API key" },
	{ providerType: "qwen-token-plan-cn", name: "Qwen Token Plan Team CN", apiKey: "Qwen Token Plan Team CN API key" },
	{
		providerType: "qwen-token-plan-individual",
		name: "Qwen Token Plan Individual",
		apiKey: "Qwen Token Plan Individual API key",
	},
	{
		providerType: "qwen-token-plan-individual-cn",
		name: "Qwen Token Plan Individual CN",
		apiKey: "Qwen Token Plan Individual CN API key",
	},
	{ providerType: "radius", name: "Radius", oauth: "Radius", apiKey: "Radius API key" },
	{ providerType: "together", name: "Together", apiKey: "Together API key" },
	{ providerType: "typesafe", name: "TypeSafe", apiKey: "TypeSafe API key" },
	{ providerType: "vercel-ai-gateway", name: "Vercel AI Gateway", apiKey: "Vercel AI Gateway API key" },
	{
		providerType: "xai",
		name: "xAI",
		oauth: "Sign in with SuperGrok or X Premium",
		apiKey: "xAI API key",
		deviceCode: true,
	},
	{ providerType: "xiaomi", name: "Xiaomi", apiKey: "Xiaomi API key" },
	{ providerType: "xiaomi-token-plan-ams", name: "Xiaomi Token Plan AMS", apiKey: "Xiaomi Token Plan AMS API key" },
	{ providerType: "xiaomi-token-plan-cn", name: "Xiaomi Token Plan CN", apiKey: "Xiaomi Token Plan CN API key" },
	{ providerType: "xiaomi-token-plan-sgp", name: "Xiaomi Token Plan SGP", apiKey: "Xiaomi Token Plan SGP API key" },
	{ providerType: "zai", name: "Z.AI", apiKey: "Z.AI API key" },
	{ providerType: "zai-coding-cn", name: "Z.AI Coding CN", apiKey: "Z.AI Coding CN API key" },
] as const satisfies readonly BuiltInProvider[];

/** Built-in provider `provider`'s pi-ai id, as the server and the worker key its provider: made here, from the list. */
export function providerTypeOf(provider: BuiltInProvider): ProviderTypeId {
	return provider.providerType as ProviderTypeId;
}
