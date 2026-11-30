import { Menu } from "@earendil-works/elanor-react";
import { CloseIcon, MoreHorizIcon } from "@earendil-works/p3/v1/web";
import {
	createContext,
	Fragment,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	type Ref,
	type RefObject,
	useCallback,
	useContext,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { IconButton } from "../icon-button/icon-button.tsx";
import { classes } from "../utils/class-names.ts";
import { haptic } from "../utils/haptics.ts";
import { tokenTime } from "../utils/motion.ts";
import { PortalHome } from "../utils/portal-home.ts";
import { type DropTarget, targetAt } from "./drag.ts";
import {
	activate,
	close,
	focus,
	focusedGroup,
	groupOf,
	groupsOf,
	move,
	resize,
	type ViewGridGroup,
	type ViewGridLayout,
	type ViewGridNode,
	type ViewGridPlace,
	type ViewGridSplit,
	viewsOf,
} from "./layout.ts";
import { swipeViews } from "./swipe.ts";
import styles from "./view-grid.module.css";

/** What the grid shows of a view: its tab (an icon and a title) and its content. */
export interface ViewGridView {
	readonly title: string;
	readonly icon?: ReactNode;
	readonly content: ReactNode;
	/** Whether the reader may close it (its tab's close button, Delete on its tab). True by default. */
	readonly closable?: boolean | undefined;
}

export interface ViewGridProps {
	readonly ref?: Ref<HTMLElement> | undefined;
	/** The arrangement (layout.ts). The grid shows it as it is; every change by the reader goes to `onLayoutChange`. */
	readonly layout: ViewGridLayout;
	readonly onLayoutChange: (layout: ViewGridLayout) => void;
	/** A view by its ID; a view it does not know is left out. */
	readonly view: (id: string) => ViewGridView | undefined;
	/**
	 * One view at a time, whatever the arrangement: one row of tabs with every view, and the one in use showing; tabs
	 * are reordered by dragging, groups are not split. For a narrow screen; the arrangement stays as it was.
	 */
	readonly oneAtATime?: boolean | undefined;
	/** What shows when there is no view. */
	readonly empty?: ReactNode;
	/**
	 * Where a swipe back from the first view goes (where views show one at a time), such as the list the reader came
	 * from: the whole screen goes with the finger (the page's `main`, the grid's nearest; it has `data-back-peek`
	 * meanwhile, for the page to show beneath it what it goes back to). Without it, the first view gives a little and
	 * comes back.
	 */
	readonly onBack?: (() => void) | undefined;
	readonly className?: string | undefined;
	readonly "aria-label"?: string | undefined;
}

/** How a group comes or goes: Elanor's `movement.navigation`. */
const MOVE = "--semantic-transition-movement-navigation";

const reducedMotion = (): boolean =>
	typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Grows the pane of group `id` from nothing to its share (`in`), or shrinks it to nothing (`out`, then `done`). Its
 * content keeps the size it has at its full share meanwhile.
 */
function resizePane(root: HTMLElement, id: string, way: "in" | "out", done?: () => void): void {
	const pane = root.querySelector<HTMLElement>(`[data-pane="${CSS.escape(id)}"]`);
	const content = pane?.firstElementChild as HTMLElement | null | undefined;
	const row = pane?.parentElement?.dataset.direction !== "column";
	if (!pane || !content) {
		done?.();
		return;
	}
	const size = row ? pane.getBoundingClientRect().width : pane.getBoundingClientRect().height;
	const share = pane.style.flexGrow;
	const property = row ? "minInlineSize" : "minBlockSize";
	content.style[property] = `${size}px`;
	pane.style.transition = "none";
	pane.style.flexGrow = way === "in" ? "0" : share;
	pane.getBoundingClientRect();
	pane.style.transition = `flex-grow var(${MOVE})`;
	pane.style.flexGrow = way === "in" ? share : "0";
	window.setTimeout(
		() => {
			pane.style.transition = "";
			if (way === "in") content.style[property] = "";
			done?.();
		},
		tokenTime(`${MOVE}-duration`, pane),
	);
}

/** The one group shown where views show one at a time. */
const ALL = "*";
/** A group or a pane is no smaller than this (px) when the reader resizes it. */
const LEAST = 160;
/** A mouse that moves this far (px) with its button down drags a tab. */
const SLOP = 4;
/** A finger held this long (ms) on a tab picks it up; moving it sooner scrolls the tabs. */
const HOLD = 350;
/** A finger that moves this far (px) before that scrolls instead. */
const HOLD_SLOP = 8;
/**
 * Dragged within this distance (px) of a tab row's end, the row scrolls that way, faster nearer the end (up to
 * `EDGE_SPEED` px a frame), so a tab can be taken to tabs out of view.
 */
const EDGE_ZONE = 40;
const EDGE_SPEED = 12;
/** A sash moved with the keyboard moves this far (px) a press. */
const STEP = 24;

interface Drag {
	readonly view: string;
	readonly from: string;
	readonly target: DropTarget | undefined;
}

interface GridContextValue {
	readonly layout: ViewGridLayout;
	readonly change: (layout: ViewGridLayout) => void;
	readonly view: (id: string) => ViewGridView | undefined;
	readonly drag: Drag | undefined;
	readonly startDrag: (event: PointerEvent<HTMLElement>, view: string, from: string) => void;
	/** Whether the last press on a tab was a drag (its click then does nothing). */
	readonly dragged: () => boolean;
	readonly ids: string;
	readonly back: (() => void) | undefined;
}

const GridContext = createContext<GridContextValue | null>(null);

function useGrid(): GridContextValue {
	const context = useContext(GridContext);
	if (!context) throw new Error("A part of a view grid outside ViewGrid");
	return context;
}

/** A DOM ID for a view's tab or panel. */
const domId = (prefix: string, kind: "tab" | "panel", view: string): string =>
	`${prefix}-${kind}-${view.replace(/[^A-Za-z0-9_-]/g, "_")}`;

/**
 * Views arranged in groups, side by side and one above the other, as a code editor's: each group shows one of its
 * views, with a tab for each. The reader drags a tab to another place among the tabs, onto another group's tabs or
 * content to move the view there, or near an edge of a group's content to put it in a new group on that side; a
 * line marks where it will go among tabs, a shaded area which part of the content it will take. A mouse drags at
 * once, a finger after holding the tab a moment (before that it scrolls the tabs). The lines between groups are
 * dragged to resize them (a double press evens the two out). Tabs and lines work with the keyboard too.
 *
 * The arrangement is the application's (`layout`, layout.ts's functions); the grid draws it and proposes changes.
 * Views keep their state while other tabs show (they stay mounted, unseen); one moved to another group is mounted
 * anew there.
 */
export function ViewGrid({
	ref,
	layout,
	onLayoutChange,
	view,
	oneAtATime = false,
	empty,
	onBack,
	className,
	"aria-label": label,
}: ViewGridProps) {
	const ids = useId();
	const [drag, setDrag] = useState<Drag>();
	const ghost = useRef<HTMLDivElement>(null);
	/** Where the copy of the dragged tab stands (its transform): drawn there from its first frame. */
	const ghostAt = useRef("");
	const dragging = useRef<Drag | undefined>(undefined);
	const wasDragged = useRef(false);
	const latest = useRef({ layout, onLayoutChange, oneAtATime });
	latest.current = { layout, onLayoutChange, oneAtATime };

	// Groups come and go smoothly: a new one grows from nothing into its room, and one that goes shrinks to nothing
	// first, the groups beside it taking its room as it does. Its content keeps its size meanwhile (cut at its
	// edges), so only the groups beside it are laid out anew.
	const element = useRef<HTMLElement | null>(null);
	const known = useRef<Set<string> | undefined>(undefined);
	useLayoutEffect(() => {
		const ids = new Set(groupsOf(layout).map((group) => group.id));
		const before = known.current;
		known.current = ids;
		const root = element.current;
		if (!before || !root || oneAtATime || reducedMotion()) return;
		for (const id of ids) if (!before.has(id)) resizePane(root, id, "in");
	}, [layout, oneAtATime]);
	const change = useCallback((next: ViewGridLayout): void => {
		const { layout: current, onLayoutChange: apply, oneAtATime: single } = latest.current;
		const root = element.current;
		const after = new Set(groupsOf(next).map((group) => group.id));
		const now = groupsOf(current).map((group) => group.id);
		const gone = now.filter((id) => !after.has(id));
		const added = [...after].some((id) => !now.includes(id));
		// Only a group going, with others staying: it shrinks away first. Anything else at once.
		if (!root || single || reducedMotion() || gone.length === 0 || added || after.size === 0) {
			apply(next);
			return;
		}
		let left = gone.length;
		for (const id of gone)
			resizePane(root, id, "out", () => {
				left -= 1;
				if (left === 0) apply(next);
			});
	}, []);
	/** Applies a drop of `view` on `target`. */
	const drop = useCallback(
		(view: string, target: DropTarget): void => {
			const { layout: current, oneAtATime: single } = latest.current;
			let place: ViewGridPlace | undefined;
			if (target.kind === "tabs" && target.group === ALL) {
				// One row of every view: the place is beside the view that will follow it, in that view's group.
				const all = viewsOf(current);
				const next = all[target.index];
				const previous = all[target.index - 1];
				const neighbour = next ?? previous;
				const group = neighbour === undefined ? undefined : groupOf(current, neighbour);
				if (group && neighbour !== undefined)
					place = { group: group.id, index: group.views.indexOf(neighbour) + (next === undefined ? 1 : 0) };
			} else if (target.kind === "tabs") place = { group: target.group, index: target.index };
			else if (!single) place = target.side ? { group: target.group, side: target.side } : { group: target.group };
			if (place) change(move(current, view, place));
		},
		[change],
	);

	/** Whether dropping `drag.view` on `target` changes anything; else it is not shown as a place. */
	const effective = useCallback((view: string, from: string, target: DropTarget | undefined) => {
		if (!target) return undefined;
		const { layout: current } = latest.current;
		const group = groupOf(current, view);
		if (target.kind === "group") {
			if (target.group === from && target.side === undefined) return undefined;
			if (target.group === from && group && group.views.length === 1) return undefined;
			return target;
		}
		const views = target.group === ALL ? viewsOf(current) : target.group === group?.id ? group.views : undefined;
		if (views) {
			const at = views.indexOf(view);
			if (target.index === at || target.index === at + 1) return undefined;
		}
		return target;
	}, []);

	const startDrag = useCallback(
		(event: PointerEvent<HTMLElement>, view: string, from: string) => {
			if (event.button !== 0 || dragging.current) return;
			const pointer = event.pointerId;
			const touch = event.pointerType === "touch";
			const start = { x: event.clientX, y: event.clientY };
			/** Where the pointer is now, and the row it began in (scrolled at its ends). */
			const at = { ...start };
			const row = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-view-strip]");
			let active = false;
			let holdTimer: ReturnType<typeof setTimeout> | undefined;
			let scrollFrame = 0;
			wasDragged.current = false;
			const place = (x: number, y: number): void => {
				// Beside a mouse pointer; under a finger, centred on it, as the tab lifted from the row (the tab row is at
				// the top of a phone's screen: above the finger there is no room).
				ghostAt.current = touch
					? `translate(${x}px, ${y}px) translate(-50%, -50%)`
					: `translate(${x + 12}px, ${y + 12}px)`;
				const element = ghost.current;
				if (element) element.style.transform = ghostAt.current;
			};
			const retarget = (): void => {
				const target = effective(view, from, targetAt(at.x, at.y, !latest.current.oneAtATime));
				const current = dragging.current;
				if (!current) return;
				if (JSON.stringify(current.target) === JSON.stringify(target)) return;
				const next = { ...current, target };
				dragging.current = next;
				setDrag(next);
			};
			// Near an end of the row it began in, the row scrolls that way, frame by frame, and where the tab would go
			// follows.
			const edgeScroll = (): void => {
				scrollFrame = 0;
				if (!active || !row) return;
				const rect = row.getBoundingClientRect();
				const inside = at.y >= rect.top - EDGE_ZONE && at.y <= rect.bottom + EDGE_ZONE;
				const before = at.x - rect.left;
				const after = rect.right - at.x;
				const speed = (depth: number): number => EDGE_SPEED * Math.min(1, Math.max(0, 1 - depth / EDGE_ZONE));
				const step = !inside ? 0 : before < EDGE_ZONE ? -speed(before) : after < EDGE_ZONE ? speed(after) : 0;
				const max = row.scrollWidth - row.clientWidth;
				if (step === 0 || (step < 0 && row.scrollLeft <= 0) || (step > 0 && row.scrollLeft >= max)) return;
				row.scrollLeft = Math.min(max, Math.max(0, row.scrollLeft + step));
				retarget();
				scrollFrame = requestAnimationFrame(edgeScroll);
			};
			const begin = (x: number, y: number): void => {
				active = true;
				wasDragged.current = true;
				// Where the copy is drawn first (it is not there yet), and no text selected by the hold.
				place(x, y);
				window.getSelection()?.removeAllRanges();
				const state: Drag = { view, from, target: undefined };
				dragging.current = state;
				setDrag(state);
				document.documentElement.dataset.viewDragging = "";
				if (touch) haptic("medium", 8);
			};
			const update = (x: number, y: number): void => {
				at.x = x;
				at.y = y;
				place(x, y);
				retarget();
				if (!scrollFrame) scrollFrame = requestAnimationFrame(edgeScroll);
			};
			const end = (commit: boolean): void => {
				clearTimeout(holdTimer);
				cancelAnimationFrame(scrollFrame);
				scrollFrame = 0;
				window.removeEventListener("pointermove", moved);
				window.removeEventListener("pointerup", released);
				window.removeEventListener("pointercancel", cancelled);
				window.removeEventListener("touchmove", touchMoved);
				window.removeEventListener("touchend", touchEnded);
				window.removeEventListener("touchcancel", touchCancelled);
				window.removeEventListener("contextmenu", noMenu, true);
				window.removeEventListener("keydown", key, true);
				delete document.documentElement.dataset.viewDragging;
				const state = dragging.current;
				dragging.current = undefined;
				setDrag(undefined);
				if (commit && active && state?.target) drop(state.view, state.target);
			};
			const moved = (move: globalThis.PointerEvent): void => {
				// A finger's drag goes by its touch events (below): a phone's browser may take its pointer events over.
				if (move.pointerId !== pointer || touch) return;
				const distance = Math.hypot(move.clientX - start.x, move.clientY - start.y);
				if (!active) {
					if (distance < SLOP) return;
					begin(move.clientX, move.clientY);
				}
				update(move.clientX, move.clientY);
			};
			const released = (up: globalThis.PointerEvent): void => {
				if (up.pointerId === pointer && !touch) end(true);
			};
			const cancelled = (up: globalThis.PointerEvent): void => {
				// A finger's pointer is cancelled when the browser takes the touch for scrolling: before the hold, that
				// is the row scrolling; after it, the touch events still say where the finger is.
				if (up.pointerId === pointer && (!touch || !active)) end(false);
			};
			/**
			 * A finger, by its touch events: iOS Safari stops the pointer's events (a pointer cancel) when it takes the
			 * touch for one of its own gestures, while the touch's events go on to its end, and a held finger's moves
			 * are cancelled (`hold` below), so nothing scrolls under the tab.
			 */
			const finger = (event: TouchEvent): Touch | undefined => event.touches[0] ?? event.changedTouches[0];
			const touchMoved = (move: TouchEvent): void => {
				const point = finger(move);
				if (!point) return;
				if (!active) {
					// Moved before the hold: the finger scrolls the tabs.
					if (Math.hypot(point.clientX - start.x, point.clientY - start.y) > HOLD_SLOP) end(false);
					return;
				}
				update(point.clientX, point.clientY);
			};
			const touchEnded = (up: TouchEvent): void => {
				if (up.touches.length === 0) end(true);
			};
			const touchCancelled = (): void => end(false);
			// A held finger opens no menu (Android's long press, a desktop's right button while dragging).
			const noMenu = (menu: Event): void => {
				if (active || touch) menu.preventDefault();
			};
			const key = (down: globalThis.KeyboardEvent): void => {
				if (down.key !== "Escape") return;
				down.preventDefault();
				down.stopPropagation();
				end(false);
			};
			window.addEventListener("pointermove", moved);
			window.addEventListener("pointerup", released);
			window.addEventListener("pointercancel", cancelled);
			window.addEventListener("contextmenu", noMenu, true);
			window.addEventListener("keydown", key, true);
			if (touch) {
				window.addEventListener("touchmove", touchMoved, { passive: true });
				window.addEventListener("touchend", touchEnded);
				window.addEventListener("touchcancel", touchCancelled);
				holdTimer = setTimeout(() => {
					begin(start.x, start.y);
					update(start.x, start.y);
				}, HOLD);
			}
		},
		[drop, effective],
	);

	// While a finger drags a tab, the page does not scroll under it. A listener that can say so has to be there before
	// the touch begins: it is always there, and lets everything through but a drag.
	useEffect(() => {
		const hold = (event: TouchEvent): void => {
			if (dragging.current && event.cancelable) event.preventDefault();
		};
		document.addEventListener("touchmove", hold, { passive: false });
		return () => document.removeEventListener("touchmove", hold);
	}, []);

	const value = useMemo<GridContextValue>(
		() => ({
			layout,
			change,
			view,
			drag,
			startDrag,
			dragged: () => {
				const was = wasDragged.current;
				wasDragged.current = false;
				return was;
			},
			ids,
			back: onBack,
		}),
		[layout, change, view, drag, startDrag, ids, onBack],
	);

	const dragged = drag ? view(drag.view) : undefined;
	let body: ReactNode;
	if (!layout.root) body = <div className={styles.empty}>{empty}</div>;
	else if (oneAtATime) body = <OneAtATime />;
	else body = <Top node={layout.root} />;
	return (
		<GridContext value={value}>
			<section
				ref={(node) => {
					element.current = node;
					if (typeof ref === "function") ref(node);
					else if (ref) ref.current = node;
				}}
				className={classes(styles.root, className)}
				aria-label={label}
			>
				{body}
			</section>
			{drag &&
				createPortal(
					<div ref={ghost} className={styles.ghost} style={{ transform: ghostAt.current }} aria-hidden="true">
						{dragged?.icon}
						<span className={styles.title}>{dragged?.title}</span>
					</div>,
					document.body,
				)}
		</GridContext>
	);
}

