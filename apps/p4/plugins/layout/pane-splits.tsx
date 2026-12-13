// The pane layout from 48rem (`PaneLayout`): the tree's splits side by side or stacked, each divider (a hairline with a
// wider strip that takes the pointer) dragged or stepped (arrow keys) to resize (a drag shows its sizes live from the
// layout's own state and hands the host the tree once, as it ends, so a host storing it writes once per drag); each
// group its band of tabs
// (`tab-bar.tsx`), its active pane's header and its body. A tab is dragged within its band to reorder, onto another
// group's band to move there, onto a group's body near an edge to split that group on that side, onto its middle to
// move into it; the drop's place is previewed and a ghost (the pane's icon and title) follows the pointer, Escape
// cancels. Every group has its band, a group of one pane its one tab (dragged as any tab is), also a pane alone in the
// layout that can't close, so the layout always names what it shows. Which group holds the focused pane shows only on
// its band (its tab in use at full strength), so a lone group has no mark of its own. A press on a tab focuses its pane
// as a step (`onFocus` with `by: "tab"`), a press in a group's active pane (its header or body) focuses it in place
// (`by: "press"`) once its click is over, unless that click opened something (an open's step is the only one), one in
// the focused pane moves nothing. Drops land only on this layout's own groups (`dropAt` with
// this layout's root), so a drag never crosses into a nested layout; a drag from outside (`startPaneDrag`) is previewed
// and taken where the host accepts outside drops. Each group's active pane is rendered at one place for the layout's
// life (a portal into its own element, which the group's body holds), so a pane whose group moves in the tree (the
// other side of its split closed, a split around it) keeps its mounted view and state; switching a group's tab still
// mounts the other. The divider, the preview and the ghost's placement are design tokens
// over plain elements (not in Elanor); the ghost itself is Elanor's chip.

