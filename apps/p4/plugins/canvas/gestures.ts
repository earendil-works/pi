// What the person's pointer does on a board (`useGestures`): one finger, a pen or a mouse uses the tool (a pen stroke,
// the eraser, a text); two fingers pan and pinch; a mouse's middle button or Space held pans; the
// wheel pans and Ctrl/⌘ with it (a trackpad's pinch) zooms about the pointer, the page itself never zooming
// (`onWheel` is the view's own listener, not a passive one). A stroke shows as it is drawn and is added on release, the
// eraser fades what it passes over and erases it on release, each one undo entry (`onDone`); a gesture the browser
// cancels (a touch taken over by the system) commits nothing. The cursor and the stroke being drawn go to the others as
// they move (`onPoint`, `onStroke`, `onStrokeCancel`: `live.ts`).

import { type PointerEvent, useRef, useState } from "react";
import { boardPoint, type Camera, panned, zoomedAt } from "./camera.ts";
import type { Tool } from "./commands.ts";
import { type Item, type ItemId, type ItemStyle, type NewItem, STROKE_POINTS_MAX } from "./contract.ts";
import { newItemOf } from "./drawn.ts";
import { type BoardPoint, touches } from "./geometry.ts";
import type { UndoEntry } from "./undo.ts";

/** What a gesture needs: the tool and look picked, the board's items, the camera, and its outlets. */
export type GestureInputs = {
	readonly tool: Tool;
	readonly style: ItemStyle;
	readonly items: readonly Item[];
	readonly camera: Camera;
	readonly setCamera: (next: (camera: Camera) => Camera) => void;
	/** Whether the person may draw (Draw): without it every press pans. */
	readonly drawing: boolean;
	/** Whether Space is held: a press pans whatever the tool. */
	readonly panning: boolean;
	/** A finished gesture: the entry that takes it back, already applied by its call. */
	readonly onDone: (entry: UndoEntry) => void;
	/** Whether a text's field is open: a press then only closes it (its blur commits it), opening nothing new. */
	readonly writing: boolean;
	/** A press with the text tool: edit text `item`, or write a new one at `at`. */
	readonly onText: (at: BoardPoint, item: Item | undefined) => void;
	/** The cursor is at `at` on the board, no stroke going on. */
	readonly onPoint: (at: BoardPoint) => void;
	/** Stroke `item` goes on through `points`, the first of them starting it. */
	readonly onStroke: (item: ItemId, style: ItemStyle, points: readonly BoardPoint[]) => void;
	/** Stroke `item` was dropped (the browser took the touch): the others drop it too. */
	readonly onStrokeCancel: (item: ItemId) => void;
};

/** What shows while a gesture goes on: the stroke being drawn, what the eraser passes over, whether the board pans. */
export type GestureState = {
	/** The pen's stroke being drawn: past `STROKE_POINTS_MAX` points, its parts so far, each one item. */
	readonly drafts: readonly NewItem[];
	readonly erasing: ReadonlySet<ItemId>;
	readonly grabbing: boolean;
};

/** The surface's handlers. */
export type GestureHandlers = {
	readonly onPointerDown: (event: PointerEvent<Element>) => void;
	readonly onPointerMove: (event: PointerEvent<Element>) => void;
	readonly onPointerUp: (event: PointerEvent<Element>) => void;
	readonly onPointerCancel: (event: PointerEvent<Element>) => void;
};

/** How close a press must be to an item to touch it, in screen pixels. */
const TOUCH_PIXELS = 6;

/** The least move, in screen pixels, that adds a point to a stroke. */
const STEP_PIXELS = 2;

/** What one pointer is doing. */
type Doing =
	| { readonly kind: "stroke"; readonly id: ItemId; points: BoardPoint[] }
	| { readonly kind: "erase"; readonly touched: Set<ItemId> }
	| { readonly kind: "pan"; last: BoardPoint }
	| { readonly kind: "pinch"; readonly distance: number; readonly middle: BoardPoint; readonly camera: Camera };

