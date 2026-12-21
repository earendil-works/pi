// The agent's cursor while it draws (`draw`): people with the board open watch it sketch. Only while someone else has
// the board open in the agents' session (nobody watching: the add alone, no wait). For the call, the agent holds a view
// of the board there (so it is in `here`), walks its cursor to the first `WALKED_MAX` new items and shows each as a
// sketch before the add commits it, pausing `WALK_MS` at most in all; then it ends the sketches (the rows follow) or,
// when the add failed, cancels them, and leaves. A board the session doesn't see in its own workspace (one seen from
// above, through its place) gets no cursor: its people watch it elsewhere. The walk is decoration: its own failure
// never fails the draw, but a Stop stops the draw too.

import { setTimeout as delay } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	type PiRoamPrincipal,
	type Reference,
	until,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type BoardId, type BoardKind, BoardViewer, type NewItem, type TabId } from "./contract.ts";
import { regionOf } from "./raster.ts";

/** How long the walk's pauses take at most in all, in milliseconds. */
const WALK_MS = 2_000;

/** How many of a draw's items the cursor walks over at most; the rest are added with them. */
const WALKED_MAX = 20;

/** How long the cursor rests on one item at most, in milliseconds. */
const STEP_MS = 120;

/** What the walk reads and calls on the board: who has it open, and its Draw's motion members. */
type Sketcher = Pick<Reference<typeof BoardKind.contract>, "here" | "point" | "sketch">;

/**
 * Adds `items` through `add` with the agent's cursor walking over them first on board `board` (held through `board`'s
 * reference `sketcher`), in session workspace `workspace`; answers what `add` answered.
 */
export async function walkedAdd<T>(
	sketcher: Sketcher,
	workspace: WorkspaceId,
	board: BoardId,
	items: readonly NewItem[],
	add: () => Promise<T>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<T> {
	const { here, point, sketch } = sketcher;
	if (here === undefined || point === undefined || sketch === undefined) return add();
	// Someone else watching in the session: a view there that is no agent's.
	const watched = (await until(here, () => true, ctx)).some(({ by }) => by.kind === "person");
	if (!watched) return add();
	// A tab id as a page mints one; the agent's own each call.
	const tab = `agent-${uuidv7()}` as TabId;
	const viewer = await ctx.get(BoardViewer, { workspace, board, tab }).catch(() => undefined);
	if (viewer === undefined) return add();
	const walked = items.slice(0, WALKED_MAX);
	try {
		await viewer.look({ viewport: regionOf(walked.map(asPlaced)), cursor: null }, ctx);
		const step = Math.min(STEP_MS, WALK_MS / Math.max(1, walked.length));
		for (const item of walked) {
			await point({ x: item.x, y: item.y }, ctx);
			await sketch(draftOf(item), ctx);
			await delay(step, undefined, { signal: ctx.abortSignal });
		}
	} catch (error) {
		// A Stop stops the draw; any other failure of the walk is decoration's, and the add goes on.
		if (ctx.abortSignal?.aborted === true) {
			await ended(walked, "cancel", sketch, viewer);
			throw error;
		}
	}
	let outcome: "end" | "cancel" = "cancel";
	try {
		const answer = await add();
		outcome = "end";
		return answer;
	} finally {
		await ended(walked, outcome, sketch, viewer);
	}
}

/**
 * Ends the walk's sketches of `items` (`end`: their rows follow; `cancel`: the add failed) and leaves the view: under
 * the background context, so a Stop that aborted the call still clears what the others see.
 */
async function ended(
	items: readonly NewItem[],
	outcome: "end" | "cancel",
	sketch: NonNullable<Sketcher["sketch"]>,
	viewer: Reference<typeof BoardViewer>,
): Promise<void> {
	for (const item of items) await sketch({ kind: outcome, item: item.id }, BACKGROUND_CONTEXT).catch(() => null);
	await viewer.leave(BACKGROUND_CONTEXT).catch(() => null);
}

/** `item` as a sketch: a stroke's points in board coordinates, any other item whole. */
function draftOf(item: NewItem) {
	if (item.body.kind !== "pencil") return { kind: "shape" as const, item };
	const points = item.body.points.map((value, i) => (i % 2 === 0 ? item.x + value * item.w : item.y + value * item.h));
	return { kind: "stroke" as const, item: item.id, style: item.style, points };
}

/** `item` as an item on the board, for the region its walk shows. */
function asPlaced(item: NewItem) {
	return { ...item, z: 0, author: { kind: "server" } as const };
}
