// The canvas plugin on a session's worker: the agents' tools over boards, given through the board tools thing in effect,
// each while its switch is on (`switchedTools`), and what a mentioned board expands to. The tools are named under the
// board kind (`pi__canvas__board`), the board tools kind's own listed there too. Each tool opens the board it acts on
// for its call, as the agents, and checks its tick then. `view` and a mention
// give the board as a picture (`raster.ts`, `png.ts`) with its items as JSON beside it; `draw` walks the agent's cursor
// over what it adds (`agent-cursor.ts`). Nothing comes back to the agent on its own: a person mentions a board or sends
// a selection (`sends.ts`), so the kind has no prompt section.
//
// Showing a board to a person is the things tools' `open`; removing one, their `remove`.

import {
	agentKind,
	agentTool,
	arr,
	type Ctx,
	defineFacet,
	int,
	type JsonObject,
	lit,
	obj,
	opt,
	type PiRoamPrincipal,
	type Reference,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, type ToolOutcome } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	switchedTools,
	switchesTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Budget, thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { walkedAdd } from "./agent-cursor.ts";
import {
	BOARD_SWITCHES,
	BoardId,
	BoardKind,
	BoardToolsKind,
	ITEMS_PER_CALL,
	type Item,
	ItemChange,
	ItemId,
	Rect,
} from "./contract.ts";
import { DrawItem, newItemOf, ShownItem, shownOf } from "./drawn.ts";
import { png } from "./png.ts";
import { frameOf, regionOf, render } from "./raster.ts";

/** The open tool's installed name: a board shows beside the transcript through it. */
const OPEN = agentTool(Workspace.name, "open");

export default defineFacet((_host, self) => {
	switchedTools(self, BoardToolsKind, ({ here }) => [view(), read(), draw(), change(), erase(), make(here)], BOARDS);
	switchesTools(self, BoardToolsKind, {
		namespace: BOARDS,
		makes: "a board",
		names: BOARD_SWITCHES,
		seed: "Board tools",
	});
	thingMention(self, BoardKind, { expand: boardMention });
});

/**
 * The tools' namespace: the board kind's agent form. Its instructions (`api()`'s) hold only what every tool of it
 * needs, a tool's own rules being in its description, gone with it while its switch is off; under code mode's 400
 * characters, past which `api()` drops them.
 */
const BOARDS = {
	name: agentKind(BoardKind.name),
	description: "Boards: canvases people and you sketch on together live (pencil strokes, shapes, arrows, text).",
	instructions:
		"Units: x right, y down, no edge; each item a box (x, y, w, h) with a rotation in radians about its center. People " +
		"may be drawing too: look before you draw and after, and change little at a time. `<canvas-send>` is a person's " +
		"message about the `<region>` of a board they had in view: look at that region before you answer.",
};

