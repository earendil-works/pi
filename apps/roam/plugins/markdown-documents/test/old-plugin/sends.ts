// The Markdown documents plugin's version before the live text, kept as it shipped: old-store.test.ts makes its old
// documents with it. This file below is that version's, unchanged but for the object it places inputs through, the
// one today's `/v1` serves (`SessionControl`).
//
// A person's comments on a document, on the server (`DocumentKind.send`): delivered to the main agent of the session
// the document lives in, by the person who sent them. Who sent them is the call's principal (the person's signed-in
// link), never anything the request says; what they quote is read from the version itself. They are placed as the
// server through the sessions plugin's `SessionControl` as an input of the plugin's own entry kind
// (`DocumentComments`); the model reads the person's sender block, then the comments in a `document-comments` element
// naming the document.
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
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SAID_MAX, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DocumentComments,
	type DocumentCommentsData,
	type DocumentId,
	QUOTE_MAX,
	type SendArgs,
	type SentComment,
} from "./contract.ts";
import { messages } from "./messages.ts";
import type { DocumentsStore } from "./store.ts";

/** Where a send goes and what it reads: the document as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionControl` admits. */
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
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
 * seen from elsewhere than where it lives), for a person who may not send to that session's agents (also once Send
 * goes before the input is placed), for a version the document doesn't have, for a comment whose place is outside that
 * version's text or splits a character, and for comments whose text the model would read past the input's bound.
 */
export async function sent(
	{ host, workspace, document, store, given, place }: SendTarget,
	{ version, comments, requestId }: SendArgs,
	ctx: Ctx<PiRoamPrincipal>,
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
		const { markdown } = await store.read({ document, version }, ctx);
		const data: DocumentCommentsData = {
			document,
			name: answer.name,
			version,
			comments: comments.map(({ start, end, text }) => commentOn(markdown, version, start, end, text)),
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
				(await root.get(SessionControl, { session })).send(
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

/**
 * The comment from `start` to `end` of version `version`'s `markdown`, saying `text`, with its quote: refused when its
 * place is outside the text or splits a character (a surrogate pair).
 */
function commentOn(markdown: string, version: number, start: number, end: number, text: string): SentComment {
	if (start >= end || end > markdown.length) {
		throw invalid(
			"args",
			`markdown-documents: a comment's place ${start}..${end} is outside version ${version}'s text`,
			{
				message: messages.message("outsideText"),
			},
		);
	}
	if (splits(markdown, start) || splits(markdown, end)) {
		throw invalid("args", `markdown-documents: a comment's place ${start}..${end} splits a character`, {
			message: messages.message("splitsCharacter"),
		});
	}
	return { start, end, quote: quoteOf(markdown, start, end), text };
}

/** Whether offset `at` of `text` falls between a surrogate pair's halves. */
function splits(text: string, at: number): boolean {
	return isLowSurrogate(text.charCodeAt(at)) && isHighSurrogate(text.charCodeAt(at - 1));
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** The text from `start` to `end` of `markdown`, cut to `QUOTE_MAX` code units, never between a pair's halves. */
function quoteOf(markdown: string, start: number, end: number): string {
	if (end - start <= QUOTE_MAX) return markdown.slice(start, end);
	const cut = splits(markdown, start + QUOTE_MAX) ? start + QUOTE_MAX - 1 : start + QUOTE_MAX;
	return `${markdown.slice(start, cut)}…`;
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

/**
 * `text` safe inside a double-quoted attribute or an element of text the model reads: markup and quotes escaped, so
 * what a person or a document says can't close the element it stands in or open one of the harness's.
 */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
