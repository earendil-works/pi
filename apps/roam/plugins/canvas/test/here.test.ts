// Who has a board open (`here.ts`): a view is listed from its first look, with who has it open, what of the board it
// shows, its cursor and since when; a later look moves its cursor and keeps its `since`; it leaves the list when it
// says so and when its hold ends; a person's last cursor on a board comes back for their next view that hasn't pointed
// (and only theirs); two people's views of one tab id are two rows; a session's agents' view is listed, nameless; each
// workspace's holders see only the views held there; a view moving on another board leaves this board's rows the same
// array; a view is listed again after a reload of the plugin once it looks again; and only a person or an agent who may
// look at the board holds a view of it.
//
// One server for the file: every case makes its own people, places and boards, and none changes the server's plugins.
// The reload case, which renews the plugin's facet under every holder, has a server of its own.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, BoardKind, BoardViewer, type Rect, type TabId } from "../contract.ts";
import canvasServer from "../server.ts";

let n: KindServer<typeof BoardKind>;

/** Starts the canvas plugin's server facet beside the things plugin's. */
const start = () =>
	kindServer(
		{ name: "pi.canvas", root: fileURLToPath(new URL("../", import.meta.url)), server: canvasServer },
		BoardKind,
		context,
	);

before(async () => {
	n = await start();
});

after(() => n?.close());

let sessions = 0;

/** A session id of the case's own: the file's cases share a server. */
const session = () => ids.session(`s${++sessions}`);

/** A tab id as a page mints one: the test names its own. */
const tab = (name: string) => name as TabId;

/** What a view shows. */
const VIEWPORT: Rect = { x: 0, y: 0, w: 800, h: 600 };

/**
 * Runs `fn` as `who` with a view `view` of board `board` held in `where` (Pi by default), and the board held there
 * too, on server `on` (the file's by default).
 */
