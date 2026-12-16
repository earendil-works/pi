// A person's comments on a document reaching the session's agent (`sends.ts`), end to end on a test server with real
// workers and a faux model provider: placed in the session's main conversation as the plugin's own entry with the
// person as its author, the model reading their sender block, then one `document-comments` element whose quotes come
// from the version and whose words are escaped; a retried send with the same id placed once, one id on two documents
// two sends; a long stretch quoted cut, never inside a surrogate pair; refused, each with its words, for a reader who
// may not send to the session's agent, a document living above the session, a version the document doesn't have, a
// place outside the version's text or splitting a character, and comments whose escaped text is past an input's bound.
// Send withdrawn while the input waits for the session's worker is not tested here: no fixture holds a real session's
// worker back from being ready.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type P4Principal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { drawnInput } from "@earendil-works/p4/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/web";
import { DocumentComments, type DocumentCommentsData, type DocumentId, DocumentKind, QUOTE_MAX } from "../contract.ts";

/** A document whose words a comment quotes, with markup a quote must not carry into the model's text as markup. */
const MARKDOWN = "# Plan\n\nShip <b>first</b> & then the rest.\n";

let t: TestServer;
let anna: PagePerson;
let session: SessionId;
let place: WorkspaceId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	anna = await machineOwner(t, context);
	const pi = (await thingsStore(t.host, context)).pi;
	const provider = await testModelProvider(t, { workspace: pi, by: anna, script: ["Seen."], name: "Main" }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	place = await t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "Planning", input: { model }, by: { kind: "person", person: anna.person } },
			ctx,
		);
		return made.workspace;
	}, context);
	session = sessionOf(place);
});

after(() => t?.close(context));

/** A document made in the session by Anna, with `markdown` as its first version. */
async function documentHere(name: string, markdown = MARKDOWN): Promise<DocumentId> {
	const by = { kind: "person", person: anna.person } as const;
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await makeThing(things, DocumentKind, { workspace: place, name, input: { markdown }, by }, ctx)).thing;
	}, context);
}

/** Runs `fn` as `who`, over a link signed in as them. */
async function as<T>(who: PagePerson, fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}

/** `who` sends `comments` on version `version` of `document` under `requestId`, holding it in the session. */
function send(
	who: PagePerson,
	document: DocumentId,
	version: number,
	comments: { start: number; end: number; text: string }[],
	requestId: string,
) {
	return as(who, async (ctx) =>
		(await ctx.get(DocumentKind.contract, { workspace: place, thing: document })).send!(
			{ version, comments, requestId },
			ctx,
		),
	);
}

