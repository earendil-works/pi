// The followed members' tests' world (ERNDL-1242): a store of notes with a named query, and a board per caller whose
// `list` is a `listOf` member (a list of the board's notes, with each note's author's name read by a live query behind
// it), `size` a `whileFollowed` member over the list, `title` a plain member over its own read, and `mine` a `listOf`
// member the tick `writer` gives, whose builder declares a list of its own. A server host serves them over a store;
// clients connect over memory links whose bytes towards each client are counted and whose messages each way are listed
// by kind; the server counts its query runs.

import type { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import {
	type AdmittedOf,
	int,
	listOf,
	local,
	method,
	obj,
	queries,
	remote,
	str,
	whileFollowed,
} from "../../../src/contracts/index.ts";
import { ChordError } from "../../../src/data/index.ts";
import { allow, createHost, defineFacet, type FacetHost, type Host, type HostError } from "../../../src/host/index.ts";
import { type Link, memoryLinkPair } from "../../../src/link/index.ts";
import { constant } from "../../../src/state/index.ts";
import { eq } from "../../../src/store/expression.ts";
import { query } from "../../../src/store/query.ts";
import type { ChordStore } from "../../../src/store/store.ts";
import { defineTable } from "../../../src/store/table.ts";
import { memoryStore, metered, Server, type TestPrincipal, testCodec } from "../../support.ts";

const Notes = defineTable("notes", {
	version: 1,
	columns: { id: int(), board: str(), at: int(), author: str() },
	key: ["id"],
	indexes: { by_board: ["board", "at"] },
});

const Note = obj({ id: int(), at: int(), author: str() });

/** The notes and the authors' names, read by named queries. */
export const Store = local("followed.store", {
	version: 1,
	params: {},
	members: {
		notes: queries(Note, { of: obj({ board: str() }), byAuthor: obj({ board: str(), author: str() }) }),
		names: queries(obj({ author: str(), name: str() }), { of: obj({ authors: str() }) }),
		add: method(obj({ board: str(), id: int(), author: str() })),
	},
});

const Named = obj({ id: int(), at: int(), author: str(), name: str() });

/** One caller's board: its loaded notes (`list`), their count (`size`), its title, and its own notes (granted). */
export const Board = remote("followed.board", {
	version: 1,
	params: { board: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		list: listOf(Named),
		size: whileFollowed(int()),
		title: str(),
		mine: listOf(Note),
	},
	methods: { more: method(), add: method(int()) },
	ticks: { writer: { gives: ["mine"] } },
});

/** A page of a list. */
export const PAGE = 2;

/** What the tests count on the server: board factories, and the builders of `mine` that ran. */
export type Probe = { boards: number; mine: number };

/** Serves the store and the board on `h`; a caller named "writer" is granted the tick `writer` (it gives `mine`). */
export function serveFollowed(h: FacetHost<TestPrincipal>, probe: Probe): void {
	h.serve(Store, (_params, self) => {
		const table = self.table(Notes);
		return {
			notes: self.queries(
				table,
				{ map: (row) => ({ id: row.id, at: row.at, author: row.author }), reads: ["id", "at", "author"] },
				{
					of: ({ board }: { board: string }) =>
						query(Notes)
							.where((n) => eq(n.board, board))
							.orderBy((n) => n.at, "desc"),
					byAuthor: ({ board, author }: { board: string; author: string }) =>
						query(Notes)
							.where((n) => eq(n.board, board))
							.where((n) => eq(n.author, author))
							.orderBy((n) => n.at, "desc"),
				},
			),
			names: self.queries(
				table,
				{ map: (row) => ({ author: row.author, name: row.author.toUpperCase() }), reads: ["author"] },
				{
					// The authors' "names": one row per note of the board by one of them (a stand-in for a people store).
					of: ({ authors }: { authors: string }) =>
						query(Notes)
							.where((n) => eq(n.author, authors))
							.orderBy((n) => n.at, "desc"),
				},
			),
			add: async ({ board, id, author }, ctx) => {
				await self.tx(async (tx) => tx.put(table, { id, board, at: id, author }), ctx);
				return null;
			},
		};
	});
	h.serve(
		Board,
		({ board }, principal, _admitted: AdmittedOf<typeof Board>, self) => {
			probe.boards++;
			const store = self.get(Store, {});
			const list = self.list("notes", [[store.notes.of, { board }]], { first: PAGE });
			// Behind the list: the name of its first note's author, read live.
			const first = self.derive([list.value], ([{ rows }]) => ({ authors: rows[0]?.author ?? "" }));
			const names = self.liveQuery(store.names.of, first, { first: 1 });
			const named = self.derive([list.value, names], ([{ rows, moreAfter }, found]) => ({
				rows: rows.map((row) => ({ ...row, name: found.rows[0]?.name ?? "" })),
				moreAfter,
			}));
			const caller = principal.kind === "guest" ? principal.session : principal.kind;
			return {
				list: named,
				size: self.derive([list.value], ([{ rows }]) => rows.length),
				title: constant(board),
				mine: () => {
					probe.mine++;
					return self.list("mine", [[store.notes.byAuthor, { board, author: caller }]], { first: PAGE }).value;
				},
				more: (ctx) => list.more(ctx),
				add: async (id, ctx) => {
					await store.add({ board, id, author: caller }, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "guest" && principal.session === "writer"
						? allow({ granted: ["writer"] })
						: allow({}),
				),
		},
	);
}

/** A client of the server: its host, the link's bytes towards it so far, and what it sent the server. */
export type Client = {
	readonly host: Host<TestPrincipal>;
	/** The bytes the server sent this client so far. */
	bytes(): number;
	/** The kinds of the messages this client sent the server, in order. */
	readonly sent: string[];
	/** The kinds of the messages the server sent this client, in order. */
	readonly received: string[];
	/** Closes the client's link (its references go `loading` and hold again on `reconnect`). */
	drop(): void;
	/** A new link to the server for the client. */
	reconnect(): void;
};

/** The server with the store and the board, its store, its telemetry, and `client(session)` connecting a guest. */
export async function followedWorld(): Promise<{
	readonly server: Host<TestPrincipal>;
	readonly store: ChordStore;
	readonly telemetry: InMemoryTelemetryContext;
	readonly probe: Probe;
	/** What the server reported (`onError`). */
	readonly errors: HostError[];
	/** The server's query runs so far (`chord.query.runs`). */
	runs(): number;
	client(session: string): Promise<Client>;
	close(): Promise<void>;
}> {
	const store = await memoryStore();
	const { telemetry, counts } = await metered();
	const probe: Probe = { boards: 0, mine: 0 };
	const errors: HostError[] = [];
	const server = createHost<TestPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		telemetry,
		onError: (error) => errors.push(error),
	});
	await server.load(
		[{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, probe)) }],
		context,
	);
	const clients: Host<TestPrincipal>[] = [];
	const client = async (session: string): Promise<Client> => {
		const host = createHost<TestPrincipal>({ onError: () => {} });
		await host.load([], context);
		clients.push(host);
		let bytes = 0;
		const sent: string[] = [];
		const received: string[] = [];
		const codec = testCodec();
		let links: readonly [Link, Link] | undefined;
		const reconnect = () => {
			const pair = memoryLinkPair();
			links = pair;
			const [toClient, toServer] = pair;
			const send = toClient.send.bind(toClient);
			toClient.send = (message: Uint8Array) => {
				bytes += message.byteLength;
				received.push(codec.decode(message).kind);
				return send(message);
			};
			const up = toServer.send.bind(toServer);
			toServer.send = (message: Uint8Array) => {
				sent.push(codec.decode(message).kind);
				return up(message);
			};
			server.accept(toClient, { principal: { kind: "guest", session }, codec }, context);
			host.connect(toServer, { principal: { kind: "server" }, codec }, context);
		};
		reconnect();
		return { host, bytes: () => bytes, sent, received, drop: () => links?.[1].close(), reconnect };
	};
	return {
		server,
		store,
		telemetry,
		probe,
		errors,
		runs: () => counts()["chord.query.runs"] ?? 0,
		client,
		close: async () => {
			for (const host of clients) await host.close(context);
			await server.close(context);
			await store.close(context);
		},
	};
}

/**
 * A failure of an upstream object's member (review round 5): a plain error, or a `ChordError` of `code`. A reader whose
 * arguments read that member waits for it, whatever its class.
 */
export function upstreamFailure(failure: "plain" | "not_ready" | "unavailable"): Error {
	if (failure === "plain") return new Error("upstream read failed");
	return new ChordError({ code: failure, message: "upstream read failed" });
}
