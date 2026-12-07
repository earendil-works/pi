// The notes plugin on a session's worker (target §6, §24): the notes kind's tools for the session's agents, in its
// code-mode namespace `p4__notes__notes`. Notes is an acting kind: nothing is held for it. `make` makes a notebook in
// the session or at a place where the agents have a role, with an optional first note; `read` reads a page of a
// notebook's notes; `add`, `edit`, `remove` and `order` change one. Each tool opens the notebook it acts on for its
// call (`getThingWith`, as the agents) and checks its tick on it then: what the agents may do is the server's answer at
// the call, never a list offered before. Notebook ids come from `p4__things__workspace__things` or a make's answer.

import { agentTool, defineFacet, obj, opt, str, Workspace, WorkspaceId } from "@earendil-works/p4/v1";
import {
	answered,
	chord,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
} from "@earendil-works/p4/v1/worker";
import { NotebookId, NoteId, NotesKind, NotesOrder, NotesPage, NoteText } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, NotesKind, {
		description: "Notebooks: lists of notes everyone here sees.",
		tools: ({ here }) => [make(here), read(), add(), edit(), remove(), order()],
	});
});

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
