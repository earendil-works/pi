import type { ProviderEnv, ProviderHeaders } from "../types.ts";

/**
 * Request auth for a single model request. If a value cannot be expressed as
 * `apiKey`, `headers`, or `baseUrl`, it is provider config, not auth.
 */
export interface ModelAuth {
	apiKey?: string;
	headers?: ProviderHeaders;
	baseUrl?: string;
}

/**
 * Stored api-key credential. `env` holds provider-scoped environment/config
 * values such as Cloudflare account/gateway ids.
 */
export interface ApiKeyCredential {
	type: "api_key";
	key?: string;
	env?: ProviderEnv;
}

/** OAuth token data returned by extension compatibility flows. */
export interface OAuthCredentials {
	refresh: string;
	access: string;
	expires: number;
	[key: string]: unknown;
}

/** Stored canonical OAuth credential. */
export interface OAuthCredential extends OAuthCredentials {
	type: "oauth";
}

/** One type-tagged credential per provider — the shape of today's auth.json. */
export type Credential = ApiKeyCredential | OAuthCredential;

/** Non-secret credential metadata for account/status enumeration. */
export interface CredentialInfo {
	providerId: string;
	type: Credential["type"];
}

/** Optional cancellation for public auth and credential operations. */
export interface AuthOperationOptions {
	signal?: AbortSignal;
}

/**
 * App-owned credential storage, keyed by `Provider.id`, one credential per
 * provider. `modify` is the only write path, so every mutation is a
 * serialized read-modify-write; `Models.getAuth()` runs OAuth refresh inside
 * `modify` so concurrent requests cannot double-refresh a rotated token. The
 * app persists a credential after login via
 * `modify(provider.id, async () => credential)`. Login/logout orchestration
 * is app-owned.
 *
 * Error semantics: `read` resolves `undefined` for missing entries. Methods
 * reject only on storage failure; `Models` wraps such rejections in
 * `ModelsError` with code "auth". Best-effort stores that serve an in-memory
 * view and record persistence errors internally (like coding-agent's
 * AuthStorage) are valid implementations.
 */
export interface CredentialStore {
	/**
	 * Read the stored credential, possibly expired. Display/status use;
	 * resolved request auth comes from `Models.getAuth()`.
	 */
	read(providerId: string, options?: AuthOperationOptions): Promise<Credential | undefined>;

	/**
	 * List stored credential metadata without resolving or exposing secrets.
	 * Implementations must not execute configured API-key commands while listing.
	 */
	list(options?: AuthOperationOptions): Promise<readonly CredentialInfo[]>;

	/**
	 * Serialized write — the only write path. `fn` sees the current credential
	 * because correct writes (refresh, login-during-refresh) depend on it;
	 * return the new credential, or undefined to leave the entry unchanged.
	 * Mutual exclusion per provider id, cross-process too where the backing
	 * store supports it (e.g. a file lock). Resolves with the post-write
	 * credential. Rejections from `fn` propagate.
	 */
	modify(
		providerId: string,
		fn: (current: Credential | undefined) => Promise<Credential | undefined>,
		options?: AuthOperationOptions,
	): Promise<Credential | undefined>;

	/** Remove a credential (logout). Implementations serialize this against `modify`. */
	delete(providerId: string, options?: AuthOperationOptions): Promise<void>;
}

/** Environment access for auth resolution. Injectable for tests and browsers. */
export interface AuthContext {
	env(name: string): Promise<string | undefined>;
	/** Check whether a file exists. Supports a leading `~`. Always false in browsers. */
	fileExists(path: string): Promise<boolean>;
}

/** Result of resolving auth for a model. */
export interface AuthResult {
	auth: ModelAuth;
	/** Provider-scoped environment/config values resolved from credentials and ambient context. */
	env?: ProviderEnv;
	/** Human-readable label for status UI: "ANTHROPIC_API_KEY", "OAuth", "~/.aws/credentials". */
	source?: string;
}

export interface AuthCheck {
	source?: string;
	type: "api_key" | "oauth";
}

