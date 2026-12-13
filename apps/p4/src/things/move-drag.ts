// Dragging a workspace onto another (target §8 "Moving a workspace", §21): the drag source and drop target helper,
// shared through `/v1/web` so every app that drags workspace rows (later the coding rail) drags
// alike, beside the layout plugin's `startPaneDrag`. One hook per tree (`useWorkspaceDrag`): its rows spread
// `source(item)` and `target(target)` on their elements; a drag starts once the pointer moved a few pixels with its
// button down (pointer events: mouse and pen; the phone moves through Move to), a target under the pointer is
// highlighted when the move is allowed there (Move there, it holds workspaces,
// neither the dragged workspace nor below it), a target hovered for a while asks to open (`onHover`: a tree expands
// it), Escape cancels, and a release over an allowed target calls `onDrop` (the app calls `useMoveDrop`'s `drop`). Its
// state is the hook's: no module state.

import type { KindName, WorkspaceId } from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
import { type PointerEvent, useCallback, useMemo, useRef, useState } from "react";
import { ThingKindsView } from "./kinds-view.ts";
import { mayGo } from "./move-read.ts";

/** A dragged workspace: the one it is right below, its id, workspace kind and name as the row shows it. */
export type DraggedWorkspace = {
	readonly parent: WorkspaceId;
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
};

/** A drop target: a workspace, its kind and name, its path of ids from the root (itself last), and Move there. */
export type WorkspaceDropTarget = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
	readonly path: readonly string[];
	readonly move: boolean;
	/** Hovered while dragging for `HOVER_MS`: a tree opens it. */
	readonly onHover?: () => void;
};

/** What a row spreads on its element. */
export type DragProps = {
	readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
	/** A target's element registered while mounted (not while rendering): what a hit-test under the pointer finds. */
	readonly ref?: (element: HTMLElement | null) => void;
	readonly "data-things-drop-target"?: string;
	readonly "data-things-drop"?: "allowed" | "refused";
	readonly "data-things-drop-over"?: "";
};

/** A tree's drags (see the file's head). */
export type WorkspaceDrag = {
	/** The workspace dragged now, if any. */
	readonly dragging: DraggedWorkspace | undefined;
	/** The props of a row that can be dragged. */
	source(item: DraggedWorkspace): DragProps;
	/** The props of a row that a workspace can be dropped on. */
	target(target: WorkspaceDropTarget): DragProps;
};

/** How far the pointer moves with its button down before it drags, in CSS pixels. */
const DRAG_START = 5;

/** How long a target is hovered before it asks to open, in ms. */
const HOVER_MS = 600;

/** The drags of one tree: `onDrop` takes an allowed drop (see the file's head). */
export function useWorkspaceDrag(onDrop: (item: DraggedWorkspace, target: WorkspaceDropTarget) => void): WorkspaceDrag {
	const hold = useHeld(ThingKindsView, {}, WORKSPACE_KINDS);
	const kinds = hold.kind === "ready" ? hold.held.data.workspaceKinds : undefined;
	const [dragging, setDragging] = useState<DraggedWorkspace | undefined>(undefined);
	const [over, setOver] = useState<string | undefined>(undefined);
	// The mounted targets, by workspace: what the element under the pointer names. Each element registers its own in
	// its ref (as committed, so a row that doesn't render again keeps its entry) and takes it out when it unmounts.
	const targets = useRef(new Map<string, WorkspaceDropTarget>());
	const dropped = useRef(onDrop);
	dropped.current = onDrop;
	const allowed = useCallback(
		(item: DraggedWorkspace, target: WorkspaceDropTarget) =>
			kinds !== undefined && mayGo(kinds, item, target) && !target.path.includes(item.workspace),
		[kinds],
	);
	// `start`, `source` and `target` change only with what they read, so rows memoized on the drag hold while nothing
	// changed; a row that renders gets a new `ref`, which registers its new target object.
	const start = useCallback(
		(item: DraggedWorkspace, event: PointerEvent<HTMLElement>) => {
			if (event.button !== 0 || event.pointerType === "touch") return;
			const { pointerId, clientX, clientY } = event;
			let moving = false;
			let at: WorkspaceDropTarget | undefined;
			let hover: ReturnType<typeof setTimeout> | undefined;
			const targetAt = (x: number, y: number) => {
				const element = document.elementFromPoint(x, y)?.closest("[data-things-drop-target]");
				const target = targets.current.get(element?.getAttribute("data-things-drop-target") ?? "");
				return target !== undefined && allowed(item, target) ? target : undefined;
			};
			const move = (next: globalThis.PointerEvent) => {
				if (next.pointerId !== pointerId) return;
				if (!moving && Math.hypot(next.clientX - clientX, next.clientY - clientY) < DRAG_START) return;
				if (!moving) {
					moving = true;
					setDragging(item);
				}
				const target = targetAt(next.clientX, next.clientY);
				if (target?.workspace === at?.workspace) return;
				at = target;
				setOver(target?.workspace);
				clearTimeout(hover);
				if (target?.onHover !== undefined) hover = setTimeout(target.onHover, HOVER_MS);
			};
			const stop = (drop: boolean) => {
				removeEventListener("pointermove", move, true);
				removeEventListener("pointerup", up, true);
				removeEventListener("pointercancel", cancel, true);
				removeEventListener("keydown", key, true);
				clearTimeout(hover);
				setDragging(undefined);
				setOver(undefined);
				if (!moving) return;
				// The release that ends a drag is no click on what it ends over.
				addEventListener("click", swallow, { capture: true, once: true });
				if (drop && at !== undefined) dropped.current(item, at);
			};
			const up = (next: globalThis.PointerEvent) => {
				if (next.pointerId !== pointerId) return;
				// Where it is released, hit-tested now: one coalesced move may have carried it there from the source.
				if (moving) at = targetAt(next.clientX, next.clientY);
				stop(true);
			};
			const cancel = (next: globalThis.PointerEvent) => {
				if (next.pointerId === pointerId) stop(false);
			};
			const key = (next: KeyboardEvent) => {
				if (next.key === "Escape") stop(false);
			};
			addEventListener("pointermove", move, true);
			addEventListener("pointerup", up, true);
			addEventListener("pointercancel", cancel, true);
			addEventListener("keydown", key, true);
		},
		[allowed],
	);
	const source = useCallback(
		(item: DraggedWorkspace): DragProps => ({ onPointerDown: (event) => start(item, event) }),
		[start],
	);
	const target = useCallback(
		(target: WorkspaceDropTarget): DragProps => {
			const ref = (element: HTMLElement | null) => {
				if (element !== null) targets.current.set(target.workspace, target);
				else if (targets.current.get(target.workspace) === target) targets.current.delete(target.workspace);
			};
			if (dragging === undefined) return { "data-things-drop-target": target.workspace, ref };
			return {
				"data-things-drop-target": target.workspace,
				"data-things-drop": allowed(dragging, target) ? "allowed" : "refused",
				...(over === target.workspace ? { "data-things-drop-over": "" as const } : {}),
				ref,
			};
		},
		[dragging, over, allowed],
	);
	return useMemo(() => ({ dragging, source, target }), [dragging, source, target]);
}

/** Stops the click a drag's release would make. */
function swallow(event: MouseEvent): void {
	event.stopPropagation();
	event.preventDefault();
}

/** What a drag reads of the kinds' data. */
const WORKSPACE_KINDS = ["workspaceKinds"] as const;