function viewing<T>(
	who: PiRoamPrincipal,
	board: BoardId,
	view: TabId,
	fn: (
		viewer: Reference<typeof BoardViewer>,
		ref: Reference<typeof BoardKind.contract>,
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<T>,
	where: WorkspaceId = n.pi,
	on: KindServer<typeof BoardKind> = n,
) {
	return on.host.root(
		async (ctx) => {
			const viewer = await ctx.get(BoardViewer, { workspace: where, board, tab: view });
			const ref = await ctx.get(BoardKind.contract, { workspace: where, thing: board });
			return fn(viewer, ref, ctx);
		},
		context,
		{ principal: who },
	);
}

describe("who has a board open", () => {
	it("lists a view from its first look, with what it said; a look keeps its `since`; a leave takes it out", async () => {
		const ann = await n.person("Ann");
		const board = await n.thingIn(n.pi);
		await viewing(ann, board, tab("t1"), async (viewer, ref, ctx) => {
			assert.deepEqual(ref.here!.value, [], "nothing guessed before its first look");
			await viewer.look({ viewport: VIEWPORT, cursor: { x: 10, y: 20 } }, ctx);
			const [row] = await until(ref.here!, (rows) => rows.length === 1, within("Ann's view", ctx));
			assert.deepEqual(
				[row?.tab, row?.by, row?.name, row?.viewport, row?.cursor],
				["t1", { kind: "person", person: ann.person }, "Ann", VIEWPORT, { x: 10, y: 20 }],
			);
			await viewer.look({ viewport: VIEWPORT, cursor: { x: 30, y: 40 } }, ctx);
			const [moved] = await until(ref.here!, (rows) => rows[0]?.cursor?.x === 30, within("its cursor moved", ctx));
			assert.ok(row?.since !== undefined, "the first look has a start time");
			assert.equal(moved?.since, row.since, "listed since its first look");
			await viewer.leave(ctx);
			await until(ref.here!, (rows) => rows.length === 0, within("left", ctx));
		});
	});

	it("takes out a view whose hold ended", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await viewing(ann, board, tab("t1"), (viewer, _ref, ctx) =>
			viewer.look({ viewport: VIEWPORT, cursor: null }, ctx),
		);
		await n.holding(ben, n.pi, board, (ref, ctx) =>
			until(ref.here!, (rows) => rows.length === 0, within("no view left", ctx)),
		);
	});

	it("puts a person's last cursor on the board back for their next view that hasn't pointed, and only theirs", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await viewing(ann, board, tab("t1"), async (viewer, _ref, ctx) => {
			await viewer.look({ viewport: VIEWPORT, cursor: { x: 7, y: 8 } }, ctx);
			await viewer.leave(ctx);
		});
		await viewing(ann, board, tab("t2"), async (viewer, ref, ctx) => {
			await viewer.look({ viewport: VIEWPORT, cursor: null }, ctx);
			const [row] = await until(ref.here!, (rows) => rows.length === 1, within("Ann back", ctx));
			assert.deepEqual(row?.cursor, { x: 7, y: 8 }, "where she left it");
			await viewing(ben, board, tab("t3"), async (bens, _bref, bctx) => {
				await bens.look({ viewport: VIEWPORT, cursor: null }, bctx);
				const rows = await until(ref.here!, (all) => all.length === 2, within("Ben's view", ctx));
				assert.equal(rows.find((one) => one.tab === "t3")?.cursor, null, "Ben has none yet");
			});
		});
	});

	it("lists two people's views of one tab id as two rows", async () => {
		const [ann, ben] = [await n.person("Ann"), await n.person("Ben")];
		const board = await n.thingIn(n.pi);
		await viewing(ann, board, tab("same"), async (anns, ref, ctx) => {
			await anns.look({ viewport: VIEWPORT, cursor: { x: 1, y: 1 } }, ctx);
			await viewing(ben, board, tab("same"), async (bens, _bref, bctx) => {
				await bens.look({ viewport: VIEWPORT, cursor: { x: 2, y: 2 } }, bctx);
				const rows = await until(ref.here!, (all) => all.length === 2, within("both views", ctx));
				assert.deepEqual(rows.map(({ name, cursor }) => [name, cursor?.x]).sort(), [
					["Ann", 1],
					["Ben", 2],
				]);
			});
		});
	});

	it("lists a session's agents' view of a board in their session, nameless", async () => {
		const own = session();
		const s1 = await n.workspace(own);
		const board = await n.thingIn(s1, "Theirs");
		await viewing(
			{ kind: "worker", session: own },
			board,
			tab("agent"),
			async (viewer, ref, ctx) => {
				await viewer.look({ viewport: VIEWPORT, cursor: { x: 5, y: 5 } }, ctx);
				const [row] = await until(ref.here!, (rows) => rows.length === 1, within("the agents' view", ctx));
				assert.deepEqual([row?.by, row?.name], [{ kind: "agent", session: own }, ""]);
			},
			s1,
		);
	});

	it("shows each workspace's holders only the views held there", async () => {
		const ann = await n.person("Ann");
		const below = await n.workspace(session());
		const board = await n.thingIn(n.pi);
		await viewing(ann, board, tab("up"), async (up, ref, ctx) => {
			await up.look({ viewport: VIEWPORT, cursor: null }, ctx);
			await until(ref.here!, (rows) => rows.length === 1, within("the view in Pi", ctx));
			await viewing(
				ann,
				board,
				tab("down"),
				async (down, belowRef, dctx) => {
					await down.look({ viewport: VIEWPORT, cursor: null }, dctx);
					const [row] = await until(belowRef.here!, (rows) => rows.length === 1, within("the view below", dctx));
					assert.equal(row?.tab, "down");
					assert.deepEqual(
						ref.here!.value.map(({ tab }) => tab),
						["up"],
						"Pi's holders see Pi's view alone",
					);
				},
				below,
			);
		});
	});

	it("keeps a board's rows the same array while a view moves on another board", async () => {
		const ann = await n.person("Ann");
		const [board, other] = [await n.thingIn(n.pi), await n.thingIn(n.pi, "Other")];
		await viewing(ann, board, tab("t1"), async (viewer, ref, ctx) => {
			await viewer.look({ viewport: VIEWPORT, cursor: null }, ctx);
			const before = await until(ref.here!, (rows) => rows.length === 1, within("listed", ctx));
			await viewing(ann, other, tab("t2"), async (elsewhere, otherRef, octx) => {
				await elsewhere.look({ viewport: VIEWPORT, cursor: { x: 1, y: 1 } }, octx);
				await until(otherRef.here!, (rows) => rows.length === 1, within("the other board's view", octx));
			});
			assert.ok(ref.here!.value === before, "the same rows");
		});
	});

	it("lets no one hold a view who may not look at the board, nor the server, nor for a thing of another kind", async () => {
		const leo = await n.person("Leo");
		const board = await n.thingIn(n.pi);
		await n.role(n.pi, board, { kind: "person", person: leo.person }, "none");
		await refused(viewing(leo, board, tab("t1"), async () => {}));
		await refused(viewing({ kind: "server" }, board, tab("t2"), async () => {}));
		const ann = await n.person("Ann");
		// Pi itself is a thing Ann may look at, of no board's kind.
		await refused(
			n.host.root(
				(ctx) => ctx.get(BoardViewer, { workspace: n.pi, board: n.pi as unknown as BoardId, tab: tab("t3") }),
				context,
				{ principal: ann },
			),
		);
	});
});

describe("who has a board open across a reload of the plugin", () => {
	// The reload renews the facet under every holder of the file's server: a server of its own.
	let own: KindServer<typeof BoardKind>;

	beforeEach(async () => {
		own = await start();
	});

	afterEach(() => own.close());

	it("lists a view again after a reload of the plugin, once it looks again: what views said lives in memory", async () => {
		const ann = await own.person("Ann");
		const board = await own.thingIn(own.pi);
		await viewing(
			ann,
			board,
			tab("t1"),
			async (viewer, ref, ctx) => {
				await viewer.look({ viewport: VIEWPORT, cursor: { x: 1, y: 1 } }, ctx);
				await until(ref.here!, (rows) => rows.length === 1, within("listed", ctx));
				await own.reload();
				await viewer.look({ viewport: VIEWPORT, cursor: { x: 2, y: 2 } }, ctx);
				await until(ref.here!, (rows) => rows[0]?.cursor?.x === 2, within("listed after the reload", ctx));
			},
			own.pi,
			own,
		);
	});
});
