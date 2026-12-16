// The canvas plugin on a session's worker: the board kind's tools for the agents and what a mentioned board expands
// to. Each tool opens the board it acts on for its call, as the agents, and checks its tick then. `view` and a mention
// give the board as a picture (`raster.ts`, `png.ts`) with its items as JSON beside it; `draw` walks the agent's cursor
// over what it adds (`agent-cursor.ts`). Nothing comes back to the agent on its own: a person mentions a board or sends
// a selection (`sends.ts`), so the kind has no prompt section.
//
// Showing a board to a person is the things tools' `open`; removing one, their `remove`.

import {
	agentTool,
	arr,
	type Ctx,
	defineFacet,
	int,
	lit,
	obj,
	opt,
	type P4Principal,
	type Reference,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/p4/v1/worker/harness";
import { type Budget, thingMention } from "@earendil-works/p4/v1/worker/mentions";
import { walkedAdd } from "./agent-cursor.ts";
import {
	BoardId,
	BoardKind,
	ITEMS_PER_CALL,
	type Item,
	ItemChange,
	ItemId,
	Rect,
	Snapshot,
	SnapshotId,
} from "./contract.ts";
import { DrawItem, newItemOf, ShownItem, shownOf } from "./drawn.ts";
import { meets } from "./geometry.ts";
import { png } from "./png.ts";
import { frameOf, regionOf, render } from "./raster.ts";

/** The open tool's installed name: a board shows beside the transcript through it. */
const OPEN = agentTool(Workspace.name, "open");

export default defineFacet((_host, self) => {
	thingTools(self, BoardKind, {
		description:
			"Boards: shared canvases people and you sketch on together, live (pencil strokes, shapes, arrows, text); " +
			`you see one as a picture with view and draw on it with draw; show one beside the conversation with ${OPEN}.`,
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), view(), read(), draw(), change(), erase(), snapshots()],
	});
	thingMention(self, BoardKind, { expand: boardMention });
});

/** How to use the tools, on demand (`api("pi__canvas__board")`). */
const INSTRUCTIONS = [
	"A board is a shared canvas: people and you draw on it at once and see each other's cursors. Coordinates are board " +
		"units, x to the right and y down, with no edge; every item has a box (x, y, w, h) and a rotation in radians " +
		"about the box's centre.",
	"Look before you draw: view gives the board as a picture with a labelled coordinate grid, and its items as JSON " +
		"(ids, boxes, texts); read gives the items alone. Both take a `region` to look closer and a `snapshot` to look at " +
		"a kept version (snapshots lists them).",
	"draw adds items: rect, ellipse (a box), line (two points, arrowheads with `arrow`), pencil (a freehand stroke " +
		"through points) and text (top left, `size` units high, wrapped at `width`). Colours by name: ink, gray, red, " +
		"orange, yellow, green, blue, violet; stroke thin, medium or thick; fill none, tint or solid. People watch your " +
		"cursor draw them. View again to check what you drew.",
	"change moves, resizes, rotates, restyles or rewrites items by id; erase removes them (anyone's). Make small " +
		"changes: people may be working on the board at the same time.",
	"A person can send you a selection of a board as their message (`<canvas-send>`, with item ids or a region): view " +
		"that region, or the board around those items, before you answer. A mentioned board comes with its picture.",
].join("\n");

