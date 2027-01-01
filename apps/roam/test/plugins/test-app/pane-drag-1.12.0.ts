// 1.12.0's own `plugins/layout/pane-drag.ts`, as a plugin pinned at it carries it: its `startPaneDrag` meets today's pane
// layout in the DOM alone (the events' names and details, the `data-pane-*` attributes), so this app's drags hold that the
// layout goes on taking them. Never edited.

import type { PaneDropAt, PaneEdge, PaneGroupId, PaneId } from "@earendil-works/pi-roam/v1/web/layout";
import type { ComponentType } from "react";

/** What a component outside a layout drags onto one: a target, by its key (a tab's). */
export type PaneDrop = { readonly kind: "target"; readonly key: string };

/**
 * Where a dragged pane would drop on a layout: into a group's tab bar before a tab drawn there (`null`: after the
 * last), or on its body's edge or middle.
 */
export type DropTarget =
	| { readonly kind: "tabs"; readonly paneGroup: PaneGroupId; readonly before: PaneId | null }
	| { readonly kind: "body"; readonly paneGroup: PaneGroupId; readonly edge: PaneEdge | "center" };

/** What a drag shows while it moves: its pane's icon (none from outside a layout) and title, beside the pointer. */
export type Ghost = {
	readonly title: string;
	readonly icon?: ComponentType;
	readonly x: number;
	readonly y: number;
};

/**
 * The events an outside drag sends a layout's root (the layout's code and the dragging code may be two copies of this
 * module, the page base's and the layout plugin's, so they meet in the DOM, never in a module's state): its preview
 * as it passes over (`PREVIEW`, `undefined` when it leaves), and its drop (`DROP`). A root takes outside drops while it
 * carries `ACCEPTS`.
 */
export const PREVIEW = "pi-roam:pane-preview";

/** See `PREVIEW`. */
export const DROP = "pi-roam:pane-drop";

/** See `PREVIEW`. */
export const ACCEPTS = "data-pane-drops";

/** What `PREVIEW` carries: the drag over the layout, or `passing: undefined` when it left. */
export type Preview = {
	readonly passing: { readonly target: DropTarget | undefined; readonly ghost: Ghost } | undefined;
};

/** What `DROP` carries. */
export type Dropped = { readonly at: PaneDropAt; readonly drop: PaneDrop };

/** How close to a body's edge (a share of its size) a drop splits there. */
const EDGE = 0.25;

/**
 * Where (`x`, `y`) falls: the innermost layout's root under it, and the place on one of that layout's own groups (none
 * where the point is on the layout but no group of its own, as over a nested layout's): where a layout's own tab may
 * drop.
 */
export function dropAt(
	x: number,
	y: number,
): { readonly root: Element; readonly target: DropTarget | undefined } | undefined {
	const element = document.elementFromPoint(x, y);
	const root = element?.closest("[data-pane-layout]");
	if (element === null || element === undefined || root === null || root === undefined) return undefined;
	const group = element.closest<HTMLElement>("[data-pane-group]");
	return { root, target: group?.closest("[data-pane-layout]") === root ? targetOn(group, element, x, y) : undefined };
}

/**
 * Where (`x`, `y`) falls for a drag from outside any layout: the innermost layout under it that takes outside drops
 * (`accepts`), and the place on the group of that layout the point is in, a nested layout inside it counting as that
 * group's body.
 */
function outsideDropAt(
	x: number,
	y: number,
): { readonly root: Element; readonly target: DropTarget | undefined } | undefined {
	const element = document.elementFromPoint(x, y);
	for (
		let root = element?.closest("[data-pane-layout]");
		root !== null && root !== undefined;
		root = root.parentElement?.closest("[data-pane-layout]")
	) {
		if (!root.hasAttribute(ACCEPTS)) continue;
		let group = element!.closest<HTMLElement>("[data-pane-group]");
		while (group !== null && group.closest("[data-pane-layout]") !== root)
			group = group.parentElement?.closest<HTMLElement>("[data-pane-group]") ?? null;
		return { root, target: group === null ? undefined : targetOn(group, element!, x, y) };
	}
	return undefined;
}

/**
 * The place (`x`, `y`) names on `group`: its own tab bar before the first drawn tab whose middle is right of the point
 * (by that tab's pane: the drawn tabs are the host's listed ones, not the tree's), else its own body's edge or middle.
 */