function Node({ node }: { node: ViewGridNode }) {
	return node.kind === "group" ? <Group group={node} /> : <Split split={node} />;
}

function Split({ split }: { split: ViewGridSplit }) {
	const element = useRef<HTMLDivElement>(null);
	return (
		<div ref={element} className={styles.split} data-direction={split.direction}>
			{split.children.map((child, index) => (
				<Fragment key={child.id}>
					{index > 0 && <Sash split={split} index={index - 1} container={element} />}
					{/* Shares as large numbers: flex-grow factors that add up to less than 1 leave room empty, and they do
					    while a group comes or goes (one of them on its way from or to 0). */}
					<div className={styles.pane} data-pane={child.id} style={{ flexGrow: (split.sizes[index] ?? 1) * 1000 }}>
						<Node node={child} />
					</div>
				</Fragment>
			))}
		</div>
	);
}

/**
 * The arrangement's top: always drawn as a split (of one group, when there is only one), so the group that is there
 * stays the same element when a group comes beside it or goes: its views are not drawn anew.
 */
function Top({ node }: { node: ViewGridNode }) {
	const split: ViewGridSplit =
		node.kind === "split" ? node : { kind: "split", id: "top", direction: "row", children: [node], sizes: [1] };
	return <Split split={split} />;
}

