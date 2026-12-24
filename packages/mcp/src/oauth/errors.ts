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

/**
 * The authorization server rejected the client the application configured (its `clientId` or `clientSecret`). The
 * stored tokens stay: they refresh again once the configuration is right. The message is pi-mcp's own, without the
 * server's words.
 */
export class OAuthClientRejectedError extends OAuthError {
	constructor(code: string, errorUri?: string) {
		super(
			code,
			`The authorization server rejected the configured OAuth client (${code}); check its client ID and secret, or sign in again`,
			errorUri,
		);
		this.name = "OAuthClientRejectedError";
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

/** The authorization server registers no clients dynamically: only one registered beforehand (`clientId`) signs in. */
export class OAuthRegistrationUnsupportedError extends Error {
	constructor() {
		super("Authorization server does not support dynamic client registration");
		this.name = "OAuthRegistrationUnsupportedError";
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
 * Thrown by `McpOAuthServerStore.withRefreshLock()` when another process holds the refresh lock for the
 * whole wait. `startMcpSignIn()` then skips the refresh and goes to the browser step.
 */
export class McpRefreshLockBusyError extends Error {
	constructor() {
		super("Another process is refreshing the MCP server's tokens");
		this.name = "McpRefreshLockBusyError";
	}
}
