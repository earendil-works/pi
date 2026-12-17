// The canvas plugin on the server (`kindServer`: its server facet beside the things plugin's): the kind (made from
// Editor by people and agents, empty; its items dropped when it goes, also when its `deleted` runs again), who gets
// what (a Viewer looks and changes nothing; a Participant draws; clearing is an Admin's, never an agent's; a None row
// denies live; an outsider is not let in; the session's agents look and draw on theirs), the items (the whole board for
// every holder, live, each change only what it names, across a reload of the plugin), what moves (a cursor and a sketch
// reach every holder, stamped with who sent them; a sketch naming a `who` refused), the cost of a change for its
// holders, snapshots (an Admin's to take and remove, every reader's to list and read, unchanged by the board since),
// and a released board collected. Who has a board open is `here.test.ts`'s; a send end to end `send.test.ts`'s.
//
// One server for the file: every case makes its own people, places and boards, and none changes the server's plugins.
// The reload case, which renews the plugin's facet under every holder, has a server of its own.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { makeThing, ThingKinds, Things } from "@earendil-works/p4/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/p4/v1/testing";
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { collected, eventually } from "../../../test/until.ts";
import { BoardTexts } from "../board-texts.ts";
import { type BoardId, BoardKind, BoardTextView, type ItemId, type Motion, type NewItem } from "../contract.ts";
import canvasServer from "../server.ts";
import { CanvasStore } from "../store.ts";

/** The canvas plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The canvas plugin's name. */
const CANVAS = "pi.canvas";

/** What Read grants: the tick and the members it gives. */
const READ = [
	"here",
	"items",
	"listSnapshots",
	"motion",
	"point",
	"read",
	"readItems",
	"readSnapshot",
	"send",
	"snapshots",
];

/** What Draw grants besides Read: the tick and the members it gives. */
const DRAW = ["add", "change", "draw", "erase", "reorder", "restore", "restyle", "retext", "sketch", "transform"];

/** What Wipe grants besides Read: the tick and the member it gives. */
const WIPE = ["clear", "wipe"];

/** What Snapshot grants besides Read: the tick and the members it gives. */
const SNAPSHOT = ["removeSnapshot", "snapshot", "takeSnapshot"];

let n: KindServer<typeof BoardKind>;

/** Starts the canvas plugin's server facet beside the things plugin's. */
const start = () => kindServer({ name: CANVAS, root: ROOT, server: canvasServer }, BoardKind, context);

before(async () => {
	n = await start();
});

after(() => n?.close());

let sessions = 0;

/** A session id of the case's own: the file's cases share a server. */
const session = () => ids.session(`s${++sessions}`);

/** An item id as a page mints one: the test names its own. */
const item = (name: string) => name as ItemId;

/** A rectangle item `id` at `x`. */
function rect(id: string, x = 0): NewItem {
	return {
		id: item(id),
		x,
		y: 0,
		w: 10,
		h: 10,
		rotation: 0,
		style: { color: "blue", stroke: "thin", fill: "none" },
		body: { kind: "rect" },
	};
}

/** Board `board`'s items as stored: their ids, by `z`. */
async function stored(board: BoardId): Promise<string[]> {
	const store = await n.host.get(CanvasStore, {}, context);
	return (await store.items.ofBoard.page({ board }, 100, context)).items.map(({ id }) => id);
}

/** Runs `fn` with board `board` held in Pi by a new Editor there. */
async function asEditor<T>(
	board: BoardId,
	fn: (ref: Reference<typeof BoardKind.contract>, ctx: Parameters<Parameters<typeof n.holding>[3]>[1]) => Promise<T>,
) {
	return n.holding(await n.person("Ann"), n.pi, board, fn);
}

describe("the kind", () => {
	it("is registered by the canvas plugin, made from Editor by people and agents", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(BoardKind.name);
		assert.deepEqual(
			[entry?.plugin, entry?.value.make],
			[CANVAS, { atLeast: { people: "editor", agents: "editor" }, for: "all" }],
		);
	});

	it("starts a board empty", async () => {
		const ann = await n.person("Ann");
		const { thing } = await makeThing(
			await n.host.get(Things, {}, context),
			BoardKind,
			{ workspace: n.pi, name: "Sketch", input: {}, by: { kind: "person", person: ann.person } },
			context,
		);
		await n.holding(ann, n.pi, thing, async (ref) => {
			assert.deepEqual(ref.items!.value, { rows: [], moreAfter: false });
		});
	});

	it("drops a board's items when it goes, and only its; its `deleted` may run again", async () => {
		const [board, other] = [await n.thingIn(n.pi), await n.thingIn(n.pi, "Other")];
		await asEditor(board, (ref, ctx) => ref.add!({ items: [rect("a")] }, ctx));
		await asEditor(other, (ref, ctx) => ref.add!({ items: [rect("x")] }, ctx));
		await n.things.remove({ workspace: n.pi, thing: board }, context);
		await eventually(
			() => stored(board),
			(items) => items.length === 0,
		);
		const { deleted } = await kindHooks(n.host, BoardKind.name, context);
		await n.host.root((ctx) => deleted!(board, ctx), context);
		assert.deepEqual(await stored(other), ["x"]);
	});
});

