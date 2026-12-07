// The notes plugin on a session's worker (target §6, §24): the notes kind's tools for the session's agents, in its
// code-mode namespace `p4__notes__notes`. Notes is an acting kind: nothing is held for it. `make` makes a notebook in
// the session or at a place where the agents have a role, with an optional first note; `read` reads a page of a
// notebook's notes; `add`, `edit`, `remove` and `order` change one. Each tool opens the notebook it acts on for its
// call (`getThingWith`, as the agents) and checks its tick on it then: what the agents may do is the server's answer at
// the call, never a list offered before. Notebook ids come from `p4__things__workspace__things` or a make's answer. A
// notebook mentioned in an input (`thingMention`) expands to its first page of notes, one per line, as the agents read
// it (opened for the call, Read on it now).

import {
	agentTool,
	type Ctx,
	defineFacet,
	obj,
	opt,
	type P4Principal,
	type Reference,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	answered,
	type Budget,
	chord,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingMention,
	thingTools,
} from "@earendil-works/p4/v1/worker";
import { NotebookId, NoteId, NotesKind, NotesOrder, NotesPage, NoteText } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, NotesKind, {
		description: "Notebooks: lists of notes everyone here sees.",
		tools: ({ here }) => [make(here), read(), add(), edit(), remove(), order()],
	});
	thingMention(self, NotesKind, { expand: notebookText });
});

/**
 * A mentioned notebook as the model reads it: its first page of notes, one per line (a note's line breaks kept), within
 * `budget`; what is left is said in `cut`.
 */
async function notebookText(notebook: Reference<typeof NotesKind.contract>, budget: Budget, ctx: Ctx<P4Principal>) {
	// Read, as it is now: without it the agents may not read the notebook (no id, no content).
	const read = withTicks(notebook, "read");
	if (read === undefined) return { kind: "unavailable" } as const;
	const page = await read.page({}, ctx);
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
	const cut = `${left > 0 ? `${left} more notes on this page` : "more notes"}; ${READ} gives them`;
	return { kind: "expanded", content, cut } as const;
}

const ENCODER = new TextEncoder();

/** A change's answer: nothing. */
const DONE = {};

/** The read tool's installed name, which the change tools' texts name (a note's id comes from it). */
const READ = agentTool(NotesKind.name, "read");

/** Where a workspace's id comes from, as the make's description says it. */
const WORKSPACE_FROM = `\`workspace\` from ${agentTool(Workspace.name, "workspaces")}`;

/** Where a notebook's id comes from, as the tools' descriptions say it. */
const NOTEBOOK_FROM = `\`notebook\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** `make`: a notebook, with an optional first note, in the session or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a notebook in your session, or in a place (${WORKSPACE_FROM}), with an optional first note \`text\`. ` +
			`Answers \`{ notebook }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }), text: opt(NoteText) }),
		structuredOutputSchema: obj({ notebook: NotebookId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const notebook = await chord((ctx) => makeAsAgents(here, workspace, NotesKind, { name, input }, ctx), context);
			return answered({ notebook });
		},
	});
}

/** `read`: a page of a notebook's notes, in its order. */
function read() {
	return defineTool({
		name: "read",
		description:
			`Reads a page of a notebook's notes in its order (${NOTEBOOK_FROM}). \`next\` goes into \`after\` for the ` +
			"next page; without `next` there are no more.",
		parameters: obj({ notebook: NotebookId, after: opt(str()) }),
		structuredOutputSchema: NotesPage,
		replay: "safe",
		execute: async ({ notebook, ...page }, _api, context) =>
			answered(
				await chord(async (ctx) => (await getThingWith(NotesKind, notebook, "read", ctx)).page(page, ctx), context),
			),
	});
}

/** `add`: a note added to a notebook, written by the agents now. */
function add() {
	return defineTool({
		name: "add",
		description: `Adds a note to a notebook you may write (${NOTEBOOK_FROM}). Answers \`{ note }\`.`,
		parameters: obj({ notebook: NotebookId, text: NoteText }),
		structuredOutputSchema: obj({ note: NoteId }),
		execute: async ({ notebook, text }, _api, context) =>
			answered({
				note: await chord(
					async (ctx) => (await getThingWith(NotesKind, notebook, "write", ctx)).add({ text }, ctx),
					context,
				),
			}),
	});
}

/** `edit`: a note's text replaced. */
function edit() {
	return defineTool({
		name: "edit",
		description: `Replaces a note's text (\`note\` from ${READ}) in a notebook you may write (${NOTEBOOK_FROM}).`,
		parameters: obj({ notebook: NotebookId, note: NoteId, text: NoteText }),
		structuredOutputSchema: obj({}),
		execute: async ({ notebook, note, text }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(NotesKind, notebook, "write", ctx)).edit({ note, text }, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}

/** `remove`: a note removed. */
function remove() {
	return defineTool({
		name: "remove",
		description: `Removes a note (\`note\` from ${READ}) from a notebook you may write (${NOTEBOOK_FROM}).`,
		parameters: obj({ notebook: NotebookId, note: NoteId }),
		structuredOutputSchema: obj({}),
		execute: async ({ notebook, note }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(NotesKind, notebook, "write", ctx)).remove({ note }, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}

/** `order`: a notebook's order set. */
function order() {
	return defineTool({
		name: "order",
		description: `Sets the order of a notebook you may write (${NOTEBOOK_FROM}): \`newest\` or \`oldest\` first.`,
		parameters: obj({ notebook: NotebookId, order: NotesOrder }),
		structuredOutputSchema: obj({}),
		execute: async ({ notebook, order: next }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(NotesKind, notebook, "write", ctx)).setOrder({ order: next }, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}
