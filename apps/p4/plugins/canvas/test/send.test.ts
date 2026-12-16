// A person's selection on a board reaching the session's agent (`sends.ts`), end to end on a test server with real
// workers and a faux model provider: placed in the session's main conversation as the plugin's own entry with the
// person as its author, the model reading their sender block, then one `canvas-send` element naming the board, the
// items still on it (or the region) and the note, its words escaped; a retried send with the same id placed once, one
// id on two boards two sends; refused, each with its words, for a reader who may not send to the session's agent, a
// board living above the session, and a selection none of whose items is on the board any more. Send withdrawn while
// the input waits for the session's worker is not tested here: no fixture holds a real session's worker back from being
// ready.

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
import { harnessBuiltIns } from "../../../test/support.ts";
import {
	type BoardId,
	BoardKind,
	CanvasSend,
	type CanvasSendData,
	type ItemId,
	type NewItem,
	type SendArgs,
} from "../contract.ts";

let t: TestServer;
let anna: PagePerson;
let session: SessionId;
let place: WorkspaceId;

before(async () => {
	t = await testServer(
		{ plugins: [TEST_MODEL_PROVIDER], leaveOut: harnessBuiltIns("canvas", "harness", "runner") },
		context,
	);
	anna = await machineOwner(t, context);
	const pi = (await thingsStore(t.host, context)).pi;
	const provider = await testModelProvider(t, { workspace: pi, by: anna, script: ["Seen."], name: "Main" }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	place = await t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "Sketching", input: { model }, by: { kind: "person", person: anna.person } },
			ctx,
		);
		return made.workspace;
	}, context);
	session = sessionOf(place);
});

after(() => t?.close(context));

/** An item id as a page mints one: the test names its own. */
const item = (name: string) => name as ItemId;

/** A rectangle item `id`. */
function rect(id: string): NewItem {
	return {
		id: item(id),
		x: 0,
		y: 0,
		w: 10,
		h: 10,
		rotation: 0,
		style: { color: "ink", stroke: "thin", fill: "none" },
		body: { kind: "rect" },
	};
}

/** Runs `fn` as `who`, over a link signed in as them. */
async function as<T>(who: PagePerson, fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}

/** A board made in `where` (the session by default) by Anna, holding rectangles `a` and `b`. */
async function boardHere(name: string, where: WorkspaceId = place): Promise<BoardId> {
	const by = { kind: "person", person: anna.person } as const;
	const board = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await makeThing(things, BoardKind, { workspace: where, name, input: {}, by }, ctx)).thing;
	}, context);
	await as(anna, async (ctx) =>
		(await ctx.get(BoardKind.contract, { workspace: where, thing: board })).add!(
			{ items: [rect("a"), rect("b")] },
			ctx,
		),
	);
	return board;
}

