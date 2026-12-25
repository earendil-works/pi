// The Markdown documents plugin on a session's worker: the agents' tools over documents (`read`, `write`, `edit`,
// `make`), given through the document tools thing in effect, each while its switch is on (`switchedTools`), and what a
// mentioned document expands to. The tools are named under the document kind (`pi__markdown_documents__document`), and
// the document tools kind's own make, config and switch are listed in that namespace too: no line more in every request.
// Each tool opens the document it acts on for its call, as the agents, and checks its tick then. Nothing comes back to
// the agent on its own: a person's comments arrive as their input (`sends.ts`), so the kind has no prompt section.
//
// Showing a document to a person is the things tools' `open`; removing one, their `remove`.

import {
	agentKind,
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
	switchedTools,
	switchesTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Budget, thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import {
	DOCUMENT_SWITCHES,
	DocumentEdits,
	DocumentId,
	DocumentKind,
	DocumentMarkdown,
	DocumentToolsKind,
} from "./contract.ts";

/** The open tool's installed name, which make names (a document shows beside the transcript through it). */
const OPEN = agentTool(Workspace.name, "open");

export default defineFacet((_host, self) => {
	switchedTools(self, DocumentToolsKind, ({ here }) => [read(), write(), edit(), make(here)], DOCUMENTS);
	switchesTools(self, DocumentToolsKind, {
		namespace: DOCUMENTS,
		makes: "a document",
		names: DOCUMENT_SWITCHES,
		seed: "Document tools",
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

/**
 * The tools' namespace: the document kind's agent form. Its instructions (`api()`'s) hold only what every tool of it
 * needs, a tool's own rules being in its description, gone with it while its switch is off; under code mode's 400
 * characters, past which it drops them.
 */
const DOCUMENTS = {
	name: agentKind(DocumentKind.name),
	description:
		"Documents: Markdown for a person (a plan, a report, notes), edited live with you; shown beside the conversation.",
	instructions:
		"One live text of Markdown (tables, TeX, diagrams; raw HTML shows as text): people type in it while you work, " +
		"every change is kept, there are no versions. People's comments arrive as their message, " +
		"`<document-comments>`: each quotes the text as it was then, or is marked deleted. The text may have changed since.",
};

/** Where a document's id comes from, as the tools' descriptions say it. */
const DOCUMENT_FROM = `\`document\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** A change's answer: nothing. */
const DONE = {};

/** `make`: a document with an optional first text, in the session or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: agentTool(DocumentKind.name, "make"),
		description:
			`Makes a document in your session, or in a place (${WORKSPACE_FROM}), its first text \`markdown\` (empty when ` +
			`left out). Answers \`{ document }\`. The person sees nothing until you show it: next, call ` +
			`${OPEN}({ thing: document }). For text a person keeps or works on with you over time; a one-off answer ` +
			`goes in the transcript, something they click or fill in is a widget. ${MAKER_NOTE}`,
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
		name: agentTool(DocumentKind.name, "write"),
		description:
			`Replaces the whole text of a document you may write (${DOCUMENT_FROM}) with \`markdown\`: only the stretch ` +
			"where it differs from the text now changes, but what people typed in that stretch since you last saw the " +
			"text is replaced too. Answers `{}`.",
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
		name: agentTool(DocumentKind.name, "edit"),
		description:
			`Applies \`edits\` to the text of a document you may write (${DOCUMENT_FROM}) as it is now, in order: each ` +
			"`old` must occur exactly once in the text it applies to, or nothing is changed. Merged with what people type " +
			"meanwhile, who see where you wrote: the safe way to change part of a text.",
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
		name: agentTool(DocumentKind.name, "read"),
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
