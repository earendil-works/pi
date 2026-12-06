// Typed ids (ERNDL-1537): `str<T>()`, `int<T>()` and `num<T>()` take a brand `T` (`Brand<string, "workspace">`), a
// type-only name on a string or a number. The schema is the plain one (same JSON, check and fingerprint), but
// TypeScript refuses a value of one brand where another belongs: a swapped id in a call, a row or a query condition. A
// brand made of two names is both (a sub-brand): a session's id passes as a workspace's, not the reverse. Each brand is
// made in one place (here `newWorkspace`, `newNote`, `now`), with its one cast; everything read back comes typed.
// It prints the fingerprints of the branded and plain declarations (equal), then a note written and read back.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/101-branded-ids.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { type Brand, int, local, method, obj, queries, type Static, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, openStore, query, sqliteBackend } from "../../src/store/index.ts";

// 1. The brands: each a type and a schema of the same name. `SessionId` is a `WorkspaceId` too.
type WorkspaceId = Brand<string, "workspace">;
const WorkspaceId = str<WorkspaceId>();
type SessionId = WorkspaceId & Brand<string, "session">;
type NoteId = Brand<string, "note">;
const NoteId = str<NoteId>();
type EpochMs = Brand<number, "epochMs">;
const EpochMs = int<EpochMs>();

// 2. The one place each brand is made.
let made = 0;
const newWorkspace = (): WorkspaceId => `w${++made}` as WorkspaceId;
const newSession = (): SessionId => `s${++made}` as SessionId;
const newNote = (): NoteId => `n${++made}` as NoteId;
const now = (): EpochMs => Date.now() as EpochMs;

// 3. A table and an object declared with them. Rows, arguments and query conditions are typed by name.
const NoteRows = defineTable("example.branded-notes", {
	version: 1,
	columns: { workspace: WorkspaceId, note: NoteId, text: str(), writtenAt: EpochMs },
	key: ["workspace", "note"],
});
const Note = obj({ note: NoteId, text: str(), writtenAt: EpochMs });
type Note = Static<typeof Note>;
const Notes = local("example.branded-notes", {
	version: 1,
	params: {},
	members: {
		notes: queries(Note, { of: obj({ workspace: WorkspaceId }) }),
		write: method(obj({ workspace: WorkspaceId, text: str() }), NoteId),
	},
});

// The same declarations with plain schemas: the fingerprints are equal, so adding brands bumps no version.
const PlainRows = defineTable("example.branded-notes", {
	version: 1,
	columns: { workspace: str(), note: str(), text: str(), writtenAt: int() },
	key: ["workspace", "note"],
});
const PlainNotes = local("example.branded-notes", {
	version: 1,
	params: {},
	members: {
		notes: queries(obj({ note: str(), text: str(), writtenAt: int() }), { of: obj({ workspace: str() }) }),
		write: method(obj({ workspace: str(), text: str() }), str()),
	},
});
console.log(`1. contract fingerprints: branded ${Notes.fingerprint}, plain ${PlainNotes.fingerprint}`);
console.log(`   table fingerprints: branded ${NoteRows.fingerprint}, plain ${PlainRows.fingerprint}`);

const plugin = defineFacet((h) => {
	h.serve(Notes, (_params, self) => {
		const rows = self.table(NoteRows);
		return {
			notes: self.queries(
				rows,
				{ map: ({ note, text, writtenAt }) => ({ note, text, writtenAt }), reads: ["note", "text", "writtenAt"] },
				{ of: ({ workspace }) => query(NoteRows).where((n) => eq(n.workspace, workspace)) },
			),
			write: ({ workspace, text }, ctx) =>
				self.tx(async (tx) => {
					const note = newNote();
					tx.put(rows, { workspace, note, text, writtenAt: now() });
					// tx.put(rows, { workspace: note, note: workspace, ... }) would not compile: the ids are swapped.
					return note;
				}, ctx),
		};
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const notes = await host.get(Notes, {}, context);

// 4. A session's id passes where a workspace's belongs; what comes back is typed by its schema, with no cast.
const ideas = newWorkspace();
const session = newSession();
const note: NoteId = await notes.write({ workspace: session, text: "from a session" }, context);
await notes.write({ workspace: ideas, text: "an idea" }, context);
const read = await host.root(async (ctx) => {
	const handle = await ctx.get(Notes, {});
	return (await handle.notes.of.page({ workspace: session }, 10, ctx)).items;
}, context);
const first: Note | undefined = read[0];
console.log(`2. wrote ${note}; read back in ${session}: ${JSON.stringify(read.map((each) => [each.note, each.text]))}`);
console.log(`   the first note's id is the one written: ${first?.note === note}`);

await host.close(context);
await store.close(context);
