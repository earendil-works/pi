// The notes plugin on a session's worker (target §6, §24): the notes kind's harness part, what the notebooks the agent
// holds give it, in the code-mode namespace `notes`. `notes_list` (each notebook's id, name, and whether the agent may
// read and write it) while it holds one; `notes_read` (a page via `page`) while one gives Read, which Write includes;
// `notes_write` (a tagged change: add, edit, remove, order) while one gives Write. The tools take a notebook's id from
// `notes_list`, so their descriptions stay fixed text. Each checks its tick on the held reference at the call: a tick
// taken back after the tools were offered refuses it. `notes_create` comes with the session's `make` (ERNDL-1246).
//
// Tool names follow names.md's `<noun>_<verb>`. To change later, as Mario decides: `<noun>__<verb>` (`notes__list`),
// how agents read a `.` (names.md's kebab rule) and how MCP tools are spelled (`mcp__github__get_me`). Code mode reads
// `tools.notes.list()` as `tools.notes__list()`, so only then does that call reach one tool; today only
// `api("notes.list")` finds `notes_list`.

import {
	arr,
	bool,
	defineFacet,
	forbidden,
	invalid,
	lit,
	obj,
	opt,
	str,
	union,
	withTicks,
} from "@earendil-works/p4/v1";
import { defineTool, type HeldThing, thingHarness } from "@earendil-works/p4/v1/worker";
import { NotebookId, NoteId, NotesKind, NotesOrder, NotesPage, NoteText } from "./contract.ts";

/** A notebook the agent holds. */
type Notebook = HeldThing<typeof NotesKind>;

export default defineFacet((_host, self) => {
	thingHarness(self, NotesKind, (things) => {
		const readable = things.filter((notebook) => notebook.granted.has("read"));
		const writable = things.filter((notebook) => notebook.granted.has("write"));
		return {
			namespace: { name: "notes", description: "Notebooks: lists of notes everyone here sees." },
			tools: [
				...(things.length > 0 ? [notesList(things)] : []),
				...(readable.length > 0 ? [notesRead(readable)] : []),
				...(writable.length > 0 ? [notesWrite(writable)] : []),
			],
		};
	});
});

/** notes_list: the notebooks the agent holds, with what it may do in each. */
function notesList(things: readonly Notebook[]) {
	return defineTool({
		name: "notes_list",
		description:
			"Lists your notebooks: each one's id (`notebook`: what the other notes tools take), `name`, and whether you may `read` and `write` it.",
		parameters: obj({}),
		structuredOutputSchema: arr(obj({ notebook: NotebookId, name: str(), read: bool(), write: bool() })),
		replay: "safe",
		execute: async () => {
			const rows = things.map(({ thing, ref, granted }) => ({
				notebook: thing,
				name: ref.name.value,
				read: granted.has("read"),
				write: granted.has("write"),
			}));
			return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
		},
	});
}

/** notes_read: a page of a notebook's notes, in its order. */
function notesRead(things: readonly Notebook[]) {
	return defineTool({
		name: "notes_read",
		description:
			"Reads a page of a notebook's notes in its order (`notebook` from notes_list). `next` goes into `after` for the next page; without `next` there are no more.",
		parameters: obj({ notebook: NotebookId, after: opt(str()) }),
		structuredOutputSchema: NotesPage,
		replay: "safe",
		execute: async ({ notebook, after }, _api, context) => {
			// Read, as it is now.
			const read = withTicks(find(things, notebook, "read").ref, "read");
			if (read === undefined) throw forbidden(`notes: you may not read ${notebook}`);
			const page = await read.page(after === undefined ? {} : { after }, context);
			return { output: [{ type: "text", text: JSON.stringify(page) }], structuredOutput: page };
		},
	});
}

/** What notes_write does: add, edit or remove a note, or set the order. */
const Change = union([
	obj({ kind: lit("add"), text: NoteText }),
	obj({ kind: lit("edit"), note: NoteId, text: NoteText }),
	obj({ kind: lit("remove"), note: NoteId }),
	obj({ kind: lit("order"), order: NotesOrder }),
]);

/** notes_write: one change to a notebook the agent may write. */
function notesWrite(things: readonly Notebook[]) {
	return defineTool({
		name: "notes_write",
		description:
			'Changes a notebook you may write (`notebook` from notes_list): `change` is `{ kind: "add", text }`, ' +
			'`{ kind: "edit", note, text }` (`note` from notes_read), `{ kind: "remove", note }` or ' +
			'`{ kind: "order", order }` (`newest` or `oldest`). Answers `{ note }` for an added note, else `{}`.',
		parameters: obj({ notebook: NotebookId, change: Change }),
		structuredOutputSchema: obj({ note: opt(NoteId) }),
		execute: async ({ notebook, change }, _api, context) => {
			// Write, as it is now.
			const write = withTicks(find(things, notebook, "write").ref, "write");
			if (write === undefined) throw forbidden(`notes: you may not write ${notebook}`);
			let result: { note?: NoteId } = {};
			switch (change.kind) {
				case "add":
					result = { note: await write.add({ text: change.text }, context) };
					break;
				case "edit":
					await write.edit({ note: change.note, text: change.text }, context);
					break;
				case "remove":
					await write.remove({ note: change.note }, context);
					break;
				case "order":
					await write.setOrder({ order: change.order }, context);
					break;
			}
			return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
		},
	});
}

/**
 * The notebook `notebook` among `things`, those the tool was offered for (the ones the agent may `may` as published);
 * another id is the model's mistake, answered so it can correct itself.
 */
function find(things: readonly Notebook[], notebook: NotebookId, may: "read" | "write"): Notebook {
	const found = things.find(({ thing }) => thing === notebook);
	if (found === undefined) {
		throw invalid("args", `notes: you have no notebook ${JSON.stringify(notebook)} you may ${may} (see notes_list)`);
	}
	return found;
}
