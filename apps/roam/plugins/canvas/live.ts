// Who else is on the board, live (`useLive`), as a widget's `pi.presence` shows it: the view holds a `BoardViewer` of
// its own (a tab id per mount) and says what of the board it shows and where its cursor is (`look`, at most four times
// a second), so `here` lists it for everyone; its cursor moving and the stroke it draws go to the others as events
// (`point`, `sketch`: at most 30 a second, the stroke's new points batched), never stored. From the others' events it
// keeps each one's cursor and drafts in progress, a draft dropped once its row arrives (`end`, or its row is on the
// board) or it is dropped (`cancel`); a cursor and its drafts not heard from for 10 s are let go. Each person has a
// colour of their own, the same on every page (the transcript's sender colours).

import { type Caller, callerKeyOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	PageConnection,
	useAction,
	useEvents,
	useHeld,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
	type BoardId,
	type BoardKind,
	BoardViewer,
	type ItemId,
	type ItemStyle,
	type Motion,
	type NewItem,
	type Rect,
	type TabId,
	type Viewer,
} from "./contract.ts";
import type { BoardPoint } from "./geometry.ts";

/** Another view on the board: who, in what colour, its cursor if known, and the strokes it is drawing. */
export type Other = {
	readonly key: string;
	readonly name: string;
	readonly color: string;
	readonly cursor: BoardPoint | undefined;
	/** What of the board their view shows (`look`), for following them. */
	readonly viewport: Rect | undefined;
	readonly strokes: readonly {
		readonly item: ItemId;
		readonly style: ItemStyle;
		readonly points: readonly number[];
	}[];
	/** The shapes, lines and texts they are drawing, as they stand now (an agent's draw shows each one first). */
	readonly shapes: readonly NewItem[];
};

/** One person (or agent) with the board open, for the list of who is here. */
export type Present = { readonly key: string; readonly name: string; readonly color: string; readonly me: boolean };

/** A board's Read (its `motion` and `point`) and Draw (its `sketch`), as the live part uses them. */
type Read = Access<typeof BoardKind.contract, "read">;
type Draw = Access<typeof BoardKind.contract, "draw">;

/** What the viewer's hold reads: nothing (its calls alone). */
const NOTHING_READ = [] as const;

/** How often the view tells where it looks (`look`) at most, in ms. */
const LOOK_MS = 250;

/** How often the cursor and a stroke's new points go out at most, in ms (30 a second, within the server's 60). */
const MOTION_MS = 33;

/** How long another's cursor stays without news, in ms. */
const STALE_MS = 10_000;