import { Chip } from "@earendil-works/elanor-react";
import { createPortal, useMessages, useScreenId } from "@earendil-works/p4/v1/web";
import {
	Fragment,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { Pane, PaneLayoutProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import {
	ACCEPTS,
	DROP,
	type Dropped,
	type DropTarget,
	dropAt,
	followDrag,
	type Ghost,
	PREVIEW,
	type Preview,
} from "./pane-drag.ts";
import styles from "./pane-splits.module.css";
import { TabBar } from "./tab-bar.tsx";
import {
	activatePane,
	groupOf,
	groupsOf,
	movePane,
	type PaneGroup,
	type PaneId,
	type PaneNode,
	type PaneSplit,
	resizeSplit,
	splitPane,
} from "./tree.ts";

/** What every node of the layout reads: the layout's props (the latest too), its panes by id, and the drag. */
type Shared = {
	readonly props: PaneLayoutProps;
	readonly latest: { readonly current: PaneLayoutProps };
	/** The page's moves to another history entry (`useMoves`): a press's click that made one opened something. */
	readonly moves: Moves;
	readonly panes: ReadonlyMap<PaneId, Pane>;
	readonly target: DropTarget | undefined;
	readonly startDrag: (pane: PaneId, event: ReactPointerEvent) => void;
	/** Each active pane's own element, which its group's body holds and its content is portalled into. */
	readonly bodyOf: (pane: PaneId) => HTMLElement;
	/** Shows `tree` while a divider is dragged (`undefined`: the host's again). */
	readonly resizing: (tree: PaneNode | undefined) => void;
};

/** The split form of the layout, `root` being the layout's root element (its drops' scope). */
export function PaneSplits(props: PaneLayoutProps & { readonly root: RefObject<HTMLDivElement | null> }) {
	const latest = useRef<PaneLayoutProps>(props);
	latest.current = props;
	const moves = useMoves();
	const [drag, setDrag] = useState<{ readonly target: DropTarget | undefined; readonly ghost: Ghost } | undefined>(
		undefined,
	);
	const [outside, setOutside] = useState<{
		readonly target: DropTarget | undefined;
		readonly ghost: Ghost | undefined;
	}>(NONE);
	// The tree a divider's drag shows until it ends; the host's otherwise.
	const [resized, setResized] = useState<PaneNode | undefined>(undefined);
	const { root } = props;
	const accepts = props.onExternalDrop !== undefined;
	useEffect(() => {
		const element = root.current;
		if (element === null) return;
		const preview = (event: Event) => {
			// Only `startPaneDrag` sends this event, with its detail.
			setOutside((event as CustomEvent<Preview>).detail.passing ?? NONE);
		};
		const dropped = (event: Event) => {
			const { at, drop } = (event as CustomEvent<Dropped>).detail;
			latest.current.onExternalDrop?.(at, drop);
		};
		element.toggleAttribute(ACCEPTS, accepts);
		element.addEventListener(PREVIEW, preview);
		element.addEventListener(DROP, dropped);
		return () => {
			element.removeAttribute(ACCEPTS);
			element.removeEventListener(PREVIEW, preview);
			element.removeEventListener(DROP, dropped);
		};
	}, [root, accepts]);
	const panes = new Map(props.panes.map((pane) => [pane.pane, pane]));
	const startDrag = (pane: PaneId, event: ReactPointerEvent) => {
		if (event.button !== 0) return;
		const title = panes.get(pane)?.title ?? pane;
		const Icon = panes.get(pane)?.icon;
		const own = (x: number, y: number) => {
			const hit = dropAt(x, y);
			return hit?.root === root.current ? hit.target : undefined;
		};
		followDrag(
			event,
			(x, y) => setDrag({ target: own(x, y), ghost: { title, icon: Icon, x, y } }),
			(at) => {
				setDrag(undefined);
				const target = at === undefined ? undefined : own(at.x, at.y);
				if (target !== undefined) drop(latest.current, pane, target);
			},
		);
	};
	const ghost = drag?.ghost ?? outside.ghost;
	const active = groupsOf(props.tree).flatMap((group) => (group.active === null ? [] : [group.active]));
	const bodyOf = usePaneBodies(active);
	const shared: Shared = {
		props,
		latest,
		moves,
		panes,
		target: drag?.target ?? outside.target,
		startDrag,
		bodyOf,
		resizing: setResized,
	};
	return (
		<div className={styles.root} data-dragging={drag === undefined ? undefined : ""}>
			<NodeView node={resized ?? props.tree} path={[]} shared={shared} />
			{/* After the tree: a group's body holds its pane's element before the pane's own effects run. */}
			{active.map((id) => {
				const pane = panes.get(id);
				return pane === undefined ? null : createPortal(pane.render(), bodyOf(id), id);
			})}
			{ghost === undefined ? null : (
				<Chip.Root
					className={styles.ghost}
					style={{ left: ghost.x + 12, top: ghost.y + 12 }}
					variant="soft"
					data-pane-ghost=""
				>
					{ghost.icon === undefined ? null : (
						<Chip.Icon>
							<ghost.icon />
						</Chip.Icon>
					)}
					<Chip.Label>{ghost.title}</Chip.Label>
				</Chip.Root>
			)}
		</div>
	);
}

const NONE = { target: undefined, ghost: undefined } as const;

/**
 * Each of the `active` panes' own element (a box-less `display: contents` one, so the body lays its view out as before),
 * made once per pane while it stays active anywhere in the tree, dropped once it isn't.
 */
function usePaneBodies(active: readonly PaneId[]): (pane: PaneId) => HTMLElement {
	const [bodies] = useState(() => new Map<PaneId, HTMLElement>());
	// One function for the layout's life: a group's body effect depends on it.
	const [bodyOf] = useState(() => (pane: PaneId) => {
		let body = bodies.get(pane);
		if (body === undefined) {
			body = document.createElement("div");
			body.className = styles.content;
			bodies.set(pane, body);
		}
		return body;
	});
	useEffect(() => {
		const kept = new Set(active);
		for (const pane of bodies.keys()) if (!kept.has(pane)) bodies.delete(pane);
	});
	return bodyOf;
}

/**
 * Drops `pane` on `target`: moves it, or splits the target's group; the pane is its group's active tab. The focus stays
 * (target §21: a drag changes the arrangement, not the history).
 */
function drop(props: PaneLayoutProps, pane: PaneId, target: DropTarget): void {
	const { tree } = props;
	let next: PaneNode;
	if (target.kind === "tabs") next = movePane(tree, pane, target.paneGroup, target.index);
	else if (target.edge !== "center") next = splitPane(tree, pane, target.paneGroup, target.edge);
	else if (groupOf(tree, pane)?.paneGroup === target.paneGroup) return;
	else {
		const tabs = groupsOf(tree).find((group) => group.paneGroup === target.paneGroup)?.tabs.length ?? 0;
		next = movePane(tree, pane, target.paneGroup, tabs);
	}
	props.onChange(next);
}

/** A node of the tree: a split, or a group. */
function NodeView(props: { readonly node: PaneNode; readonly path: readonly number[]; readonly shared: Shared }) {
	const { node } = props;
	return node.kind === "group" ? (
		<GroupView group={node} shared={props.shared} />
	) : (
		<SplitView path={props.path} shared={props.shared} split={node} />
	);
}

/** A split: its children with their shares, a divider between each two. */
function SplitView(props: { readonly split: PaneSplit; readonly path: readonly number[]; readonly shared: Shared }) {
	const { split, path } = props;
	return (
		<div className={styles.split} data-direction={split.direction}>
			{split.children.map((child, index) => (
				// A child keeps its identity by its first group while the tree around it changes.
				<Fragment key={groupsOf(child)[0]?.paneGroup ?? index}>
					{index === 0 ? null : <Divider index={index - 1} path={path} shared={props.shared} split={split} />}
					<div
						className={styles.cell}
						data-share={split.sizes[index]!.toFixed(3)}
						style={{ flexGrow: split.sizes[index] }}
					>
						<NodeView node={child} path={[...path, index]} shared={props.shared} />
					</div>
				</Fragment>
			))}
		</div>
	);
}

/** How far an arrow key moves a divider: a share of its split's size. */
const KEY_STEP = 0.05;

/** The divider after child `index` of `split` (at `path`): dragged or stepped with the arrow keys. */
function Divider(props: {
	readonly split: PaneSplit;
	readonly path: readonly number[];
	readonly index: number;
	readonly shared: Shared;
}) {
	const { split, path, index, shared } = props;
	const { t } = useMessages(messages);
	const row = split.direction === "row";
	const start = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const container = event.currentTarget.parentElement?.getBoundingClientRect();
		if (container === undefined) return;
		const size = row ? container.width : container.height;
		const from = row ? event.clientX : event.clientY;
		const base = shared.latest.current.tree;
		// Shown live from the layout's state, handed to the host once, as the drag ends (cancelled: the sizes it reached).
		let last: PaneNode | undefined;
		followDrag(
			event,
			(x, y) => {
				last = resizeSplit(base, path, index, ((row ? x : y) - from) / size);
				shared.resizing(last);
			},
			() => {
				if (last !== undefined) shared.latest.current.onChange(last);
				shared.resizing(undefined);
			},
		);
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> takes no focus.
		<div
			aria-label={t("resize")}
			aria-orientation={row ? "vertical" : "horizontal"}
			aria-valuemax={90}
			aria-valuemin={10}
			aria-valuenow={Math.round(split.sizes[index]! * 100)}
			className={styles.divider}
			data-direction={split.direction}
			data-pane-divider={[...path, index].join(".")}
			onKeyDown={(event) => {
				const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
				if (step === undefined) return;
				event.preventDefault();
				const latest = shared.latest.current;
				latest.onChange(resizeSplit(latest.tree, path, index, step * KEY_STEP));
			}}
			onPointerDown={start}
			role="separator"
			tabIndex={0}
		/>
	);
}

/**
 * The focus calls of the groups a press is in, gathered as it passes them from the outside in (the capture phase) and
 * made by the innermost, innermost first, once the press's click is over (`afterClick`).
 */
const pressed = new WeakMap<Event, (() => void)[]>();

/** The page's history entry as a render last saw it, and how often it went to another one. */
type Moves = { readonly current: { readonly screen: string; readonly moves: number } };

/**
 * Counts the page's moves to another history entry (each change of `useScreenId` a render saw): a count, not the entry,
 * so a move and a Back back to the entry still count as moves.
 */
function useMoves(): Moves {
	const screen = useScreenId();
	const seen = useRef({ screen, moves: 0 });
	if (seen.current.screen !== screen) seen.current = { screen, moves: seen.current.moves + 1 };
	return seen;
}

/**
 * Makes a press's `focus` once its click is over: a task after the click, so after the click's own handlers, also those
 * of a view that stopped its propagation. Not when the page went to another history entry since the press (`moves`):
 * the click opened something, and the open's step is the only one (target §21). Not when no click follows the press (a
 * drag, a scroll): the next press or a cancel drops it.
 */
function afterClick(page: Window, moves: Moves, focus: () => void): void {
	const at = moves.current.moves;
	const end = () => {
		page.removeEventListener("click", clicked, true);
		page.removeEventListener("pointerdown", end, true);
		page.removeEventListener("pointercancel", end, true);
	};
	const clicked = () => {
		end();
		page.setTimeout(() => {
			if (moves.current.moves === at) focus();
		});
	};
	page.addEventListener("click", clicked, true);
	page.addEventListener("pointerdown", end, true);
	page.addEventListener("pointercancel", end, true);
}

/** A group: its band of tabs, its active pane's header and body, the drop's preview while something is dragged over. */
function GroupView(props: { readonly group: PaneGroup; readonly shared: Shared }) {
	const { group, shared } = props;
	const target = shared.target?.paneGroup === group.paneGroup ? shared.target : undefined;
	const active = group.active === null ? undefined : shared.panes.get(group.active);
	const focused = shared.props.focused !== undefined && group.tabs.includes(shared.props.focused);
	const show = (pane: PaneId) => {
		const latest = shared.latest.current;
		// A press on the tab of the focused pane, shown, changes nothing: no tree to store, no focus to move.
		if (latest.focused === pane && groupOf(latest.tree, pane)?.active === pane) return;
		latest.onChange(activatePane(latest.tree, pane));
		latest.onFocus(pane, { by: "tab" });
	};
	// The body holds its active pane's element (the pane's content is portalled into it from the layout's root).
	const body = useRef<HTMLDivElement>(null);
	const activePane = active?.pane;
	const { bodyOf } = shared;
	useLayoutEffect(() => {
		if (activePane === undefined) return;
		const element = bodyOf(activePane);
		body.current!.prepend(element);
		return () => element.remove();
	}, [activePane, bodyOf]);
	// A press in the active pane (its header or body, a layout nested in it included) focuses it in place (`by: "press"`:
	// the host moves no history step) once its click is over, unless that click opened something (`afterClick`). A native
	// listener in the capture phase: the pane's view is portalled from the layout's root, so its React events never pass
	// this group, and a view stopping a press must not keep its pane from the focus. Presses on this group's band are its
	// tabs' own (`show`), and so are a nested layout's band and dividers: a nested tab's click focuses through its host's
	// step, a nested drag or resize moves nothing. A press in nested panes focuses from the inside out (`pressed`), so the
	// host of an outer pane focuses it once, with what the inner pane's host made of its piece.
	const section = useRef<HTMLElement>(null);
	const header = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const press = (event: PointerEvent) => {
			// The target is the DOM's (a trust boundary for its type): an element in this group's header or body, else no
			// pane's.
			const at = event.target instanceof Element ? event.target : null;
			if (at === null || (!body.current!.contains(at) && header.current?.contains(at) !== true)) return;
			let focuses = pressed.get(event);
			if (focuses === undefined) {
				focuses = [];
				pressed.set(event, focuses);
			}
			if (activePane !== undefined && at.closest("[data-pane-tabs], [data-pane-divider]") === null)
				focuses.push(() => {
					const latest = shared.latest.current;
					// The click may have closed the pane (a view's own close): nothing left to focus.
					if (latest.focused !== activePane && groupOf(latest.tree, activePane) !== undefined)
						latest.onFocus(activePane, { by: "press" });
				});
			// The innermost group the press is in (its own header or body the nearest) is the last to meet it.
			const part = at.closest("[data-pane-body], [data-pane-header]");
			if (part !== body.current && part !== header.current) return;
			pressed.delete(event);
			afterClick(element.ownerDocument.defaultView!, shared.moves, () => {
				for (const focus of focuses.reverse()) focus();
			});
		};
		const element = section.current!;
		element.addEventListener("pointerdown", press, { capture: true });
		return () => element.removeEventListener("pointerdown", press, { capture: true });
	}, [shared.latest, shared.moves, activePane]);
	return (
		<section
			className={styles.group}
			data-focused={focused ? "" : undefined}
			data-pane-group={group.paneGroup}
			ref={section}
		>
			<TabBar
				focused={focused}
				group={group}
				insertAt={target?.kind === "tabs" ? target.index : undefined}
				onClose={(panes) => shared.latest.current.onClose(panes)}
				onDrag={shared.startDrag}
				onShow={show}
				panes={shared.panes}
			/>
			{active?.header === undefined ? null : (
				<div className={styles.header} data-pane-header={active.pane} ref={header}>
					{active.header}
				</div>
			)}
			<div className={styles.body} data-pane={active?.pane} data-pane-body="" ref={body}>
				{target?.kind === "body" ? <div className={styles.drop} data-drop={target.edge} /> : null}
			</div>
		</section>
	);
}