/** Nothing going on. */
const IDLE: GestureState = { drafts: [], erasing: new Set(), grabbing: false };

/** The pointer gestures over a board, as `inputs` says (see the file's head). */
export function useGestures(inputs: GestureInputs): {
	state: GestureState;
	handlers: GestureHandlers;
	onWheel: (event: WheelEvent, box: DOMRect) => void;
} {
	const [state, setState] = useState<GestureState>(IDLE);
	const doing = useRef<Doing | undefined>(undefined);
	// Where each pointer down on the surface is, in screen pixels: two touches pinch.
	const pointers = useRef(new Map<number, BoardPoint>());
	const screenOf = (event: PointerEvent<Element>): BoardPoint => {
		const box = event.currentTarget.getBoundingClientRect();
		return [event.clientX - box.left, event.clientY - box.top];
	};
	const boardOf = (event: PointerEvent<Element>) => boardPoint(inputs.camera, screenOf(event));
	const tolerance = () => TOUCH_PIXELS / inputs.camera.zoom;
	const begin = (event: PointerEvent<Element>, at: BoardPoint): Doing | undefined => {
		const { tool, drawing } = inputs;
		if (event.button === 1 || inputs.panning || !drawing) {
			setState({ ...IDLE, grabbing: true });
			return { kind: "pan", last: screenOf(event) };
		}
		switch (tool) {
			case "pen": {
				const draft = strokes([at], inputs.style)[0]!;
				setState({ ...IDLE, drafts: [draft] });
				inputs.onStroke(draft.id, inputs.style, [at]);
				return { kind: "stroke", id: draft.id, points: [at] };
			}
			case "eraser": {
				const touched = new Set(inputs.items.filter((item) => touches(item, at, tolerance())).map(({ id }) => id));
				setState({ ...IDLE, erasing: new Set(touched) });
				return { kind: "erase", touched };
			}
			case "text": {
				// A field open: this press's default (focus moving off it) commits it; a new one waits for the next press,
				// so one text's words never land in another.
				if (inputs.writing) return undefined;
				// The press's own default (the browser moving focus to where it was) would take focus straight back off
				// the field it opens, and a field left empty closes.
				event.preventDefault();
				const hit = [...inputs.items].reverse().find((item) => touches(item, at, tolerance()));
				inputs.onText(at, hit?.body.kind === "text" ? hit : undefined);
				return undefined;
			}
		}
	};
	const move = (now: Doing, event: PointerEvent<Element>) => {
		switch (now.kind) {
			case "stroke": {
				const at = boardOf(event);
				const last = now.points.at(-1)!;
				if (Math.hypot(at[0] - last[0], at[1] - last[1]) * inputs.camera.zoom < STEP_PIXELS) return;
				now.points.push(at);
				setState({ ...IDLE, drafts: strokes(now.points, inputs.style, now.id) });
				inputs.onStroke(now.id, inputs.style, [at]);
				return;
			}
			case "erase": {
				const at = boardOf(event);
				for (const item of inputs.items) if (touches(item, at, tolerance())) now.touched.add(item.id);
				setState({ ...IDLE, erasing: new Set(now.touched) });
				return;
			}
			case "pan": {
				const screen = screenOf(event);
				inputs.setCamera((camera) => panned(camera, screen[0] - now.last[0], screen[1] - now.last[1]));
				now.last = screen;
				return;
			}
			case "pinch":
				return;
		}
	};
	const finish = (now: Doing) => {
		switch (now.kind) {
			case "stroke":
				inputs.onDone({ kind: "add", items: strokes(now.points, inputs.style, now.id) });
				return;
			case "erase": {
				const gone = inputs.items.filter((item) => now.touched.has(item.id)).map(asNew);
				if (gone.length > 0) inputs.onDone({ kind: "erase", items: gone });
				return;
			}
			default:
				return;
		}
	};
	const end = () => {
		doing.current = undefined;
		setState(IDLE);
	};
	const handlers: GestureHandlers = {
		onPointerDown: (event) => {
			pointers.current.set(event.pointerId, screenOf(event));
			event.currentTarget.setPointerCapture?.(event.pointerId);
			if (pointers.current.size === 2) {
				// A second finger: whatever the first began is dropped, and the two pinch.
				const was = doing.current;
				if (was?.kind === "stroke") inputs.onStrokeCancel(was.id);
				const [a, b] = [...pointers.current.values()] as [BoardPoint, BoardPoint];
				doing.current = { kind: "pinch", distance: distance(a, b), middle: middleOf(a, b), camera: inputs.camera };
				setState(IDLE);
				return;
			}
			if (pointers.current.size > 2) return;
			doing.current = begin(event, boardOf(event));
		},
		onPointerMove: (event) => {
			if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, screenOf(event));
			const now = doing.current;
			if (now === undefined || now.kind === "pan" || now.kind === "erase") inputs.onPoint(boardOf(event));
			if (now === undefined) return;
			if (now.kind === "pinch" && pointers.current.size === 2) {
				const [a, b] = [...pointers.current.values()] as [BoardPoint, BoardPoint];
				const middle = middleOf(a, b);
				const scaled = zoomedAt(now.camera, distance(a, b) / now.distance, now.middle);
				inputs.setCamera(() => panned(scaled, middle[0] - now.middle[0], middle[1] - now.middle[1]));
				return;
			}
			move(now, event);
		},
		onPointerUp: (event) => {
			pointers.current.delete(event.pointerId);
			const now = doing.current;
			if (now !== undefined && now.kind !== "pinch") finish(now);
			if (pointers.current.size === 0 || now?.kind !== "pinch") end();
		},
		onPointerCancel: (event) => {
			pointers.current.delete(event.pointerId);
			const now = doing.current;
			if (now?.kind === "stroke") inputs.onStrokeCancel(now.id);
			end();
		},
	};
	/** The wheel over the board, from the view's own listener (so it may keep the page from zooming). */
	const onWheel = (event: WheelEvent, box: DOMRect) => {
		const point: BoardPoint = [event.clientX - box.left, event.clientY - box.top];
		if (event.ctrlKey || event.metaKey) {
			inputs.setCamera((camera) => zoomedAt(camera, Math.exp(-event.deltaY * 0.01), point));
		} else {
			inputs.setCamera((camera) => panned(camera, -event.deltaX, -event.deltaY));
		}
	};
	return { state, handlers, onWheel };
}