export type AuthType = "api_key" | "oauth";

/**
 * Prompt shown to the user during login. `signal` lets the flow cancel a
 * pending prompt when an out-of-band event resolves the step, e.g. a
 * `manual_code` prompt raced against a callback server, aborted when the
 * callback wins.
 */
export type AuthPrompt = { signal?: AbortSignal } & (
	| { type: "text"; message: string; placeholder?: string }
	| { type: "secret"; message: string; placeholder?: string }
	| {
			type: "select";
			message: string;
			options: readonly { id: string; label: string; description?: string }[];
			/**
			 * The option an app may pick without asking (one of `options`' ids), e.g. a browser login over a headless
			 * one; a CLI may preselect it. Apps that ignore it ask as before.
			 */
			default?: string;
	  }
	| { type: "manual_code"; message: string; placeholder?: string }
);

export interface AuthInfoLink {
	url: string;
	label?: string;
}

export type AuthEvent =
	| { type: "info"; message: string; links?: readonly AuthInfoLink[] }
	| { type: "auth_url"; url: string; instructions?: string }
	| {
			type: "device_code";
			userCode: string;
			verificationUri: string;
			/** `verificationUri` with the code filled in, for a link or a QR code, when the provider names one. */
			verificationUriComplete?: string;
			/** Offer best-effort browser opening on user confirmation. Defaults to true; clients may ignore it. */
			openBrowserOnConfirm?: boolean;
			/** Offer copying of userCode on user confirmation, replacing the clipboard. Defaults to true. */
			copyCodeOnConfirm?: boolean;
			intervalSeconds?: number;
			expiresInSeconds?: number;
	  }
	| { type: "progress"; message: string };

/** Addresses a login flow can send the browser back to, as its provider accepts them. */
export type AuthRedirectAccepts =
	/** Only this address, e.g. `http://localhost:1455/auth/callback` registered for OpenAI Codex. */
	| { type: "exact"; uri: string }
	/** Any `http://localhost` or `http://127.0.0.1` address with an explicit port; with `path`, only that path. */
	| { type: "loopback"; path?: string }
	/** Any `https` address, or a loopback address as for `loopback`. */
	| { type: "any" };

/** A login flow's request to the app to catch the browser's redirect for it. */
export interface AuthRedirectRequest {
	accepts: AuthRedirectAccepts;
	/**
	 * The `state` the redirect carries; absent when the provider sends none. The app catches only a redirect with
	 * this `state`; the flow checks it again.
	 */
	state?: string;
	/**
	 * Aborted once the flow no longer waits for the redirect (it arrived, the code was pasted, the login failed or was
	 * cancelled): stop catching.
	 */
	signal: AbortSignal;
}

/** A redirect the app catches for a login flow. */
export interface AuthRedirect {
	/** The address the flow puts into the authorization request; one of the request's `accepts`. */
	uri: string;
	/**
	 * Resolves with the full address the browser reached (with `code` and `state`, or `error`), as a pasted redirect
	 * URL would give it. Rejects when the app can no longer catch it; the login then fails.
	 */
	wait(): Promise<string>;
}

/**
 * Login interaction callbacks serving both api-key and OAuth flows.
 *
 * `prompt()` returns the entered/selected string (`select` returns the option
 * id). Rejects on cancel/abort. `signal` aborts the whole login flow;
 * per-prompt cancellation uses `AuthPrompt.signal`.
 */
export interface AuthInteraction {
	signal?: AbortSignal;

	prompt(prompt: AuthPrompt): Promise<string>;
	notify(event: AuthEvent): void;

	/**
	 * Optional: the app catches the browser's redirect for a browser sign-in itself, e.g. on its own web server when
	 * the browser cannot reach the flow's loopback listener. Answers undefined when it cannot for this request; the
	 * flow then listens itself, as without this member. Pasting the redirect URL stays possible either way.
	 */
	catchRedirect?(request: AuthRedirectRequest): Promise<AuthRedirect | undefined>;
}

