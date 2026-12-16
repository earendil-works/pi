// The board kind's tools, run by a real session's agents on a faux model (`testHarness`): `make` in the session (the
// agents Admin of it); `draw` in board coordinates (a stroke and a line stored in units of their box), `view` (a PNG
// with the items in its region as JSON), `read` (by stacking order, a region keeping only what is in it), `change`
// (only the fields given, an erased item skipped), `erase` and `snapshots`, each as the agents; a board they may only
// look at refuses a draw with what they may do; two changes at once both hold, and words for an item that is no text
// refuse the whole change. A person with the board open watches the agents' cursor walk over what they draw; nobody
// watching, a draw adds at once. A mentioned board expands to its picture and its items as JSON, cut to the mention's budget.
//
// One server and one harness for the file: every case makes boards of its own.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type Party,
	sessionOf,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ExpandedMention } from "@earendil-works/p4/v1/harness";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	Place,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { Expansion } from "@earendil-works/p4/v1/worker/mentions";
import { type BoardId, BoardKind, BoardViewer, type Motion, type TabId } from "../contract.ts";

/** The canvas plugin's folder: its worker facet is the session's. */
const CANVAS = fileURLToPath(new URL("../", import.meta.url));

/** The mentions plugin: a board's mention expands on the session's worker. */
const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	by = { kind: "person", person: owner.person };
	h = await testHarness(t, { plugins: [CANVAS, MENTIONS] }, context);
	store = await thingsStore(t.host, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's agents as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** A board the agents make in their session. */
async function madeBoard(name: string): Promise<BoardId> {
	const { board } = (await script(`return await tools.pi__canvas__board__make({ name: "${name}" });`)) as {
		board: BoardId;
	};
	return board;
}

describe("the board kind's tools", () => {
	it("make a board (the agents Admin of it), draw on it in board coordinates, and read it back", async () => {
		const board = await madeBoard("Flow");
		const result = (await script(`
			const board = "${board}";
			const { items } = await tools.pi__canvas__board__draw({ board, items: [
				{ kind: "rect", x: 0, y: 0, w: 200, h: 100, color: "blue", fill: "tint" },
				{ kind: "line", x1: 200, y1: 50, x2: 400, y2: 50, arrow: "end" },
				{ kind: "pencil", points: [10, 10, 30, 40, 50, 20], color: "red", stroke: "thick" },
				{ kind: "text", x: 20, y: 30, text: "Start", size: 30 },
			] });
			const read = await tools.pi__canvas__board__read({ board });
			return { items, read: read.items };
		`)) as { items: string[]; read: Record<string, unknown>[] };
		assert.equal(result.items.length, 4);
		assert.deepEqual(
			result.read.map(({ kind, x, y, w, h }) => [kind, x, y, w, h]),
			[
				["rect", 0, 0, 200, 100],
				["line", 200, 50, 200, 0],
				["pencil", 10, 10, 40, 30],
				["text", 20, 30, result.read[3]!.w, result.read[3]!.h],
			],
		);
		assert.deepEqual(
			[result.read[0]!.fill, result.read[1]!.arrow, result.read[2]!.points, result.read[3]!.text],
			["tint", "end", 3, "Start"],
		);
		const rows = await store.rolesAt(board as ThingId, context);
		assert.ok(rows.some(({ party, role }) => party.kind === "agent" && role === "admin"));
	});

	it("view a board as a PNG with the items in its region as JSON", async () => {
		const board = await madeBoard("Picture");
		const result = (await script(`
			const board = "${board}";
			await tools.pi__canvas__board__draw({ board, items: [
				{ kind: "ellipse", x: 0, y: 0, w: 100, h: 100 },
				{ kind: "rect", x: 1000, y: 1000, w: 50, h: 50 },
			] });
			const whole = await tools.pi__canvas__board__view({ board });
			const part = await tools.pi__canvas__board__view({ board, region: { x: -10, y: -10, w: 200, h: 200 } });
			return {
				mimeType: whole.image.mimeType,
				signature: atob(whole.image.data).slice(1, 4),
				whole: whole.items.length,
				part: part.items.map(({ kind }) => kind),
			};
		`)) as { mimeType: string; signature: string; whole: number; part: string[] };
		assert.deepEqual(result, { mimeType: "image/png", signature: "PNG", whole: 2, part: ["ellipse"] });
	});

	it("read a board past its budget a page at a time: `more` and `next`, each item once over the pages", async () => {
		const board = await madeBoard("Crowded");
		const result = (await script(`
			const board = "${board}";
			const items = Array.from({ length: 500 }, (_, i) => ({ kind: "text", x: i, y: 0, text: "note " + i }));
			await tools.pi__canvas__board__draw({ board, items });
			const first = await tools.pi__canvas__board__read({ board });
			const ids = [];
			const pages = [];
			let page = first;
			for (;;) {
				ids.push(...page.items.map(({ id }) => id));
				pages.push({ items: page.items.length, more: page.more });
				if (page.next === undefined) break;
				page = await tools.pi__canvas__board__read({ board, after: page.next });
			}
			return { pages, ids: ids.length, unique: new Set(ids).size };
		`)) as { pages: { items: number; more: number }[]; ids: number; unique: number };
		assert.ok(result.pages.length > 1, "more than one page");
		assert.deepEqual([result.ids, result.unique], [500, 500], JSON.stringify(result.pages));
		assert.equal(result.pages.at(-1)!.more, 0);
	});

	it("change only the fields given, skipping an item erased meanwhile; erase anyone's; list no snapshots yet", async () => {
		const board = await madeBoard("Changes");
		const result = (await script(`
			const board = "${board}";
			const { items: [box, note, gone] } = await tools.pi__canvas__board__draw({ board, items: [
				{ kind: "rect", x: 0, y: 0, w: 10, h: 10 },
				{ kind: "text", x: 0, y: 50, text: "Old" },
				{ kind: "rect", x: 99, y: 99, w: 1, h: 1 },
			] });
			await tools.pi__canvas__board__erase({ board, items: [gone] });
			const changed = await tools.pi__canvas__board__change({ board, items: [
				{ item: box, x: 30, color: "green" },
				{ item: note, text: "New" },
				{ item: gone, x: 5 },
			] });
			const { items } = await tools.pi__canvas__board__read({ board });
			const { snapshots } = await tools.pi__canvas__board__snapshots({ board });
			return { changed: changed.items.length, items: items.map(({ x, y, w, color, text }) => ({ x, y, w, color, text })), snapshots };
		`)) as { changed: number; items: Record<string, unknown>[]; snapshots: unknown[] };
		assert.equal(result.changed, 2);
		assert.deepEqual(result.items[0], { x: 30, y: 0, w: 10, color: "green" });
		assert.equal(result.items[1]!.text, "New");
		assert.deepEqual(result.snapshots, []);
	});

	it("keep both of two changes a script runs at once, each only what it names", async () => {
		const board = await madeBoard("Both");
		const result = (await script(`
			const board = "${board}";
			const { items: [box] } = await tools.pi__canvas__board__draw({ board, items: [{ kind: "rect", x: 0, y: 0, w: 10, h: 10 }] });
			await Promise.all([
				tools.pi__canvas__board__change({ board, items: [{ item: box, x: 30 }] }),
				tools.pi__canvas__board__change({ board, items: [{ item: box, w: 99 }] }),
				tools.pi__canvas__board__change({ board, items: [{ item: box, color: "red" }] }),
			]);
			const { items: [after] } = await tools.pi__canvas__board__read({ board });
			return { x: after.x, w: after.w, color: after.color };
		`)) as { x: number; w: number; color: string };
		assert.deepEqual(result, { x: 30, w: 99, color: "red" });
	});

	it("refuse words for an item that is no text, changing nothing of the call", async () => {
		const board = await madeBoard("Whole");
		const result = (await script(`
			const board = "${board}";
			const { items: [box, other] } = await tools.pi__canvas__board__draw({ board, items: [
				{ kind: "rect", x: 0, y: 0, w: 10, h: 10 },
				{ kind: "rect", x: 50, y: 0, w: 10, h: 10 },
			] });
			const refused = await tools.pi__canvas__board__change({ board, items: [{ item: other, x: 99 }, { item: box, text: "x" }] })
				.then(() => "changed", (error) => String(error));
			const { items } = await tools.pi__canvas__board__read({ board });
			return { refused, x: items[1].x };
		`)) as { refused: string; x: number };
		assert.match(result.refused, /is no text/);
		assert.equal(result.x, 50, "the move in the same call not written");
	});

	it("refuse a draw where the agents may only look, with the fix", async () => {
		const viewed = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: pi, name: "Viewed", input: {}, by },
						ctx,
					)
				).workspace,
			context,
		);
		await store.setRole({ workspace: viewed, party: agents(), role: "viewer", source: by, by }, context);
		const board = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						BoardKind,
						{ workspace: viewed, name: "Theirs", input: {}, by },
						ctx,
					)
				).thing,
			context,
		);
		const refused = (await script(
			`return await tools.pi__canvas__board__draw({ board: "${board}", items: [{ kind: "rect", x: 0, y: 0, w: 1, h: 1 }] });`,
		)) as { error?: string };
		assert.match(
			refused.error ?? "",
			new RegExp(`you may read ${board} but not .*\\(ask a person for a role there\\)`),
		);
	});
});