/**
 * The pen strokes through board points `points` in `style`: cut into strokes of `STROKE_POINTS_MAX` points (each the
 * next starting where the last ended), each as the agent's tools make one (`drawn.ts`); the first takes id `id` when
 * given (the stroke the others saw drawn).
 */
export function strokes(points: readonly BoardPoint[], style: ItemStyle, id?: ItemId): NewItem[] {
	const look = { color: style.color, stroke: style.stroke };
	const made: NewItem[] = [];
	for (let start = 0; start < points.length; start += STROKE_POINTS_MAX - 1) {
		const part = points.slice(start, start + STROKE_POINTS_MAX);
		const flat = part.length === 1 ? [...part[0]!, ...part[0]!] : part.flat();
		const one = newItemOf({ kind: "pencil", points: flat, ...look });
		made.push(made.length === 0 && id !== undefined ? { ...one, id } : one);
		if (start + STROKE_POINTS_MAX >= points.length) break;
	}
	return made;
}

/** `item` as an item to add back: its id, box, look and body. */
export function asNew({ id, x, y, w, h, rotation, style, body }: Item | NewItem): NewItem {
	return { id, x, y, w, h, rotation, style, body };
}

/** How far apart two screen points are. */
function distance(a: BoardPoint, b: BoardPoint): number {
	return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** The point halfway between two screen points. */
function middleOf(a: BoardPoint, b: BoardPoint): BoardPoint {
	return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