/** The colours people get, by their key: the transcript's sender colours, per theme. */
const COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--semantic-color-text-message-sender-${n})`);

/** `caller`'s key: the same for every view of one person or one session's agents. */
function keyOf(caller: Caller): string {
	return callerKeyOf(caller);
}

/** The colour of key `key`. */
function colorOf(key: string): string {
	let hash = 0;
	for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return COLORS[hash % COLORS.length]!;
}

/** What the view says it shows: the board region in view and its cursor (`null`: none, as off the board). */
export type Look = { readonly viewport: Rect; readonly cursor: BoardPoint | null };

/**
 * The live part of a board's view (see the file's head): who is here, the others' cursors and strokes, and what tells
 * the others where this view looks, where its cursor is and what it draws.
 */
export function useLive(props: {
	readonly workspace: WorkspaceId;
	readonly board: BoardId;
	readonly here: readonly Viewer[];
	readonly read: Read | undefined;
	readonly draw: Draw | undefined;
	/** Where the view looks now, read when it tells. */
	readonly look: () => Look;
}) {
	const { workspace, board, here } = props;
	// This view's own tab: one per mount, so two tabs of one person are two views.
	const tab = useMemo(() => uuidv7() as TabId, []);
	const params = useMemo(() => ({ workspace, board, tab }), [workspace, board, tab]);
	const viewer = useHeld(BoardViewer, params, NOTHING_READ);
	const plain = viewer.kind === "ready" ? viewer.held.plain : undefined;
	const action = useAction(plain);
	const motion = useAction(props.read);
	// The others as their events say: by key, each one's cursor, its strokes in progress, and when it was last heard.
	const [heard, setHeard] = useState<ReadonlyMap<string, Heard>>(new Map());
	const me = here.find((viewer) => viewer.tab === tab);
	const myKey = me === undefined ? undefined : keyOf(me.by);
	useEvents(props.read?.motion, ({ value }) => {
		const key = keyOf(value.who);
		if (key === myKey) return;
		setHeard((now) => heardWith(now, key, value));
	});
	// Cursors and drafts not heard from let go.
	useEffect(() => {
		const timer = setInterval(() => {
			setHeard((now) => {
				// A draft not heard of for as long is dropped with its cursor: its `end` or `cancel` was lost (a dropped
				// event, a disconnect), and it would stay on the board for good.
				const stale = [...now].filter(([, one]) => Date.now() - one.at > STALE_MS);
				if (stale.length === 0) return now;
				const kept = new Map(now);
				for (const [key] of stale) kept.delete(key);
				return kept;
			});
		}, STALE_MS / 2);
		return () => clearInterval(timer);
	}, []);
	// Where the view looks, told at most every `LOOK_MS` while it changes, and its leaving as it unmounts.
	const lastLook = useRef<string>("");
	const tellLook = useEffectEvent(() => {
		if (plain === undefined) return;
		const { viewport, cursor } = props.look();
		const said = { viewport, cursor: cursor === null ? null : { x: cursor[0], y: cursor[1] } };
		const text = JSON.stringify(said);
		if (text === lastLook.current) return;
		lastLook.current = text;
		// Marked told only once the server took it: a look that failed (the link down, a restart) goes again next tick.
		void action
			.overlap((ctx) => plain.look(said, ctx))
			.then((result) => {
				if (result.kind !== "done" && lastLook.current === text) lastLook.current = "";
			});
	});
	const leave = useEffectEvent(() => {
		if (plain !== undefined) void action.overlap((ctx) => plain.leave(ctx));
	});
	// The connection back: the server may have forgotten the view meanwhile, so it says again where it looks.
	const connection = useRegistry(PageConnection);
	useEffect(() => {
		if (connection === "connected") lastLook.current = "";
	}, [connection]);
	// Keyed by the viewer's link alone: a call's outcome renders the view again (a new `action`), and leaving then
	// would take the view off the list and put it back, a chip that blinks.
	useEffect(() => {
		if (plain === undefined) return;
		lastLook.current = "";
		tellLook();
		const timer = setInterval(tellLook, LOOK_MS);
		return () => {
			clearInterval(timer);
			leave();
		};
	}, [plain]);
	// The cursor, the stroke's new points and the text being written as it stands, one of them sent every `MOTION_MS`
	// at most (a text first, then a stroke, then the cursor; the rest waits for the next): within the server's budget.
	const pending = useRef<{
		cursor?: BoardPoint;
		stroke?: { item: ItemId; style: ItemStyle; points: number[] };
		shape?: NewItem;
	}>({});
	const flushing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const flush = useEffectEvent(() => {
		flushing.current = undefined;
		const { cursor, stroke, shape } = pending.current;
		const { read, draw } = props;
		// Offline, motion is dropped rather than queued: it would arrive stale, all at once.
		if (connection !== "connected") {
			pending.current = {};
			return;
		}
		// A lost motion event is no error: the next one says where things are.
		if (shape !== undefined && draw !== undefined) {
			pending.current = { ...pending.current, shape: undefined };
			void motion.overlap((ctx) => draw.sketch({ kind: "shape", item: shape }, ctx));
		} else if (stroke !== undefined && draw !== undefined && stroke.points.length > 0) {
			pending.current = { ...pending.current, stroke: undefined, cursor: undefined };
			void motion.overlap((ctx) => draw.sketch({ kind: "stroke", ...stroke }, ctx));
		} else if (cursor !== undefined && read !== undefined) {
			pending.current = { ...pending.current, cursor: undefined };
			void motion.overlap((ctx) => read.point({ x: cursor[0], y: cursor[1] }, ctx));
		} else {
			pending.current = {};
		}
		const { cursor: left, shape: still } = pending.current;
		if (left !== undefined || still !== undefined) schedule();
	});
	const schedule = useCallback(() => {
		if (flushing.current === undefined) flushing.current = setTimeout(flush, MOTION_MS);
	}, []);
	useEffect(() => () => clearTimeout(flushing.current), []);
	/** The cursor is at `at` on the board. */
	const pointAt = useCallback(
		(at: BoardPoint) => {
			pending.current = { ...pending.current, cursor: at };
			schedule();
		},
		[schedule],
	);
	/** Stroke `item` in `style` goes on through `points` (board coordinates), shown to the others as it is drawn. */
	const strokeTo = useCallback(
		(item: ItemId, style: ItemStyle, points: readonly BoardPoint[]) => {
			const stroke = pending.current.stroke;
			const flat = points.flat();
			pending.current = {
				cursor: points.at(-1),
				stroke:
					stroke !== undefined && stroke.item === item
						? { ...stroke, points: [...stroke.points, ...flat] }
						: { item, style, points: flat },
			};
			schedule();
		},
		[schedule],
	);
	/**
	 * Text `item` as it stands while it is written, shown to the others as it is typed (in place of its row, for one on
	 * the board already): its words, box and look.
	 */
	const shapeTo = useCallback(
		(item: NewItem) => {
			pending.current = { ...pending.current, shape: item };
			schedule();
		},
		[schedule],
	);
	/** Stroke or text `item` is done (`end`, its row on its way) or dropped (`cancel`). */
	const strokeDone = useCallback(
		(item: ItemId, how: "end" | "cancel") => {
			const draw = props.draw;
			if (draw === undefined) return;
			// Its last points or words first, so the others' copy is whole until the row replaces it.
			clearTimeout(flushing.current);
			flush();
			if (pending.current.shape !== undefined) flush();
			void motion.overlap((ctx) => draw.sketch({ kind: how, item }, ctx));
		},
		[props.draw, motion],
	);
	// Who is here: one entry per person or agent, the view's own person first.
	const present = useMemo((): Present[] => {
		const seen = new Map<string, Present>();
		for (const viewer of here) {
			const key = keyOf(viewer.by);
			if (seen.has(key) && key !== myKey) continue;
			seen.set(key, { key, name: viewer.name, color: colorOf(key), me: key === myKey });
		}
		return [...seen.values()].sort((a, b) => Number(b.me) - Number(a.me));
	}, [here, myKey]);
	// The others: everyone here but this view's person, with what their events say, cursors from `here` while none
	// was heard.
	const others = useMemo((): Other[] => {
		const byKey = new Map<string, Other>();
		for (const viewer of here) {
			const key = keyOf(viewer.by);
			if (key === myKey || byKey.has(key)) continue;
			const cursor = viewer.cursor === null ? undefined : ([viewer.cursor.x, viewer.cursor.y] as const);
			byKey.set(key, {
				key,
				name: viewer.name,
				color: colorOf(key),
				cursor,
				viewport: viewer.viewport,
				strokes: [],
				shapes: [],
			});
		}
		for (const [key, one] of heard) {
			const known = byKey.get(key);
			if (known === undefined) continue;
			byKey.set(key, {
				...known,
				cursor: one.cursor ?? known.cursor,
				strokes: [...one.strokes].map(([item, stroke]) => ({ item, ...stroke })),
				shapes: [...one.shapes.values()],
			});
		}
		return [...byKey.values()];
	}, [here, heard, myKey]);
	return { present, others, pointAt, strokeTo, shapeTo, strokeDone };
}

/** What another's events said last: its cursor, its strokes in progress, and when. */
type Heard = {
	readonly cursor: BoardPoint | undefined;
	readonly strokes: ReadonlyMap<ItemId, { readonly style: ItemStyle; readonly points: readonly number[] }>;
	readonly shapes: ReadonlyMap<ItemId, NewItem>;
	readonly at: number;
};

/** `now` with `motion` from `key` taken in. */
export function heardWith(now: ReadonlyMap<string, Heard>, key: string, motion: Motion): ReadonlyMap<string, Heard> {
	const was = now.get(key) ?? { cursor: undefined, strokes: new Map(), shapes: new Map(), at: 0 };
	const strokes = new Map(was.strokes);
	const shapes = new Map(was.shapes);
	let cursor = was.cursor;
	switch (motion.kind) {
		case "cursor":
			cursor = [motion.x, motion.y];
			break;
		case "stroke": {
			const before = strokes.get(motion.item);
			strokes.set(motion.item, {
				style: motion.style,
				points: before === undefined ? motion.points : [...before.points, ...motion.points],
			});
			const last = motion.points.length >= 2 ? motion.points.slice(-2) : undefined;
			if (last !== undefined) cursor = [last[0]!, last[1]!];
			break;
		}
		case "shape":
			shapes.set(motion.item.id, motion.item);
			cursor = [motion.item.x, motion.item.y];
			break;
		case "end":
		case "cancel":
			strokes.delete(motion.item);
			shapes.delete(motion.item);
			break;
		default:
			return now;
	}
	const next = new Map(now);
	next.set(key, { cursor, strokes, shapes, at: Date.now() });
	return next;
}
