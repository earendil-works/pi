// The mcp plugin's store (`pi.mcp.store`): each MCP server's own data, one document per server keyed by its id.
// Read by key, never listed: a document, not a table. It checks no caller and touches no secret: `McpSignIns` is its
// one writer. A new address drops the sign-in (it was the old address's); a selected token whose address changed
// meanwhile is refused. The alias names the server's tools only: a sign-in is the thing's, whatever its alias. Older documents migrate when read.
//
// `setTransport` is the one write of a live transport change, whoever asks (a person over the wire, a sign-in source,
// the keeper of this Pi's `mcp.json`): it never makes a document (`make` does), writes nothing for the same transport,
// and the keeper's write commits only while the file's state it decided from is the current one.
//
// Device policy judges what a server runs as a fact of its thing's row (target §4, "Policy"): a change is marked
// first (the thing closed for everyone), written only while the policy at its commit lets the new transport be
// written (`writeBlock`), then settled with what committed, whatever happened to the write. Every write of a server's
// document runs on that server's line (`KeyedLine`), so the mark, the write and the settle of one change are never
// interleaved with another's. A settle that fails leaves the thing closed and its id in `pendingSettles`, which a
// routine recovers (`recover`: a healthy row left alone, else marked and settled from the document). A document's
// `life` is fresh at each make, so a source request bound to the document it read never writes into one made again
// under the same id.

import {
	arr,
	bool,
	type Context,
	type Ctx,
	type FacetHost,
	FolderColumn,
	int,
	keyed,
	lit,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	PluginName,
	reportError,
	type Static,
	sleep,
	str,
	union,
	uuidv7,
} from "@earendil-works/p4/v1";
import {
	type Current,
	configFile,
	policyNow,
	policyRefusal,
	policySnapshot,
	runBlock,
	sameRuns,
	staleConfig,
	storeWork,
	ThingBlocks,
	ThingKinds,
	type ThingRuns,
	Things,
	writeBlock,
} from "@earendil-works/p4/v1/server";
import { McpServerId, McpServerKind, McpTransport } from "./contract.ts";
import { KeyedLine } from "./keyed-line.ts";
import { McpFile } from "./own.server.ts";
import { runsOfTransport, sameTransport } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";

/**
 * Who writes a live transport change: a caller (a person over the wire, a sign-in source following its address) or the
 * keeper of this Pi's `mcp.json`, with the generation of the file's state it decided from.
 */
export const McpWriter = union([
	obj({ kind: lit("caller") }),
	obj({ kind: lit("keeper"), keeper: PluginName, file: str({ min: 1 }), generation: int({ min: 1 }) }),
]);

/** Who writes a live transport change (see `McpWriter`). */
export type McpWriter = Static<typeof McpWriter>;

/** What a live transport change did: written, nothing to write (the same transport), or no document (gone). */
export const SetTransportResult = union([lit("written"), lit("unchanged"), lit("gone")]);

/** What a live transport change did (see `SetTransportResult`). */
export type SetTransportResult = Static<typeof SetTransportResult>;

/** A transport as stored: the contract's, unbounded (the arguments' schemas bound it). */
const StoredTransport = union([
	obj({ kind: lit("http"), url: str() }),
	obj({ kind: lit("stdio"), command: str(), args: arr(str()), folder: opt(FolderColumn) }),
	nul(),
]);

/**
 * An MCP server's stored data: its transport, its alias (`""`: its thing's name), the sign-in source it reaches it with
 * (`""`: none), its own sign-in's Secrets token (`""`: none) and the tokens replaced since (`retired`), still in Secrets
 * until removed.
 */
const Stored = obj({
	transport: StoredTransport,
	alias: str(),
	source: str(),
	token: str(),
	retired: arr(str()),
	life: str(),
});

/** The life of a document no make of this version wrote: an older version's, or none made yet. */
export const LEGACY_LIFE = "legacy";

/** An MCP server's stored data (see `Stored`). */
export type StoredServer = Static<typeof Stored>;

/**
 * Version 1's stored server: its transport and, in some documents, its token as `secret` with the retired ones.
 */
const StoredV1 = obj({ transport: StoredTransport, secret: opt(str()), retired: opt(arr(str())) });

/** Version 2's stored server: no source. */
const StoredV2 = obj({ transport: StoredTransport, token: str(), retired: arr(str()) });

/** Version 4's stored server: no alias. */
const StoredV4 = obj({ transport: StoredTransport, source: str(), token: str(), retired: arr(str()) });

/** Version 5's stored server: no life. */
const StoredV5 = obj({ transport: StoredTransport, alias: str(), source: str(), token: str(), retired: arr(str()) });

