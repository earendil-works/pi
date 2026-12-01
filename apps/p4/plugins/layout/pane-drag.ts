// Drags onto pane layouts (target §21, "The pane grid"): where a point falls (`dropAt`: the innermost layout under it
// and the place on its own groups, never a group of a layout nested inside it), each layout's drop zone, found by its
// root element, and a drag from outside any layout (`startPaneDrag`: a Super Admin tree node) that the layout under the
// pointer previews and takes if its host accepts outside drops. Pointer events, so mouse, pen and touch alike;
// Escape cancels.

import type { PaneDropAt } from "./contract.web.ts";
import type { PaneEdge } from "./tree.ts";

/** What a component outside a layout drags onto one: a target, by its key (a Super Admin tab's). */
export type PaneDrop = { readonly kind: "target"; readonly key: string };

/** Where a dragged pane would drop on a layout: into a group's tab bar at an index, or on its body's edge or middle. */
export type DropTarget =
	| { readonly kind: "tabs"; readonly group: string; readonly index: number }
	| { readonly kind: "body"; readonly group: string; readonly edge: PaneEdge | "center" };

/** What a drag shows while it moves: its title, beside the pointer. */
export type Ghost = { readonly title: string; readonly x: number; readonly y: number };

/** A layout's side of outside drags: its preview of one passing over it, and its drop (none: it takes none). */
export type DropZone = {
	readonly preview: (target: DropTarget | undefined, ghost: Ghost | undefined) => void;
	readonly external: ((at: PaneDropAt, drop: PaneDrop) => void) | undefined;
};

/** Each mounted layout's zone, by its root element. */
const zones = new WeakMap<Element, DropZone>();

/** Registers `root`'s drop zone while the layout is mounted; answers its removal. */
export function registerZone(root: Element, zone: DropZone): () => void {
	zones.set(root, zone);
	return () => zones.delete(root);
}

/** How close to a body's edge (a share of its size) a drop splits there. */
const EDGE = 0.25;

/**
 * Where (`x`, `y`) falls: the innermost layout's root under it, and the place on one of that layout's own groups (none
 * where the point is on the layout but no group of its own, as over a nested layout's).
 */
export function dropAt(
	x: number,
	y: number,
): { readonly root: Element; readonly target: DropTarget | undefined } | undefined {
	const element = document.elementFromPoint(x, y);
	const root = element?.closest("[data-pane-layout]");
	if (element === null || element === undefined || root === null || root === undefined) return undefined;
	const group = element.closest<HTMLElement>("[data-pane-group]");
	const id = group?.dataset.paneGroup;
	if (group === null || id === undefined || group.closest("[data-pane-layout]") !== root)
		return { root, target: undefined };
	const bar = element.closest("[data-pane-tabs]");
	if (bar !== null) {
		const tabs = [...bar.querySelectorAll("[data-pane-tab]")];
		const index = tabs.findIndex((tab) => {
			const box = tab.getBoundingClientRect();
			return x < box.left + box.width / 2;
		});
		return { root, target: { kind: "tabs", group: id, index: index === -1 ? tabs.length : index } };
	}
	const body = group.querySelector("[data-pane-body]")?.getBoundingClientRect();
	if (body === undefined) return { root, target: undefined };
	const across = (x - body.left) / body.width;
	const down = (y - body.top) / body.height;
	const edges: readonly (readonly [PaneEdge, number])[] = [
		["left", across],
		["right", 1 - across],
		["top", down],
		["bottom", 1 - down],
	];
	const [edge, distance] = [...edges].sort((a, b) => a[1] - b[1])[0]!;
	return { root, target: { kind: "body", group: id, edge: distance < EDGE ? edge : "center" } };
}

/** How far (px) a pointer moves before it drags. */
export const DRAG_START = 6;

/**
 * Follows a pointer drag begun by `event` (its button pressed): `moved` with each position once it passed `DRAG_START`,
 * then `ended` with the last one, or with `undefined` when it was cancelled (Escape, the browser taking the pointer).
 * Captured at the window: a pane's own handlers (a canvas drawing) may stop the pointer's events bubbling.
 */
export function followDrag(
	event: { readonly pointerId: number; readonly clientX: number; readonly clientY: number },
	moved: (x: number, y: number) => void,
	ended: (at: { readonly x: number; readonly y: number } | undefined) => void,
): void {
	const { pointerId, clientX, clientY } = event;
	let dragging = false;
	const move = (next: PointerEvent) => {
		if (next.pointerId !== pointerId) return;
		if (!dragging && Math.hypot(next.clientX - clientX, next.clientY - clientY) < DRAG_START) return;
		dragging = true;
		moved(next.clientX, next.clientY);
	};
	const stop = (at: { readonly x: number; readonly y: number } | undefined) => {
		removeEventListener("pointermove", move, true);
		removeEventListener("pointerup", up, true);
		removeEventListener("pointercancel", cancel, true);
		removeEventListener("keydown", key, true);
		ended(dragging ? at : undefined);
	};
	const up = (next: PointerEvent) => {
		if (next.pointerId === pointerId) stop({ x: next.clientX, y: next.clientY });
	};
	const cancel = (next: PointerEvent) => {
		if (next.pointerId === pointerId) stop(undefined);
	};
	const key = (next: KeyboardEvent) => {
		if (next.key === "Escape") stop(undefined);
	};
	addEventListener("pointermove", move, true);
	addEventListener("pointerup", up, true);
	addEventListener("pointercancel", cancel, true);
	addEventListener("keydown", key, true);
}

/**
 * Starts dragging `drop` (titled `title`) from outside any layout: the layout under the pointer previews it where its
 * host takes outside drops, and takes it on release, at a group's edge or middle (a tab bar counts as the middle).
 */
export function startPaneDrag(
	drop: PaneDrop,
	title: string,
	event: { readonly pointerId: number; readonly clientX: number; readonly clientY: number },
): void {
	let shown: DropZone | undefined;
	const show = (zone: DropZone | undefined, target: DropTarget | undefined, ghost: Ghost | undefined) => {
		if (shown !== undefined && shown !== zone) shown.preview(undefined, undefined);
		shown = zone;
		zone?.preview(target, ghost);
	};
	const accepting = (x: number, y: number) => {
		const hit = dropAt(x, y);
		const zone = hit === undefined ? undefined : zones.get(hit.root);
		return zone?.external === undefined ? undefined : { zone, target: hit?.target };
	};
	followDrag(
		event,
		(x, y) => {
			const over = accepting(x, y);
			show(over?.zone, over?.target, over === undefined ? undefined : { title, x, y });
		},
		(at) => {
			const over = at === undefined ? undefined : accepting(at.x, at.y);
			show(undefined, undefined, undefined);
			const target = over?.target;
			if (over === undefined || target === undefined) return;
			over.zone.external?.({ group: target.group, edge: target.kind === "tabs" ? "center" : target.edge }, drop);
		},
	);
}
