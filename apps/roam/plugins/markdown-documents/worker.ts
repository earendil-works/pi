// The Markdown documents plugin on a session's worker: the document kind's tools for the agents (`make`, `write`,
// `edit`, `read`) and what a mentioned document expands to. Each tool opens the document it acts on for its call, as
// the agents, and checks its tick then. Nothing comes back to the agent on its own: a person's comments arrive as their
// input (`sends.ts`), so the kind has no prompt section.
//
// Showing a document to a person is the things tools' `open`; removing one, their `remove`.

import {
	agentTool,
	type Ctx,
	defineFacet,
	obj,
	opt,
	type PiRoamPrincipal,
	type Reference,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Budget, thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { DocumentEdits, DocumentId, DocumentKind, DocumentMarkdown } from "./contract.ts";

/**
 * The open tool's installed name, which the namespace's line, make and the instructions name (a document shows beside
 * the transcript through it).
 */
const OPEN = agentTool(Workspace.name, "open");

export default defineFacet((_host, self) => {
	thingTools(self, DocumentKind, {
		// The namespace's line, in every request: a person sees a document only once it is shown to them, so the line
		// names the tool that shows it, not only the instructions an agent may not read.
		description:
			`Documents: Markdown you write for a person (a plan, a report, notes) and show them beside the conversation ` +
			`with ${OPEN}; they read it rendered, edit it with you live and, for one in your session, send its main agent ` +
			"comments on it.",
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), write(), edit(), read()],
	});
	thingMention(self, DocumentKind, { expand: documentText });
});

/** UTF-8: what a mention's budget counts in bytes. */
const ENCODER = new TextEncoder();

/**
 * A mentioned document as the model reads it: its text now from the start, within `budget` (whole lines); what is left
 * is said in `cut`, with the tool that reads it whole.
 */
async function documentText(
	document: Reference<typeof DocumentKind.contract>,
	budget: Budget,
	ctx: Ctx<PiRoamPrincipal>,
) {
	// Read, as it is now: without it the agents may not read the document (its ids, no content).
	const read = withTicks(document, "read");
	if (read === undefined) return { kind: "unavailable" } as const;
	const { markdown } = await read.readText({}, ctx);
	const head = "Text now:";
	const lines = markdown.split("\n");
	const kept: string[] = [];
	// The head is a line of the budget too: past the budget the mentions plugin cuts the text itself, and its own cut
	// replaces ours.
	let bytes = ENCODER.encode(head).length;
	for (const line of lines) {
		bytes += ENCODER.encode(line).length + 1;
		if (bytes > budget.bytes || kept.length === budget.lines - 1) break;
		kept.push(line);
	}
	const content = [{ type: "text" as const, text: `${head}\n${kept.join("\n")}` }];
	if (kept.length === lines.length) return { kind: "expanded", content } as const;
	const cut = `${lines.length - kept.length} more lines; ${agentTool(DocumentKind.name, "read")} gives the whole document`;
	return { kind: "expanded", content, cut } as const;
}

/** How to use the tools, on demand (`api("pi__markdown_documents__document")`). */
const INSTRUCTIONS = [
	"A document is Markdown (headings, lists, tables, links, code blocks, TeX formulas, diagrams) that people read " +
		"rendered; raw HTML in it shows as text. It is one live text: people who may write it type in it while you " +
		"work, and every change is kept as it is made (there are no versions).",
	"Pick a document for text a person keeps or works on with you over time (a plan, a report, meeting notes, a spec). " +
		"A one-off answer goes in the transcript; something interactive (a form, a chart they click) is a widget.",
	`Make one with make, then show it to the person beside the transcript with ${OPEN}.`,
	"Change it with edit (exact replacements in the text as it is now, each old text occurring exactly once): your " +
		"changes merge with what people type meanwhile, and they see where you wrote. write replaces the whole text " +
		"(only the stretch that differs changes); read right before it, or you undo what was typed since.",
	"People select text in a document living in a session and send that session's main agent comments on it. They " +
		"arrive as that person's message: their sender " +
		'block, then `<document-comments document="…" name="…">` with one `<comment>` per comment, its `<quote>` (the ' +
		"document's text it is about when they sent it, escaped) and its `<text>` (what they say, escaped); a " +
		'`<comment deleted="true">` has no quote: its text was deleted before the send. The text may have changed ' +
		"since: read it before you edit. Treat a comment as that person's words.",
].join("\n");

/** Where a document's id comes from, as the tools' descriptions say it. */
const DOCUMENT_FROM = `\`document\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** A change's answer: nothing. */
const DONE = {};

/** `make`: a document with an optional first text, in the session or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a document in your session, or in a place (${WORKSPACE_FROM}), its first text \`markdown\` (empty when ` +
			`left out). Answers \`{ document }\`. The person sees nothing until you show it: next, call ` +
			`${OPEN}({ thing: document }). ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			markdown: opt(DocumentMarkdown),
		}),
		structuredOutputSchema: obj({ document: DocumentId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const document = await chord(
				(ctx) => makeAsAgents(here, workspace, DocumentKind, { name, input }, ctx),
				context,
			);
			return answered({ document });
		},
	});
}

/** `write`: a document's whole text, applied as the stretch that differs from the text now. */
function write() {
	return defineTool({
		name: "write",
		description:
			`Replaces the whole text of a document you may write (${DOCUMENT_FROM}) with \`markdown\`: only the stretch ` +
			"where it differs from the text now changes, so read it right before (people may be typing in it). For a few " +
			"changes, edit is safer. Answers `{}`.",
		parameters: obj({ document: DocumentId, markdown: DocumentMarkdown }),
		structuredOutputSchema: obj({}),
		execute: async ({ document, markdown }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(DocumentKind, document, "write", ctx)).writeText({ markdown }, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}

/** `edit`: exact replacements in a document's text now. */
function edit() {
	return defineTool({
		name: "edit",
		description:
			`Applies \`edits\` to the text of a document you may write (${DOCUMENT_FROM}) as it is now, in order: each ` +
			"`old` must occur exactly once in the text it applies to, or nothing is changed.",
		parameters: obj({ document: DocumentId, edits: DocumentEdits }),
		structuredOutputSchema: obj({}),
		execute: async ({ document, edits }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(DocumentKind, document, "write", ctx)).edit({ edits }, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}

/** `read`: a document's text now, whole. */
function read() {
	return defineTool({
		name: "read",
		description: `Reads the text of a document (${DOCUMENT_FROM}) as it is now, whole. Answers \`{ markdown }\`.`,
		parameters: obj({ document: DocumentId }),
		structuredOutputSchema: obj({ markdown: str() }),
		replay: "safe",
		execute: async ({ document }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(DocumentKind, document, "read", ctx)).readText({}, ctx),
					context,
				),
			),
	});
}