/** A server stored by version `from` (1 to 5) as version 6 stores it: its alias its name's, its life the legacy one. */
function migrateServer(old: object, from: number): StoredServer {
	// Each older version's documents are that version's (the store checked them when they were written).
	switch (from) {
		case 1: {
			const v1 = old as Static<typeof StoredV1>;
			return {
				transport: v1.transport,
				alias: "",
				source: "",
				token: v1.secret ?? "",
				retired: v1.retired ?? [],
				life: LEGACY_LIFE,
			};
		}
		case 2:
			return { ...(old as Static<typeof StoredV2>), alias: "", source: "", life: LEGACY_LIFE };
		case 5:
			return { ...(old as Static<typeof StoredV5>), life: LEGACY_LIFE };
		default:
			// Version 3's documents are version 4's shape, their folder checked by a stricter schema when written.
			return { ...(old as Static<typeof StoredV4>), alias: "", life: LEGACY_LIFE };
	}
}

/** Every MCP server's data, by its id; absent until made (`at` answers no transport). */
const Servers = mcpPlugin.document("servers", {
	schema: Stored,
	// 6: `life`.
	version: 6,
	keyed: true,
	persist: true,
	initial: (): StoredServer => ({ transport: null, alias: "", source: "", token: "", retired: [], life: LEGACY_LIFE }),
	migrate: migrateServer,
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The MCP servers' data and its writes. */
export const McpStore = mcpPlugin.local("store", {
	// Tokens and ids; a server's `source`, set by `make`; `setToken` answers whether it selected the token; a folder or
	// path in either system's spelling (`FolderPath`: a Windows one too); `setAlias`. 7: `setTransport`'s `writer` and
	// its answer; it never makes a document. 8: `setTransport`'s `life`, `recover`, `setToken` refused while device
	// policy holds the server back; a document's `life`.
	version: 8,
	params: {},
	members: {
		/** MCP server `key`'s data: `get` answers `undefined` until it is made, `at` no transport. */
		servers: keyed(Stored),
		/** Writes a new MCP server `server`'s transport and the sign-in source it reaches it with (`""`: none). */
		make: method(obj({ server: McpServerId, transport: McpTransport, source: str() })),
		/**
		 * Changes live MCP server `server`'s transport, written by `writer` (another address drops its sign-in): `gone`
		 * when it has no document (deleted, or never made: nothing is made), no live thing (a make still under way), or
		 * a document of another `life` than the one given (made again since it was read); `unchanged` for the same
		 * transport while its thing's fact is that transport's (nothing written); else `written`. Marked, written and
		 * settled on the server's line; refused (`forbidden`, the policy's reason) when device policy doesn't let the new
		 * transport be written at the commit. A keeper's write commits only while its generation is the file's current
		 * one (`staleConfig`).
		 */
		setTransport: method(
			obj({ server: McpServerId, transport: McpTransport, writer: McpWriter, life: opt(str()) }),
			SetTransportResult,
		),
		/**
		 * Recovers MCP server `server`'s fact on its line: a thing whose fact is its document's transport is left alone,
		 * else marked and settled from the document (closed while it has no transport). None for no live thing.
		 */
		recover: method(obj({ server: McpServerId })),
		/** Writes MCP server `server`'s alias (`""`: its name). */
		setAlias: method(obj({ server: McpServerId, alias: str() })),
		/**
		 * Selects MCP server `server`'s sign-in, its Secrets token `token`, replacing the last. Answers false without
		 * selecting unless the server still has the address it signed in at, device policy lets it run there and its
		 * thing's fact is that address, at the commit.
		 */
		setToken: method(obj({ server: McpServerId, token: str({ min: 1 }), url: str() }), bool()),
		/** Drops MCP server `server`'s sign-in. Safe to repeat. */
		dropToken: method(obj({ server: McpServerId })),
		/** Takes `tokens` (gone from Secrets) off MCP server `server`'s retired ones. */
		forget: method(obj({ server: McpServerId, tokens: arr(str()) })),
		/** Removes MCP server `server`'s data. Safe to repeat. */
		clear: method(obj({ server: McpServerId })),
		/** Every MCP server's id (a Pi's few: its sweep at activation reads them all). */
		ids: method(obj({}), arr(McpServerId)),
	},
});

/** Serves `McpStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(McpStore, (_params, self) => {
		const servers = self.document(Servers);
		// This Pi's mcp.json: its keeper's writes are fenced by the generation they were decided from.
		const file = configFile(self, McpFile);
		const policy = policySnapshot(self);
		const kinds = self.registry(ThingKinds);
		const things = self.get(Things, {});
		const line = new KeyedLine<McpServerId>();
		// The object's live context: what a change's mark and settle run on (`storeWork`), and recovery.
		let live: Context | undefined;
		self.onLive((ctx) => {
			live = ctx;
		});
		/** `ctx`'s chain under the object's lifetime (`storeWork`): what committed is settled though the caller goes. */
		const workOf = (ctx: Context): Context => {
			// A call reaches the object once it is live; one sooner has nothing to settle on.
			if (live === undefined) throw new Error("mcp: the store isn't live yet");
			return storeWork(ctx, live);
		};
		/**
		 * The servers whose settle failed: closed until a recovery settles them. The routine below takes them out as a
		 * batch at each wake (`recoveries`), so what is pended meanwhile waits for the next.
		 */
		const pendingSettles = new Set<McpServerId>();
		const recoveries = self.writable(0);
		const pend = (server: McpServerId) => {
			pendingSettles.add(server);
			recoveries.set(recoveries.value + 1);
		};
		const write = async (server: McpServerId, change: (draft: StoredServer) => void, ctx: Ctx<P4Principal>) =>
			line.run(server, ctx, async () => {
				await servers.change(server, change, ctx);
				return null;
			});
		/** Throws (`forbidden`, the policy's reason) unless device policy now lets `writer` write `runs` over `row`. */
		const judgeWrite = (row: Parameters<typeof writeBlock>[2], runs: ThingRuns, writer: McpWriter) => {
			const facts = kinds.value.get(McpServerKind.name)?.value.policy;
			// Its plugin reloading: no registration to judge by, so nothing is written.
			if (facts === undefined) throw policyRefusal(McpServerKind.name, { reason: "unregistered" });
			const block = writeBlock(policyNow(policy), facts, row, runs, writer);
			if (block !== undefined) throw policyRefusal(McpServerKind.name, block);
		};
		/** Settles `server`'s mark `token` with its committed document; a failure (or no transport) leaves it pending. */
		const settle = async (server: McpServerId, token: string, work: Context) => {
			try {
				const current = currentOf((await servers.get(server, work))?.transport ?? null);
				await things.settleRuns({ thing: server, token, current }, work);
				if (current.kind === "unknown") pend(server);
			} catch (error) {
				reportError(`mcp: what ${server} runs isn't settled yet`, error, work);
				pend(server);
			}
		};
		/** `server`'s fact recovered, on its line already: answers whether it is settled now (or has no live thing). */
		const recoverOn = async (server: McpServerId, work: Context): Promise<boolean> => {
			const row = await things.judgedRow({ thing: server }, work);
			if (row === null) return true;
			const transport = (await servers.get(server, work))?.transport ?? null;
			// A row's committed value is there only while its fact is set: then the document's is a healthy row's.
			if (transport !== null && row.runs !== undefined && sameRuns(row.runs, runsOfTransport(transport)))
				return true;
			// No transport and closed already: nothing to settle it with, and nothing to write until one comes.
			if (transport === null && row.runsState === CHANGING) return false;
			// Marked (replacing a leftover mark), settled from the document: closed while it has no transport.
			const { token } = await things.markRuns({ thing: server }, work);
			const current = currentOf(transport);
			await things.settleRuns({ thing: server, token, current }, work);
			return current.kind === "known";
		};
		// The settles that failed, recovered on their lines, a batch at a time: those still failing go back in, tried
		// again after a pause; an id leaves once settled or gone.
		self.on(recoveries, async (_wake, ctx) => {
			if (pendingSettles.size === 0 || live === undefined) return;
			const batch = [...pendingSettles];
			pendingSettles.clear();
			const failed: McpServerId[] = [];
			for (const server of batch) {
				try {
					if (!(await line.run(server, ctx, () => recoverOn(server, workOf(ctx))))) failed.push(server);
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					reportError(`mcp: what ${server} runs couldn't be recovered`, error, ctx);
					failed.push(server);
				}
			}
			if (failed.length === 0) return;
			await sleep(RECOVERY_PAUSE_MS, ctx);
			for (const server of failed) pend(server);
		});
		return {
			servers,
			make: ({ server, transport, source }, ctx) =>
				write(
					server,
					(draft) => {
						draft.transport = transport;
						draft.source = source;
						draft.life = uuidv7();
					},
					ctx,
				),
			setTransport: ({ server, transport, writer, life }, ctx) =>
				line.run(server, ctx, async (): Promise<SetTransportResult> => {
					const work = workOf(ctx);
					const stored = await servers.get(server, work);
					// Gone (deleted, or never made): a live write never makes a document (`make` does).
					if (stored === undefined || stored.transport === null) return "gone";
					// Bound to the document a source request read: one made again since is another server's.
					if (life !== undefined && stored.life !== life) return "gone";
					const row = await things.judgedRow({ thing: server }, work);
					// No live thing (its make still under way): nothing to change yet.
					if (row === null) return "gone";
					const runs = runsOfTransport(transport);
					// The same transport, and the thing's fact says so (a committed value is there only while its fact is
					// set): nothing written. A fact not set is recovered below, the same transport written again.
					if (sameTransport(stored.transport, transport) && row.runs !== undefined && sameRuns(row.runs, runs))
						return "unchanged";
					// Refused by the policy now: nothing marked, so a write the commit's check would refuse closes nobody's
					// thing for nothing (a source asking again keeps no mark and settle going). The commit still decides.
					judgeWrite(row, runs, writer);
					// Replaces a mark a crash or an abort left: the thing stays closed until this change's settle.
					const { token } = await things.markRuns({ thing: server }, work);
					try {
						await self.tx(async (tx) => {
							const draft = await tx.draft(servers, server);
							// A sign-in is its address's: another address, or a program, has none.
							const dropsToken = draft.token !== "" && !sameAddress(draft.transport, transport);
							tx.check(() => {
								if (writer.kind === "keeper" && !file.current(writer.generation))
									throw staleConfig(writer.file);
								judgeWrite(row, runs, writer);
							});
							if (dropsToken) retire(draft);
							draft.transport = transport;
						}, ctx);
					} finally {
						await settle(server, token, work);
					}
					return "written";
				}),
			recover: ({ server }, ctx) =>
				line.run(server, ctx, async () => {
					try {
						if (!(await recoverOn(server, workOf(ctx)))) pend(server);
					} catch (error) {
						// Tried again by the routine; the caller (the activation pass) hears why.
						pend(server);
						throw error;
					}
					return null;
				}),
			setAlias: ({ server, alias }, ctx) =>
				write(
					server,
					(draft) => {
						draft.alias = alias;
					},
					ctx,
				),
			setToken: ({ server, token, url }, ctx) =>
				line.run(server, ctx, async () => {
					// The server's judgement, held for this call: a policy narrowed since the sign-in started refuses it.
					const blocks = await ctx.get(ThingBlocks, { thing: server, kind: McpServerKind.name });
					return self.tx(async (tx) => {
						const draft = await tx.draft(servers, server);
						if (draft.transport?.kind !== "http" || draft.transport.url !== url) return false;
						tx.check(() => {
							const block = runBlock(blocks.judged.value, { kind: "url", url });
							if (block !== undefined) throw policyRefusal(McpServerKind.name, block);
						});
						if (draft.token !== "") retire(draft);
						draft.token = token;
						return true;
					}, ctx);
				}),
			dropToken: ({ server }, ctx) =>
				write(
					server,
					(draft) => {
						if (draft.token !== "") retire(draft);
					},
					ctx,
				),
			forget: ({ server, tokens }, ctx) =>
				write(
					server,
					(draft) => {
						draft.retired = draft.retired.filter((token) => !tokens.includes(token));
					},
					ctx,
				),
			ids: async (_args, ctx) => {
				const ids: McpServerId[] = [];
				// The documents are keyed by their server's id (`server` of every write).
				for await (const key of servers.keys(ctx)) ids.push(key as McpServerId);
				return ids;
			},
			clear: ({ server }, ctx) =>
				line.run(server, ctx, async () => {
					// Its secrets go with the thing (Secrets retires a deleted thing's own).
					await servers.retire(server, ctx);
					return null;
				}),
		};
	});
}

/** How long recovery waits before trying the servers whose settle failed again. */
export const RECOVERY_PAUSE_MS = 5000;

/** `Things.judgedRow`'s `runsState` of a row closed by a mark (the wire's value: unjudged 0, set 1, changing 2). */
const CHANGING = 2;

/** What a server with no transport runs: not known, so its thing stays closed. */
const NO_TRANSPORT: Current = { kind: "unknown", why: "no transport" };

/** What a server reaching `transport` runs, as its thing's fact is settled with (none: not known). */
function currentOf(transport: StoredServer["transport"]): Current {
	return transport === null ? NO_TRANSPORT : { kind: "known", runs: runsOfTransport(transport) };
}

/** Moves `draft`'s token to its retired ones: no sign-in any more. */
function retire(draft: StoredServer): void {
	draft.retired.push(draft.token);
	draft.token = "";
}

/** Whether `next` is an HTTP server at `old`'s address. */
function sameAddress(old: StoredServer["transport"], next: McpTransport): boolean {
	return old?.kind === "http" && next.kind === "http" && old.url === next.url;
}
