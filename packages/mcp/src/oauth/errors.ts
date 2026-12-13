export class OAuthError extends Error {
	readonly code: string;
	readonly errorUri: string | undefined;

	constructor(code: string, message: string, errorUri?: string) {
		super(message || code);
		this.name = "OAuthError";
		this.code = code;
		this.errorUri = errorUri;
	}
}

export class OAuthIssuerMismatchError extends Error {
	/** `undefined` when no authorization server metadata was discovered. */
	readonly expected: string | undefined;
	/** `undefined` when an authorization response lacks the `iss` parameter its server promised (RFC 9207). */
	readonly received: string | undefined;

	constructor(expected: string | undefined, received: string | undefined) {
		const format = (issuer: string | undefined) => (issuer === undefined ? "none" : JSON.stringify(issuer));
		super(`OAuth issuer mismatch: expected ${format(expected)}, received ${format(received)}`);
		this.name = "OAuthIssuerMismatchError";
		this.expected = expected;
		this.received = received;
	}
}

export class OAuthInsecureEndpointError extends Error {
	readonly endpoint: string;

	constructor(endpoint: string) {
		super(`Refusing to send OAuth credentials to non-HTTPS endpoint ${endpoint}`);
		this.name = "OAuthInsecureEndpointError";
		this.endpoint = endpoint;
	}
}

export class OAuthRegistrationError extends Error {
	readonly status: number;
	readonly body: string;

	constructor(status: number, body: string) {
		super(`OAuth dynamic client registration failed with status ${status}: ${body}`);
		this.name = "OAuthRegistrationError";
		this.status = status;
		this.body = body;
	}
}

export class McpOAuthAuthorizationRequiredError extends Error {
	constructor() {
		super("MCP OAuth authorization requires user interaction");
		this.name = "McpOAuthAuthorizationRequiredError";
	}
}

/**
 * Thrown when the token endpoint rate limits a request (HTTP 429). `retryAfterMs` is the wait the
 * server asked for: its `Retry-After`, the window its rate limit policy advertises, or a default.
 * Refreshing is skipped until it has passed, so a rate limit costs one request, not one per call.
 */
export class OAuthRateLimitError extends OAuthError {
	readonly retryAfterMs: number;

	constructor(code: string, message: string, retryAfterMs: number, errorUri?: string) {
		super(code, message, errorUri);
		this.name = "OAuthRateLimitError";
		this.retryAfterMs = retryAfterMs;
	}
}

/**
 * Thrown by `McpOAuthServerStore.withRefreshLock()` when another process holds the refresh lock for the
 * whole wait. `startMcpSignIn()` then skips the refresh and goes to the browser step.
 */
export class McpRefreshLockBusyError extends Error {
	constructor() {
		super("Another process is refreshing the MCP server's tokens");
		this.name = "McpRefreshLockBusyError";
	}
}
