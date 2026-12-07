// The notes plugin on a session's worker (target §6, §24): the notes kind's harness part, what the notebooks the agent
// holds give it, in the code-mode namespace `notes`. `notes__list` (each notebook's id, name, and whether the agent may
// read and write it) while it holds one; `notes__read` (a page via `page`) while one gives Read, which Write includes;
// `notes__write` (a tagged change: add, edit, remove, order) while one gives Write. The tools take a notebook's id from
// `notes__list`, so their descriptions stay fixed text. Each checks its tick on the held reference at the call: a tick
// taken back after the tools were offered refuses it. `notes__create` comes with the session's `make` (ERNDL-1246). A
// notebook mentioned in an input (`thingMention`) expands to its first page of notes, one per line, as the agent reads
// it (Read on the held reference, now).
//
// Tool names follow names.md's `<noun>__<verb>`: a script calls `tools.notes.list()` or `tools.notes__list()`.

import {
	arr,
	bool,
	type Context,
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
import { type Budget, defineTool, type HeldThing, thingHarness, thingMention } from "@earendil-works/p4/v1/worker";
import { NotebookId, NoteId, NotesKind, NotesOrder, NotesPage, NoteText } from "./contract.ts";

/** A notebook the agent holds. */
type Notebook = HeldThing<typeof NotesKind>;

export default defineFacet((_host, self) => {
	thingMention(self, NotesKind, { expand: notebookText });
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

/**
 * A mentioned notebook as the model reads it: its first page of notes, one per line (a note's line breaks kept), within
 * `budget`; what is left is said in `cut`.
 */
async function notebookText(held: Notebook, budget: Budget, context: Context) {
	// Read, as it is now: without it the agent may not read the notebook (no id, no content).
	const read = withTicks(held.ref, "read");
	if (read === undefined) return { kind: "unavailable" } as const;
	const page = await read.page({}, context);
	const lines: string[] = [];
	let bytes = 0;
	for (const { text } of page.rows) {
		const line = `- ${text}`;
		bytes += ENCODER.encode(line).length + 1;
		if (bytes > budget.bytes || lines.length === budget.lines) break;
		lines.push(line);
	}
	const left = page.rows.length - lines.length;
	const content = lines.length === 0 ? [] : [{ type: "text" as const, text: lines.join("\n") }];
	if (left === 0 && page.next === undefined) return { kind: "expanded", content } as const;
	const cut = `${left > 0 ? `${left} more notes on this page` : "more notes"}; notes__read gives them`;
	return { kind: "expanded", content, cut } as const;
}

const ENCODER = new TextEncoder();

/** notes__list: the notebooks the agent holds, with what it may do in each. */
function notesList(things: readonly Notebook[]) {
	return defineTool({
		name: "notes__list",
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

/** notes__read: a page of a notebook's notes, in its order. */
function notesRead(things: readonly Notebook[]) {
	return defineTool({
		name: "notes__read",
		description:
			"Reads a page of a notebook's notes in its order (`notebook` from notes__list). `next` goes into `after` for the next page; without `next` there are no more.",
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

/** What notes__write does: add, edit or remove a note, or set the order. */
const Change = union([
	obj({ kind: lit("add"), text: NoteText }),
	obj({ kind: lit("edit"), note: NoteId, text: NoteText }),
	obj({ kind: lit("remove"), note: NoteId }),
	obj({ kind: lit("order"), order: NotesOrder }),
]);

/** notes__write: one change to a notebook the agent may write. */
function notesWrite(things: readonly Notebook[]) {
	return defineTool({
		name: "notes__write",
		description:
			'Changes a notebook you may write (`notebook` from notes__list): `change` is `{ kind: "add", text }`, ' +
			'`{ kind: "edit", note, text }` (`note` from notes__read), `{ kind: "remove", note }` or ' +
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
		throw invalid("args", `notes: you have no notebook ${JSON.stringify(notebook)} you may ${may} (see notes__list)`);
	}
	return found;
}