describe("the agents' cursor", () => {
	it("walks over what they draw for a person with the board open, each item sketched, then ended", async () => {
		const board = await madeBoard("Watched");
		await t.host.root(
			async (ctx) => {
				const ref = await ctx.get(BoardKind.contract, { workspace: h.workspace, thing: board });
				// The tab id is the test's, as a page mints one.
				const view = await ctx.get(BoardViewer, { workspace: h.workspace, board, tab: "watching" as TabId });
				await view.look({ viewport: { x: 0, y: 0, w: 800, h: 600 }, cursor: null }, ctx);
				await until(ref.here!, (rows) => rows.length === 1, within("Ann's view", ctx));
				const heard: Motion[] = [];
				const ended = Promise.withResolvers<void>();
				await ref.motion!.on(({ value }) => {
					heard.push(value);
					if (value.kind === "end") ended.resolve();
				}, ctx);
				await script(`
					await tools.pi__canvas__board__draw({ board: "${board}", items: [
						{ kind: "rect", x: 0, y: 0, w: 10, h: 10 },
						{ kind: "pencil", points: [0, 0, 5, 5] },
					] });
					return {};
				`);
				await ended.promise;
				const kinds = heard.map(({ kind }) => kind);
				assert.ok(kinds.includes("cursor") && kinds.includes("shape") && kinds.includes("stroke"), kinds.join());
				assert.ok(
					heard.every((motion) => motion.who.kind === "agent" && motion.who.session === sessionOf(h.workspace)),
					"every motion the agents'",
				);
				await until(ref.items!, ({ rows }) => rows.length === 2, within("the items added", ctx));
			},
			context,
			{ principal: owner },
		);
	});
});