describe("who gets what on a board", () => {
	it("leaves Leo, a Viewer of the board, looking: the items, who is here, what moves, his cursor; no drawing member", async () => {
		const leo = await n.person("Leo");
		const board = await n.thingIn(n.pi);
		await n.role(n.pi, board, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, board, async (ref) => {
			assert.deepEqual([...ref.granted].sort(), READ);
			assert.deepEqual([ref.add, ref.sketch, ref.erase, ref.clear], [undefined, undefined, undefined, undefined]);
		});
	});

	it("gives a Participant of the board Draw and Read with it", async () => {
		const ben = await n.person("Ben");
		const board = await n.thingIn(n.pi);
		await n.role(n.pi, board, { kind: "person", person: ben.person }, "participant");
		assert.deepEqual(await n.granted(ben, n.pi, board), [...READ, ...DRAW].sort());
	});

	it("gives an Editor of Pi Draw, and clearing and keeping snapshots only to an Admin", async () => {
		const [ann, cy] = [await n.person("Ann"), await n.person("Cy")];
		const board = await n.thingIn(n.pi);
		assert.deepEqual(await n.granted(ann, n.pi, board), [...READ, ...DRAW].sort());
		await n.role(n.pi, board, { kind: "person", person: cy.person }, "admin");
		assert.deepEqual(await n.granted(cy, n.pi, board), [...READ, ...DRAW, ...WIPE, ...SNAPSHOT].sort());
	});

	it("gives the session's agents Read and Draw on a board in their session, and never Wipe", async () => {
		const own = session();
		const s1 = await n.workspace(own);
		const board = await n.thingIn(s1, "Theirs");
		const agents = { kind: "worker", session: own } as const;
		assert.deepEqual(await n.granted(agents, s1, board), [...READ, ...DRAW].sort());
		await n.role(s1, board, { kind: "agent", session: own }, "admin");
		assert.deepEqual(
			await n.granted(agents, s1, board),
			[...READ, ...DRAW, ...SNAPSHOT].sort(),
			"an Admin agent keeps snapshots and clears nothing",
		);
	});

	it("lets in no one without a role where the board is: an outsider is refused", async () => {
		const other = await n.workspace(session());
		const zed = await n.person("Zed", other);
		const board = await n.thingIn(n.pi);
		await refused(n.holding(zed, n.pi, board, async () => {}));
	});

	it("denies Leo once his None row on the board lands: live on the same hold", async () => {
		const leo = await n.person("Leo");
		const board = await n.thingIn(n.pi);
		await n.holding(leo, n.pi, board, async (ref, ctx) => {
			assert.notEqual(ref.items, undefined);
			await n.role(n.pi, board, { kind: "person", person: leo.person }, "none");
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
		});
	});
});

describe("a board's items", () => {
	it("are the whole board for every holder, live: another's add, move and erase arrive", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, board, async (mine, ctx) => {
			await n.holding(ben, n.pi, board, async (theirs, bctx) => {
				await theirs.add!({ items: [rect("a"), rect("b")] }, bctx);
				await until(mine.items!, ({ rows }) => rows.length === 2, within("Ben's items", ctx));
				await theirs.transform!(
					{ placements: [{ item: item("a"), x: 50, y: 5, w: 10, h: 10, rotation: 0 }] },
					bctx,
				);
				await until(mine.items!, ({ rows }) => rows[0]?.x === 50, within("a moved", ctx));
				await theirs.erase!({ items: [item("b")] }, bctx);
				const { rows } = await until(mine.items!, ({ rows }) => rows.length === 1, within("b erased", ctx));
				assert.deepEqual(rows[0]?.author, { kind: "person", person: ben.person }, "the author as admitted");
			});
		});
	});

	it("are cleared whole by an Admin", async () => {
		const cy = await n.person("Cy");
		const board = await n.thingIn(n.pi);
		await n.role(n.pi, board, { kind: "person", person: cy.person }, "admin");
		await n.holding(cy, n.pi, board, async (ref, ctx) => {
			await ref.add!({ items: [rect("a"), rect("b")] }, ctx);
			await ref.clear!(ctx);
			await until(ref.items!, ({ rows }) => rows.length === 0, within("cleared", ctx));
		});
	});
});

