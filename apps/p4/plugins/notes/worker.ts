// The notes plugin on a session's worker (target §6, §24): the notes kind's harness part, what the notebooks the agent
// holds give it, in the code-mode namespace `notes`. `notes_list` (each notebook's id, name, and whether the agent may
// read and write it) while it holds one; `notes_read` (a page via `page`) while one gives Read; `notes_write` (a tagged
// change: add, edit, remove, order) while one gives Write. The tools take a notebook's id from `notes_list`, so their
// descriptions stay fixed text. Each checks its tick on the held reference at the call: a tick taken back after the
// tools were offered refuses it. `notes_create` comes with the session's `make` (ERNDL-1246).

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
	withGranted,
} from "@earendil-works/p4/v1";
import { defineTool, type HeldThing, thingHarness } from "@earendil-works/p4/v1/worker";
import { NotesKind, NotesOrder, NotesPage, NoteText } from "./contract.ts";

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
			"Lists your notebooks: each one's `id` (what the other notes tools take), `name`, and whether you may `read` and `write` it.",
		parameters: obj({}),
		structuredOutputSchema: arr(obj({ id: str(), name: str(), read: bool(), write: bool() })),
		replay: "safe",
		execute: async () => {
			const rows = things.map(({ thing, ref, granted }) => ({
				id: thing,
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
		parameters: obj({ notebook: str(), after: opt(str()) }),
		structuredOutputSchema: NotesPage,
		replay: "safe",
		execute: async ({ notebook, after }, _api, context) => {
			// Read, as it is now.
			const read = withGranted(find(things, notebook, "read").ref, "page");
			if (read === undefined) throw forbidden(`notes: you may not read ${notebook}`);
			const page = await read.page(after === undefined ? {} : { after }, context);
			return { output: [{ type: "text", text: JSON.stringify(page) }], structuredOutput: page };
		},
	});
}

/** What notes_write does: add, edit or remove a note, or set the order. */
const Change = union([
	obj({ kind: lit("add"), text: NoteText }),
	obj({ kind: lit("edit"), id: str(), text: NoteText }),
	obj({ kind: lit("remove"), id: str() }),
	obj({ kind: lit("order"), order: NotesOrder }),
]);

/** notes_write: one change to a notebook the agent may write. */
function notesWrite(things: readonly Notebook[]) {
	return defineTool({
		name: "notes_write",
		description:
			'Changes a notebook you may write (`notebook` from notes_list): `change` is `{ kind: "add", text }`, ' +
			'`{ kind: "edit", id, text }` (an id from notes_read), `{ kind: "remove", id }` or `{ kind: "order", order }` ' +
			"(`newest` or `oldest`). Answers `{ id }` for an added note, else `{}`.",
		parameters: obj({ notebook: str(), change: Change }),
		structuredOutputSchema: obj({ id: opt(str()) }),
		execute: async ({ notebook, change }, _api, context) => {
			// Write, as it is now.
			const write = withGranted(find(things, notebook, "write").ref, "add", "edit", "remove", "setOrder");
			if (write === undefined) throw forbidden(`notes: you may not write ${notebook}`);
			let result: { id?: string } = {};
			switch (change.kind) {
				case "add":
					result = { id: await write.add({ text: change.text }, context) };
					break;
				case "edit":
					await write.edit({ id: change.id, text: change.text }, context);
					break;
				case "remove":
					await write.remove({ id: change.id }, context);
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
 * The notebook `id` among `things`, those the tool was offered for (the ones the agent may `may` as published); another
 * id is the model's mistake, answered so it can correct itself.
 */
function find(things: readonly Notebook[], id: string, may: "read" | "write"): Notebook {
	const found = things.find(({ thing }) => thing === id);
	if (found === undefined) {
		throw invalid("args", `notes: you have no notebook ${JSON.stringify(id)} you may ${may} (see notes_list)`);
	}
	return found;
}