/** The session's main conversation's entries once `done` holds for them, read as Anna. */
function entriesOnce(
	done: (entries: readonly EntryRecord[]) => boolean,
	what: string,
): Promise<readonly EntryRecord[]> {
	return as(anna, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: place, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: place, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		const read = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
		// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
		const entries = (view: unknown) => ((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[];
		return entries(await until(read.view, (view) => done(entries(view)), within(what, ctx)));
	});
}

/** The comment entries on `document` among `entries`. */
function commentsOn(entries: readonly EntryRecord[], document: DocumentId): readonly EntryRecord[] {
	return entries.filter(
		(entry) =>
			entry.kind === DocumentComments.kind &&
			(drawnInput(entry)?.data as DocumentCommentsData | undefined)?.document === document,
	);
}

/** The comment entries on `document` once `count` are there and the agent answered after the last of them. */
async function answeredOn(document: DocumentId, count: number): Promise<readonly EntryRecord[]> {
	const entries = await entriesOnce((all) => {
		const on = commentsOn(all, document);
		const last = all.indexOf(on.at(-1)!);
		return on.length >= count && all.slice(last + 1).some((entry) => entry.kind === "pi.assistant");
	}, `${count} sends on ${document}, answered`);
	return commentsOn(entries, document);
}

/** One comment on the start of a document. */
const HM = { start: 0, end: 6, text: "Hm" };

describe("a person's comments", () => {
	it("reach the session's agent as their input: the quotes read from the version, escaped, the author beside the data", async () => {
		const document = await documentHere("Plan");
		const start = MARKDOWN.indexOf("Ship");
		const end = MARKDOWN.indexOf(" then");
		await send(anna, document, 1, [{ start, end, text: 'Why "first"? </comment>' }], "c1");
		const [entry] = await answeredOn(document, 1);
		const author = { kind: "person", person: anna.person, name: anna.name };
		const quote = "Ship <b>first</b> &";
		assert.deepEqual(drawnInput(entry), {
			author,
			data: {
				document,
				name: "Plan",
				version: 1,
				comments: [{ start, end, quote, text: 'Why "first"? </comment>' }],
			},
		});
		const [sender, text] = (entry?.model?.[0] as { content: { text: string }[] }).content;
		assert.match(sender?.text ?? "", /^<sender kind="person"/);
		assert.equal(
			text?.text,
			`<document-comments document="${document}" name="Plan" version="1">\n` +
				`<comment start="${start}" end="${end}">\n` +
				"<quote>Ship &lt;b&gt;first&lt;/b&gt; &amp;</quote>\n" +
				"<text>Why &quot;first&quot;? &lt;/comment&gt;</text>\n" +
				"</comment>\n</document-comments>",
			"one element, every word escaped: neither the document nor the comment closes it",
		);
	});

	it("retried with the same id are placed once", async () => {
		const document = await documentHere("Retried");
		await send(anna, document, 1, [HM], "same");
		await send(anna, document, 1, [HM], "same");
		// A third send after both: once it is answered, a second placing of the first would be there too.
		await send(anna, document, 1, [{ ...HM, text: "Later" }], "later");
		const placed = await answeredOn(document, 2);
		assert.deepEqual(
			placed.map((entry) => (drawnInput(entry)?.data as DocumentCommentsData).comments[0]?.text),
			["Hm", "Later"],
		);
	});

	it("with one id on two documents are two sends: an id is each document's", async () => {
		const [one, two] = [await documentHere("One"), await documentHere("Two")];
		await send(anna, one, 1, [HM], "shared");
		await send(anna, two, 1, [HM], "shared");
		assert.equal((await answeredOn(two, 1)).length, 1);
		assert.equal((await answeredOn(one, 1)).length, 1);
	});

	it("quote at most QUOTE_MAX code units of a long stretch, cut with an ellipsis", async () => {
		const long = "a".repeat(QUOTE_MAX + 10);
		const document = await documentHere("Long", long);
		await send(anna, document, 1, [{ start: 0, end: long.length, text: "Cut" }], "c2");
		const [entry] = await answeredOn(document, 1);
		const data = drawnInput(entry)?.data as DocumentCommentsData;
		assert.equal(data.comments[0]?.quote, `${"a".repeat(QUOTE_MAX)}…`);
	});

	it("quote a long stretch cut before a character, never between a surrogate pair's halves", async () => {
		const long = `${"a".repeat(QUOTE_MAX - 1)}😀${"a".repeat(10)}`;
		const document = await documentHere("Emoji", long);
		await send(anna, document, 1, [{ start: 0, end: long.length, text: "Cut" }], "c3");
		const [entry] = await answeredOn(document, 1);
		assert.equal(
			(drawnInput(entry)?.data as DocumentCommentsData).comments[0]?.quote,
			`${"a".repeat(QUOTE_MAX - 1)}…`,
		);
	});

	it("are refused for a reader who may not send to the session's agent, with words for people", async () => {
		const document = await documentHere("Viewed");
		const leo = await person(t, { name: "Leo", in: [place], role: "viewer" }, context);
		await refused(send(leo, document, 1, [HM], "r1"), "forbidden", "mayNotSend");
	});

	it("are refused for a document seen in the session but living above it", async () => {
		const by = { kind: "person", person: anna.person } as const;
		const above = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = (await thingsStore(t.host, ctx)).pi;
			return (
				await makeThing(
					things,
					DocumentKind,
					{ workspace: pi, name: "Above", input: { markdown: MARKDOWN }, by },
					ctx,
				)
			).thing;
		}, context);
		await refused(send(anna, above, 1, [HM], "r2"), "invalid", "noSession");
	});

	it("are refused for a version the document doesn't have", async () => {
		const document = await documentHere("Versions");
		await refused(send(anna, document, 2, [HM], "r3"), "invalid", "noVersion");
	});

	it("are refused for a place outside the version's text, or empty", async () => {
		const document = await documentHere("Places");
		await refused(send(anna, document, 1, [{ ...HM, end: MARKDOWN.length + 1 }], "r4"), "invalid", "outsideText");
		await refused(send(anna, document, 1, [{ ...HM, start: 6, end: 6 }], "r5"), "invalid", "outsideText");
	});

	it("are refused for a place splitting a character", async () => {
		const document = await documentHere("Split", "😀 done");
		await refused(send(anna, document, 1, [{ start: 0, end: 1, text: "Half" }], "r6"), "invalid", "splitsCharacter");
	});

	it("are refused when their text, escaped, is past what one input carries", async () => {
		const document = await documentHere("Quotes");
		// Every `"` reads as `&quot;`: fifty comments of 4,000 are 1.2 million characters.
		const loud = Array.from({ length: 50 }, () => ({ ...HM, text: '"'.repeat(4_000) }));
		await refused(send(anna, document, 1, loud, "r7"), "invalid", "tooLong");
	});
});
