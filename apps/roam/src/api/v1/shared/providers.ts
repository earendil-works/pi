// pi-ai's built-in providers for a session's worker and the server, each loaded on its first use.
// A process holds only the providers it uses: all of them at once cost about 12 MiB more per worker than one (slayer,
// Node 26, 2026-11-26). So the dynamic imports are the point (the one place Pi Roam imports late).
// pi-ai's OAuth flows and Bedrock's request code load late too, by literal imports registered here: without them pi-ai
// loads them by a path next to its own module, which a release's bundle (its chunks) does not have.

import type { OAuthCredential, Provider } from "@earendil-works/pi-ai";
import { registerLazyBedrockProvider } from "@earendil-works/pi-ai/lazy-bedrock-provider";
import { registerLazyOAuthFlows } from "@earendil-works/pi-ai/lazy-oauth";
import type { GoogleAiUltraClient } from "@earendil-works/pi-ai/providers/google-ai-ultra";

registerLazyOAuthFlows();
registerLazyBedrockProvider();

/** Built-in provider `id`, loaded and made on first use; `undefined` for an id Pi Roam has no provider of. */
export async function loadProvider(id: string): Promise<Provider | undefined> {
	return Object.hasOwn(BUILT_IN, id) ? BUILT_IN[id]!() : undefined;
}

/** pi-ai's default Radius gateway (`DEFAULT_RADIUS_GATEWAY`). */
const DEFAULT_RADIUS_GATEWAY = "https://radius.pi.dev";

/** The host names that are this machine. */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * The Radius gateway this Pi uses, one rule for pi-ai's Radius provider and the Radius plugin:
 * `PI_ROAM_RADIUS_GATEWAY`'s origin when set (another Radius, a test's stand-in), `https:` unless it is this machine (a
 * stand-in on a loopback address); else Radius's own. Any other value throws, naming the variable.
 */
export function radiusGateway(): string {
	return configuredOrigin("PI_ROAM_RADIUS_GATEWAY", DEFAULT_RADIUS_GATEWAY);
}

/** pi.dev, where live model catalogs come from unless `PI_ROAM_MODEL_CATALOG` names another origin. */
const PI_DEV = "https://pi.dev";

/**
 * Where this Pi's server fetches live model catalogs (`ServerRuntime.modelCatalogOrigin`), by `radiusGateway`'s rule:
 * `PI_ROAM_MODEL_CATALOG`'s origin when set, else pi.dev. Any other value throws, naming the variable.
 */
export function modelCatalogOrigin(): string {
	return configuredOrigin("PI_ROAM_MODEL_CATALOG", PI_DEV);
}

/**
 * The origin environment variable `variable` names (a trust boundary: the server's environment), `https:` unless it is
 * this machine; `fallback` when it is unset or empty. Any other value throws, naming the variable.
 */
function configuredOrigin(variable: string, fallback: string): string {
	const configured = process.env[variable];
	if (configured === undefined || configured === "") return fallback;
	const url = URL.canParse(configured) ? new URL(configured) : undefined;
	const loopback = url !== undefined && LOOPBACK.has(url.hostname);
	if (url === undefined || (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))) {
		throw new Error(`pi-roam: ${variable} must be an https: origin, not ${configured}`);
	}
	return url.origin;
}

/**
 * Radius `provider` reading an OAuth credential that records no gateway as the default gateway's. pi-ai records the
 * issuing gateway in a Radius credential (`gateway`) and refuses another gateway's, but passes one without (it cannot
 * know where it came from). In Pi Roam each such credential came from the default gateway (the base passed none to
 * pi-ai's Radius provider then), so with `PI_ROAM_RADIUS_GATEWAY` set it is refused (sign in again) instead of sent
 * there.
 */