/** Where a board's id comes from, as the tools' descriptions say it. */
const BOARD_FROM = `\`board\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** A region of the board, optional: the part of the board items cover when left out. */
const REGION = opt(Rect);

/** A picture as a tool's structured output carries it: what code mode's `image()` shows. */
const Picture = obj({ type: lit("image"), data: str(), mimeType: str() });

/** A snapshot to look at instead of the live board, optional. */
const SNAPSHOT = opt(SnapshotId);

/** Where a page of items starts: past the item at this stacking position (a page's `next`). */
const AFTER = opt(int());

/**
 * How many bytes of items one answer carries as JSON (50 KiB, as the coding tools' read): a full board is hundreds of
 * kilobytes, which would fill the agent's context in one call. Past it the answer says `next`, and a `region` narrows
 * the look.
 */
const ITEMS_BYTES_MAX = 50 * 1024;

/**
 * How many items a `read` asks the server for: more than fit `ITEMS_BYTES_MAX` of JSON (about 300 short items), so a
 * page is cut by its bytes, not by this count.
 */
const PAGE_FETCH = 600;

/** A page of items as the tools answer it: the items, and where the next page starts while more follow. */
const ItemsPage = { items: arr(ShownItem), more: int(), next: opt(int()) };

/** `make`: a board in the session or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes an empty board in your session, or in a place (${WORKSPACE_FROM}). Answers \`{ board }\`; show it with ` +
			`${OPEN}. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ board: BoardId }),
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				board: await chord((ctx) => makeAsAgents(here, workspace, BoardKind, { name, input: {} }, ctx), context),
			}),
	});
}

/** `view`: a board (or a snapshot of it) as a picture, with its items as JSON. */
function view() {
	return defineTool({
		name: "view",
		description:
			`Shows a board (${BOARD_FROM}) as a picture with a coordinate grid labelled in board units, and the items in ` +
			"it as JSON: `{ region, items, more, next? }`. `region` (`{ x, y, w, h }`) looks at part of the board, " +
			"closer; left out, the part the items cover. Items come by stacking order, 50 KiB of them at most: `more` " +
			"says how many are left, `next` goes into `after` for the next page (or narrow `region`; items reordered " +
			"between pages may repeat or be skipped). `snapshot` (from snapshots) shows a kept version instead of the " +
			"board now. A picture of a very busy board draws what its work budget allows: `left` counts the items not drawn.",
		parameters: obj({ board: BoardId, region: REGION, snapshot: SNAPSHOT, after: AFTER }),
		structuredOutputSchema: obj({ image: Picture, region: Rect, left: int(), ...ItemsPage }),
		replay: "safe",
		execute: async ({ board, region, snapshot, after }, _api, context) => {
			// The picture draws every item in its region: all of them, read on the server within `region` when given.
			const { items } = await chord((ctx) => itemsOf(board, snapshot, { region }, ctx), context);
			const shown = region ?? regionOf(items);
			const inside = region === undefined ? items : items.filter((item) => meets(item, shown));
			const picture = pictureOf(inside, shown);
			const image = { type: "image" as const, data: picture.data, mimeType: "image/png" };
			const json = { region: shown, left: picture.left, ...pageOf(inside, after, 0) };
			return {
				output: [image, { type: "text" as const, text: JSON.stringify(json) }],
				structuredOutput: { image, ...json },
			};
		},
	});
}

/** `read`: a board's items (or a snapshot's) as JSON. */
function read() {
	return defineTool({
		name: "read",
		description:
			`Reads the items of a board (${BOARD_FROM}) as JSON, by stacking order (the lowest first): ` +
			"`{ items, more, next? }`, each item with its id, kind, box, rotation, look, who drew it, a text's words; 50 " +
			"KiB of them at most, `next` going into `after` for the next page. `region` keeps only the items in it; " +
			"`snapshot` (from snapshots) reads a kept version instead.",
		parameters: obj({ board: BoardId, region: REGION, snapshot: SNAPSHOT, after: AFTER }),
		structuredOutputSchema: obj(ItemsPage),
		replay: "safe",
		execute: async ({ board, region, snapshot, after }, _api, context) => {
			// A page only: the server sends the items past `after` in `region`, at most `PAGE_FETCH` of them.
			const { items, more } = await chord(
				(ctx) => itemsOf(board, snapshot, { region, after, first: PAGE_FETCH }, ctx),
				context,
			);
			return answered(pageOf(items, undefined, more));
		},
	});
}

/** `draw`: items added to a board, the agent's cursor walking over them first. */
function draw() {
	return defineTool({
		name: "draw",
		description:
			`Draws items on a board you may draw on (${BOARD_FROM}), above everything there, in order: rect, ellipse, ` +
			"line, pencil, text (see the namespace's instructions). People with the board open watch your cursor draw " +
			"them. Answers `{ items }`: the new items' ids, in order.",
		parameters: obj({ board: BoardId, items: arr(DrawItem, { min: 1, max: ITEMS_PER_CALL }) }),
		structuredOutputSchema: obj({ items: arr(ItemId) }),
		execute: async ({ board, items }, _api, context) => {
			const added = items.map(newItemOf);
			const ids = await chord(async (ctx) => {
				const ref = await getThingWith(BoardKind, board, "draw", ctx);
				const add = () => ref.add({ items: added }, ctx);
				const session = sessionOfCall(ctx);
				return session === undefined ? add() : walkedAdd(ref, session, board, added, add, ctx);
			}, context);
			return answered({ items: ids });
		},
	});
}

/** `change`: items moved, resized, rotated, restyled or rewritten, by id. */
function change() {
	return defineTool({
		name: "change",
		description:
			`Changes items of a board you may draw on (${BOARD_FROM}) by id (from view or read): only the fields given ` +
			"change (x, y, w, h, rotation; color, stroke, fill; a text's text), all at once: words for an item that is no " +
			"text refuse the whole call. Answers `{ items }`: the ids changed (an item erased meanwhile is skipped).",
		parameters: obj({ board: BoardId, items: arr(ItemChange, { min: 1, max: ITEMS_PER_CALL }) }),
		structuredOutputSchema: obj({ items: arr(ItemId) }),
		execute: async ({ board, items }, _api, context) =>
			answered({
				items: await chord(
					async (ctx) => (await getThingWith(BoardKind, board, "draw", ctx)).change({ changes: items }, ctx),
					context,
				),
			}),
	});
}

/** `erase`: items removed from a board, by id. */
function erase() {
	return defineTool({
		name: "erase",
		description:
			`Erases items of a board you may draw on (${BOARD_FROM}) by id (from view or read), anyone's. Answers ` +
			"`{ items }`: the ids erased.",
		parameters: obj({ board: BoardId, items: arr(ItemId, { min: 1, max: ITEMS_PER_CALL }) }),
		structuredOutputSchema: obj({ items: arr(ItemId) }),
		execute: async ({ board, items }, _api, context) =>
			answered({
				items: await chord(
					async (ctx) => (await getThingWith(BoardKind, board, "draw", ctx)).erase({ items }, ctx),
					context,
				),
			}),
	});
}

