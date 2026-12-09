// The MCP servers' sign-ins on the server (`McpSignIns`): the store's one writer, so the Secrets each server's sign-in
// is kept in follow what the store selects. A transport change (another address drops the sign-in), a kept sign-in
// (its credential put into Secrets, then selected while the server is still at the address it signed in at; refused,
// it goes again) and a dropped one each retire the replaced token, which then leaves Secrets and the store's list as
// best it can (a failure is reported; the next write, or the next activation, tries again). Before it goes live, every
// secret of a server the store no longer selects is removed: one a sign-in put but never selected (interrupted)
// included. Server code of this plugin only: the server kind (`mcp-server.ts`) checks who may.

import {
	type Ctx,
	type FacetHost,
	method,
	obj,
	type P4Principal,
	reportError,
	str,
	unknown,
} from "@earendil-works/p4/v1";
import { type McpOAuthState, SecretRecords, Secrets } from "@earendil-works/p4/v1/server";
import { McpServerId, McpTransport } from "./contract.ts";
import { encodeCredential } from "./credential.ts";
import { mcpPlugin } from "./plugin.ts";
import { McpStore } from "./store.ts";

/** The MCP servers' sign-ins and transports, as written (see the file's head). */
export const McpSignIns = mcpPlugin.local("sign-ins", {
	version: 1,
	params: {},
	members: {
		/** Writes MCP server `server`'s transport (another address drops its sign-in). */
		setTransport: method(obj({ server: McpServerId, transport: McpTransport })),
		/**
		 * Keeps sign-in `state` (pi-mcp's OAuth state) of MCP server `server`, signed in at `url`, replacing the last;
		 * refused when the server is no longer reached there.
		 */
		keep: method(obj({ server: McpServerId, url: str(), state: unknown() })),
		/** Drops MCP server `server`'s sign-in. Safe to repeat. */
		drop: method(obj({ server: McpServerId })),
	},
});

/** Serves `McpSignIns` on `host`. */
export function serveSignIns(host: FacetHost<P4Principal>): void {
	host.serve(McpSignIns, (_params, self) => {
		const store = self.get(McpStore, {});
		const secrets = self.get(Secrets, {});
		const records = self.get(SecretRecords, {});
		self.open(
			async (ctx) => {
				// Promotions queued by sign-ins cancelled meanwhile land first, then every unselected secret goes.
				await records.pending({}, ctx);
				for (const server of await store.ids({}, ctx)) {
					const token = (await store.servers.get(server, ctx))?.token ?? "";
					let after: string | undefined;
					do {
						const bindings = await records.secrets.ofThing.page({ thing: server }, 50, ctx, { after });
						for (const binding of bindings.items) {
							if (binding.token !== token) await secrets.remove(binding, ctx);
						}
						after = bindings.next;
					} while (after !== undefined);
				}
			},
			() => {},
		);
		/** Takes `server`'s retired tokens out of Secrets and off the store's list, as best it can. */
		const cleanUp = async (server: McpServerId, ctx: Ctx<P4Principal>) => {
			try {
				const retired = (await store.servers.get(server, ctx))?.retired ?? [];
				if (retired.length === 0) return;
				for (const token of retired) await secrets.remove({ thing: server, token }, ctx);
				await store.forget({ server, tokens: retired }, ctx);
			} catch (error) {
				// The write stands; the next write or activation removes them.
				reportError(`mcp: retired secrets of ${server} stay for now`, error, ctx);
			}
		};
		return {
			setTransport: async (args, ctx) => {
				await store.setTransport(args, ctx);
				await cleanUp(args.server, ctx);
				return null;
			},
			keep: async ({ server, url, state }, ctx) => {
				// The MCP server flow's answer: pi-mcp's state (`McpCredential`'s).
				const value = encodeCredential(state as McpOAuthState);
				let token: string;
				try {
					token = await secrets.put({ thing: server, value }, ctx);
				} finally {
					value.fill(0);
				}
				try {
					await store.setToken({ server, token, url }, ctx);
				} catch (error) {
					// Refused or failed in its transaction: never selected, so it goes again (the activation's sweep else).
					await secrets.remove({ thing: server, token }, ctx).catch(() => undefined);
					throw error;
				}
				await cleanUp(server, ctx);
				return null;
			},
			drop: async ({ server }, ctx) => {
				await store.dropToken({ server }, ctx);
				await cleanUp(server, ctx);
				return null;
			},
		};
	});
}
