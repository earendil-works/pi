// A person's comments on a document, on the server (`DocumentKind.send`): delivered to the main agent of the session
// the document lives in, by the person who sent them. Who sent them is the call's principal (the person's signed-in
// link), never anything the request says; what they quote is read from the live text as it is at the send, each
// comment's anchor found there (a comment whose every character was deleted says so). The harness places them
// (`SessionInputs`, as the server) as an input of the plugin's own entry kind (`DocumentComments`); the model reads the
// person's sender block, then the comments in a `document-comments` element naming the document.
//
// As a widget's send (`html-widgets/sends.ts`): Send on the session's agent is held until the input is placed, so Send
// withdrawn while the session's worker gets ready stops it, and so is the document's living in the session (moved out
// meanwhile, it stops too); a request id is the document's, so one document's send never passes for another's retry.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type P4Principal,
	sessionOf,
	type TextQuote,
	type ThingTextAt,
	until,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { SessionInputs } from "@earendil-works/p4/v1/harness";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { SAID_MAX, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	DocumentComments,
	type DocumentCommentsData,
	type DocumentId,
	QUOTE_MAX,
	type SendArgs,
	type SentComment,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** Where a send goes and what it reads: the document as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionInputs` admits. */
	readonly host: Pick<Host<P4Principal>, "root">;
	readonly workspace: WorkspaceId;
	readonly document: DocumentId;
	/** The document's text as the kind's object holds it for the caller: what the quotes are read from. */
	readonly text: Pick<ThingTextAt<"text">, "quote">;
	/** What the caller gets where they see the document (`Gives`' answers): whether it lives there, and its name. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	/** The workspace kind of where they see it (`WorkspaceKindOf`): whether that is a session. */
	readonly place: Watchable<KindName | null>;
};

/**
 * Delivers a person's comments on document `document` to the main agent of the session the document lives in, by that
 * person, each quoting the text its anchor names now: refused for anyone but a person, for a document that lives in no
 * session (or is seen from elsewhere than where it lives), for a person who may not send to that session's agents (also
 * once Send goes before the input is placed), for an anchor of a lineage the text has left (`textMoved`: the page finds
 * it again and sends again) or naming ids the text never had, and for comments whose text the model would read past the
 * input's bound.
 */
export async function sent(
	{ host, workspace, document, text: shared, given, place }: SendTarget,
	{ comments, requestId }: SendArgs,
	ctx: Ctx<P4Principal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("markdown-documents: only a person sends comments");
	// Living in `workspace` itself, not coming down to it from above, and that a session.
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, document) ? answers[document] : undefined;
	if (answer?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name) throw livesInNoSession();
	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	// Held until the input is placed: Send withdrawn meanwhile (`null`: not let in on the agent thing), or the document
	// moved out of the session, stops it; `lost` says which.
	const lost = new AbortController();
	const watching = new AbortController();
	const stop = (why: "send" | "session") => () => {
		if (!watching.signal.aborted) lost.abort(why);
	};
	try {
		const sends = (now: { readonly ticks: readonly string[] } | null) => now?.ticks.includes("send") === true;
		// Its first answer once loaded (`undefined` until then).
		if (!sends(await until(access.answer, (now) => now !== undefined, ctx))) throw mayNotSend();
		// A watch that ends otherwise: the session's access, or the caller's view of the place, is gone.
		void until(access.answer, (now) => !sends(now), withAbortSignal(watching.signal, ctx)).then(
			stop("send"),
			stop("send"),
		);
		void until(given, (now) => now[document]?.depth !== 0, withAbortSignal(watching.signal, ctx)).then(
			stop("session"),
			stop("session"),
		);
		// One read of the text for every anchored comment.
		const quotes = await shared.quote(
			comments.flatMap(({ anchor }) => (anchor === undefined ? [] : [anchor])),
			ctx,
		);
		let next = 0;
		const data: DocumentCommentsData = {
			document,
			name: answer.name,
			comments: comments.map(({ anchor, text }) =>
				commentOn(anchor === undefined ? DELETED : quotes[next++]!, text),
			),
		};
		const text = commentsText(data);
		const length = codePoints(text);
		if (length > SAID_MAX) {
			throw invalid("args", `markdown-documents: the comments read as ${length} characters; at most ${SAID_MAX}`, {
				message: messages.message("tooLong"),
			});
		}
		await host.root(
			async (root) =>
				(await root.get(SessionInputs, { session })).submit(
					{
						text,
						author: { kind: "person", person: principal.person, name: principal.name },
						entry: { kind: DocumentComments.kind, data },
						// Per document: one document's send never passes for another's with the same id.
						requestId: `${document}:${requestId}`,
						whenBusy: "followUp",
					},
					root,
				),
			withAbortSignal(lost.signal, ctx),
		);
	} catch (error) {
		if (lost.signal.reason === "send") throw mayNotSend();
		if (lost.signal.reason === "session") throw livesInNoSession();
		throw error;
	} finally {
		watching.abort();
		access.release();
	}
	return null;
}

/** The refusal of a document that lives in no session seen here (moved out of it, also while its send waits). */
function livesInNoSession() {
	return invalid("args", "markdown-documents: this document lives in no session seen here", {
		message: messages.message("noSession"),
	});
}

/**
 * How many characters `text` has as the harness's schema counts them (Unicode code points: a surrogate pair is one),
 * against `SAID_MAX`, the bound an input's text has (`ServerInput.text`).
 */
function codePoints(text: string): number {
	let pairs = 0;
	for (let at = 0; at < text.length; at++) if (splits(text, at)) pairs++;
	return text.length - pairs;
}

/** The refusal of a person who may not send to the session's agent. */
function mayNotSend() {
	return forbidden("markdown-documents: you may not send to this session's agent", {
		message: messages.message("mayNotSend"),
	});
}

/** What a comment without an anchor quotes: its text was deleted. */
const DELETED: TextQuote = { kind: "deleted" };

/** A comment saying `text` on what `quote` found: its text cut to `QUOTE_MAX`, or that it was deleted. */
function commentOn(quote: TextQuote, text: string): SentComment {
	if (quote.kind === "deleted") return { quote: "", deleted: true, text };
	return { quote: cut(quote.text), text };
}

/** Whether offset `at` of `text` falls between a surrogate pair's halves. */
function splits(text: string, at: number): boolean {
	return isLowSurrogate(text.charCodeAt(at)) && isHighSurrogate(text.charCodeAt(at - 1));
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** `text` cut to `QUOTE_MAX` code units (marked `…`), never between a pair's halves. */
function cut(text: string): string {
	if (text.length <= QUOTE_MAX) return text;
	return `${text.slice(0, splits(text, QUOTE_MAX) ? QUOTE_MAX - 1 : QUOTE_MAX)}…`;
}

/**
 * What the model reads of comments: one element naming the document, a comment each (one whose text was deleted says
 * so instead of quoting), all escaped.
 */
function commentsText({ document, name, comments }: DocumentCommentsData): string {
	const lines = comments.map(({ quote, deleted, text }) => {
		const on = deleted ? `<comment deleted="true">` : `<comment>\n<quote>${escaped(quote)}</quote>`;
		return `${on}\n<text>${escaped(text)}</text>\n</comment>`;
	});
	const attributes = `document="${escaped(document)}" name="${escaped(name)}"`;
	return `<document-comments ${attributes}>\n${lines.join("\n")}\n</document-comments>`;
}

/**
 * `text` safe inside a double-quoted attribute or an element of text the model reads: markup and quotes escaped, so
 * what a person or a document says can't close the element it stands in or open one of the harness's.
 */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