/** The line between two children of a split, dragged to share the room between them differently. */
function Sash({
	split,
	index,
	container,
}: {
	split: ViewGridSplit;
	index: number;
	container: RefObject<HTMLDivElement | null>;
}) {
	const { layout, change } = useGrid();
	const row = split.direction === "row";
	const latest = useRef({ layout, split });
	latest.current = { layout, split };
	const [moving, setMoving] = useState(false);
	/** The room of the whole split (px), and the least share a child keeps. */
	const room = (): { total: number; least: number } => {
		const rect = container.current?.getBoundingClientRect();
		const total = (row ? rect?.width : rect?.height) ?? 0;
		return { total, least: total > 0 ? Math.min(LEAST / total, 0.45) : 0.1 };
	};
	/** Moves the line by `delta` px from where the shares were (`sizes`). */
	const shift = (sizes: readonly number[], delta: number): void => {
		const { total, least } = room();
		if (total <= 0) return;
		const a = sizes[index] ?? 0;
		const b = sizes[index + 1] ?? 0;
		const moved = Math.min(Math.max(a + delta / total, least), a + b - least);
		const next = [...sizes];
		next[index] = moved;
		next[index + 1] = a + b - moved;
		change(resize(latest.current.layout, split.id, next));
	};
	const press = (event: PointerEvent<HTMLDivElement>): void => {
		if (event.button !== 0) return;
		event.preventDefault();
		const target = event.currentTarget;
		target.setPointerCapture(event.pointerId);
		const start = row ? event.clientX : event.clientY;
		const sizes = [...split.sizes];
		let frame = 0;
		setMoving(true);
		const moved = (move: globalThis.PointerEvent): void => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => shift(sizes, (row ? move.clientX : move.clientY) - start));
		};
		const up = (): void => {
			cancelAnimationFrame(frame);
			setMoving(false);
			target.removeEventListener("pointermove", moved);
			target.removeEventListener("pointerup", up);
			target.removeEventListener("pointercancel", up);
		};
		target.addEventListener("pointermove", moved);
		target.addEventListener("pointerup", up);
		target.addEventListener("pointercancel", up);
	};
	const even = (): void => {
		const sizes = [...latest.current.split.sizes];
		const shared = ((sizes[index] ?? 0) + (sizes[index + 1] ?? 0)) / 2;
		sizes[index] = shared;
		sizes[index + 1] = shared;
		change(resize(latest.current.layout, split.id, sizes));
	};
	const key = (event: KeyboardEvent<HTMLDivElement>): void => {
		const back = row ? "ArrowLeft" : "ArrowUp";
		const forth = row ? "ArrowRight" : "ArrowDown";
		if (event.key === back || event.key === forth) {
			event.preventDefault();
			shift(latest.current.split.sizes, event.key === forth ? STEP : -STEP);
		} else if (event.key === "Enter") {
			event.preventDefault();
			even();
		}
	};
	const share = Math.round(
		((split.sizes[index] ?? 0) / ((split.sizes[index] ?? 0) + (split.sizes[index + 1] ?? 1))) * 100,
	);
	return (
		// biome-ignore lint/a11y/useSemanticElements: a separator that is moved is a focusable `role="separator"`.
		<div
			className={styles.sash}
			data-direction={split.direction}
			data-moving={moving || undefined}
			role="separator"
			tabIndex={0}
			aria-orientation={row ? "vertical" : "horizontal"}
			aria-valuenow={share}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-label="Resize"
			onPointerDown={press}
			onDoubleClick={even}
			onKeyDown={key}
		/>
	);
}

