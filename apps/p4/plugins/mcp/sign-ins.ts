// The MCP servers' sign-ins on the server (`McpSignIns`): the store's one writer, so the Secrets each server's sign-in
// is kept in follow what the store selects. A transport change (another address drops the sign-in), a kept sign-in
// (its credential put into Secrets, then selected while the server is still at the address it signed in at; refused,
// it goes again) and a dropped one each retire the replaced token, which then leaves Secrets and the store's list as
// best it can (a failure is reported; the next write, or the next activation, tries again). Before it goes live, every
// secret of a server the store no longer selects is removed: one a sign-in put but never selected (interrupted)
// included. A server signed in through a sign-in source (`McpSignInSources`) is made only by the source's plugin, at
// the source's address; its deletion is told to the source. Server code of this plugin only: the server kind
// (`mcp-server.ts`) checks who may.

import {
	type Ctx,
	type FacetHost,
	forbidden,
	method,
	obj,
	type P4Principal,
	PluginName,
	reportError,
	str,
	unknown,
} from "@earendil-works/p4/v1";
import { type McpOAuthState, ThingRecords } from "@earendil-works/p4/v1/server";
import { SECRETS_OWNER, Secrets } from "@earendil-works/p4/v1/server/secrets";
import { McpSignInSources } from "./contract.server.ts";
import { McpServerId, McpTransport } from "./contract.ts";
import { encodeCredential } from "./credential.ts";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";
import { McpStore } from "./store.ts";

/** The MCP servers' sign-ins and transports, as written (see the file's head). */
export const McpSignIns = mcpPlugin.local("sign-ins", {
	// 2: `makeWithSource`, `deleted`.
	version: 2,
	params: {},
	members: {
		/** Writes MCP server `server`'s transport (another address drops its sign-in). */
		setTransport: method(obj({ server: McpServerId, transport: McpTransport })),
		/**
		 * Makes MCP server `server` reach `transport` through sign-in source `source`: refused unless the source is there,
		 * plugin `by` (the make's) is its maker, and `transport` is the source's address.
		 */
		makeWithSource: method(
			obj({ server: McpServerId, transport: McpTransport, source: str({ min: 1, max: 200 }), by: PluginName }),
		),
		/** Moves MCP server `server`, signed in through a source, to the source's address now (if it has one). */
		followSource: method(obj({ server: McpServerId })),
		/** Drops deleted MCP server `server`'s data, telling its source (if it has one) it is gone. Safe to repeat. */
		deleted: method(obj({ server: McpServerId })),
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
		const records = self.get(ThingRecords, {});
		const sources = self.registry(McpSignInSources);
		self.open(
			async (ctx) => {
				// Promotions queued by sign-ins cancelled meanwhile land first, then every unselected secret goes.
				await records.pending({ owner: SECRETS_OWNER }, ctx);
				for (const server of await store.ids({}, ctx)) {
					const token = (await store.servers.get(server, ctx))?.token ?? "";
					let after: string | undefined;
					do {
						const bindings = await records.records.ofThing.page(
							{ owner: SECRETS_OWNER, thing: server },
							50,
							ctx,
							{ after },
						);
						for (const { token: held } of bindings.items) {
							if (held !== token) await secrets.remove({ thing: server, token: held }, ctx);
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
			makeWithSource: async ({ server, transport, source, by }, ctx) => {
				const entry = sources.value.get(source);
				const url = entry?.url();
				if (entry === undefined || entry.maker !== by || transport.kind !== "http" || url !== transport.url) {
					throw forbidden(`mcp: only ${entry?.maker ?? "no plugin"} makes a server signed in through ${source}`, {
						message: messages.message("sourceFixed"),
					});
				}
				await store.make({ server, transport, source }, ctx);
				return null;
			},
			followSource: async ({ server }, ctx) => {
				const stored = await store.servers.get(server, ctx);
				const url =
					stored === undefined || stored.source === "" ? undefined : sources.value.get(stored.source)?.url();
				if (url === undefined || (stored?.transport?.kind === "http" && stored.transport.url === url)) return null;
				await store.setTransport({ server, transport: { kind: "http", url } }, ctx);
				return null;
			},
			deleted: async ({ server }, ctx) => {
				const source = (await store.servers.get(server, ctx))?.source ?? "";
				// Told before the data goes: a failure retries the deletion, which finds the source again. A source no
				// plugin contributes now has nobody to tell.
				if (source !== "") await sources.value.get(source)?.gone(server, ctx);
				await store.clear({ server }, ctx);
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
