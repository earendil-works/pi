// A hold's follow set (ERNDL-1476): a page opens a notebook declaring the list it shows (`host.hold`'s `follow`), so
// the hold names it and the notebook goes live with its rows: one round trip. The reference follows the list for its
// life, so after the page leaves the screen (and keeps the notebook a while) writes keep arriving and Back reads the
// rows with no message. Without a follow set, a watch waits for the notebook's first answer before it follows: a second
// round trip. `followMembers` adds a name to a held reference later.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/100-follow-leases.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { hostKind, int, listOf, local, method, obj, queries, remote, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, followMembers } from "../../src/host/index.ts";
import { binaryCodec, type Link, memoryLinkPair } from "../../src/link/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, openStore, query, sqliteBackend } from "../../src/store/index.ts";

const Server = hostKind("server");

// The notes, newest first, read by a named query.
const Note = obj({ id: int(), text: str() });
const Notes = local("example.leased-notes", {
	version: 1,
	params: {},
	members: {
		of: queries(Note, { book: obj({ book: str() }) }),
		write: method(obj({ book: str(), id: int(), text: str() })),
	},
});
const NoteRows = defineTable("example.leased-note-rows", {
	version: 1,
	columns: { id: int(), book: str(), text: str() },
	key: ["id"],
	indexes: { by_book: ["book", "id"] },
});

// A notebook: its list (a followed member) and a method adding a note.
const Notebook = remote("example.leased-notebook", {
	version: 1,
	params: { book: str() },
	hostAddress: () => Server(),
	state: { list: listOf(Note) },
	methods: { add: method(obj({ id: int(), text: str() })) },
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
		return {
			list: self.list("notes", [[notes.of.book, { book }]], { first: 10 }).value,
			add: ({ id, text }, ctx) => notes.write({ book, id, text }, ctx),
		};
	});
});

// 1. The server (one note written) and a page connected to it; the page's messages are recorded by kind.
const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const server = createHost({ address: Server(), principal: { kind: "server" }, store, onError: console.error });
await server.load([{ name: "example", facet }], context);
await (await server.get(Notes, {}, context)).write({ book: "a", id: 1, text: "first" }, context);
const page = createHost({ onError: console.error });
await page.load([], context);
const [toPage, toServer]: readonly [Link, Link] = memoryLinkPair();
const sent: string[] = [];
const up = toServer.send.bind(toServer);
toServer.send = (message: Uint8Array) => {
	sent.push(binaryCodec.decode(message).kind);
	return up(message);
};
server.accept(toPage, { principal: { kind: "anna" } }, context);
page.connect(toServer, { principal: { kind: "server" } }, context);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

// 2. The page opens notebook "a" declaring the list it shows: the hold names it, and the notebook is live with its rows
//    (one round trip).
const notebook = page.hold(Notebook, { book: "a" }, context, { follow: ["list"] });
const shown = await notebook.list.watch(context);
console.log(
	"2. shown:",
	shown.value.rows.map(({ text }) => text),
	`(sent: ${sent.join(", ")})`,
);

// 3. The page leaves the screen but keeps the notebook (its linger): the watch stops, the declared list stays followed;
//    a write arrives.
await shown.stop();
await notebook.add({ id: 2, text: "second" }, context);
await settle();
const left = sent.length;
console.log(
	"3. left; still followed:",
	notebook.list.value.rows.map(({ text }) => text),
);

// 4. Back: a watch starts at the rows with no message.
const back = await notebook.list.watch(context);
await settle();
console.log(
	"4. back:",
	back.value.rows.map(({ text }) => text),
	`(${sent.length - left} messages sent)`,
);
await back.stop();
notebook.release();

// 5. Without a follow set: notebook "b" held and watched at once; the watch follows only after the first answer.
let before = sent.length;
const other = page.hold(Notebook, { book: "b" }, context);
const watched = await other.list.watch(context);
console.log(
	"5. no follow set:",
	sent.slice(before).join(", "),
	"(the follow waited for the first answer: two round trips)",
);
await watched.stop();

// 6. A name added later to a held reference (`followMembers`): one `follow`, the rows by their fresh start.
before = sent.length;
const lease = followMembers(other, ["list"]);
await settle();
console.log("6. added later:", sent.slice(before).join(", "), other.list.value.rows.length, "rows");
lease();

await page.close(context);
await server.close(context);
await store.close(context);