/** A group of the arrangement: its tabs and the view that shows. */
function Group({ group }: { group: ViewGridGroup }) {
	const { layout, change, drag } = useGrid();
	const focused = focusedGroup(layout)?.id === group.id;
	const target = drag?.target;
	const over = target?.kind === "group" && target.group === group.id ? target : undefined;
	return (
		<section
			className={styles.group}
			data-focused={focused || undefined}
			onPointerDownCapture={() => {
				if (!focused) change(focus(layout, group.id));
			}}
		>
			<Tabs group={group.id} views={group.views} active={group.active} />
			<div className={styles.panel} data-view-panel={group.id}>
				{group.views.map((id) => (
					<Panel key={id} id={id} shown={id === group.active} />
				))}
				<div className={styles.overlay} data-shown={over ? "" : undefined} data-side={over?.side ?? "all"} />
			</div>
		</section>
	);
}

/** Every view in one row of tabs, the one in use showing (`oneAtATime`). */
function OneAtATime() {
	const { layout, change, back } = useGrid();
	const views = viewsOf(layout);
	const active = focusedGroup(layout)?.active;
	const panel = useRef<HTMLDivElement>(null);
	const latest = useRef({ layout, views, active, change, back });
	latest.current = { layout, views, active, change, back };
	const swipe = useRef<ReturnType<typeof swipeViews>>(undefined);
	const steer = useRef<TabSteer>(null);
	// A finger swiping sideways goes to the view beside, and from the first one back (`back`).
	useEffect(() => {
		const container = panel.current;
		if (!container) return;
		const at = (offset: number): HTMLElement | undefined => {
			const { views: all, active: shown } = latest.current;
			const id = all[all.indexOf(shown ?? "") + offset];
			return id === undefined || shown === undefined
				? undefined
				: (container.querySelector<HTMLElement>(`:scope > [data-view-id="${CSS.escape(id)}"]`) ?? undefined);
		};
		swipe.current = swipeViews({
			container,
			current: () => at(0),
			previous: () => at(-1),
			next: () => at(1),
			go: (direction) => {
				const { layout: now, views: all, active: shown, change: apply } = latest.current;
				const id = all[all.indexOf(shown ?? "") + direction];
				if (id !== undefined) apply(activate(now, id));
			},
			get back() {
				return latest.current.back;
			},
			// The page's main area (the screen the grid is in) goes back as a whole.
			screen: () => container.closest("main") ?? undefined,
			progress: (share, animate) => {
				const { views: all, active: shown } = latest.current;
				const at = all.indexOf(shown ?? "");
				steer.current?.(share === 0 || at < 0 ? undefined : at + share, animate);
			},
		});
		return () => swipe.current?.stop();
	}, []);
	return (
		<section className={styles.group} data-focused="">
			<Tabs group={ALL} views={views} active={active} steer={steer} />
			<div ref={panel} className={styles.panel}>
				{views.map((id) => (
					<Panel key={id} id={id} shown={id === active} />
				))}
			</div>
		</section>
	);
}