/** `snapshots`: a board's kept versions. */
function snapshots() {
	return defineTool({
		name: "snapshots",
		description:
			`Lists the snapshots of a board (${BOARD_FROM}), versions its admins kept, the oldest first: \`{ snapshots }\`, ` +
			"each `{ snapshot, name, takenAt, by, items }`; view and read take a `snapshot`.",
		parameters: obj({ board: BoardId }),
		structuredOutputSchema: obj({ snapshots: arr(Snapshot) }),
		replay: "safe",
		execute: async ({ board }, _api, context) =>
			answered({
				snapshots: await chord(
					async (ctx) => (await getThingWith(BoardKind, board, "read", ctx)).listSnapshots({}, ctx),
					context,
				),
			}),
	});
}

/**
 * A page of `items` (by `z`) past stacking position `after`: as many as fit `ITEMS_BYTES_MAX` of JSON; how many are
 * left (with `beyond` more the server holds past them), and where the next page starts while any are.
 */
function pageOf(items: readonly Item[], after: number | undefined, beyond: number) {
	const rest = after === undefined ? items : items.filter(({ z }) => z > after);
	const page: ShownItem[] = [];
	let bytes = 0;
	for (const item of rest) {
		const shown = shownOf(item);
		bytes += Buffer.byteLength(JSON.stringify(shown)) + 1;
		if (bytes > ITEMS_BYTES_MAX && page.length > 0) break;
		page.push(shown);
	}
	const more = rest.length - page.length + beyond;
	return { items: page, more, ...(more > 0 ? { next: rest[page.length - 1]!.z } : {}) };
}

/** What a read of a board asks the server for (see the kind's `readItems`). */
type ReadWindow = { readonly region?: Rect; readonly after?: number; readonly first?: number };

/**
 * Board `board`'s items now as `window` asks (filtered on the server), or snapshot `snapshot`'s (read whole, filtered
 * here: a snapshot is read at once), read as the agents with Read; and how many more follow.
 */
async function itemsOf(
	board: BoardId,
	snapshot: SnapshotId | undefined,
	window: ReadWindow,
	ctx: Ctx<P4Principal>,
): Promise<{ items: Item[]; more: number }> {
	const ref = await getThingWith(BoardKind, board, "read", ctx);
	const { region, after, first } = window;
	if (snapshot === undefined) {
		// Arguments go as JSON: a field left out is absent, never `undefined`.
		const asked = {
			...(region === undefined ? {} : { region }),
			...(after === undefined ? {} : { after }),
			...(first === undefined ? {} : { first }),
		};
		return ref.readItems(asked, ctx);
	}
	const all = (await ref.readSnapshot({ snapshot }, ctx)).items.filter(
		(item) => (after === undefined || item.z > after) && (region === undefined || meets(item, region)),
	);
	const items = first === undefined ? all : all.slice(0, first);
	return { items, more: all.length - items.length };
}

/** `items` drawn as a PNG of `region`, base64, and how many of them its work budget left out. */
function pictureOf(items: readonly Item[], region: Rect): { readonly data: string; readonly left: number } {
	const raster = render(items, frameOf(region));
	return { data: Buffer.from(png(raster)).toString("base64"), left: raster.left };
}

/** The session whose agents make the call (its workspace is the session's id), or none for any other caller. */
function sessionOfCall(ctx: Ctx<P4Principal>): WorkspaceId | undefined {
	return ctx.principal?.kind === "worker" ? ctx.principal.session : undefined;
}

/** UTF-8: what a mention's budget counts in bytes. */
const ENCODER = new TextEncoder();

/**
 * A mentioned board as the model reads it: its picture (while the budget has an image), then its items as JSON within
 * the budget's bytes; what is left is said in `cut`, with the tool that reads it whole.
 */
async function boardMention(board: Reference<typeof BoardKind.contract>, budget: Budget, ctx: Ctx<P4Principal>) {
	// Read, as it is now: without it the agents may not look at the board (its ids, no content).
	const reader = withTicks(board, "read");
	if (reader === undefined) return { kind: "unavailable" } as const;
	const { items } = await reader.readItems({}, ctx);
	const region = regionOf(items);
	const kept: ShownItem[] = [];
	let bytes = ENCODER.encode(JSON.stringify({ region, items: [] })).length;
	for (const item of items) {
		const shown = shownOf(item);
		bytes += ENCODER.encode(JSON.stringify(shown)).length + 1;
		if (bytes > budget.bytes) break;
		kept.push(shown);
	}
	const text = { type: "text" as const, text: JSON.stringify({ region, items: kept }) };
	const picture =
		budget.images > 0 ? [{ type: "image" as const, data: pictureOf(items, region).data, mimeType: "image/png" }] : [];
	const content = [...picture, text];
	if (kept.length === items.length) return { kind: "expanded", content } as const;
	const cut = `${items.length - kept.length} more items; ${agentTool(BoardKind.name, "read")} pages through them`;
	return { kind: "expanded", content, cut } as const;
}