function targetOn(group: HTMLElement, element: Element, x: number, y: number): DropTarget | undefined {
	// The group's element carries its id (`data-pane-group`, the layout's own): read back as one here.
	const paneGroup = group.dataset.paneGroup as PaneGroupId | undefined;
	if (paneGroup === undefined) return undefined;
	const bar = element.closest("[data-pane-tabs]");
	if (bar !== null && bar.closest("[data-pane-group]") === group) {
		const before = [...bar.querySelectorAll<HTMLElement>("[data-pane-tab]")].find((tab) => {
			const box = tab.getBoundingClientRect();
			return x < box.left + box.width / 2;
		});
		// A tab's element carries its pane's id (`data-pane-tab`): read back as one here.
		return { kind: "tabs", paneGroup, before: (before?.dataset.paneTab as PaneId | undefined) ?? null };
	}
	const body = group.querySelector(":scope > [data-pane-body]")?.getBoundingClientRect();
	if (body === undefined) return undefined;
	const across = (x - body.left) / body.width;
	const down = (y - body.top) / body.height;
	const edges: readonly (readonly [PaneEdge, number])[] = [
		["left", across],
		["right", 1 - across],
		["top", down],
		["bottom", 1 - down],
	];
	const [edge, distance] = [...edges].sort((a, b) => a[1] - b[1])[0]!;
	return { kind: "body", paneGroup, edge: distance < EDGE ? edge : "center" };
}

/** How far (px) a pointer moves before it drags. */
export const DRAG_START = 6;

/** The press a drag begins with: its pointer, where it was, and the element it was on. */
export type DragPress = {
	readonly pointerId: number;
	readonly clientX: number;
	readonly clientY: number;
	readonly currentTarget: Element;
};

/**
 * Follows a pointer drag begun by `event` (its button pressed): `moved` with each position once it passed `DRAG_START`,
 * then `ended` with the last one, or with `undefined` when it was cancelled (Escape, the browser taking the pointer).
 * The pointer is captured by the pressed element: without it a frame under the pointer (a widget's, a page's) takes its
 * moves and its release, and the drag never ends. Listened to at the window: a pane's own handlers (a canvas drawing)
 * may stop the pointer's events bubbling. Answers its detach: the drag stops listening and calls nothing more (the
 * layout that began it unmounted).
 */
export function followDrag(
	event: DragPress,
	moved: (x: number, y: number) => void,
	ended: (at: { readonly x: number; readonly y: number } | undefined) => void,
): () => void {
	const { pointerId, clientX, clientY, currentTarget } = event;
	currentTarget.setPointerCapture(pointerId);
	let dragging = false;
	const move = (next: PointerEvent) => {
		if (next.pointerId !== pointerId) return;
		if (!dragging && Math.hypot(next.clientX - clientX, next.clientY - clientY) < DRAG_START) return;
		dragging = true;
		moved(next.clientX, next.clientY);
	};
	const detach = () => {
		window.removeEventListener("pointermove", move, true);
		window.removeEventListener("pointerup", up, true);
		window.removeEventListener("pointercancel", cancel, true);
		window.removeEventListener("keydown", key, true);
	};
	const stop = (at: { readonly x: number; readonly y: number } | undefined) => {
		detach();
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
	window.addEventListener("pointermove", move, true);
	window.addEventListener("pointerup", up, true);
	window.addEventListener("pointercancel", cancel, true);
	window.addEventListener("keydown", key, true);
	return detach;
}

/**
 * Swallows the click a pointer's release makes on `source` (a tab a drag began on, its click its press's show): the
 * next pointer click (`detail` above 0: a keyboard's activation has 0) on it or inside it, and none after its next
 * pointer press, which begins a click of its own. Heard on `source` itself, never the window: a drag released away
 * from it leaves its listeners on it, gone with it, and nothing else keeps it or this code.
 */
export function swallowClick(source: Element): void {
	const done = () => {
		source.removeEventListener("click", click, true);
		source.removeEventListener("pointerdown", done, true);
	};
	const click = (event: Event) => {
		// A click is a `MouseEvent`; an element's own listener is typed with plain `Event`.
		if ((event as MouseEvent).detail === 0) return;
		event.preventDefault();
		event.stopPropagation();
		done();
	};
	source.addEventListener("click", click, true);
	source.addEventListener("pointerdown", done, true);
}

/**
 * Starts dragging `drop` (titled `title`) from outside any layout: the layout under the pointer previews it where its
 * host takes outside drops, and takes it on release, at a group's edge or middle (a tab bar counts as the middle).
 */
export function startPaneDrag(drop: PaneDrop, title: string, event: DragPress): void {
	let shown: Element | undefined;
	const show = (root: Element | undefined, passing: Preview["passing"]) => {
		if (shown !== undefined && shown !== root) {
			shown.dispatchEvent(new CustomEvent<Preview>(PREVIEW, { detail: { passing: undefined } }));
		}
		shown = root;
		root?.dispatchEvent(new CustomEvent<Preview>(PREVIEW, { detail: { passing } }));
	};
	followDrag(
		event,
		(x, y) => {
			const over = outsideDropAt(x, y);
			show(over?.root, over === undefined ? undefined : { target: over.target, ghost: { title, x, y } });
		},
		(at) => {
			const over = at === undefined ? undefined : outsideDropAt(at.x, at.y);
			show(undefined, undefined);
			const target = over?.target;
			if (over === undefined || target === undefined) return;
			const dropped: Dropped = {
				at: { paneGroup: target.paneGroup, edge: target.kind === "tabs" ? "center" : target.edge },
				drop,
			};
			over.root.dispatchEvent(new CustomEvent<Dropped>(DROP, { detail: dropped }));
		},
	);
}
