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
// With `extendIntoTitleBar` the layout can draw in the shared row (the chrome's `TitleRow`; none on a phone or
// under a bar of the chrome's own). Its composition, the splits and groups, lies below the row; the row above it is its
// root's padding, empty, and the window drags from it. One decision for the whole composition: its tabs go up or stay
// down. A top group is one along the composition's top edge: the first shown child of every stacked split on its way
// from the root, every child of one side by side (a zoomed group, shown alone, is one too). Up, the bands of the top
// groups fill the row above their groups, their tabs standing on its bottom edge (tab-bar.module.css). Each top
// group first uses the free span over its own pane. A narrow group can borrow space from its neighbours along the
// row, leaving every band its minimum. Only if the row itself cannot fit them do the tabs stay below it. Only
// geometry decides, never the number or titles of the tabs. One observer follows the root and top groups, and
// the row tells of its own changes
// (TitleRow.watch). A pane's body takes the row's height away, so a nested layout never reserves it.

import { Chip } from "@earendil-works/elanor-react";
import { createPortal, useMessages } from "@earendil-works/p4/v1/web";
import { type RowSpan, type TitleRow, useTitleRow, widestFree } from "@earendil-works/p4/v1/web/chrome";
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
import { PaneBand } from "./pane-band.tsx";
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
import { PaneShown } from "./pane-shown.ts";
import styles from "./pane-splits.module.css";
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
	/** The ref of a top band (`useTopBands`) when the layout extends into the title bar; else `undefined`. */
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
	const minimum = useRef<HTMLDivElement>(null);
	const row = useTitleRow();
	const topBand = useTopBands(splits, minimum, props.extendIntoTitleBar === true ? row : null);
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
	// What shows: each group's active pane, or a zoomed group's alone (the others are kept out of sight).
	const zoomedActive = zoomed === undefined ? undefined : shownActive(zoomedNow!, panes);
	const shownPanes = new Set(zoomedActive === undefined ? active : [zoomedActive]);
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
			{topBand === undefined ? null : <div aria-hidden="true" className={styles.bandMinimum} ref={minimum} />}
			{/* After the tree: a group's body holds its panes' elements before the panes' own effects run. */}
			{mounted.map((id) =>
				createPortal(
					<CommandScopeProvider scope={scopeOf(id)}>
						<PaneShown value={shownPanes.has(id)}>{panes.get(id)!.content}</PaneShown>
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

/** A top band and its group, the band's parent. */
type TopBand = { readonly band: HTMLElement; readonly group: HTMLElement };

/**
 * In `row` (`null`: none), the ref of each top band (else `undefined`): the composition's decision (`data-title-row`,
 * `up` or `down`, on `splits`, its root) and each band's clearances, written whenever the layout, a top group or the
 * row changes, and as a band joins or leaves. One observer for the layout, made once it is laid out; a band met before
 * then is observed as it is made.
 */
function useTopBands(
	splits: RefObject<HTMLDivElement | null>,
	minimum: RefObject<HTMLDivElement | null>,
	row: TitleRow | null,
): RefCallback<HTMLElement> | undefined {
	const [bands] = useState(() => new Set<TopBand>());
	const placing = useRef<{ readonly observer: ResizeObserver; readonly place: () => void } | undefined>(undefined);
	// A layout effect: the first decision lands before the first paint, so no band is drawn once in the wrong place. The
	// splits' own root, not the layout's: a parent's ref is not set yet when this runs.
	useLayoutEffect(() => {
		const root = splits.current;
		const size = minimum.current;
		if (row === null || root === null || size === null) return;
		// Reserve the row before measuring its height, even on the first placement.
		root.setAttribute("data-title-row", "down");
		const place = () => placeBands(root, size, bands, row.free());
		const observer = new ResizeObserver(place);
		observer.observe(root);
		// Text size can change without resizing the host's fixed row or any group.
		observer.observe(size);
		for (const top of bands) observer.observe(top.group);
		const unwatch = row.watch(place);
		placing.current = { observer, place };
		place();
		return () => {
			unwatch();
			observer.disconnect();
			placing.current = undefined;
			root.removeAttribute("data-title-row");
			for (const top of bands) clearBand(top.band);
		};
	}, [splits, minimum, row, bands]);
	// One function for the layout's life: a band's ref that changed would leave and join again at every render. It
	// answers its cleanup, so React never calls it with `null`.
	const [join] = useState(() => (band: HTMLElement) => {
		const top: TopBand = { band, group: band.parentElement! };
		bands.add(top);
		placing.current?.observer.observe(top.group);
		placing.current?.place();
		return () => {
			bands.delete(top);
			placing.current?.observer.unobserve(top.group);
			clearBand(band);
			placing.current?.place();
		};
	});
	return row === null ? undefined : join;
}

/**
 * Read each group's share of the row before writing any band's placement. The row's padding and a band's minimum
 * height stay the same up or down, so moving the bands cannot reverse the decision on the next resize.
 */
function placeBands(
	root: HTMLElement,
	minimum: HTMLElement,
	bands: ReadonlySet<TopBand>,
	free: readonly RowSpan[],
): void {
	const { width, height } = minimum.getBoundingClientRect();
	const groups = Array.from(bands, ({ band, group }) => ({ band, box: group.getBoundingClientRect() }));
	const row = root.getBoundingClientRect();
	const fits = height <= Number.parseFloat(getComputedStyle(root).paddingBlockStart);
	const measured = fits ? groupSpans(groups, free, row, width) : undefined;
	const up = measured !== undefined;
	const place = up ? "up" : "down";
	if (root.getAttribute("data-title-row") !== place) root.setAttribute("data-title-row", place);
	if (!up) {
		for (const top of bands) clearBand(top.band);
		return;
	}
	for (const { band, left, right } of measured) {
		setLength(band, "--band-clear-left", left);
		setLength(band, "--band-clear-right", right);
	}
}

/**
 * Keep each strip over its pane wherever possible. When a splitter or a host control leaves too little room, use
 * the nearest boundary that leaves this strip its minimum and still has space for the remaining strips. Only
 * move the strips, never the panes or their resize targets. Coordinates are physical even in a right-to-left app.
 */
function groupSpans(
	groups: { band: HTMLElement; box: DOMRect }[],
	free: readonly RowSpan[],
	row: RowSpan,
	width: number,
) {
	if (groups.length === 0) return undefined;
	const aligned = groups.flatMap(({ band, box }) => {
		const span = widestFree(free, box.left, box.right);
		return span === undefined || span.right - span.left < width
			? []
			: [{ band, left: span.left - box.left, right: box.right - span.right }];
	});
	if (aligned.length === groups.length) return aligned;
	// The row can continue beyond the grid, for example above a sidebar. Borrow only what we need from
	// that space, and only within the same uninterrupted span as the grid.
	const needed = width * groups.length;
	const available = free.filter((span) => span.right - span.left >= needed);
	const space = widestFree(available, row.left, row.right);
	if (space === undefined) return undefined;
	const whole = available.find((span) => span.left <= space.left && span.right >= space.right)!;
	let left = Math.max(whole.left, Math.min(space.left, space.right - needed));
	const end = Math.max(space.right, left + needed);
	return groups
		.sort((a, b) => a.box.left - b.box.left)
		.map(({ band, box }, index) => {
			const after = groups.length - index - 1;
			const right = after === 0 ? end : Math.min(Math.max(box.right, left + width), end - after * width);
			const result = { band, left: left - box.left, right: box.right - right };
			left = right;
			return result;
		});
}

/** Takes a band's clearances off: down, or no longer a top band. */
function clearBand(band: HTMLElement): void {
	band.style.removeProperty("--band-clear-left");
	band.style.removeProperty("--band-clear-right");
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
			<PaneBand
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