function Panel({ id, shown }: { id: string; shown: boolean }) {
	const { view, ids } = useGrid();
	// The view's own element: popups held open in it go there, hidden with it behind another tab (`PortalHome`).
	const [home, setHome] = useState<HTMLDivElement | null>(null);
	const described = view(id);
	if (!described) return null;
	return (
		<div
			ref={setHome}
			id={domId(ids, "panel", id)}
			className={styles.view}
			role="tabpanel"
			aria-labelledby={domId(ids, "tab", id)}
			data-view-id={id}
			data-shown={shown || undefined}
			inert={!shown}
		>
			<PortalHome value={home}>{described.content}</PortalHome>
		</div>
	);
}

/** A group's row of tabs, with the group's menu at its end. */
/**
 * Moves a tab row's mark of the tab in use (`Tabs`' `steer`): to a place between two tabs while a swipe is under
 * way (`position`, in tabs from the first: 1.4 is four tenths of the way from the second tab to the third), or back
 * to the tab in use (`undefined`).
 */
export type TabSteer = (position: number | undefined, animate: boolean) => void;

function Tabs({
	group,
	views,
	active,
	steer,
}: {
	group: string;
	views: readonly string[];
	active: string | undefined;
	steer?: RefObject<TabSteer | null> | undefined;
}) {
	const { layout, change, view, drag, startDrag, dragged, ids } = useGrid();
	const strip = useRef<HTMLDivElement>(null);
	const mark = useRef<HTMLSpanElement>(null);
	/**
	 * The mark of the tab in use: one shape behind the tabs, which goes from tab to tab (and with a swipe, along with
	 * the finger) instead of each tab having it. `position` as in `TabSteer`; the tab in use by default.
	 */
	const place = useCallback((position: number | undefined, animate: boolean): void => {
		const row = strip.current;
		const shape = mark.current;
		if (!row || !shape) return;
		const tabs = [...row.querySelectorAll<HTMLElement>(":scope > [data-view-tab]")];
		const at = position ?? tabs.findIndex((tab) => tab.hasAttribute("data-selected"));
		if (at < 0 || tabs.length === 0) {
			shape.hidden = true;
			return;
		}
		const clamped = Math.min(Math.max(at, 0), tabs.length - 1);
		const from = tabs[Math.floor(clamped)];
		const to = tabs[Math.ceil(clamped)] ?? from;
		if (!from || !to) return;
		const share = clamped - Math.floor(clamped);
		const left = from.offsetLeft + (to.offsetLeft - from.offsetLeft) * share;
		const width = from.offsetWidth + (to.offsetWidth - from.offsetWidth) * share;
		shape.hidden = false;
		// Animated only once it has a place: it does not slide in from the row's start when the row is drawn.
		shape.style.transition = animate && shape.dataset.placed !== undefined ? "" : "none";
		shape.style.transform = `translateX(${left}px)`;
		shape.style.inlineSize = `${width}px`;
		shape.dataset.placed = "";
	}, []);
	if (steer) steer.current = place;
	// After every drawing (a tab in use, tabs added, moved or closed): the mark goes to the tab in use.
	useLayoutEffect(() => {
		place(undefined, true);
	});
	// The tabs' widths change with the row (a font arriving, the window): the mark follows at once. Only a change of
	// size: a new observer reports every element once, which is none.
	const sizes = useRef("");
	useEffect(() => {
		const row = strip.current;
		if (!row) return;
		const tabs = (): HTMLElement[] => [...row.querySelectorAll<HTMLElement>(":scope > [data-view-tab]")];
		const measure = (): string =>
			tabs()
				.map((tab) => `${tab.offsetLeft}:${tab.offsetWidth}`)
				.join(" ");
		sizes.current = measure();
		const observer = new ResizeObserver(() => {
			const now = measure();
			if (now === sizes.current) return;
			sizes.current = now;
			place(undefined, false);
		});
		observer.observe(row);
		for (const tab of tabs()) observer.observe(tab);
		return () => observer.disconnect();
	});
	const bar = drag?.target?.kind === "tabs" && drag.target.group === group ? drag.target.bar : undefined;
	const known = views.filter((id) => view(id) !== undefined);
	// The tab in use is in view.
	useEffect(() => {
		if (active === undefined) return;
		strip.current
			?.querySelector<HTMLElement>(`[data-view-tab="${CSS.escape(active)}"]`)
			?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [active]);
	const show = (id: string): void => change(activate(layout, id));
	const shut = (id: string): void => {
		if (view(id)?.closable !== false) change(close(layout, id));
	};
	const key = (event: KeyboardEvent<HTMLDivElement>): void => {
		const current = known.indexOf((event.target as HTMLElement).dataset.viewKey ?? "");
		if (current < 0) return;
		let next: number | undefined;
		if (event.key === "ArrowRight") next = (current + 1) % known.length;
		else if (event.key === "ArrowLeft") next = (current - 1 + known.length) % known.length;
		else if (event.key === "Home") next = 0;
		else if (event.key === "End") next = known.length - 1;
		else if (event.key === "Delete" || event.key === "Backspace") {
			event.preventDefault();
			const id = known[current];
			if (id !== undefined) shut(id);
			return;
		}
		if (next === undefined) return;
		event.preventDefault();
		const id = known[next];
		if (id === undefined) return;
		show(id);
		strip.current?.querySelector<HTMLElement>(`[data-view-key="${CSS.escape(id)}"]`)?.focus();
	};
	const canSplit = group !== ALL && views.length > 1 && active !== undefined;
	return (
		<div className={styles.header}>
			<div
				ref={strip}
				className={styles.strip}
				role="tablist"
				aria-label="Views"
				data-view-strip={group}
				onKeyDown={key}
			>
				<span ref={mark} className={styles.mark} aria-hidden="true" hidden />
				{known.map((id) => {
					const described = view(id);
					if (!described) return null;
					const selected = id === active;
					const from = group === ALL ? (groupOf(layout, id)?.id ?? ALL) : group;
					return (
						<div
							key={id}
							className={styles.tab}
							data-view-tab={id}
							data-selected={selected || undefined}
							data-dragging={drag?.view === id || undefined}
							onPointerDown={(event) => startDrag(event, id, from)}
							onAuxClick={(event) => {
								if (event.button === 1) shut(id);
							}}
						>
							<button
								type="button"
								id={domId(ids, "tab", id)}
								className={styles.tabButton}
								role="tab"
								aria-selected={selected}
								aria-controls={domId(ids, "panel", id)}
								tabIndex={selected ? 0 : -1}
								data-view-key={id}
								onClick={() => {
									if (!dragged()) show(id);
								}}
							>
								{described.icon}
								<span className={styles.title}>{described.title}</span>
							</button>
							{described.closable !== false && (
								<button
									type="button"
									className={styles.close}
									tabIndex={-1}
									aria-label={`Close ${described.title}`}
									onPointerDown={(event) => event.stopPropagation()}
									onClick={() => shut(id)}
								>
									<CloseIcon />
								</button>
							)}
						</div>
					);
				})}
				{bar !== undefined && <span className={styles.bar} style={{ insetInlineStart: bar }} aria-hidden="true" />}
			</div>
			{group !== ALL && (
				<Menu.Root>
					<Menu.Trigger
						render={
							<IconButton aria-label="View actions" className={styles.menu}>
								<MoreHorizIcon />
							</IconButton>
						}
					/>
					<Menu.Portal>
						<Menu.Positioner align="end">
							<Menu.Popup>
								<Menu.Item
									disabled={!canSplit}
									onClick={() => active && change(move(layout, active, { group, side: "right" }))}
								>
									Move to the right
								</Menu.Item>
								<Menu.Item
									disabled={!canSplit}
									onClick={() => active && change(move(layout, active, { group, side: "bottom" }))}
								>
									Move down
								</Menu.Item>
								<Menu.Item
									disabled={active === undefined || view(active)?.closable === false}
									onClick={() => active && shut(active)}
								>
									Close
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			)}
		</div>
	);
}
