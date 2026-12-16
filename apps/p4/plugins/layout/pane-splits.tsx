// The pane layout from 48rem (`PaneLayout`): the host's whole tree, its splits side by side or stacked. A group none of
// whose panes the host lists (or a split none of whose groups shows) takes no room, the shown children sharing the
// split, so a divider always sits between two shown children of one of the host's splits and every key and path is the
// host's.
//
// Every change reaches the host as an edit by ids (`PaneEdit`), applied to its tree as it is then. A resize drag shows
// live and hands the host one edit as it ends, so a host storing it writes once per drag and a pane added meanwhile
// stays. A drag under way when the layout unmounts stops there, handing nothing.
//
// Every group has its band, also a group of one pane and a pane alone that can't close, so the layout always names what
// it shows; the host's end for the group (`groupEnd`) follows its tabs. Which group holds the focused pane shows only
// on its band, so a lone group has no mark of its own. Drops land only on this layout's own groups, so a drag never
// crosses into a nested layout.
//
// Each group's active pane is rendered at one place for the layout's life (a portal into its own element, which the
// group's body holds), so a pane whose group moves in the tree keeps its mounted view and state; switching a group's
// tab still mounts the other, and unmounts the one left but where the host keeps it mounted (`Pane.keepMounted`): its
// element stays in the group's body, hidden and never moved there, so its view keeps its state (an iframe its
// document). The divider, the preview and the ghost's placement are design tokens over plain elements (not in Elanor).
//
// With `titleRow` the top groups' bands draw in the window's title row (`TabBar`'s `topBand`). A top group is one at
// the layout's top edge: the first shown child of every stacked split on its way from the root (a zoomed group, shown
// alone, is one too). A top band's padding keeps it clear of the window's controls and the chrome's items, from its
// group's edges in the viewport (never the band's own, which its padding would move), which one observer per layout
// writes on the band as the layout or a top group resizes; the same observer watches each band's probe, the row's free
// span over its group less the least a band needs there, and draws the band below the row where it is empty. The row's
// own measures (`--title-row-*`, the chrome's) change through CSS alone, and the probe with them. A stacked split's
// first child keeps a top band's room (pane-splits.module.css), so the next band never starts in the row. A pane's
// body takes the row's measures away, so nothing in a pane, a nested layout included, reads the row.