/** What the mention of `board` labelled `label` expands to: whether it has a picture, its texts, and its cut. */
async function expanded(board: BoardId, label: string) {
	await h.harness(context);
	const {
		mentions: [mention],
	} = await h.host.root(
		async (ctx) =>
			(await ctx.get(Expansion, {})).expand(
				{
					conversation: ROOT_CONVERSATION,
					text: `@${label}`,
					mentions: [
						{
							// A thing kind's mention type is named as the kind (`thingMention`).
							type: BoardKind.name as string as MentionTypeName,
							subject: { workspace: h.workspace, thing: board },
							label,
							at: 0,
							end: label.length + 1,
						},
					],
					deadline: (Date.now() + 10_000) as EpochMs,
				},
				ctx,
			),
		context,
	);
	const content = (mention as ExpandedMention).content;
	return {
		pictures: content.filter((block) => block.type === "image").length,
		texts: content.map((block) => (block.type === "text" ? block.text : "")),
	};
}

describe("a draw nobody watches", () => {
	it("adds at once: no cursor, no sketch", async () => {
		const board = await madeBoard("Unwatched");
		await t.host.root(
			async (ctx) => {
				const ref = await ctx.get(BoardKind.contract, { workspace: h.workspace, thing: board });
				const heard: Motion[] = [];
				await ref.motion!.on(({ value }) => heard.push(value), ctx);
				await script(`
					await tools.pi__canvas__board__draw({ board: "${board}", items: [{ kind: "rect", x: 0, y: 0, w: 10, h: 10 }] });
					return {};
				`);
				await until(ref.items!, ({ rows }) => rows.length === 1, within("the item added", ctx));
				assert.equal(heard.length, 0, "nothing moved");
			},
			context,
			{ principal: owner },
		);
	});
});

describe("a mentioned board", () => {
	it("expands to its picture and its items as JSON", async () => {
		const board = await madeBoard("Mentioned");
		await script(
			`await tools.pi__canvas__board__draw({ board: "${board}", items: [{ kind: "text", x: 0, y: 0, text: "Hello" }] }); return {};`,
		);
		const { pictures, texts } = await expanded(board, "Mentioned");
		assert.equal(pictures, 1);
		assert.ok(
			texts.some((text) => text.includes('"text":"Hello"')),
			"the items as JSON",
		);
	});
});
