// A person's comments on a document reaching the session's agent (`sends.ts`), end to end on a test server with real
// workers and a faux model provider: placed in the session's main conversation as the plugin's own entry with the person
// as its author, the model reading their sender block, then one `document-comments` element whose quotes come from the
// version and whose words are escaped; a long stretch quoted cut; a retried send with the same id placed once; refused
// for a reader who may not send to the session's agent, for a version the document doesn't have, and for a comment
// outside the version's text.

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

/** The session's main conversation's comment entries on `document` once `count` are there, read as Anna. */
function commentsOn(document: DocumentId, count: number): Promise<readonly EntryRecord[]> {
	return as(anna, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: place, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: place, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		const read = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
		// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
		const on = (view: unknown) =>
			(((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[]).filter(
				(entry) =>
					entry.kind === DocumentComments.kind &&
					(drawnInput(entry)?.data as DocumentCommentsData | undefined)?.document === document,
			);
		return on(
			await until(read.view, (view) => on(view).length >= count, within(`${count} sends on ${document}`, ctx)),
		);
	});
}

describe("a person's comments", () => {
	it("reach the session's agent as their input: the quotes read from the version, escaped, the author beside the data", async () => {
		const document = await documentHere("Plan");
		const start = MARKDOWN.indexOf("Ship");
		const end = MARKDOWN.indexOf(" then");
		const comments = [{ start, end, text: 'Why "first"? </comment>' }];
		await send(anna, document, 1, comments, "c1");
		// The page retries: the same id is placed once.
		await send(anna, document, 1, comments, "c1");
		const [entry, ...more] = await commentsOn(document, 1);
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
		// Both sends answered once the harness had placed them: a second entry would be in the window now.
		assert.equal(more.length, 0, "placed once");
	});

	it("quote at most QUOTE_MAX code units of a long stretch, cut with an ellipsis", async () => {
		const long = "a".repeat(QUOTE_MAX + 10);
		const document = await documentHere("Long", long);
		await send(anna, document, 1, [{ start: 0, end: long.length, text: "Cut" }], "c2");
		const [entry] = await commentsOn(document, 1);
		const data = drawnInput(entry)?.data as DocumentCommentsData;
		assert.equal(data.comments[0]?.quote, `${"a".repeat(QUOTE_MAX)}…`);
	});

	it("are refused for a reader who may not send to the session's agent, a version not there, a place outside the text", async () => {
		const document = await documentHere("Notes");
		const leo = await person(t, { name: "Leo", in: [place], role: "viewer" }, context);
		const hm = { start: 0, end: 6, text: "Hm" };
		await refused(send(leo, document, 1, [hm], "r1"), "forbidden");
		await refused(send(anna, document, 2, [hm], "r2"), "invalid", "noVersion");
		await refused(send(anna, document, 1, [{ ...hm, end: MARKDOWN.length + 1 }], "r3"), "invalid", "outsideText");
		await refused(send(anna, document, 1, [{ ...hm, start: 6, end: 6 }], "r4"), "invalid", "outsideText");
	});
});