/** Where a board's id comes from, as the tools' descriptions say it. */
const BOARD_FROM = `\`board\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** A region of the board, optional: the part of the board items cover when left out. */
const REGION = opt(Rect);

/** A picture as a tool's structured output carries it: what code mode's `image()` shows. */
const Picture = obj({ type: lit("image"), data: str(), mimeType: str() });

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

/**
 * A call's subject, for a script's list of its calls: the board it acted on (its `board` argument), so its card finds
 * it after the script settled.
 */
function onBoard({ board }: { readonly board: BoardId }): JsonObject {
	return { board };
}

/** A make's subject: the board it made, from its answer (none for a make that failed or was stopped). */
function madeBoard(_args: object, outcome: ToolOutcome | undefined): JsonObject {
	const answer = outcome?.structuredOutput;
	// The tool's own answer (`{ board }`), as Durable kept it.
	const board = answer !== null && typeof answer === "object" && !Array.isArray(answer) ? answer.board : undefined;
	return typeof board === "string" ? { board } : {};
}

/** `make`: a board in the session or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: agentTool(BoardKind.name, "make"),
		description:
			`Makes an empty board in your session, or in a place (${WORKSPACE_FROM}). Answers \`{ board }\`; show it with ` +
			`${OPEN}. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ board: BoardId }),
		subject: madeBoard,
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				board: await chord((ctx) => makeAsAgents(here, workspace, BoardKind, { name, input: {} }, ctx), context),
			}),
	});
}

/** `view`: a board as a picture, with its items as JSON. */
function view() {
	return defineTool({
		name: agentTool(BoardKind.name, "view"),
		subject: onBoard,
		description:
			`Shows a board (${BOARD_FROM}) as a picture with a coordinate grid labelled in board units, and what is on it as ` +
			"JSON, by stacking order. `region` looks closer at a part; left out, the part the items cover. At most 50 KiB of " +
			"items: `more` are left, `next` goes into `after` for the next page (items reordered in between may repeat or be " +
			"skipped). `left`: items of a very busy board the picture leaves out.",
		parameters: obj({ board: BoardId, region: REGION, after: AFTER }),
		structuredOutputSchema: obj({ image: Picture, region: Rect, left: int(), ...ItemsPage }),
		replay: "safe",
		execute: async ({ board, region, after }, _api, context) => {
			// The picture draws every item in its region: all of them, read on the server within `region` when given,
			// the part they cover when not.
			const { items } = await chord((ctx) => itemsOf(board, { region }, ctx), context);
			const shown = region ?? regionOf(items);
			const picture = pictureOf(items, shown);
			const image = { type: "image" as const, data: picture.data, mimeType: "image/png" };
			const json = { region: shown, left: picture.left, ...pageOf(items, after, 0) };
			return {
				output: [image, { type: "text" as const, text: JSON.stringify(json) }],
				structuredOutput: { image, ...json },
			};
		},
	});
}

/** `read`: a board's items as JSON. */
function read() {
	return defineTool({
		name: agentTool(BoardKind.name, "read"),
		subject: onBoard,
		description:
			`Reads the items of a board (${BOARD_FROM}), the lowest first, at most 50 KiB: \`more\` are left, \`next\` goes ` +
			"into `after` for the next page. `region` keeps only the items that touch it.",
		parameters: obj({ board: BoardId, region: REGION, after: AFTER }),
		structuredOutputSchema: obj(ItemsPage),
		replay: "safe",
		execute: async ({ board, region, after }, _api, context) => {
			// A page only: the server sends the items past `after` in `region`, at most `PAGE_FETCH` of them.
			const { items, more } = await chord(
				(ctx) => itemsOf(board, { region, after, first: PAGE_FETCH }, ctx),
				context,
			);
			return answered(pageOf(items, undefined, more));
		},
	});
}

/** `draw`: items added to a board, the agent's cursor walking over them first. */
function draw() {
	return defineTool({
		name: agentTool(BoardKind.name, "draw"),
		subject: onBoard,
		description:
			`Draws items on a board you may draw on (${BOARD_FROM}), above everything there, in order: rect, ellipse, ` +
			"line (between two points, arrowheads with `arrow`), pencil (a freehand stroke through points), text (its top " +
			"left, `size` units high, wrapped at `width`). People with the board open watch your cursor draw them. Answers " +
			"the new ids, in order.",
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
		name: agentTool(BoardKind.name, "change"),
		subject: onBoard,
		description:
			`Changes items of a board you may draw on (${BOARD_FROM}) by id: only the fields given, all at once; \`text\` for ` +
			"an item that is no text refuses the whole call. Answers the ids changed (one erased meanwhile is skipped).",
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
		name: agentTool(BoardKind.name, "erase"),
		subject: onBoard,
		description: `Erases items of a board you may draw on (${BOARD_FROM}) by id, anyone's. Answers the ids erased.`,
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

/** Board `board`'s items now as `window` asks (filtered on the server), read as the agents with Read; how many follow. */
async function itemsOf(
	board: BoardId,
	window: ReadWindow,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ items: Item[]; more: number }> {
	const ref = await getThingWith(BoardKind, board, "read", ctx);
	const { region, after, first } = window;
	// Arguments go as JSON: a field left out is absent, never `undefined`.
	const asked = {
		...(region === undefined ? {} : { region }),
		...(after === undefined ? {} : { after }),
		...(first === undefined ? {} : { first }),
	};
	return ref.readItems(asked, ctx);
}

/** `items` drawn as a PNG of `region`, base64, and how many of them its work budget left out. */
function pictureOf(items: readonly Item[], region: Rect): { readonly data: string; readonly left: number } {
	const raster = render(items, frameOf(region));
	return { data: Buffer.from(png(raster)).toString("base64"), left: raster.left };
}

/** The session whose agents make the call (its workspace is the session's id), or none for any other caller. */
function sessionOfCall(ctx: Ctx<PiRoamPrincipal>): WorkspaceId | undefined {
	return ctx.principal?.kind === "worker" ? ctx.principal.session : undefined;
}

/** UTF-8: what a mention's budget counts in bytes. */
const ENCODER = new TextEncoder();

/**
 * A mentioned board as the model reads it: its picture (while the budget has an image), then its items as JSON within
 * the budget's bytes; what is left is said in `cut`, with the tool that reads it whole.
 */
async function boardMention(board: Reference<typeof BoardKind.contract>, budget: Budget, ctx: Ctx<PiRoamPrincipal>) {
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
