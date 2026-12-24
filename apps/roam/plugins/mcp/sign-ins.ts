// The MCP servers' sign-ins on the server (`McpSignIns`): the store's one writer, so the Secrets each server's sign-in
// is kept in follow what the store selects. A kept sign-in's credential is put into Secrets, then selected only while
// the server is still at the address, and has the client ID, it signed in with (refused, it goes again); the secret of
// a person's own client is kept the same way. A replaced one (another address or client ID, a sign-in again or out,
// another secret) is retired, then leaves Secrets and the store's list as best it can (a failure is reported; the next
// write, or the next activation, tries again). Before it goes live, every secret of a server the store no longer
// selects is removed, an interrupted sign-in's included. A server signed in through a sign-in source is made only by
// the source's plugin, at the source's address; any other is made with its transport (`make`: a person's in Settings,
// the keeper's of this Pi's mcp.json). Server code of this plugin only: the server kind checks who may.

import {
	type Context,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	isChordError,
	type MessageData,
	map,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	PluginName,
	Problem,
	reportError,
	str,
	union,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
	type PolicySlice,
	policySlice,
	policySnapshot,
	ServerRuntime,
	sameSlice,
	ThingBlocks,
	ThingKinds,
} from "@earendil-works/pi-roam/v1/server";
import { saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type McpSignInSource, McpSignInSources } from "./contract.server.ts";
import { McpAlias, McpClientSecret, McpServerId, McpServerKind, McpTransport } from "./contract.ts";
import type { McpCredential } from "./credential.ts";
import { messages } from "./messages.ts";
import { changed, MCP_FLOW } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";
import { McpStore, McpWriter, SetTransportResult } from "./store.ts";

/** The MCP servers' sign-ins and transports, as written (see the file's head). */
export const McpSignIns = mcpPlugin.local("sign-ins", {
	version: 2,
	params: {},
	members: {
		/**
		 * Makes MCP server `server` reach `transport`, with no sign-in source, its own client's secret `clientSecret`
		 * kept in Secrets: its document written.
		 */
		make: method(obj({ server: McpServerId, transport: McpTransport, clientSecret: opt(McpClientSecret) })),
		/**
		 * Changes live MCP server `server`'s transport, written by `writer` (another address or client ID drops its
		 * sign-in and its client's secret; see `McpStore.setTransport`): answers what it did.
		 */
		setTransport: method(
			obj({ server: McpServerId, transport: McpTransport, writer: McpWriter, life: opt(str()) }),
			SetTransportResult,
		),
		/** Writes MCP server `server`'s alias (`""`: its name): its tools' names only, its sign-in stays. */
		setAlias: method(obj({ server: McpServerId, alias: McpAlias })),
		/**
		 * Makes MCP server `server` reach `transport` through sign-in source `source`: refused unless the source is
		 * there, plugin `by` (the make's) is its maker, and `transport` is the source's address.
		 */
		makeWithSource: method(
			obj({ server: McpServerId, transport: McpTransport, source: str({ min: 1, max: 200 }), by: PluginName }),
		),
		/**
		 * Asks MCP server `server`, signed in through a source, to move to the source's address now (if it has one),
		 * bound to the document it read: answered once asked, the move made by this object's routine; one device policy
		 * refuses there stays where it is until the policy changes.
		 */
		followSource: method(obj({ server: McpServerId })),
		/**
		 * The servers whose last move to their source's address device policy refused, by id, with why: each stays at its
		 * old address until the policy or the source changes (a connection says so instead of waiting for the move).
		 */
		refusedMoves: map(Problem),
		/** Drops deleted MCP server `server`'s data, telling its source (if it has one) it is gone. Safe to repeat. */
		deleted: method(obj({ server: McpServerId })),
		/**
		 * Adopts `person`'s finished sign-in for `server` and selects it only while the server is still at its address
		 * with its client ID.
		 */
		keep: method(obj({ server: McpServerId, person: PersonId, attempt: AttemptId })),
		/**
		 * Keeps `secret` (`null`: none any more) as the secret of MCP server `server`'s own client: refused unless the
		 * server still has the address `url` and the client ID `clientId` it was entered for.
		 */
		setClientSecret: method(
			obj({ server: McpServerId, url: str(), clientId: str({ min: 1 }), secret: union([McpClientSecret, nul()]) }),
		),
		/** Drops MCP server `server`'s sign-in. Safe to repeat. */
		drop: method(obj({ server: McpServerId })),
	},
});