describe("a board read now", () => {
	it("sends only what is asked: past a stacking position, in a region, the first few, and how many more follow", async () => {
		const board = await n.thingIn(n.pi);
		await asEditor(board, async (ref, ctx) => {
			await ref.add!({ items: [rect("a", 0), rect("b", 100), rect("c", 200), rect("d", 300)] }, ctx);
			const all = await ref.readItems!({}, ctx);
			assert.deepEqual([all.items.map(({ id }) => id), all.more], [["a", "b", "c", "d"], 0]);
			const firstTwo = await ref.readItems!({ first: 2 }, ctx);
			assert.deepEqual([firstTwo.items.map(({ id }) => id), firstTwo.more], [["a", "b"], 2]);
			const rest = await ref.readItems!({ after: firstTwo.items[1]!.z }, ctx);
			assert.deepEqual(
				rest.items.map(({ id }) => id),
				["c", "d"],
			);
			const region = await ref.readItems!({ region: { x: 90, y: -5, w: 130, h: 20 } }, ctx);
			assert.deepEqual(
				region.items.map(({ id }) => id),
				["b", "c"],
			);
		});
	});
});

describe("a board's items across a reload of the plugin", () => {
	// The reload renews the facet under every holder of the file's server: a server of its own.
	let own: KindServer<typeof BoardKind>;

	beforeEach(async () => {
		own = await start();
	});

	afterEach(() => own.close());

	it("keep their stacking order for a holder", async () => {
		const board = await own.thingIn(own.pi);
		await own.holding(await own.person("Ann"), own.pi, board, async (ref, ctx) => {
			await ref.add!({ items: [rect("a")] }, ctx);
			await own.reload();
			await ref.add!({ items: [rect("b")] }, ctx);
			const { rows } = await until(ref.items!, ({ rows }) => rows.length === 2, within("after the reload", ctx));
			assert.deepEqual(
				rows.map(({ id }) => id),
				["a", "b"],
			);
		});
	});
});

describe("a board's snapshots", () => {
	it("are taken by an Admin, listed live for every reader and read whole, unchanged by what the board does since", async () => {
		const [cy, leo] = [await n.person("Cy"), await n.person("Leo")];
		const board = await n.thingIn(n.pi);
		await n.role(n.pi, board, { kind: "person", person: cy.person }, "admin");
		await n.role(n.pi, board, { kind: "person", person: leo.person }, "viewer");
		await n.holding(cy, n.pi, board, async (mine, ctx) => {
			await mine.add!({ items: [rect("a"), rect("b")] }, ctx);
			await n.holding(leo, n.pi, board, async (theirs, lctx) => {
				const snapshot = await mine.takeSnapshot!({ name: "Before the review" }, ctx);
				const { rows } = await until(
					theirs.snapshots!,
					({ rows }) => rows.length === 1,
					within("Leo sees it", lctx),
				);
				assert.deepEqual(
					[rows[0]?.snapshot, rows[0]?.name, rows[0]?.by, rows[0]?.items],
					[snapshot, "Before the review", { kind: "person", person: cy.person }, 2],
				);
				await mine.erase!({ items: [item("a")] }, ctx);
				const read = await theirs.readSnapshot!({ snapshot }, lctx);
				assert.deepEqual(
					read.items.map(({ id }) => id),
					["a", "b"],
					"the board as it was",
				);
				assert.equal(theirs.takeSnapshot, undefined, "a Viewer keeps none");
				await mine.removeSnapshot!({ snapshot }, ctx);
				await until(theirs.snapshots!, ({ rows }) => rows.length === 0, within("removed", lctx));
				await refused(theirs.readSnapshot!({ snapshot }, lctx), "invalid", "noSnapshot");
			});
		});
	});
});