/** Normalized interaction passed to provider login implementations. */
export type ProviderAuthInteraction = AuthInteraction & { signal: AbortSignal };

/**
 * Api-key auth: stored key/provider env plus ambient sources (env vars, AWS
 * profiles, ADC files). Ambient-only providers omit `login`.
 */
export interface ApiKeyAuth {
	/** Display name, e.g. "Anthropic API key". */
	name: string;

	/** Interactive setup (prompt for key/provider env). Absent = ambient-only. */
	login?(interaction: ProviderAuthInteraction): Promise<ApiKeyCredential>;

	/**
	 * Optional side-effect-free availability check. Use this when `resolve()` may
	 * execute commands or perform other request-time work. Missing means Models
	 * checks availability by resolving auth.
	 */
	check?(input: {
		ctx: AuthContext;
		credential?: ApiKeyCredential;
		signal: AbortSignal;
	}): Promise<AuthCheck | undefined>;

	/**
	 * Resolve auth from the stored credential and/or ambient sources, merging
	 * per field (`credential.key ?? env("...")`, `credential.env?.NAME ?? env("...")`).
	 * undefined = not configured. Resolution is provider-scoped; model-specific
	 * endpoint preparation happens after auth has been resolved.
	 */
	resolve(input: {
		ctx: AuthContext;
		credential?: ApiKeyCredential;
		signal: AbortSignal;
	}): Promise<AuthResult | undefined>;
}

/** App-supplied context for `Models.login`. */
export interface LoginOptions {
	/**
	 * Returns the stable ID of this app installation, e.g. sent to OpenAI as its
	 * agent host ID. Called only by login flows that need it, so apps can create
	 * the ID on first use and must return the same ID on every later call.
	 */
	getDeviceId?: () => string;
	/**
	 * Name this app introduces itself with during login, e.g. OpenAI's agent name hint and
	 * Codex originator. Defaults to pi's own name.
	 */
	agentName?: string;
}

/**
 * OAuth auth. The `refresh`/`toAuth` split lets `Models` own the locked
 * refresh pattern: `refresh` produces a credential, `toAuth` derives request
 * auth from whatever credential ends up stored.
 */
export interface OAuthAuth {
	/** Display name, e.g. "Anthropic (Claude Pro/Max)". */
	name: string;

	/** Whether access through this auth method is backed by a provider subscription. */
	isSubscription?: boolean;

	/** Selector label for the OAuth login option, e.g. "Sign in with SuperGrok or X Premium". */
	loginLabel?: string;

	/** Text shown after a successful sign-in, e.g. "Google AI Ultra plan connected". Default: "Logged in to <provider>". */
	signedInLabel?: string;

	login(interaction: ProviderAuthInteraction, options?: LoginOptions): Promise<OAuthCredential>;

	/**
	 * Exchange the refresh token. Network call; throws on failure
	 * (invalid_grant etc.). `Models` runs this under the store lock.
	 */
	refresh(credential: OAuthCredential, signal: AbortSignal): Promise<OAuthCredential>;

	/**
	 * Fetch the current model access for a credential (GitHub Copilot's available models) with its
	 * valid token, without exchanging the token. `Models.refresh()` stores the result, so models an
	 * account gains show without a token refresh; for an expired token it calls `refresh` instead,
	 * which must update the access too. Network call; throws on failure.
	 */
	refreshModelAccess?(credential: OAuthCredential, signal: AbortSignal): Promise<OAuthCredential>;

	/**
	 * Side-effect-free derivation of request auth from a valid credential.
	 * Covers per-credential baseUrl (GitHub Copilot). Async so lazy wrappers
	 * can load the implementation on first use.
	 */
	toAuth(credential: OAuthCredential): Promise<ModelAuth>;
}

/**
 * Provider auth. At least one of `apiKey`/`oauth` must be present: even
 * ambient-credential providers and keyless local servers provide `apiKey`
 * auth whose `resolve()` reports whether the provider is configured.
 */
export interface ProviderAuth {
	apiKey?: ApiKeyAuth;
	oauth?: OAuthAuth;
}
