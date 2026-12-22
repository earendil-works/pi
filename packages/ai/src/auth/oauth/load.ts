import type { OAuthAuth } from "../types.ts";
import type { GoogleAiUltraClient } from "./google-ai-ultra.ts";
import type { RadiusOAuthOptions } from "./radius.ts";

/**
 * Loads an OAuth flow module through a variable specifier so bundlers cannot
 * follow the import into Node-only flow code (`node:http` callback servers,
 * `node:crypto` PKCE). The `.ts`/`.js` rewrite keeps the trick working from
 * both source and built output. The specifier is resolved against this
 * module's URL, not left relative: a bundler inlining this file (Chord's
 * worker base) keeps the variable import, which would otherwise resolve
 * against the bundle's location.
 */
const importOAuthModule = (specifier: string): Promise<unknown> => {
	const runtimeSpecifier = import.meta.url.endsWith(".js")
		? specifier.replace(/\.ts$/, ".js")
		: specifier;
	return import(new URL(runtimeSpecifier, import.meta.url).href);
};

type OAuthFlowLoaders = {
	anthropic: () => OAuthAuth | Promise<OAuthAuth>;
	openaiCodex: () => OAuthAuth | Promise<OAuthAuth>;
	openaiChatGPT: () => OAuthAuth | Promise<OAuthAuth>;
	githubCopilot: () => OAuthAuth | Promise<OAuthAuth>;
	googleAiUltra: (
		client: GoogleAiUltraClient,
	) => OAuthAuth | Promise<OAuthAuth>;
	openrouter: () => OAuthAuth | Promise<OAuthAuth>;
	kimiCoding: () => OAuthAuth | Promise<OAuthAuth>;
	meta: () => OAuthAuth | Promise<OAuthAuth>;
	matilda: () => OAuthAuth | Promise<OAuthAuth>;
	xai: () => OAuthAuth | Promise<OAuthAuth>;
	radius: (options: RadiusOAuthOptions) => OAuthAuth | Promise<OAuthAuth>;
};

let bundledLoaders: OAuthFlowLoaders | undefined;

/** Registers statically bundled OAuth flows for standalone Bun binaries. */
export function registerBundledOAuthFlowLoaders(
	loaders: OAuthFlowLoaders,
): void {
	bundledLoaders = loaders;
}

export const loadAnthropicOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.anthropic();
	return (
		(await importOAuthModule("./anthropic.ts")) as {
			anthropicOAuth: OAuthAuth;
		}
	).anthropicOAuth;
};

export const loadOpenAICodexOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.openaiCodex();
	return (
		(await importOAuthModule("./openai-codex.ts")) as {
			openaiCodexOAuth: OAuthAuth;
		}
	).openaiCodexOAuth;
};

export const loadOpenAIChatGPTOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.openaiChatGPT();
	return (
		(await importOAuthModule("./openai-chatgpt.ts")) as {
			openaiChatGPTOAuth: OAuthAuth;
		}
	).openaiChatGPTOAuth;
};

export const loadGitHubCopilotOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.githubCopilot();
	return (
		(await importOAuthModule("./github-copilot.ts")) as {
			githubCopilotOAuth: OAuthAuth;
		}
	).githubCopilotOAuth;
};

export const loadGoogleAiUltraOAuth = async (
	client: GoogleAiUltraClient,
): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.googleAiUltra(client);
	return (
		(await importOAuthModule("./google-ai-ultra.ts")) as {
			createGoogleAiUltraOAuth: (
				client: GoogleAiUltraClient,
			) => OAuthAuth;
		}
	).createGoogleAiUltraOAuth(client);
};

export const loadOpenRouterOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.openrouter();
	return (
		(await importOAuthModule("./openrouter.ts")) as {
			openRouterOAuth: OAuthAuth;
		}
	).openRouterOAuth;
};

export const loadKimiCodingOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.kimiCoding();
	return (
		(await importOAuthModule("./kimi-coding.ts")) as {
			kimiCodingOAuth: OAuthAuth;
		}
	).kimiCodingOAuth;
};

export const loadMatildaOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.matilda();
	return (
		(await importOAuthModule("./matilda.ts")) as { matildaOAuth: OAuthAuth }
	).matildaOAuth;
};

export const loadMetaOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.meta();
	return ((await importOAuthModule("./meta.ts")) as { metaOAuth: OAuthAuth })
		.metaOAuth;
};

export const loadXaiOAuth = async (): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.xai();
	return ((await importOAuthModule("./xai.ts")) as { xaiOAuth: OAuthAuth })
		.xaiOAuth;
};

export const loadRadiusOAuth = async (
	options: RadiusOAuthOptions,
): Promise<OAuthAuth> => {
	if (bundledLoaders) return bundledLoaders.radius(options);
	return (
		(await importOAuthModule("./radius.ts")) as {
			createRadiusOAuth: (input: RadiusOAuthOptions) => OAuthAuth;
		}
	).createRadiusOAuth(options);
};