/** Serves `McpSignIns` on `host`. */
export function serveSignIns(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(McpSignIns, (_params, self) => {
		const store = self.get(McpStore, {});
		const secrets = self.get(Secrets, {});
		const sources = self.registry(McpSignInSources);
		const policy = policySnapshot(self);
		const kinds = self.registry(ThingKinds);
		const runtime = self.registry(ServerRuntime);
		const refusedMoves = self.writable<Readonly<Record<string, Problem>>>({});
		self.open(
			async (ctx) => {
				// Every secret of a server but those it keeps goes (one a sign-in cancelled meanwhile put too).
				for (const server of await store.ids({}, ctx)) {
					// The store's tokens, `""` where the server keeps no sign-in or no client's secret.
					const stored = await store.servers.get(server, ctx);
					const tokens = [stored?.token ?? "", stored?.clientSecretToken ?? ""].filter((token) => token !== "");
					await secrets.keepOnly({ thing: server, tokens }, ctx);
				}
			},
			() => {},
		);
		/** Takes `server`'s retired tokens out of Secrets and off the store's list, as best it can. */
		const cleanUp = async (server: McpServerId, ctx: Ctx<PiRoamPrincipal>) => {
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
		/** Puts client secret `secret` of `server` into Secrets: its token. */
		const putClientSecret = async (server: McpServerId, secret: string, ctx: Ctx<PiRoamPrincipal>) => {
			const value = new TextEncoder().encode(secret);
			try {
				return await secrets.put({ thing: server, value }, ctx);
			} finally {
				value.fill(0);
			}
		};
		/**
		 * Selects through `select` what was put into Secrets for `server` under `token` (`""`: nothing was); not selected
		 * (it answers false: the server changed meanwhile, refused with `key`) or refused, it goes again.
		 */
		const selectOrRemove = async (
			server: McpServerId,
			token: string,
			select: () => Promise<boolean>,
			key: "addressChanged" | "clientChanged",
			ctx: Ctx<PiRoamPrincipal>,
		) => {
			// Delete only on a definite refusal (another address, or device policy holding the server back). If the call
			// was interrupted after committing, the next activation reads which token was selected before cleaning up.
			const discard = async () => {
				if (token !== "") await secrets.remove({ thing: server, token }, ctx).catch(() => undefined);
			};
			let selected: boolean;
			try {
				selected = await select();
			} catch (error) {
				if (isChordError(error, "forbidden")) await discard();
				throw error;
			}
			if (selected) return;
			await discard();
			throw invalid("args", `mcp: ${server}'s address or client ID changed meanwhile`, {
				message: messages.message(key),
			});
		};
		/**
		 * Moves `server` to its source's address now, bound to the document read (`life`): a device policy refusal
		 * leaves it where it is (the next policy change follows it again).
		 */
		const followSource = async (server: McpServerId, ctx: Ctx<PiRoamPrincipal>) => {
			const stored = await store.servers.get(server, ctx);
			if (stored === undefined || stored.source === "") return refused(server, undefined);
			const url = sources.value.get(stored.source)?.url();
			if (url === undefined || (stored.transport?.kind === "http" && stored.transport.url === url))
				return refused(server, undefined);
			try {
				const transport = { kind: "http", url } as const;
				const result = await store.setTransport({ server, transport, writer: CALLER, life: stored.life }, ctx);
				refused(server, undefined);
				// Skipped (its thing not live: archived, or its make under way): followed again once it is.
				if (result === "gone") untilLive(server, stored.life);
			} catch (error) {
				if (!isChordError(error, "forbidden")) throw error;
				// The things layer's policy refusal carries its words in its details (`policyRefusal`).
				const why = (error.details as { readonly message?: MessageData } | undefined)?.message;
				refused(server, { message: why ?? messages.message("sourceFixed"), details: error.message });
			}
		};
		/** Notes `server`'s move as refused for `problem`, or as not refused (`undefined`); the map kept while the same. */
		const refused = (server: McpServerId, problem: Problem | undefined) => {
			const before = refusedMoves.value[server];
			if (problem === undefined ? before === undefined : before?.details === problem.details) return;
			const next = { ...refusedMoves.value };
			if (problem === undefined) delete next[server];
			else next[server] = problem;
			refusedMoves.set(next);
		};
		/** Asks a follow of `servers` (`"all"`: every server), run by the routine below. */
		const asked: { all: boolean; servers: Set<McpServerId> } = { all: false, servers: new Set() };
		const moved = self.writable(0);
		const follow = (servers: "all" | McpServerId) => {
			if (servers === "all") asked.all = true;
			else asked.servers.add(servers);
			moved.set(moved.value + 1);
		};
		// The sign-in sources followed here, outside any connection (a server moved is closed while its change is
		// marked, so its connection can't be what moves it): every server as this object goes live and at each change
		// of a source (its sign-in at another address) or of the sources contributed; one server when its connection or
		// its thing coming back live asks; folded.
		self.on(moved, async (_moved, ctx) => {
			const servers = asked.all ? await store.ids({}, ctx) : [...asked.servers];
			asked.all = false;
			asked.servers.clear();
			for (const server of servers) {
				try {
					await followSource(server, ctx);
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					reportError(`mcp: ${server} couldn't follow its sign-in source`, error, ctx);
				}
			}
		});
		let live: Context | undefined;
		self.onLive((ctx) => {
			live = ctx;
			watchSources(ctx);
			follow("all");
		});
		/**
		 * Follows `server` again once its thing is live (its judgement no longer `gone`), holding its judgement until then
		 * through the host's root under this object's lifetime (a call's would end first), bound to its document's `life`:
		 * gone with it (its deletion lets go after the document retired; a wait armed later finds no document).
		 */
		const waitingLive = new Map<McpServerId, () => void>();
		const untilLive = (server: McpServerId, life: string) => {
			if (live === undefined || waitingLive.has(server)) return;
			const { context: held, cancel } = withCancel(live);
			waitingLive.set(server, cancel);
			/** Whether the thing came back live; none to wait for once its document isn't the one this was armed for. */
			const hold = async (root: Ctx<PiRoamPrincipal>): Promise<boolean> => {
				// Armed first, then checked: a deletion that retired the document before this (its follow came late) left
				// nothing to wait for, and one after cancels this wait.
				if ((await store.servers.get(server, root))?.life !== life) return false;
				const blocks = await root.get(ThingBlocks, { thing: server, kind: McpServerKind.name });
				await until(blocks.judged, ({ block }) => block?.reason !== "gone", held);
				return true;
			};
			void runtime.value.host.root(hold, held).then(
				(cameBack) => {
					if (waitingLive.get(server) !== cancel) return;
					waitingLive.delete(server);
					cancel();
					if (cameBack) follow(server);
				},
				() => {
					if (waitingLive.get(server) === cancel) waitingLive.delete(server);
					cancel();
				},
			);
		};
		/** Lets go of `server`'s wait for its thing coming back live, if any. */
		const stopWaitingLive = (server: McpServerId) => {
			waitingLive.get(server)?.();
			waitingLive.delete(server);
		};
		/** Each source's changes watched under `context`, each change a follow, re-armed after it. */
		let watching: (() => void) | undefined;
		const watchSources = (context: Context) => {
			watching?.();
			const { context: round, cancel } = withCancel(context);
			watching = cancel;
			const arm = (entry: McpSignInSource) =>
				void changed(entry.changes, round).then(() => {
					if (round.abortSignal?.aborted === true) return;
					follow("all");
					arm(entry);
				});
			for (const entry of sources.value.values()) arm(entry);
		};
		self.on(sources, () => {
			if (live === undefined) return;
			watchSources(live);
			follow("all");
		});
		// Device policy's part for MCP servers changed: each server signed in through a source follows it again, so one
		// a policy kept at its old address moves once the new one is let in. The last part followed is kept, so a
		// change folded with others is never lost (`sameSlice`).
		let followed: PolicySlice | undefined;
		self.on(policy, ({ value: now }) => {
			const facts = kinds.value.get(McpServerKind.name)?.value.policy;
			if (now === undefined || facts === undefined) return;
			const slice = policySlice(now, facts);
			if (followed === undefined || sameSlice(followed, slice)) {
				followed = slice;
				return;
			}
			followed = slice;
			follow("all");
		});
		return {
			make: async ({ server, transport, clientSecret }, ctx) => {
				// A make that doesn't stand retires what it put with its thing.
				const token = clientSecret === undefined ? "" : await putClientSecret(server, clientSecret, ctx);
				await store.make({ server, transport, source: "", clientSecretToken: token }, ctx);
				return null;
			},
			setTransport: async (args, ctx) => {
				const result = await store.setTransport(args, ctx);
				if (result === "written") await cleanUp(args.server, ctx);
				return result;
			},
			setAlias: async (args, ctx) => {
				await store.setAlias(args, ctx);
				return null;
			},
			keep: async ({ server, person, attempt }, ctx) => {
				const { token, metadata: app } = await saveSignInCredential(
					{ person, attempt, flow: MCP_FLOW, thing: server, binding: "thing" },
					(credential) => {
						// Only the matched MCP flow can supply this value. The address and client ID gate selection, not
						// storage.
						const { url, clientId, state } = credential as McpCredential;
						return { value: state, metadata: { url, clientId } };
					},
					ctx,
				);
				const select = () => store.setToken({ server, token, ...app }, ctx);
				await selectOrRemove(server, token, select, "addressChanged", ctx);
				await cleanUp(server, ctx);
				return null;
			},
			setClientSecret: async ({ server, url, clientId, secret }, ctx) => {
				const token = secret === null ? "" : await putClientSecret(server, secret, ctx);
				const select = () => store.setClientSecret({ server, clientSecretToken: token, url, clientId }, ctx);
				await selectOrRemove(server, token, select, "clientChanged", ctx);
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
				await store.make({ server, transport, source, clientSecretToken: "" }, ctx);
				return null;
			},
			// Asked by a connection finding its server not at its source's address: followed in this object's routine,
			// under its lifetime.
			followSource: async ({ server }) => {
				follow(server);
				return null;
			},
			refusedMoves: self.derive([refusedMoves], ([now]) => now),
			deleted: async ({ server }, ctx) => {
				const source = (await store.servers.get(server, ctx))?.source ?? "";
				// Told before the data goes: a failure retries the deletion, which finds the source again. A source no
				// plugin contributes now has nobody to tell.
				if (source !== "") await sources.value.get(source)?.gone(server, ctx);
				await store.clear({ server }, ctx);
				// After the document went: a follow during the deletion may have armed a wait for the thing coming back
				// live, which it never will (an armed wait checks the document is still there).
				stopWaitingLive(server);
				refused(server, undefined);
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

/** A write a caller asks for (a source following its address). */
const CALLER: McpWriter = { kind: "caller" };