/** `who` sends `args` from `board`, holding it in the session. */
function send(who: PagePerson, board: BoardId, args: SendArgs) {
	return as(who, async (ctx) =>
		(await ctx.get(BoardKind.contract, { workspace: place, thing: board })).send!(args, ctx),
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

/** The send entries from `board` among `entries`. */
function sendsFrom(entries: readonly EntryRecord[], board: BoardId): readonly EntryRecord[] {
	return entries.filter(
		(entry) =>
			entry.kind === CanvasSend.kind && (drawnInput(entry)?.data as CanvasSendData | undefined)?.board === board,
	);
}

/** The send entries from `board` once `count` are there and the agent answered after the last of them. */
async function answeredFrom(board: BoardId, count: number): Promise<readonly EntryRecord[]> {
	const entries = await entriesOnce((all) => {
		const from = sendsFrom(all, board);
		const last = all.indexOf(from.at(-1)!);
		return from.length >= count && all.slice(last + 1).some((entry) => entry.kind === "pi.assistant");
	}, `${count} sends from ${board}, answered`);
	return sendsFrom(entries, board);
}

/** A selection of item `a`. */
const ITEM_A: SendArgs["selection"] = { kind: "items", items: [item("a")] };

describe("a person's selection", () => {
	it("reaches the session's agent as their input: the items still on the board and the note, escaped, the author beside the data", async () => {
		const board = await boardHere('Flow "v2"');
		await send(anna, board, {
			selection: { kind: "items", items: [item("a"), item("gone"), item("b")] },
			note: "Tidy <this> & that",
			requestId: "s1",
		});
		const [entry] = await answeredFrom(board, 1);
		const author = { kind: "person", person: anna.person, name: anna.name };
		assert.deepEqual(drawnInput(entry), {
			author,
			data: {
				board,
				name: 'Flow "v2"',
				selection: { kind: "items", items: ["a", "b"] },
				note: "Tidy <this> & that",
			},
		});
		const [sender, text] = (entry?.model?.[0] as { content: { text: string }[] }).content;
		assert.match(sender?.text ?? "", /^<sender kind="person"/);
		assert.equal(
			text?.text,
			`<canvas-send board="${board}" name="Flow &quot;v2&quot;">\n<items>a b</items>\n` +
				"<note>Tidy &lt;this&gt; &amp; that</note>\n</canvas-send>",
			"one element, every word escaped: neither the board's name nor the note closes it",
		);
	});

	it("of a region reaches the agent as that region, with no note when none was given", async () => {
		const board = await boardHere("Region");
		await send(anna, board, { selection: { kind: "region", region: { x: 1, y: 2, w: 30, h: 40 } }, requestId: "s2" });
		const [entry] = await answeredFrom(board, 1);
		const [, text] = (entry?.model?.[0] as { content: { text: string }[] }).content;
		assert.equal(
			text?.text,
			`<canvas-send board="${board}" name="Region">\n<region x="1" y="2" w="30" h="40"/>\n</canvas-send>`,
		);
		assert.equal((drawnInput(entry)?.data as CanvasSendData).note, null);
	});

	it("retried with the same id is placed once", async () => {
		const board = await boardHere("Retried");
		await send(anna, board, { selection: ITEM_A, requestId: "same" });
		await send(anna, board, { selection: ITEM_A, requestId: "same" });
		// A third send after both: once it is answered, a second placing of the first would be there too.
		await send(anna, board, { selection: ITEM_A, note: "Later", requestId: "later" });
		const placed = await answeredFrom(board, 2);
		assert.deepEqual(
			placed.map((entry) => (drawnInput(entry)?.data as CanvasSendData).note),
			[null, "Later"],
		);
	});

	it("with one id on two boards is two sends: an id is each board's", async () => {
		const [one, two] = [await boardHere("One"), await boardHere("Two")];
		await send(anna, one, { selection: ITEM_A, requestId: "shared" });
		await send(anna, two, { selection: ITEM_A, requestId: "shared" });
		assert.equal((await answeredFrom(two, 1)).length, 1);
		assert.equal((await answeredFrom(one, 1)).length, 1);
	});

	it("is refused for a reader who may not send to the session's agent, with words for people", async () => {
		const board = await boardHere("Viewed");
		const leo = await person(t, { name: "Leo", in: [place], role: "viewer" }, context);
		await refused(send(leo, board, { selection: ITEM_A, requestId: "r1" }), "forbidden", "mayNotSend");
	});

	it("is refused for a board seen in the session but living above it", async () => {
		const above = await boardHere("Above", (await thingsStore(t.host, context)).pi);
		await refused(send(anna, above, { selection: ITEM_A, requestId: "r2" }), "invalid", "noSession");
	});

	it("is refused when none of its items is on the board any more", async () => {
		const board = await boardHere("Erased");
		await refused(
			send(anna, board, { selection: { kind: "items", items: [item("gone")] }, requestId: "r3" }),
			"invalid",
			"itemsGone",
		);
	});
});
