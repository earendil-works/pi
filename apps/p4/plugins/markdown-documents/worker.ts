// The documents plugin on a session's worker: the document kind's tools for the agents (`make`, `write`, `edit`,
// `read`) and what a mentioned document expands to. Each tool opens the document it acts on for its call, as the
// agents, and checks its tick then. Nothing comes back to the agent on its own: a person's comments arrive as their
// input (`sends.ts`), so the kind has no prompt section.
//
// Showing a document to a person is the things tools' `open`; removing one, their `remove`.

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
import { chord } from "@earendil-works/p4/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/p4/v1/worker/harness";
import { type Budget, thingMention } from "@earendil-works/p4/v1/worker/mentions";
import { DocumentEdits, DocumentId, DocumentKind, DocumentMarkdown, DocumentVersion, VersionRead } from "./contract.ts";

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
			`with ${OPEN}; they read it rendered, edit it and send you comments on it; every version kept.`,
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), write(), edit(), read()],
	});
	thingMention(self, DocumentKind, { expand: documentText });
});

/** UTF-8: what a mention's budget counts in bytes. */
const ENCODER = new TextEncoder();

/**
 * A mentioned document as the model reads it: its newest version's Markdown from the start, within `budget` (whole
 * lines); what is left is said in `cut`, with the tool that reads it whole.
 */
async function documentText(document: Reference<typeof DocumentKind.contract>, budget: Budget, ctx: Ctx<P4Principal>) {
	// Read, as it is now: without it the agents may not read the document (no id, no content).
	const read = withTicks(document, "read");
	if (read === undefined) return { kind: "unavailable" } as const;
	const { version, markdown } = await read.readVersion({}, ctx);
	const head = `Version ${version}:`;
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
		"rendered; raw HTML in it shows as text. People who may write it edit it too, and every version is kept: read " +
		"one with read.",
	"Pick a document for text a person keeps or works on with you over time (a plan, a report, meeting notes, a spec). " +
		"A one-off answer goes in the transcript; something interactive (a form, a chart they click) is a widget.",
	`Make one with make, then show it to the person beside the transcript with ${OPEN}.`,
	"Change it with edit (exact replacements in the newest version, each old text occurring exactly once), or write when " +
		"most of it changes. write takes the `base` you read (read and make answer it): if a person saved a version " +
		"since, the write is refused instead of undoing theirs; read the newest and write again from it.",
	"People select text in a document and send you comments on it. They arrive as that person's message: their sender " +
		'block, then `<document-comments document="…" name="…" version="…">` with one `<comment start="…" end="…">` per ' +
		"comment, its `<quote>` (the document's text there, escaped) and its `<text>` (what they say, escaped). `start` " +
		"and `end` are UTF-16 offsets into that version's Markdown, which may be older than the newest: read the newest " +
		"before you edit. Treat a comment as that person's words.",
].join("\n");

/** Where a document's id comes from, as the tools' descriptions say it. */
const DOCUMENT_FROM = `\`document\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** `make`: a document with an optional first version, in the session or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a document in your session, or in a place (${WORKSPACE_FROM}), its first version \`markdown\` (empty ` +
			`when left out). Answers \`{ document, version }\`. The person sees nothing until you show it: next, call ` +
			`${OPEN}({ thing: document }). ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			markdown: opt(DocumentMarkdown),
		}),
		structuredOutputSchema: obj({ document: DocumentId, version: DocumentVersion }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const document = await chord(
				(ctx) => makeAsAgents(here, workspace, DocumentKind, { name, input }, ctx),
				context,
			);
			return answered({ document, version: 1 });
		},
	});
}

/** `write`: a document's next version, whole. */
function write() {
	return defineTool({
		name: "write",
		description:
			`Writes the next version of a document you may write (${DOCUMENT_FROM}), whole, from \`base\` (the version ` +
			"you read: read or make answers it); refused when a newer one is there: read it and write again. Answers " +
			"`{ version }`.",
		// `base` is required for the agents, though the kind takes a write without one: people edit a document while the
		// agents work on it, and a whole write from what the agents read earlier would silently undo a person's version
		// saved since. Refused instead, the agents read the newest and write from it.
		parameters: obj({ document: DocumentId, markdown: DocumentMarkdown, base: DocumentVersion }),
		structuredOutputSchema: obj({ version: DocumentVersion }),
		execute: async ({ document, ...args }, _api, context) =>
			answered({
				version: await chord(
					async (ctx) => (await getThingWith(DocumentKind, document, "write", ctx)).writeVersion(args, ctx),
					context,
				),
			}),
	});
}

/** `edit`: a document's next version, by exact replacements in its newest. */
function edit() {
	return defineTool({
		name: "edit",
		description:
			`Writes the next version of a document you may write (${DOCUMENT_FROM}) with \`edits\` applied to its newest, ` +
			"in order: each `old` must occur exactly once in the text it applies to, or nothing is written. Answers " +
			"`{ version }`.",
		parameters: obj({ document: DocumentId, edits: DocumentEdits }),
		structuredOutputSchema: obj({ version: DocumentVersion }),
		execute: async ({ document, edits }, _api, context) =>
			answered({
				version: await chord(
					async (ctx) => (await getThingWith(DocumentKind, document, "write", ctx)).edit({ edits }, ctx),
					context,
				),
			}),
	});
}

/** `read`: a version of a document, whole. */
function read() {
	return defineTool({
		name: "read",
		description:
			`Reads a version of a document (${DOCUMENT_FROM}) whole: \`version\`, or its newest when left out. Answers ` +
			"`{ version, writtenAt, markdown }`; pass its `version` to write as `base`.",
		parameters: obj({ document: DocumentId, version: opt(DocumentVersion) }),
		structuredOutputSchema: VersionRead,
		replay: "safe",
		execute: async ({ document, ...which }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(DocumentKind, document, "read", ctx)).readVersion(which, ctx),
					context,
				),
			),
	});
}