describe("a text item's words, shared", () => {
	/** A text item `id` saying `words`. */
	const text = (id: string, words: string): NewItem => ({
		...rect(id),
		body: { kind: "text", text: words, size: 24 },
	});

	it("opens with the row's words, takes a change through the shared text, and copies it into the row", async () => {
		const [ann, leo] = [await n.person("Ann"), await n.person("Leo")];
		const board = await n.thingIn(n.pi);
		await n.role(n.pi, board, { kind: "person", person: leo.person }, "viewer");
		await n.holding(ann, n.pi, board, async (mine, ctx) => {
			await mine.add!({ items: [text("t", "Kickoff")] }, ctx);
			const view = await ctx.get(BoardTextView, { workspace: n.pi, board, item: item("t") });
			assert.equal((await view.textOpen({}, ctx)).snapshot.text, "Kickoff", "its first state, the row's words");
			await mine.change!({ changes: [{ item: item("t"), text: "Launch" }] }, ctx);
			assert.equal((await view.textOpen({}, ctx)).snapshot.text, "Launch", "the change went through the text");
			const store = await n.host.get(CanvasStore, {}, context);
			assert.equal(await store.textOf({ board, item: item("t") }, context), "Launch", "and into the row");
			view.release();
		});
		await n.holding(leo, n.pi, board, async (_theirs, lctx) => {
			const view = await lctx.get(BoardTextView, { workspace: n.pi, board, item: item("t") });
			const opened = await view.textOpen({}, lctx);
			await refused(
				view.textEdit(
					{
						lineage: opened.snapshot.lineage,
						client: opened.client,
						seq: 1,
						mutations: [[2, null, 0, `${opened.client.toString(36)}.0`, 0, "x"]],
					},
					lctx,
				),
				"forbidden",
			);
			view.release();
		});
	});

	it("goes with its item: an erase retires the text, a restore opens it from the row again", async () => {
		const ann = await n.person("Ann");
		const board = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, board, async (mine, ctx) => {
			await mine.add!({ items: [text("t", "Kickoff")] }, ctx);
			const view = await ctx.get(BoardTextView, { workspace: n.pi, board, item: item("t") });
			await view.textOpen({}, ctx);
			view.release();
			const logs = (await n.host.get(BoardTexts["~owner"].store.Store, {}, context)).logs;
			assert.notEqual(await logs.get(`${board}/t`, context), undefined);
			await mine.erase!({ items: [item("t")] }, ctx);
			await eventually(async () => (await logs.get(`${board}/t`, context)) === undefined, Boolean);
			await mine.restore!({ items: [item("t")] }, ctx);
			const again = await ctx.get(BoardTextView, { workspace: n.pi, board, item: item("t") });
			assert.equal((await again.textOpen({}, ctx)).snapshot.text, "Kickoff");
			again.release();
		});
	});
});

describe("what moves on a board", () => {
	/** Listens to `ref`'s motion from now; `heard` resolves with the first `count` events. */
	async function hearing(ref: Reference<typeof BoardKind.contract>, count: number, ctx: Ctx<P4Principal>) {
		const heard: Motion[] = [];
		const all = Promise.withResolvers<Motion[]>();
		await ref.motion!.on(({ value }) => {
			heard.push(value);
			if (heard.length === count) all.resolve(heard);
		}, ctx);
		// Wrapped: an async function's promise would wait for this one, and the caller's sends with it.
		return { heard: all.promise };
	}

	it("reaches every holder: a cursor and a sketch, each stamped with who sent it", async () => {
		const [ann, leo] = [await n.person("Ann"), await n.person("Leo")];
		const board = await n.thingIn(n.pi);
		await n.role(n.pi, board, { kind: "person", person: leo.person }, "viewer");
		await n.holding(ann, n.pi, board, async (mine, ctx) => {
			const { heard } = await hearing(mine, 2, ctx);
			await n.holding(leo, n.pi, board, (theirs, lctx) => theirs.point!({ x: 3, y: 4 }, lctx));
			await mine.sketch!({ kind: "stroke", item: item("s"), style: rect("s").style, points: [1, 2, 3, 4] }, ctx);
			assert.deepEqual(await heard, [
				{ kind: "cursor", who: { kind: "person", person: leo.person }, x: 3, y: 4 },
				{
					kind: "stroke",
					who: { kind: "person", person: ann.person },
					item: "s",
					style: rect("s").style,
					points: [1, 2, 3, 4],
				},
			]);
		});
	});

	it("sends at most 60 of one caller's motions a second: a flood is cut", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, board, async (mine, ctx) => {
			let heard = 0;
			await mine.motion!.on(() => heard++, ctx);
			await n.holding(ben, n.pi, board, async (theirs, bctx) => {
				for (let i = 0; i < 200; i++) await theirs.point!({ x: i, y: i }, bctx);
			});
			// Sent within one or two seconds of the clock: at most two seconds' budgets.
			await theirsSettled(mine, ctx);
			assert.ok(heard > 0 && heard <= 121, `${heard} of 200 sent, with Ann's own`);
		});
	});

	it("keeps one caller's budget across holding the board anew: a flood by re-holding is cut too", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, board, async (mine, ctx) => {
			let heard = 0;
			await mine.motion!.on(({ value }) => value.kind === "cursor" && heard++, ctx);
			for (let round = 0; round < 3; round++) {
				await n.holding(ben, n.pi, board, async (theirs, bctx) => {
					for (let i = 0; i < 60; i++) await theirs.point!({ x: i, y: i }, bctx);
				});
			}
			await theirsSettled(mine, ctx);
			// 180 sent within one or two seconds of the clock: at most two seconds' budgets reach Ann.
			assert.ok(heard > 0 && heard <= 120, `${heard} of 180 sent`);
		});
	});

	it("always passes an end or a cancel, past the budget: a draft never stays on the others' boards", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, board, async (mine, ctx) => {
			let ended = 0;
			await mine.motion!.on(({ value }) => value.kind === "end" && ended++, ctx);
			await n.holding(ben, n.pi, board, async (theirs, bctx) => {
				for (let i = 0; i < 120; i++) await theirs.point!({ x: i, y: i }, bctx);
				await theirs.sketch!({ kind: "end", item: item("s") }, bctx);
			});
			await theirsSettled(mine, ctx);
			assert.equal(ended, 1);
		});
	});

	it("takes no `who` from the call: a sketch naming one is refused", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await n.holding(ben, n.pi, board, async (theirs, ctx) => {
			// Cast: a forged `who` is no field of a sketch, as the schema says.
			const forged = { kind: "end", item: item("s"), who: { kind: "person", person: ann.person } } as never;
			await refused(theirs.sketch!(forged, ctx), "invalid");
		});
	});
});

