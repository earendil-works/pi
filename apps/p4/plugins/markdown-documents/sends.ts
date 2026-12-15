// A person's comments on a document, on the server (`DocumentKind.send`): delivered to the main agent of the session
// the document lives in, by the person who sent them. Who sent them is the call's principal (the person's signed-in
// link), never anything the request says; what they quote is read from the version itself. The harness places them
// (`SessionInputs`, as the server) as an input of the plugin's own entry kind (`DocumentComments`); the model reads the
// person's sender block, then the comments in a `document-comments` element naming the document.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type P4Principal,
	type Reference,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionInputs } from "@earendil-works/p4/v1/harness";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	DocumentComments,
	type DocumentCommentsData,
	type DocumentId,
	QUOTE_MAX,
	type SendArgs,
	type SentComment,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { escaped } from "./own.ts";
import type { DocumentsStore } from "./store.ts";

/** Where a send goes and what it reads: the document as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionInputs` admits. */
	readonly host: Pick<Host<P4Principal>, "root">;
	readonly workspace: WorkspaceId;
	readonly document: DocumentId;
	readonly store: Reference<typeof DocumentsStore>;
	/** What the caller gets where they see the document (`Gives`' answers): whether it lives there, and its name. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	/** The workspace kind of where they see it (`WorkspaceKindOf`): whether that is a session. */
	readonly place: Watchable<KindName | null>;
};

/**
 * Delivers a person's comments on version `version` of document `document` to the main agent of the session the
 * document lives in, by that person: refused for anyone but a person, for a document that lives in no session (or is
 * seen from elsewhere than where it lives), for a person who may not send to that session's agents, for a version the
 * document doesn't have, and for a comment whose place is outside that version's text.
 */
export async function sent(
	{ host, workspace, document, store, given, place }: SendTarget,
	{ version, comments, requestId }: SendArgs,
	ctx: Ctx<P4Principal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("markdown-documents: only a person sends comments");
	// Living in `workspace` itself, not coming down to it from above, and that a session.
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, document) ? answers[document] : undefined;
	if (answer?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name)
		throw invalid("args", "markdown-documents: this document lives in no session seen here");
	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	let may: boolean;
	try {
		// `null`: not let in on the session's agent thing.
		may = access.answer.value?.ticks.includes("send") === true;
	} finally {
		access.release();
	}
	if (!may) throw forbidden("markdown-documents: you may not send to this session's agent");
	const { markdown } = await store.read({ document, version }, ctx);
	const quoted = comments.map(({ start, end, text }): SentComment => {
		if (start >= end || end > markdown.length) {
			throw invalid(
				"args",
				`markdown-documents: a comment's place ${start}..${end} is outside version ${version}'s text`,
				{
					message: messages.message("outsideText"),
				},
			);
		}
		return { start, end, quote: quoteOf(markdown, start, end), text };
	});
	const name = answer.name;
	const data: DocumentCommentsData = { document, name, version, comments: quoted };
	await host.root(
		async (root) =>
			(await root.get(SessionInputs, { session })).submit(
				{
					text: commentsText(data),
					author: { kind: "person", person: principal.person, name: principal.name },
					entry: { kind: DocumentComments.kind, data },
					requestId,
					whenBusy: "followUp",
				},
				root,
			),
		ctx,
	);
	return null;
}

/** The text from `start` to `end` of `markdown`, cut to `QUOTE_MAX` code units. */
function quoteOf(markdown: string, start: number, end: number): string {
	return end - start > QUOTE_MAX ? `${markdown.slice(start, start + QUOTE_MAX)}…` : markdown.slice(start, end);
}

/** What the model reads of comments: one element naming the document and the version, a comment each, all escaped. */
function commentsText({ document, name, version, comments }: DocumentCommentsData): string {
	const lines = comments.map(
		({ start, end, quote, text }) =>
			`<comment start="${start}" end="${end}">\n<quote>${escaped(quote)}</quote>\n<text>${escaped(text)}</text>\n</comment>`,
	);
	const attributes = `document="${escaped(document)}" name="${escaped(name)}" version="${version}"`;
	return `<document-comments ${attributes}>\n${lines.join("\n")}\n</document-comments>`;
}
