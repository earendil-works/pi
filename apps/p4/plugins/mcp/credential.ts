// An MCP server's sign-in as Pi keeps it: how Pi names itself to the server's authorization server (`PI_CLIENT`), the
// credential the flow answers (`McpCredential`: the address it signed in at, and pi-mcp's OAuth state there: the client
// Pi registered and its tokens), as bytes in Secrets (`encodeCredential`), and the store a connection's auth provider
// reads and refreshes it through (`SecretOAuthStore`): the state read once, a refresh's rotated tokens written back under
// the same token. Server code of this plugin only.

import type { Context, Reference } from "@earendil-works/p4/v1";
import type { McpClientMetadataDocuments, McpOAuthServerStore, McpOAuthState } from "@earendil-works/p4/v1/server";
import { type Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import type { McpServerId } from "./contract.ts";

/**
 * pi's Client ID Metadata Documents on pi.dev (p2's too): they list the loopback redirect addresses
 * `http://127.0.0.1/callback` and `http://localhost/callback` on any port, so a sign-in returning there may use them
 * where the authorization server takes them; elsewhere Pi registers itself (dynamic client registration).
 */
const PI_DOCUMENTS: McpClientMetadataDocuments = {
	baseUrl: "https://pi.dev/oauth",
	listsRedirectUrl: (redirectUrl) => {
		const url = new URL(redirectUrl);
		return (
			url.protocol === "http:" &&
			(url.hostname === "127.0.0.1" || url.hostname === "localhost") &&
			url.pathname === "/callback"
		);
	},
};

/** How Pi names itself as an OAuth client, the same at a sign-in and at a refresh. */
export const PI_CLIENT = { clientName: "Pi", clientMetadataDocuments: PI_DOCUMENTS } as const;

/** A finished sign-in's credential: the address it signed in at and pi-mcp's OAuth state there. */
export type McpCredential = { readonly url: string; readonly state: McpOAuthState };

/** `state` as the bytes Secrets keeps (its JSON). */
export function encodeCredential(state: McpOAuthState): Uint8Array {
	return new TextEncoder().encode(JSON.stringify(state));
}

/**
 * The OAuth state of MCP server `server`, kept in Secrets under `token`, for its connection's auth provider: read at the
 * first `load` and kept (this store is the token's one writer while the connection follows it), each `save` replacing
 * the secret before it is kept. Refreshes take turns (`withRefreshLock`): a rotated refresh token is used once.
 */
export class SecretOAuthStore implements McpOAuthServerStore {
	readonly #secrets: Reference<typeof Secrets>;
	readonly #server: McpServerId;
	readonly #token: string;
	readonly #context: Context;
	#state: Promise<McpOAuthState> | undefined;
	#turn: Promise<unknown> = Promise.resolve();

	constructor(secrets: Reference<typeof Secrets>, server: McpServerId, token: string, context: Context) {
		this.#secrets = secrets;
		this.#server = server;
		this.#token = token;
		this.#context = context;
	}

	/** The state, a copy (pi-mcp may change what it loads). */
	async load(): Promise<McpOAuthState> {
		if (this.#state === undefined) {
			const reading = withSecret(
				this.#secrets,
				{ thing: this.#server, token: this.#token },
				// Written by `encodeCredential` from pi-mcp's state: its JSON.
				(bytes) => JSON.parse(new TextDecoder().decode(bytes)) as McpOAuthState,
				this.#context,
			);
			this.#state = reading;
			// A failed read is tried again at the next load.
			reading.catch(() => {
				if (this.#state === reading) this.#state = undefined;
			});
		}
		return structuredClone(await this.#state);
	}

	/** Replaces the secret with `state`, then keeps it. */
	async save(state: McpOAuthState): Promise<void> {
		const value = encodeCredential(state);
		try {
			await this.#secrets.replace({ thing: this.#server, token: this.#token, value }, this.#context);
		} finally {
			value.fill(0);
		}
		this.#state = Promise.resolve(structuredClone(state));
	}

	/** Runs `fn` after the refresh before it ended (one process: the turns are this store's). */
	withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.#turn.then(fn, fn);
		this.#turn = run.catch(() => undefined);
		return run;
	}
}
