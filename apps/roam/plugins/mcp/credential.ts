// An MCP server's sign-in as Pi keeps it: the OAuth credential, as bytes in Secrets, and the store that refreshes it.
// The state is read once; a refresh's rotated tokens are written back under the same token. A file server's credential
// also names what it signed in for (`FileCredential`). Server code of this plugin only.

import type { Context, Reference, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	type McpClientMetadataDocuments,
	type McpOAuthServerStore,
	type McpOAuthState,
	mcpNamespace,
} from "@earendil-works/pi-roam/v1/server";
import { type Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { McpServerKey } from "./contract.ts";
import { serverKey } from "./own.ts";

/**
 * pi's Client ID Metadata Documents on pi.dev: they list the loopback redirect addresses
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

/**
 * A finished sign-in's credential: the address it signed in at, the person's own client ID it signed in with (`""`: as
 * Pi) and pi-mcp's OAuth state there.
 */
export type McpCredential = { readonly url: string; readonly clientId: string; readonly state: McpOAuthState };

/**
 * What a file server's sign-in is for, as the MCP files thing's `startSignIn` named it (`CredentialFlow.run`'s
 * `target`): the server's alias (its name in the file), its address, and the machine and place its requests left from.
 */
export type FileTarget = {
	readonly alias: string;
	readonly url: string;
	readonly machine: MachineId;
	readonly workspace: WorkspaceId;
};

/** The key of the server a target names (`serverKey`). */
export function targetKey({ alias, url, machine }: FileTarget): McpServerKey {
	return serverKey(mcpNamespace(alias), url, machine);
}

/** A finished file server's sign-in: what it was for, and pi-mcp's OAuth state there. */
export type FileCredential = { readonly target: FileTarget; readonly state: McpOAuthState };

/** `state` as the bytes Secrets keeps (its JSON). */
export function encodeCredential(state: McpOAuthState): Uint8Array {
	return new TextEncoder().encode(JSON.stringify(state));
}

/**
 * An OAuth state kept in Secrets under `token` of thing `thing` (an MCP server's own sign-in, or one of an MCP files
 * thing's), for the auth provider that sends and refreshes it: read at the first `load` and kept (this store is the
 * token's one writer while it is used), each `save` replacing the secret before it is kept. Refreshes take turns
 * (`withRefreshLock`): a rotated refresh token is used once.
 */
export class SecretOAuthStore implements McpOAuthServerStore {
	readonly #secrets: Reference<typeof Secrets>;
	readonly #thing: ThingId;
	readonly #token: string;
	readonly #context: Context;
	#state: Promise<McpOAuthState> | undefined;
	#turn: Promise<unknown> = Promise.resolve();

	constructor(secrets: Reference<typeof Secrets>, thing: ThingId, token: string, context: Context) {
		this.#secrets = secrets;
		this.#thing = thing;
		this.#token = token;
		this.#context = context;
	}

	/** The state, a copy (pi-mcp may change what it loads). */
	async load(): Promise<McpOAuthState> {
		if (this.#state === undefined) {
			const reading = withSecret(
				this.#secrets,
				{ thing: this.#thing, token: this.#token },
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
			await this.#secrets.replace({ thing: this.#thing, token: this.#token, value }, this.#context);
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