/** Waits until every motion sent before it has reached `ref`: a motion of `ref`'s own caller round-trips after them. */
async function theirsSettled(ref: Reference<typeof BoardKind.contract>, ctx: Ctx<P4Principal>) {
	const back = Promise.withResolvers<void>();
	await ref.motion!.on(({ value }) => value.kind === "cancel" && value.item === "settle" && back.resolve(), ctx);
	await ref.sketch!({ kind: "cancel", item: item("settle") }, ctx);
	await back.promise;
}

describe("the cost of a change", () => {
	it("runs no query: every holder's list follows the commit by the rows it wrote", async () => {
		const persons = [await n.person("Ann"), await n.person("Ben"), await n.person("Cy")];
		const board = await n.thingIn(n.pi);
		const holders = await n.holders(persons, n.pi, board);
		try {
			const [ann] = holders.held;
			await ann!.ref.add!({ items: [rect("a"), rect("b"), rect("c")] }, ann!.ctx);
			await Promise.all(
				holders.held.map(({ ref, ctx }) =>
					until(ref.items!, ({ rows }) => rows.length === 3, within("three items", ctx)),
				),
			);
			const before = n.count("chord.query.runs");
			await ann!.ref.transform!(
				{ placements: [{ item: item("b"), x: 9, y: 9, w: 1, h: 1, rotation: 0 }] },
				ann!.ctx,
			);
			await Promise.all(
				holders.held.map(({ ref, ctx }) =>
					until(ref.items!, ({ rows }) => rows[1]?.x === 9, within("b moved", ctx)),
				),
			);
			assert.equal(
				n.count("chord.query.runs") - before,
				0,
				"each holder's list follows the commit by the rows it wrote",
			);
		} finally {
			await holders.release();
		}
	});
});

describe("a released board", () => {
	it("is collected", async () => {
		const ann = await n.person("Ann");
		const board = await n.thingIn(n.pi);
		const refs: WeakRef<object>[] = [];
		await n.holding(ann, n.pi, board, async (ref) => {
			refs.push(new WeakRef(ref), new WeakRef(ref.items!));
		});
		assert.ok(await collected(refs));
	});
});

describe("a send", () => {
	it("is refused for a board living in no session, with words for people", async () => {
		const board = await n.thingIn(n.pi);
		await asEditor(board, async (ref, ctx) => {
			await ref.add!({ items: [rect("a")] }, ctx);
			await refused(
				ref.send!({ selection: { kind: "items", items: [item("a")] }, requestId: "r1" }, ctx),
				"invalid",
				"noSession",
			);
		});
	});

	it("is refused for anyone but a person", async () => {
		const own = session();
		const s1 = await n.workspace(own);
		const theirs = await n.thingIn(s1, "Theirs");
		await n.holding({ kind: "worker", session: own }, s1, theirs, (ref, ctx) =>
			refused(
				ref.send!({ selection: { kind: "region", region: { x: 0, y: 0, w: 1, h: 1 } }, requestId: "r2" }, ctx),
				"forbidden",
			),
		);
	});
});