import { Chip } from "@earendil-works/elanor-react";
import { createPortal, useMessages } from "@earendil-works/p4/v1/web";
import {
	CommandScopeProvider,
	type ElementCommandScope,
	useDefaultCommandScope,
	useKeyedCommandScopes,
} from "@earendil-works/p4/v1/web/kit";
import {
	Fragment,
	type PointerEvent as ReactPointerEvent,
	type RefCallback,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { Pane, PaneLayoutProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { SelectAllCommand } from "./pane-commands.tsx";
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
	swallowClick,
} from "./pane-drag.ts";
import styles from "./pane-splits.module.css";
import { TabBar } from "./tab-bar.tsx";
import {
	applyPaneEdit,
	groupOf,
	groupsOf,
	type PaneEdit,
	type PaneGroup,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	type PaneSplit,
	pairShare,
	type ResizeEdit,
	splitRange,
	zoomedGroup,
} from "./tree.ts";

/** What every node of the layout reads: the layout's props (the latest too), its panes by id, and the drag. */
type Shared = {
	readonly props: PaneLayoutProps;
	readonly latest: { readonly current: PaneLayoutProps };
	readonly panes: ReadonlyMap<PaneId, Pane>;
	readonly target: DropTarget | undefined;
	readonly startDrag: (pane: PaneId, event: ReactPointerEvent) => void;
	/** Each mounted pane's own element, which its group's body holds and its content is portalled into. */
	readonly bodyOf: (pane: PaneId) => HTMLElement;
	/** Each active pane's command scope, its header's and its content's alike. */
	readonly scopeOf: (pane: PaneId) => ElementCommandScope;
	/** Shows the divider drag's `edit` applied to the host's tree (`undefined`: the host's tree as it is). */
	readonly resizing: (edit: ResizeEdit | undefined) => void;
	/** Follows a drag the layout began (`followDrag`), stopped without a call when the layout unmounts. */
	readonly follow: typeof followDrag;
	/** The zoomed group, where it shows: drawn alone, the others kept mounted out of sight. */
	readonly zoomed: PaneGroupId | undefined;
	/** With the layout's `titleRow`, the ref of a top band's probe (`useTopBands`); without it, `undefined`. */
	readonly topBand: RefCallback<HTMLElement> | undefined;
};

/** The split form of the layout, `root` being the layout's root element (its drops' scope). */
export function PaneSplits(props: PaneLayoutProps & { readonly root: RefObject<HTMLDivElement | null> }) {
	const latest = useRef<PaneLayoutProps>(props);
	latest.current = props;
	const [drag, setDrag] = useState<{ readonly target: DropTarget | undefined; readonly ghost: Ghost } | undefined>(
		undefined,
	);
	const [outside, setOutside] = useState<{
		readonly target: DropTarget | undefined;
		readonly ghost: Ghost | undefined;
	}>(NONE);
	// The divider drag's edit, shown applied to the host's tree as it is at each render until the drag ends.
	const [resized, setResized] = useState<ResizeEdit | undefined>(undefined);
	const follow = useFollow();
	const splits = useRef<HTMLDivElement>(null);
	const topBand = useTopBands(splits, props.titleRow === true);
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
		const tab = event.currentTarget;
		let dragged = false;
		follow(
			event,
			(x, y) => {
				dragged = true;
				setDrag({ target: own(x, y), ghost: { title, icon: Icon, x, y } });
			},
			(at) => {
				setDrag(undefined);
				// A drag moves the arrangement only: the click its release makes on its own tab shows nothing.
				if (dragged) swallowClick(tab);
				const target = at === undefined ? undefined : own(at.x, at.y);
				const edit = target === undefined ? undefined : dropEdit(latest.current.tree, pane, target);
				if (edit !== undefined) latest.current.onChange(edit);
			},
		);
	};
	const tree = resized === undefined ? props.tree : applyPaneEdit(props.tree, resized);
	const ghost = drag?.ghost ?? outside.ghost;
	const mounted = groupsOf(tree).flatMap((group) => mountedIn(group, panes));
	const active = groupsOf(tree).flatMap((group) => {
		const shown = shownActive(group, panes);
		return shown === undefined ? [] : [shown];
	});
	const bodyOf = usePaneBodies(mounted);
	const scopeOf = useKeyedCommandScopes("pane", mounted);
	// The host's focused pane, where shown, is where a press with nothing focused inside the layout goes.
	const { focused } = props;
	useDefaultCommandScope(focused !== undefined && active.includes(focused) ? scopeOf(focused) : undefined);
	const zoomedNow = zoomedGroup(tree);
	const zoomed = zoomedNow !== undefined && shows(zoomedNow, panes) ? zoomedNow.paneGroup : undefined;
	const shared: Shared = {
		props,
		latest,
		panes,
		target: drag?.target ?? outside.target,
		startDrag,
		bodyOf,
		scopeOf,
		resizing: setResized,
		follow,
		zoomed,
		topBand,
	};
	return (
		<div
			className={styles.root}
			data-dragging={drag === undefined ? undefined : ""}
			data-zoomed={zoomed === undefined ? undefined : ""}
			ref={splits}
		>
			{/* A tree with no tab at all is its one empty group (an outside drop may land there); one whose panes are all
			hidden draws nothing. */}
			{shows(tree, panes) || (tree.kind === "group" && tree.tabs.length === 0) ? (
				<NodeView node={tree} path={[]} shared={shared} top />
			) : null}
			{/* After the tree: a group's body holds its panes' elements before the panes' own effects run. */}
			{mounted.map((id) =>
				createPortal(
					<CommandScopeProvider scope={scopeOf(id)}>
						{panes.get(id)!.content}
						<SelectAllCommand pane={bodyOf(id)} />
					</CommandScopeProvider>,
					bodyOf(id),
					id,
				),
			)}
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

/** A top band's elements: its probe (tab-bar.tsx), the band, its parent, and its group, the band's parent. */
type TopBand = { readonly probe: HTMLElement; readonly band: HTMLElement; readonly group: HTMLElement };

/**
 * With `titleRow`, the ref of each top band's probe (else `undefined`): for as long as the band is one, its group's
 * edges in the viewport (`--band-left` from the viewport's left, `--band-right` from its right), which its clearance in
 * the title row reads (tab-bar.module.css), and its place (`data-title-row`: `in` the row where its probe has a width,
 * else `below` it) are written on it whenever the layout (`splits`, its root), a top group or a probe resizes; gone
 * once it is no longer one. One observer for all of them, made once the layout is laid out; a band met before then is
 * observed as it is made.
 */
function useTopBands(
	splits: RefObject<HTMLDivElement | null>,
	titleRow: boolean,
): RefCallback<HTMLElement> | undefined {
	const [bands] = useState(() => new Set<TopBand>());
	const observer = useRef<ResizeObserver | undefined>(undefined);
	// A layout effect: the observer's first measure lands before the first paint, so no band is drawn once under the
	// window's controls. The splits' own root, not the layout's: a parent's ref is not set yet when this runs.
	useLayoutEffect(() => {
		if (!titleRow) return;
		const resized = new ResizeObserver(() => placeBands(bands));
		resized.observe(splits.current!);
		for (const top of bands) observeBand(resized, top);
		observer.current = resized;
		return () => {
			resized.disconnect();
			observer.current = undefined;
		};
	}, [splits, titleRow, bands]);
	// One function for the layout's life: a probe's ref that changed would leave and join again at every render. It
	// answers its cleanup, so React never calls it with `null`.
	const [join] = useState(() => (probe: HTMLElement) => {
		const band = probe.parentElement!;
		const top: TopBand = { probe, band, group: band.parentElement! };
		bands.add(top);
		if (observer.current !== undefined) observeBand(observer.current, top);
		return () => {
			bands.delete(top);
			observer.current?.unobserve(top.group);
			observer.current?.unobserve(probe);
			band.style.removeProperty("--band-left");
			band.style.removeProperty("--band-right");
			band.removeAttribute("data-title-row");
		};
	});
	return titleRow ? join : undefined;
}

/**
 * Observes a top band's group and probe. Neither one's size follows what is written on the band: the group's is its
 * split's share, and the probe's the row's free span over the group, the same in and below the row.
 */
function observeBand(observer: ResizeObserver, top: TopBand): void {
	observer.observe(top.group);
	observer.observe(top.probe);
}

/**
 * Writes each of `bands`' group's edges in the viewport and its place (`useTopBands`), all measured first, then written
 * where changed. A probe may be measured before the edges it follows are written: its resize then calls the observer
 * again in the same frame (it lies deeper than a group and the layout), so the place is right before the band paints.
 */
function placeBands(bands: ReadonlySet<TopBand>): void {
	const width = document.documentElement.clientWidth;
	const measured = [...bands].map((top) => ({
		top,
		group: top.group.getBoundingClientRect(),
		fits: top.probe.getBoundingClientRect().width > 0,
	}));
	for (const { top, group, fits } of measured) {
		setLength(top.band, "--band-left", group.left);
		setLength(top.band, "--band-right", width - group.right);
		const place = fits ? "in" : "below";
		if (top.band.getAttribute("data-title-row") !== place) top.band.setAttribute("data-title-row", place);
	}
}

/** Sets `element`'s custom property `name` to `px` pixels where its text changes: each write restyles the band. */
function setLength(element: HTMLElement, name: string, px: number): void {
	const text = `${px}px`;
	if (element.style.getPropertyValue(name) !== text) element.style.setProperty(name, text);
}

/**
 * `followDrag` for drags this layout begins: each drag's detach is kept while it runs, and every one still running is
 * detached when the layout unmounts, so a release after that calls nothing (no edit to a host that left).
 */
function useFollow(): typeof followDrag {
	const [running] = useState(() => new Set<() => void>());
	useEffect(
		() => () => {
			for (const detach of running) detach();
			running.clear();
		},
		[running],
	);
	// One function for the layout's life.
	const [follow] = useState(() => {
		const follow: typeof followDrag = (event, moved, ended) => {
			const detach = followDrag(event, moved, (at) => {
				running.delete(detach);
				ended(at);
			});
			running.add(detach);
			return detach;
		};
		return follow;
	});
	return follow;
}

/** Whether `node` holds a pane the host lists in `panes` (one that doesn't takes no room). */
function shows(node: PaneNode, panes: ReadonlyMap<PaneId, Pane>): boolean {
	if (node.kind === "group") return shownActive(node, panes) !== undefined;
	return node.children.some((child) => shows(child, panes));
}

/** The pane `group` shows: its active one where the host lists it, else its first listed tab (none: nothing). */
function shownActive(group: PaneGroup, panes: ReadonlyMap<PaneId, Pane>): PaneId | undefined {
	if (group.active !== null && panes.has(group.active)) return group.active;
	return group.tabs.find((tab) => panes.has(tab));
}

/**
 * The panes `group` keeps mounted: the one it shows first (`shownActive`), then each other tab the host lists with
 * `keepMounted`, in the group's order.
 */
function mountedIn(group: PaneGroup, panes: ReadonlyMap<PaneId, Pane>): readonly PaneId[] {
	const shown = shownActive(group, panes);
	if (shown === undefined) return [];
	return [shown, ...group.tabs.filter((tab) => tab !== shown && panes.get(tab)?.keepMounted === true)];
}

/** The attribute marking a pane's own element among a group body's children. */
const PANE_ELEMENT = "data-pane-element";

/**
 * Each of the `mounted` panes' own element (marked `data-pane-element`; its look, shown or kept hidden, is set by its
 * group), made once per pane while it stays mounted anywhere in the tree, dropped once it isn't.
 */
function usePaneBodies(mounted: readonly PaneId[]): (pane: PaneId) => HTMLElement {
	const [bodies] = useState(() => new Map<PaneId, HTMLElement>());
	// One function for the layout's life: a group's body effect depends on it.
	const [bodyOf] = useState(() => (pane: PaneId) => {
		let body = bodies.get(pane);
		if (body === undefined) {
			body = document.createElement("div");
			body.setAttribute(PANE_ELEMENT, "");
			bodies.set(pane, body);
		}
		return body;
	});
	useEffect(() => {
		const still = new Set(mounted);
		for (const pane of bodies.keys()) if (!still.has(pane)) bodies.delete(pane);
	});
	return bodyOf;
}

/**
 * Draws pane `pane`'s own element as its group shows it (`shown`) or keeps it hidden (`data-pane-kept`): a class for
 * each, so the chrome's scroll keeping counts only the shown one's place among the body's children.
 */
function showPane(element: HTMLElement, pane: PaneId, shown: boolean): void {
	const className = shown ? styles.content : styles.kept;
	if (element.className === className) return;
	element.className = className;
	if (shown) element.removeAttribute("data-pane-kept");
	else element.setAttribute("data-pane-kept", pane);
}

/**
 * The edit dropping `pane` on `target` makes: a move into the target's band before its tab, a split of the target's
 * group, or (its middle) a move to the end of another group; none for its own group's middle. The focus stays (target
 * §21: a drag changes the arrangement, not the history).
 */
function dropEdit(tree: PaneNode, pane: PaneId, target: DropTarget): PaneEdit | undefined {
	const { paneGroup } = target;
	if (target.kind === "tabs") return { kind: "move", pane, paneGroup, before: target.before };
	if (target.edge !== "center") return { kind: "split", pane, paneGroup, edge: target.edge };
	if (groupOf(tree, pane)?.paneGroup === paneGroup) return undefined;
	return { kind: "move", pane, paneGroup, before: null };
}

/** A node of the tree that shows: a split, or a group; `top`: its top edge is the layout's. */
function NodeView(props: {
	readonly node: PaneNode;
	readonly path: readonly number[];
	readonly shared: Shared;
	readonly top: boolean;
}) {
	const { node, top } = props;
	return node.kind === "group" ? (
		<GroupView group={node} shared={props.shared} top={top} />
	) : (
		<SplitView path={props.path} shared={props.shared} split={node} top={top} />
	);
}

/**
 * A split: the children that show with their shares (one that doesn't takes no room), a divider between each two shown
 * neighbours.
 */
function SplitView(props: {
	readonly split: PaneSplit;
	readonly path: readonly number[];
	readonly shared: Shared;
	readonly top: boolean;
}) {
	const { split, path, shared } = props;
	const shown = split.children.flatMap((child, index) => (shows(child, shared.panes) ? [index] : []));
	// The shown children's room: each is drawn at its share of it (grow factors under 1 in all would leave the rest of
	// the split blank), and a divider's move is a share of it.
	const room = shown.reduce((sum, index) => sum + split.sizes[index]!, 0);
	const { zoomed } = shared;
	return (
		<div className={styles.split} data-direction={split.direction}>
			{shown.map((index, at) => {
				const child = split.children[index]!;
				// Zoomed: the child holding the zoomed group takes the whole split, the others stay mounted out of sight
				// (their views keep their state) and no divider shows.
				const out = zoomed !== undefined && !groupsOf(child).some((group) => group.paneGroup === zoomed);
				// The split's top edge is every child's side by side, the first shown child's stacked, and zoomed the one
				// shown alone.
				const top = props.top && !out && (split.direction === "row" || zoomed !== undefined || at === 0);
				// A top child keeps a top band's room where the layout draws them in the row (pane-splits.module.css).
				const keepsBand = top && shared.topBand !== undefined;
				return (
					// A child keeps its identity by its first group while the tree around it changes.
					<Fragment key={groupsOf(child)[0]!.paneGroup}>
						{at === 0 || zoomed !== undefined ? null : (
							<Divider
								first={shown[at - 1]!}
								second={index}
								path={path}
								room={room}
								shared={shared}
								split={split}
							/>
						)}
						<div
							className={styles.cell}
							data-share={split.sizes[index]!.toFixed(3)}
							data-top-band={keepsBand ? "" : undefined}
							style={
								zoomed === undefined
									? { flexGrow: split.sizes[index]! / room }
									: out
										? { display: "none" }
										: { flexGrow: 1 }
							}
						>
							<NodeView node={child} path={[...path, index]} shared={shared} top={top} />
						</div>
					</Fragment>
				);
			})}
		</div>
	);
}

/** How far an arrow key moves a divider: a share of its split's shown room. */
const KEY_STEP = 0.05;

/**
 * The divider between children `first` and `second` of `split` (at `path`; `room` the shown children's shares
 * together), dragged or stepped with the arrow keys: each hands the host a resize naming the two children by a group of
 * each.
 */
function Divider(props: {
	readonly split: PaneSplit;
	readonly path: readonly number[];
	readonly first: number;
	readonly second: number;
	readonly room: number;
	readonly shared: Shared;
}) {
	const { split, path, first, second, room, shared } = props;
	const { t } = useMessages(messages);
	const row = split.direction === "row";
	const sizes = [split.sizes[first]!, split.sizes[second]!] as const;
	// The range this boundary moves in, announced as the share of the shown room before it (a pair under twice the
	// minimum moves less).
	const range = splitRange(sizes[0], sizes[1]);
	const edit = (delta: number): ResizeEdit => ({
		kind: "resize",
		direction: split.direction,
		first: groupsOf(split.children[first]!)[0]!.paneGroup,
		second: groupsOf(split.children[second]!)[0]!.paneGroup,
		share: pairShare(sizes[0], sizes[1], delta * room),
	});
	const start = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		// The pointer's moves stay the divider's until it is released: without it, a frame under the pointer (a page's,
		// a file's) takes them, the divider stops and catches up as the pointer leaves the frame, flickering.
		event.currentTarget.setPointerCapture(event.pointerId);
		const container = event.currentTarget.parentElement?.getBoundingClientRect();
		if (container === undefined) return;
		const size = row ? container.width : container.height;
		const from = row ? event.clientX : event.clientY;
		// Shown live, applied to the host's tree at each render; handed to the host once, as the drag ends (cancelled:
		// the sizes it reached).
		let last: ResizeEdit | undefined;
		shared.follow(
			event,
			(x, y) => {
				last = edit(((row ? x : y) - from) / size);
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
			aria-disabled={range.fixed ? true : undefined}
			aria-valuemax={Math.round((range.max / room) * 100)}
			aria-valuemin={Math.round((range.min / room) * 100)}
			aria-valuenow={Math.round((sizes[0] / room) * 100)}
			className={styles.divider}
			data-direction={split.direction}
			data-pane-divider={[...path, first].join(".")}
			onKeyDown={(event) => {
				const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
				if (step === undefined) return;
				event.preventDefault();
				shared.latest.current.onChange(edit(step * KEY_STEP));
			}}
			onPointerDown={start}
			role="separator"
			tabIndex={0}
		/>
	);
}

/**
 * The controls a press inside a pane acts on alone, focusing no pane (target §21, "The pane grid"): a link, a button,
 * a native control that acts on a press (a select, a summary, a button-like or check input; a text field is no
 * control: typing in it works in its pane), an element with a control's role (Elanor's file tree rows are
 * `treeitem`s). A press on one is that control's act, so an open's step is the only one and Back returns to what was
 * shown.
 */
const CONTROLS = [
	"a[href]",
	"button",
	"select",
	"summary",
	'input[type="button"]',
	'input[type="submit"]',
	'input[type="reset"]',
	'input[type="checkbox"]',
	'input[type="radio"]',
	'[role="button"]',
	'[role="link"]',
	'[role="treeitem"]',
	'[role="tab"]',
	'[role="menuitem"]',
	'[role="option"]',
	'[role="checkbox"]',
	'[role="switch"]',
	'[role="radio"]',
].join(", ");

/** Where a press focuses no pane: a nested layout's band or divider (that layout's), a control (`CONTROLS`). */
const NOT_A_PRESS = ["[data-pane-tabs]", "[data-pane-divider]", CONTROLS].join(", ");

/**
 * What takes the focus itself on a press (a press on anything else focuses its pane's body): a field, an editable
 * element, a control, an element with a tab index of its own (a file tree's row); not a pane's body.
 */
const FOCUSABLE = [
	"a[href]",
	"button",
	"input",
	"select",
	"textarea",
	"[contenteditable]:not([contenteditable='false'])",
	"[tabindex]:not([data-pane-body])",
].join(", ");

/**
 * The focus calls of the groups a press is in, gathered as it passes them from the outside in (the capture phase) and
 * made by the innermost, innermost first.
 */
const pressed = new WeakMap<Event, (() => void)[]>();

/**
 * A group: its band of tabs (a top band where the layout draws its top bands in the window's title row and `top`, its
 * top edge being the layout's), its active pane's header and body, the drop's preview while something is dragged over.
 */
function GroupView(props: { readonly group: PaneGroup; readonly shared: Shared; readonly top: boolean }) {
	const { group, shared } = props;
	const target = shared.target?.paneGroup === group.paneGroup ? shared.target : undefined;
	const activePane = shownActive(group, shared.panes);
	const active = activePane === undefined ? undefined : shared.panes.get(activePane);
	const focused = shared.props.focused !== undefined && group.tabs.includes(shared.props.focused);
	const show = (pane: PaneId) => {
		const latest = shared.latest.current;
		// A press on the tab of the focused pane, shown, changes nothing: no edit to store, no focus to move.
		if (latest.focused === pane && groupOf(latest.tree, pane)?.active === pane) return;
		latest.onChange({ kind: "activate", pane });
		latest.onFocus(pane, { by: "tab" });
	};
	// The body holds its mounted panes' elements (each pane's content is portalled into its own from the layout's root).
	const body = useRef<HTMLDivElement>(null);
	const { bodyOf, scopeOf } = shared;
	const mounted = mountedIn(group, shared.panes);
	// At every render, cheap where nothing changed: an element already in this body stays where it is, as moving an
	// iframe in the document loads it anew. One no longer this group's leaves (another group's layout effect may have
	// taken it first: it is no longer here then); a group unmounting takes its body, and so the elements still in it.
	useLayoutEffect(() => {
		const own = body.current!;
		const elements = new Set<Element>();
		for (const pane of mounted) {
			const element = bodyOf(pane);
			elements.add(element);
			showPane(element, pane, pane === activePane);
			if (element.parentElement !== own) own.prepend(element);
		}
		for (let index = own.children.length - 1; index >= 0; index--) {
			const child = own.children[index]!;
			if (child.hasAttribute(PANE_ELEMENT) && !elements.has(child)) child.remove();
		}
	});
	// The active pane's element and the body are the pane's scope: the body takes the DOM's focus on a press on nothing
	// focusable (below), and a key then starts in the pane's scope, as one pressed in its content does.
	useLayoutEffect(() => {
		if (activePane === undefined) return;
		const scope = scopeOf(activePane);
		const unmarkElement = scope.ref(bodyOf(activePane));
		const unmarkBody = scope.ref(body.current);
		return () => {
			unmarkElement?.();
			unmarkBody?.();
		};
	}, [activePane, bodyOf, scopeOf]);
	// A press in the active pane (its header or body, a layout nested in it included) focuses it in place (`by: "press"`:
	// the host moves no history step). A native listener in the capture phase: the pane's view is portalled from the
	// layout's root, so its React events never pass this group, and a view stopping a press must not keep its pane from
	// the focus. Presses on this group's band are its tabs' own (`show`), and so are a nested layout's band and dividers:
	// a nested tab's click focuses through its host's step, a nested drag or resize moves nothing. A press in nested
	// panes focuses from the inside out (`pressed`), so the host of an outer pane focuses it once, with what the inner
	// pane's host made of its piece. A press on a control (`CONTROLS`) focuses nothing: it is that control's act alone,
	// an open's step the only one, whenever the open lands (target §21).
	const section = useRef<HTMLElement>(null);
	const header = useRef<HTMLDivElement>(null);
	// The header is the pane's scope too: a press in it starts where one in the pane's content does.
	const hasHeader = active?.header !== undefined;
	useLayoutEffect(() => {
		if (activePane === undefined || !hasHeader) return;
		return scopeOf(activePane).ref(header.current);
	}, [activePane, hasHeader, scopeOf]);
	useEffect(() => {
		const press = (event: PointerEvent) => {
			// Only the primary button presses: a middle press (a link to a new tab) or a right one (a menu) moves no
			// focus.
			if (event.button !== 0) return;
			// The target is the DOM's (a trust boundary for its type): an element in this group's header or body, else no
			// pane's.
			const at = event.target instanceof Element ? event.target : null;
			if (at === null || (!body.current!.contains(at) && header.current?.contains(at) !== true)) return;
			let focuses = pressed.get(event);
			if (focuses === undefined) {
				focuses = [];
				pressed.set(event, focuses);
			}
			if (activePane !== undefined && at.closest(NOT_A_PRESS) === null)
				focuses.push(() => {
					const latest = shared.latest.current;
					if (latest.focused !== activePane) latest.onFocus(activePane, { by: "press" });
				});
			// The innermost group the press is in (its own header or body the nearest) is the last to meet it.
			const part = at.closest("[data-pane-body], [data-pane-header]");
			if (part !== body.current && part !== header.current) return;
			pressed.delete(event);
			for (const focus of focuses.reverse()) focus();
			// The DOM's focus follows the press to the pane's body where it lands on nothing taking the focus itself (a
			// field, the composer, a control, a terminal's screen focusing its own field on the click): the keys and the
			// scrolling keys then act on the pane pressed.
			if (activePane !== undefined && at.closest(FOCUSABLE) === null) body.current!.focus({ preventScroll: true });
		};
		const element = section.current!;
		element.addEventListener("pointerdown", press, { capture: true });
		return () => element.removeEventListener("pointerdown", press, { capture: true });
	}, [shared.latest, activePane]);
	return (
		<section
			className={styles.group}
			data-focused={focused ? "" : undefined}
			data-pane-group={group.paneGroup}
			data-zoomed={group.paneGroup === shared.zoomed ? "" : undefined}
			ref={section}
		>
			<TabBar
				end={shared.props.groupEnd?.(group.paneGroup)}
				inUse={activePane}
				focused={focused}
				group={group}
				insertBefore={target?.kind === "tabs" ? target.before : undefined}
				onClose={(panes) => shared.latest.current.onClose(panes)}
				onDrag={shared.startDrag}
				onKeep={(pane) => shared.latest.current.onChange({ kind: "keep", pane })}
				onShow={show}
				panes={shared.panes}
				topBand={props.top ? shared.topBand : undefined}
			/>
			{active?.header === undefined ? null : (
				// Keyed by its pane: another pane's header is another mount, so no header's state reaches the next pane.
				<div className={styles.header} data-pane-header={active.pane} key={active.pane} ref={header}>
					<CommandScopeProvider scope={scopeOf(active.pane)}>{active.header}</CommandScopeProvider>
				</div>
			)}
			<div className={styles.body} data-pane={active?.pane} data-pane-body="" ref={body} tabIndex={-1}>
				{target?.kind === "body" ? <div className={styles.drop} data-drop={target.edge} /> : null}
			</div>
		</section>
	);
}