function withDefaultIssuer(provider: Provider): Provider {
	const oauth = provider.auth.oauth;
	const refreshModels = provider.refreshModels;
	if (oauth === undefined) return provider;
	const issued = (credential: OAuthCredential): OAuthCredential =>
		credential.gateway === undefined ? { ...credential, gateway: DEFAULT_RADIUS_GATEWAY } : credential;
	return {
		...provider,
		auth: {
			...provider.auth,
			oauth: {
				...oauth,
				refresh: (credential, signal) => oauth.refresh(issued(credential), signal),
				toAuth: (credential) => oauth.toAuth(issued(credential)),
			},
		},
		// The catalog refresh sends the credential's token to the gateway too.
		...(refreshModels === undefined
			? {}
			: {
					refreshModels: (context) =>
						refreshModels({
							...context,
							credential: context.credential?.type === "oauth" ? issued(context.credential) : context.credential,
						}),
				}),
	};
}

/**
 * The Google OAuth client the Google AI Ultra plan's sign-in uses: pi's own (`PI_GOOGLE_AI_ULTRA_CLIENT`,
 * `packages/coding-agent/src/core/client-identity.ts`), copied because Pi Roam doesn't depend on the coding agent; a
 * test holds the two equal. Forks register their own client with Google. The secret is public by design: an installed
 * app can't keep one (RFC 8252 8.5).
 */
const GOOGLE_AI_ULTRA_CLIENT: GoogleAiUltraClient = {
	clientId: "1023131902207-qip7ip8p3hl0hi4cptjkv2dkigkt03om.apps.googleusercontent.com",
	clientSecret: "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",
};

