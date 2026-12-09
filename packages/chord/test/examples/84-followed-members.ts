// Followed members (ERNDL-1242): a notebook served on a server, held by two clients over links. Anna's page watches
// the notebook's list; an agent holds the notebook only to add notes and never looks at the list. `listOf(Note)` makes
// the list a followed member: the server runs it, and sends it, only for holders that follow it. The agent's writes
// cost its link no list bytes and the server no list runs; when the agent starts watching, one round trip brings the
// current page, and when it stops, the server's read for it pauses (a list nobody follows has no window) and comes back
// as a first page. `title`, a plain member, is there for every holder all along.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/84-followed-members.ts
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { hostKind, int, listOf, local, method, obj, queries, remote, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { type Link, memoryLinkPair } from "../../src/link/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { constant } from "../../src/state/index.ts";
import { defineTable, eq, openStore, query, sqliteBackend } from "../../src/store/index.ts";

const Server = hostKind("server");

// The notes, newest first, read by a named query.
const Note = obj({ id: int(), text: str() });
const Notes = local("example.notes", {
	version: 1,
	params: {},
	members: {
		of: queries(Note, { book: obj({ book: str() }) }),
		write: method(obj({ book: str(), id: int(), text: str() })),
	},
});
const NoteRows = defineTable("example.note-rows", {
	version: 1,
	columns: { id: int(), book: str(), text: str() },
	key: ["id"],
	indexes: { by_book: ["book", "id"] },
});

// One notebook per caller: its loaded pages (a list member, followed) and its title (plain).
const Notebook = remote("example.notebook", {
	version: 1,
	params: { book: str() },
	hostAddress: () => Server(),
	state: { list: listOf(Note), title: str() },
	methods: { add: method(obj({ id: int(), text: str() })), more: method() },
});

const facet = defineFacet((h) => {
	h.serve(Notes, (_, self) => {
		const rows = self.table(NoteRows);
		return {
			of: self.queries(
				rows,
				{ map: ({ id, text }) => ({ id, text }), reads: ["id", "text"] },
				{
					book: ({ book }: { book: string }) =>
						query(NoteRows)
							.where((n) => eq(n.book, book))
							.orderBy((n) => n.id, "desc"),
				},
			),
			write: async ({ book, id, text }, ctx) => {
				await self.tx(async (tx) => tx.put(rows, { id, book, text }), ctx);
				return null;
			},
		};
	});
	h.serve(Notebook, ({ book }, _principal, self) => {
		const notes = self.get(Notes, {});
		const list = self.list("notes", [[notes.of.book, { book }]], { first: 3 });
		return {
			list: list.value,
			title: constant(`Book ${book}`),
			add: ({ id, text }, ctx) => notes.write({ book, id, text }, ctx),
			more: (ctx) => list.more(ctx),
		};
	});
});

// 1. The server (with a SQLite store and a telemetry adapter counting its query runs) and two clients.
const telemetry = new InMemoryTelemetryContext();
const runs = () => telemetry.getMetrics().reduce((sum, m) => sum + (m.name === "chord.query.runs" ? m.value : 0), 0);
const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const server = createHost({
	address: Server(),
	principal: { kind: "server" },
	store,
	telemetry,
	onError: console.error,
});
await server.load([{ name: "example", facet }], context);
/** A client connected to the server, with the bytes the server sent it. */
const client = async (principal: { kind: string; id: string }) => {
	const host = createHost({ onError: console.error });
	await host.load([], context);
	const [toClient, toServer]: readonly [Link, Link] = memoryLinkPair();
	let bytes = 0;
	const send = toClient.send.bind(toClient);
	toClient.send = (message: Uint8Array) => {
		bytes += message.byteLength;
		return send(message);
	};
	server.accept(toClient, { principal }, context);
	host.connect(toServer, { principal: { kind: "server" } }, context);
	return { host, bytes: () => bytes };
};
// Each its own principal: each its own notebook object, its own list.
const anna = await client({ kind: "user", id: "anna" });
const agent = await client({ kind: "agent", id: "s1" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

// 2. Anna watches the list; the agent only holds the notebook.
const annas = await anna.host.get(Notebook, { book: "a" }, context);
const page = await annas.list.watch(context);
const agents = await agent.host.get(Notebook, { book: "a" }, context);
console.log(
	`2. the agent sees the title "${agents.title.value}"; its list:`,
	read(() => agents.list.value),
);

// 3. The agent writes ten notes: Anna's list follows them, the agent's link carries no list.
const before = { runs: runs(), bytes: agent.bytes() };
for (let id = 1; id <= 10; id++) await agents.add({ id, text: `note ${id}` }, context);
await settle();
console.log(
	`3. ten writes: ${runs() - before.runs} server runs (Anna's list follows each write by key), ${agent.bytes() - before.bytes} bytes to the agent (its calls' answers),`,
	`Anna shows ${annas.list.value.rows.length} notes`,
);

// 4. The agent starts watching: one round trip, the current rows (it opened on ten notes: a first page of three).
const watching = await agents.list.watch(context);
console.log(
	"4. the agent watches:",
	watching.value.rows.map(({ id }) => id),
	"more after:",
	watching.value.moreAfter,
);
await agents.more(context);
console.log(
	"   after more:",
	agents.list.value.rows.map(({ id }) => id),
);

// 5. It stops: a microtask later the server's read for it pauses; watched again, the list is a first page.
await watching.stop();
await settle();
console.log(
	"5. stopped:",
	read(() => agents.list.value),
);
const again = await agents.list.watch(context);
console.log(
	"   watched again:",
	again.value.rows.map(({ id }) => id),
);

await again.stop();
await page.stop();
await anna.host.close(context);
await agent.host.close(context);
await server.close(context);
await store.close(context);

/** `value()`, or the error a read throws, as text. */
function read(value: () => unknown): unknown {
	try {
		return value();
	} catch (error) {
		return `throws "${(error as Error).message}"`;
	}
}