/** Each built-in provider's module, by provider id (the module's name), and its factory. */
const BUILT_IN: Readonly<Record<string, () => Promise<Provider>>> = {
	"amazon-bedrock": async () =>
		(await import("@earendil-works/pi-ai/providers/amazon-bedrock")).amazonBedrockProvider(),
	"ant-ling": async () => (await import("@earendil-works/pi-ai/providers/ant-ling")).antLingProvider(),
	// Tools keep their names under a Claude subscription too: renamed to Claude Code's (`read` as `Read`), the model
	// names them so where Pi Roam compares names exactly, e.g. a subagent's tool allowlist.
	anthropic: async () =>
		(await import("@earendil-works/pi-ai/providers/anthropic")).anthropicProvider({ claudeCodeToolNames: false }),
	azure: async () => (await import("@earendil-works/pi-ai/providers/azure")).azureProvider(),
	baseten: async () => (await import("@earendil-works/pi-ai/providers/baseten")).basetenProvider(),
	cerebras: async () => (await import("@earendil-works/pi-ai/providers/cerebras")).cerebrasProvider(),
	"cloudflare-ai-gateway": async () =>
		(await import("@earendil-works/pi-ai/providers/cloudflare-ai-gateway")).cloudflareAIGatewayProvider(),
	"cloudflare-workers-ai": async () =>
		(await import("@earendil-works/pi-ai/providers/cloudflare-workers-ai")).cloudflareWorkersAIProvider(),
	deepseek: async () => (await import("@earendil-works/pi-ai/providers/deepseek")).deepseekProvider(),
	fireworks: async () => (await import("@earendil-works/pi-ai/providers/fireworks")).fireworksProvider(),
	"github-copilot": async () =>
		(await import("@earendil-works/pi-ai/providers/github-copilot")).githubCopilotProvider(),
	google: async () => (await import("@earendil-works/pi-ai/providers/google")).googleProvider(),
	// Not one of pi-ai's `builtinProviders()`: the app passes its Google client.
	"google-ai-ultra": async () =>
		(await import("@earendil-works/pi-ai/providers/google-ai-ultra")).googleAiUltraProvider(GOOGLE_AI_ULTRA_CLIENT),
	"google-vertex": async () => (await import("@earendil-works/pi-ai/providers/google-vertex")).googleVertexProvider(),
	groq: async () => (await import("@earendil-works/pi-ai/providers/groq")).groqProvider(),
	huggingface: async () => (await import("@earendil-works/pi-ai/providers/huggingface")).huggingfaceProvider(),
	"kimi-coding": async () => (await import("@earendil-works/pi-ai/providers/kimi-coding")).kimiCodingProvider(),
	matilda: async () => (await import("@earendil-works/pi-ai/providers/matilda")).matildaProvider(),
	meta: async () => (await import("@earendil-works/pi-ai/providers/meta")).metaProvider(),
	minimax: async () => (await import("@earendil-works/pi-ai/providers/minimax")).minimaxProvider(),
	"minimax-cn": async () => (await import("@earendil-works/pi-ai/providers/minimax-cn")).minimaxCnProvider(),
	mistral: async () => (await import("@earendil-works/pi-ai/providers/mistral")).mistralProvider(),
	moonshotai: async () => (await import("@earendil-works/pi-ai/providers/moonshotai")).moonshotaiProvider(),
	"moonshotai-cn": async () => (await import("@earendil-works/pi-ai/providers/moonshotai-cn")).moonshotaiCnProvider(),
	nvidia: async () => (await import("@earendil-works/pi-ai/providers/nvidia")).nvidiaProvider(),
	openai: async () => (await import("@earendil-works/pi-ai/providers/openai")).openaiProvider(),
	"openai-codex": async () => (await import("@earendil-works/pi-ai/providers/openai-codex")).openaiCodexProvider(),
	opencode: async () => (await import("@earendil-works/pi-ai/providers/opencode")).opencodeProvider(),
	"opencode-go": async () => (await import("@earendil-works/pi-ai/providers/opencode-go")).opencodeGoProvider(),
	openrouter: async () => (await import("@earendil-works/pi-ai/providers/openrouter")).openrouterProvider(),
	"qwen-token-plan": async () =>
		(await import("@earendil-works/pi-ai/providers/qwen-token-plan")).qwenTokenPlanProvider(),
	"qwen-token-plan-cn": async () =>
		(await import("@earendil-works/pi-ai/providers/qwen-token-plan-cn")).qwenTokenPlanCnProvider(),
	"qwen-token-plan-individual": async () =>
		(await import("@earendil-works/pi-ai/providers/qwen-token-plan-individual")).qwenTokenPlanIndividualProvider(),
	"qwen-token-plan-individual-cn": async () =>
		(
			await import("@earendil-works/pi-ai/providers/qwen-token-plan-individual-cn")
		).qwenTokenPlanIndividualCnProvider(),
	// The gateway this Pi uses (`radiusGateway`): the same one the Radius plugin connects through. Its sign-ins name
	// Pi Roam, so Radius sends a new account straight back here instead of offering it a membership first.
	radius: async () =>
		withDefaultIssuer(
			(await import("@earendil-works/pi-ai/providers/radius")).radiusProvider({
				gateway: radiusGateway(),
				product: "pi-roam",
			}),
		),
	together: async () => (await import("@earendil-works/pi-ai/providers/together")).togetherProvider(),
	typesafe: async () => (await import("@earendil-works/pi-ai/providers/typesafe")).typesafeProvider(),
	"vercel-ai-gateway": async () =>
		(await import("@earendil-works/pi-ai/providers/vercel-ai-gateway")).vercelAIGatewayProvider(),
	xai: async () => (await import("@earendil-works/pi-ai/providers/xai")).xaiProvider(),
	xiaomi: async () => (await import("@earendil-works/pi-ai/providers/xiaomi")).xiaomiProvider(),
	"xiaomi-token-plan-ams": async () =>
		(await import("@earendil-works/pi-ai/providers/xiaomi-token-plan-ams")).xiaomiTokenPlanAmsProvider(),
	"xiaomi-token-plan-cn": async () =>
		(await import("@earendil-works/pi-ai/providers/xiaomi-token-plan-cn")).xiaomiTokenPlanCnProvider(),
	"xiaomi-token-plan-sgp": async () =>
		(await import("@earendil-works/pi-ai/providers/xiaomi-token-plan-sgp")).xiaomiTokenPlanSgpProvider(),
	zai: async () => (await import("@earendil-works/pi-ai/providers/zai")).zaiProvider(),
	"zai-coding-cn": async () => (await import("@earendil-works/pi-ai/providers/zai-coding-cn")).zaiCodingCnProvider(),
};
