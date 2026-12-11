// The coding rail's headless model (target §20, "The rail"): every rule the rail draws by, as a pure function of what
// the app's frame holds (`rail-data.tsx`), so a redesign replaces views and CSS only, and each rule is one test over
// the fixtures (`fixtures/rail.ts`). No React, no markup, no reads: the inputs are plain data and callbacks.
// - Sections: `CodingRailSections` as composed.
// - Levels: a held level's sessions (newest activity first; past the first `RECENT`, folded behind "N older" by the
//   view), then its places (by name); with things on, its things after them: living here, then from above, each in
//   groups by kind as a place's Settings face groups them (`groupRows` over the page's `KindGrouping`: a kind, or the
//   kinds implementing an interface under its heading; `override` kinds first, then `onePerPlace`, then by title; a
//   group's rows by name); the hidden ones, a Hide holder's only, apart and ungrouped, folded by the view.
// - Links (`hrefOf`): a row's full path in the app its tap opens (`tapOf`): a place whose own Opens with names a
//   registered app opens in that app; everything else (a place without its own, a session, a thing) stays in the app
//   drawing the rail (`choice`), so only tapping the lab opens the lab's app and anything below it stays where the
//   person is. A place row whose level the frame holds, or is about to hold, with its Opens with not in yet, gives no
//   link yet (`undefined`), nor does a registry not in yet: a link given before would name the wrong app. A thing the
//   reader only manages opens its Settings face in the app (`~settings`). `linkOf` is the link's `href`, under the
//   host's link base (`linkHref`). `opensIn` names the other app a tap opens (the row draws its icon).
// - One-shot views (`Open in <App>` in the menu, only where it does something the tap doesn't): "Open in Coding" on a
//   row whose tap leaves the coding app; "Open in <App>" on a row whose tap stays though the app its path picks
//   through Opens with (`appOfMove`, as a link elsewhere would open it) is another (the lab's robot session: Open in
//   Game lab). Each names the app with `?app=` once; the next move goes where moves go.
// - The row menu (`menu`): the base items by the roles rules (a session: Rename, Copy link, Share, Move, Archive; a
//   place: New, Settings, then the session's; a thing: Open settings, Rename, Move, Hide or Show; an "Open in <App>"
//   first where one applies), then the row kind's
//   `CodingRailRows` actions and every `CodingRailActions` item that applies, by `order`, then Delete (target §20's
//   table); each item with its icon, Delete the one destructive item. Ticks come from the frame's held
//   `Workspace`s: a level row's own and its level's are held already by the tree; any other the row needs (a session's
//   own, a level the tree doesn't hold) only while its menu or a dialog it opened is open (`openMenu`), `loading`
//   until it is in.

import type {
	ChildRow,
	Context,
	KindName,
	ManagedRow,
	MessageData,
	OpensWith,
	ThingId,
	ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { compareNames, Pi } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	type AppChoice,
	appOfMove,
	type GroupedRows,
	groupRows,
	type KindGrouping,
	type OpensWithRow,
	type RegisteredApps,
	targetPath,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { CodingRailRow, CodingRailSection, RailAction, RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** The rail's two switches, stored per person on this device (`rail-switches.ts`). */
export type RailSwitches = { readonly showThings: boolean };

/** The ticks a held `Workspace` gives the reader, as the rail's rules read them. */
export type LevelMay = {
	readonly rename: boolean;
	readonly move: boolean;
	readonly hide: boolean;
	readonly share: boolean;
};

/** A workspace the frame holds: its info's facts, what the reader may make and do there, its rows while open. */
export type HeldLevel = {
	/** Pi down to it. */
	readonly path: readonly WorkspaceId[];
	readonly kind: KindName | undefined;
	readonly name: string | undefined;
	readonly opensWith: OpensWith | undefined;
	/** Present there (else inert, or not in yet). */
	readonly present: boolean;
	readonly makes: readonly KindName[] | undefined;
	readonly may: LevelMay | undefined;
	/** Its children while it is open (none while folded or loading). */
	readonly children: readonly ChildRow[] | undefined;
	/** Its things while it is open and things are on. */
	readonly things: WholeHold<ManagedRow> | undefined;
};

/** What the rail does that touches a reference or the page: the frame binds them (`rail-data.tsx`). */
export type RailActs = {
	readonly setSwitches: (switches: RailSwitches) => void;
	readonly toggle: (workspace: WorkspaceId, open: boolean) => void;
	readonly openMenu: (row: RailRow | undefined) => void;
	readonly navigate: (path: string) => void;
	readonly copyLink: (path: string) => Promise<void>;
	/** W's own `setName`, or a thing's `renameThing` at its level. */
	readonly rename: (row: RailRow, name: string, ctx: Context) => Promise<unknown>;
	/** `hideThing` at the thing's level. */
	readonly hide: (row: Extract<RailRow, { readonly kind: "thing" }>, shown: boolean, ctx: Context) => Promise<unknown>;
	/** `archiveWorkspace` at W's parent. */
	readonly archive: (row: Extract<RailRow, { readonly kind: "workspace" }>, ctx: Context) => Promise<unknown>;
	/** `removeWorkspace` at W's parent, or `removeThing` at the thing's level. */
	readonly remove: (row: RailRow, ctx: Context) => Promise<unknown>;
};

/** What the model is computed from: the frame's holds, the composed registries, the page's lookups, the callbacks. */
export type RailInputs = {
	readonly root: WorkspaceId;
	/** How the address names the app drawing the rail (`AppProps.choice`), what links move from. */
	readonly choice: AppChoice;
	readonly sections: readonly CodingRailSection[];
	readonly rows: ReadonlyMap<KindName, CodingRailRow>;
	readonly actions: readonly RailAction[];
	/** A kind's own icon (its `workspacePage` / `thingPage`). */
	readonly iconOf: (kind: KindName) => ComponentType;
	/** The registered apps (`Apps`); `undefined` while the registry loads. */
	readonly apps: RegisteredApps | undefined;
	/** A thing's name as the reader sees it (a nameless thing: its kind's title). */
	readonly thingName: (kind: KindName, name: string) => string;
	/** How things group by kind (`useKindGrouping`); `undefined` while the kinds' data loads (things loading). */
	readonly grouping: KindGrouping | undefined;
	/** An app's title in the reader's language (the menu's "Open in <App>"). */
	readonly appTitle: (title: MessageData) => string;
	readonly switches: RailSwitches;
	readonly levels: ReadonlyMap<WorkspaceId, HeldLevel>;
	readonly expanded: (workspace: WorkspaceId) => boolean;
	readonly selected: WorkspaceId | ThingId | undefined;
	/** The levels held for the open menu (or a dialog it opened) that `levels` doesn't have, by workspace. */
	readonly menuLevels: ReadonlyMap<WorkspaceId, HeldLevel>;
	/** A link's `href` for an address of the page's own: the rail's one `useLinkHref()`. */
	readonly linkHref: (path: string) => string;
	readonly act: RailActs;
};

/** The rail's model (see the file's head). */
export type RailModel = {
	readonly root: WorkspaceId;
	/** The root's name, once in. */
	readonly rootName: string | undefined;
	readonly sections: readonly CodingRailSection[];
	readonly showThings: boolean;
	setShowThings(on: boolean): void;
	/** What the main area shows. */
	readonly selected: WorkspaceId | ThingId | undefined;
	/** A held level (the root always; others while expanded). */
	level(workspace: WorkspaceId): LevelModel | undefined;
	expanded(workspace: WorkspaceId): boolean;
	toggle(workspace: WorkspaceId, open: boolean): void;
	/** Whether a row has a fold: a present place, or a present session with things on. */
	folds(row: RailRow): boolean;
	/** The row's icon and end line: its kind's `CodingRailRows` entry, else the kind's own icon. */
	look(row: RailRow): RowLook;
	/** The row's link (see the file's head); `undefined` while the app it opens in isn't known yet. */
	hrefOf(row: RailRow): string | undefined;
	/** The `href` of the row's link: `hrefOf` under the host's link base, where one is given. */
	linkOf(row: RailRow): string | undefined;
	/** The other app the row opens in, if any. */
	opensIn(row: RailRow): OpensInApp | undefined;
	/** The row's menu: hold what it needs with `openMenu` while it is open. */
	menu(row: RailRow): RowMenu;
	openMenu(row: RailRow | undefined): void;
	/** "+ New" offered there: a present workspace whose `makes` is known and not empty. */
	newIn(row: RailRow): boolean;
	/** Whether the reader may make anything at held level `workspace` (its `makes` offers something). */
	offersAny(workspace: WorkspaceId): boolean;
	/** A present place's settings in the coding app (its ⚙: `-/~settings`); none for a session, a thing, an inert row. */
	settingsOf(row: RailRow): string | undefined;
};

/**
 * A level's rows: its sessions newest first (the first `RECENT`, the rest `older`), then its places by name; with things
 * on, its things after them.
 */
export type LevelModel = {
	readonly workspace: WorkspaceId;
	readonly sessions: readonly RailRow[];
	readonly older: readonly RailRow[];
	readonly places: readonly RailRow[];
	readonly things: LevelThings | undefined;
};

/** How many of a level's sessions show before its "N older" fold. */
export const RECENT = 5;

/**
 * A level's things: living here, then from above, each in groups by kind (a group with one row draws the row, one with
 * more a line folding them like a place's), how many come from above; the hidden ones a Hide holder sees, apart, by
 * name.
 */
export type LevelThings =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly here: readonly ThingGroup[];
			readonly above: readonly ThingGroup[];
			readonly aboveCount: number;
			readonly hidden: readonly ThingRow[];
	  }
	| { readonly kind: "failed"; readonly error: unknown };

/** A thing's row. */
export type ThingRow = Extract<RailRow, { readonly kind: "thing" }>;

/** A group of a level's things: its kind or interface (key, title, icon) and its rows, by name. */
export type ThingGroup = GroupedRows<ThingRow>;

/** How a row looks: its icon (its kind's `CodingRailRows` one, given the row, else the kind's own) and its line. */
export type RowLook = {
	readonly icon:
		| { readonly kind: "row"; readonly Icon: ComponentType<{ readonly row: RailRow }> }
		| { readonly kind: "kind"; readonly Icon: ComponentType };
	readonly Line: ComponentType<{ readonly row: RailRow }> | undefined;
};

/** The registered app other than the coding app a row's tap opens. */
export type OpensInApp = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly Icon: ComponentType;
};

/** A row's menu: loading until the ticks it needs are in, then its items in order. */
export type RowMenu = { readonly kind: "loading" } | { readonly kind: "ready"; readonly items: readonly MenuItem[] };

/** A base item's icon, by name (the view draws it). */
export type MenuIconName =
	| "new"
	| "settings"
	| "rename"
	| "link"
	| "share"
	| "move"
	| "archive"
	| "remove"
	| "hide"
	| "show";

/**
 * A menu item: it runs (navigates, calls) or opens a dialog the view draws; its icon (a base item's by name, a plugin
 * action's own, none if it gave none) and whether it destroys (Delete: last, apart, in the danger colour).
 */
export type MenuItem = {
	readonly id: string;
	readonly title: MessageData;
	readonly icon: MenuIconName | ComponentType | undefined;
	readonly danger: boolean;
} & (
	| { readonly kind: "run"; run(ctx: Context): Promise<unknown> }
	| { readonly kind: "dialog"; readonly dialog: RailDialog }
);

/** A dialog a menu item opens; each carries the call it ends with. */
export type RailDialog =
	| { readonly kind: "new"; readonly workspace: WorkspaceId }
	| { readonly kind: "rename"; readonly name: string; rename(name: string, ctx: Context): Promise<unknown> }
	| { readonly kind: "remove"; readonly row: RailRow; remove(ctx: Context): Promise<unknown> }
	| { readonly kind: "share"; readonly workspace: WorkspaceId; readonly thing: ThingId | undefined }
	| {
			readonly kind: "move-workspace";
			readonly parent: WorkspaceId;
			readonly workspace: WorkspaceId;
			readonly workspaceKind: KindName;
			readonly name: string;
	  }
	| { readonly kind: "move-thing"; readonly from: WorkspaceId; readonly thing: ThingId; readonly name: string };

/** The rail's model over `inputs` (see the file's head). */
export function railModelOf(inputs: RailInputs): RailModel {
	const { root, switches, levels, act } = inputs;
	const { showThings } = switches;
	const rootLevel = levels.get(root);
	const rootIndex = rootLevel === undefined ? 0 : rootLevel.path.length - 1;
	const heldOf = (workspace: WorkspaceId) => levels.get(workspace) ?? inputs.menuLevels.get(workspace);
	const hrefOf = (row: RailRow) => {
		const to = tapOf(row, rootIndex, inputs);
		return to === UNKNOWN ? undefined : hrefWith(row, to);
	};
	const model: RailModel = {
		root,
		rootName: rootLevel?.name,
		sections: inputs.sections,
		showThings,
		setShowThings: (on) => act.setSwitches({ showThings: on }),
		selected: inputs.selected,
		level: (workspace) => {
			const held = levels.get(workspace);
			return held === undefined ? undefined : levelModel(workspace, held, showThings, inputs);
		},
		expanded: inputs.expanded,
		toggle: act.toggle,
		folds: (row) =>
			row.kind === "workspace" &&
			row.presence.kind === "present" &&
			(row.workspaceKind !== SessionWorkspace.name || showThings),
		look: (row) => lookOf(row, inputs),
		hrefOf,
		linkOf: (row) => {
			const href = hrefOf(row);
			return href === undefined ? undefined : inputs.linkHref(href);
		},
		opensIn: (row) => opensInOf(row, rootIndex, inputs),
		menu: (row) => menuOf(row, rootIndex, heldOf, hrefOf, inputs),
		openMenu: act.openMenu,
		offersAny: (workspace) => (heldOf(workspace)?.makes?.length ?? 0) > 0,
		newIn: (row) =>
			row.kind === "workspace" && row.presence.kind === "present" && (heldOf(row.workspace)?.makes?.length ?? 0) > 0,
		settingsOf: (row) =>
			row.kind === "workspace" && row.presence.kind === "present" && row.workspaceKind !== SessionWorkspace.name
				? settingsPath(row, inputs.choice)
				: undefined,
	};
	return model;
}

/**
 * A held level's rows (see `LevelModel`), kept per held level (and per things switch, thing names and grouping): a
 * model computed again for another level's change gives this level, and each unchanged row, the same objects, so the
 * views' memoized rows render again only for their own change.
 */
function levelModel(workspace: WorkspaceId, held: HeldLevel, showThings: boolean, inputs: RailInputs): LevelModel {
	const kept = levelModels.get(held);
	if (
		kept !== undefined &&
		kept.showThings === showThings &&
		kept.thingName === inputs.thingName &&
		kept.grouping === inputs.grouping
	)
		return kept.level;
	const children = held.children ?? [];
	const sessions = children
		.filter((child) => child.kind === SessionWorkspace.name)
		.sort((a, b) => touchedAt(b) - touchedAt(a));
	const places = children.filter((child) => child.kind !== SessionWorkspace.name).sort(compareNames);
	const rowOf = (child: ChildRow) => childRowOf(child, held.path);
	const level: LevelModel = {
		workspace,
		sessions: sessions.slice(0, RECENT).map(rowOf),
		older: sessions.slice(RECENT).map(rowOf),
		places: places.map(rowOf),
		things: showThings ? thingsOf(workspace, held, inputs) : undefined,
	};
	levelModels.set(held, { showThings, thingName: inputs.thingName, grouping: inputs.grouping, level });
	return level;
}

/** Each held level's rows, while the frame holds that level's object (see `levelModel`). */
const levelModels = new WeakMap<
	HeldLevel,
	{
		readonly showThings: boolean;
		readonly thingName: RailInputs["thingName"];
		readonly grouping: RailInputs["grouping"];
		readonly level: LevelModel;
	}
>();

/** A child's row below the level at `path`, the same object while the list keeps the child's (and the path). */
function childRowOf(child: ChildRow, path: readonly WorkspaceId[]): RailRow {
	const kept = childRows.get(child);
	if (
		kept !== undefined &&
		kept.path.length === path.length + 1 &&
		kept.path.every((id, at) => at === path.length || id === path[at])
	)
		return kept;
	const row: RailRow = {
		kind: "workspace",
		workspace: child.workspace,
		workspaceKind: child.kind,
		name: child.name,
		path: [...path, child.workspace],
		presence: child.presence,
	};
	childRows.set(child, row);
	return row;
}

/** Each child's row, while its level's list keeps the child's object (see `childRowOf`). */
const childRows = new WeakMap<ChildRow, RailRow>();

/** A child's last activity: its fact when present, else none (an inert session sorts last). */
function touchedAt(row: ChildRow): number {
	return row.presence.kind === "present" ? row.presence.touchedAt : 0;
}

/** A level's things (see `LevelThings`); loading while its list isn't held yet, or the grouping isn't known. */
function thingsOf(workspace: WorkspaceId, held: HeldLevel, inputs: RailInputs): LevelThings {
	const listed = held.things;
	const { grouping } = inputs;
	if (listed === undefined || listed.kind === "loading" || grouping === undefined) return LOADING;
	if (listed.kind === "failed") return { kind: "failed", error: listed.error };
	// Denied: the level went away for the reader; its rows go with it.
	const rows = listed.kind === "denied" ? [] : [...listed.rows].sort(compareNames);
	const rowOf = (row: ManagedRow): ThingRow => {
		const kept = thingRows.get(row);
		if (kept !== undefined && kept.thingName === inputs.thingName && kept.row.path === held.path) return kept.row;
		const made: ThingRow = {
			kind: "thing",
			workspace,
			thing: row.thing,
			thingKind: row.kind,
			name: inputs.thingName(row.kind, row.name),
			from: row.from,
			letIn: row.letIn,
			fixed: row.fixed,
			hidden: row.hidden,
			path: held.path,
		};
		thingRows.set(row, { thingName: inputs.thingName, row: made });
		return made;
	};
	const above = rows.filter((row) => row.from !== null && !row.hidden).map(rowOf);
	return {
		kind: "ready",
		here: groupRows(rows.filter((row) => row.from === null).map(rowOf), thingKindOf, grouping),
		above: groupRows(above, thingKindOf, grouping),
		aboveCount: above.length,
		hidden: rows.filter((row) => row.hidden).map(rowOf),
	};
}

/** A thing row's kind. */
function thingKindOf(row: ThingRow): KindName {
	return row.thingKind;
}

/** Each listed thing's row, while its level's listing keeps the row's object (and the names and the path stay). */
const thingRows = new WeakMap<ManagedRow, { readonly thingName: RailInputs["thingName"]; readonly row: ThingRow }>();

const LOADING = { kind: "loading" } as const;

/** The row's look (see `RowLook`). */
function lookOf(row: RailRow, inputs: RailInputs): RowLook {
	const kind = row.kind === "workspace" ? row.workspaceKind : row.thingKind;
	const entry = inputs.rows.get(kind);
	return {
		icon: entry?.Icon === undefined ? { kind: "kind", Icon: inputs.iconOf(kind) } : { kind: "row", Icon: entry.Icon },
		Line: entry?.Line,
	};
}

/**
 * The app `row`'s tap opens (see the file's head): a place whose own Opens with names a registered app, that app; else
 * the app drawing the rail. `UNKNOWN`: the registry, or the place's own Opens with while the tree holds it, isn't in
 * yet.
 */
function tapOf(row: RailRow, rootIndex: number, inputs: RailInputs): AppChoice | typeof UNKNOWN {
	if (inputs.apps === undefined) return UNKNOWN;
	if (row.kind === "thing" || row.workspaceKind === SessionWorkspace.name) return inputs.choice;
	const held = inputs.levels.get(row.workspace) ?? inputs.menuLevels.get(row.workspace);
	if (held === undefined) return treeHolds(row.path, row.path.length - 1, rootIndex, inputs) ? UNKNOWN : inputs.choice;
	// Held, its `info` not in yet: its Opens with may name another app.
	if (held.opensWith === undefined) return UNKNOWN;
	const own = held.opensWith?.kind === "app" ? inputs.apps.byId.get(held.opensWith.app)?.value : undefined;
	return own === undefined ? inputs.choice : { kind: "app", app: own.app };
}

/**
 * The app a move to `row` would open from anywhere else (`appOfMove`: the app its path picks through Opens with, from
 * the rail's root down to its own place, a session's level for a session or a thing), for its menu's "Open in <App>";
 * `UNKNOWN` while a level on the way the tree holds isn't in yet.
 */
function pathAppOf(row: RailRow, rootIndex: number, inputs: RailInputs): AppChoice | typeof UNKNOWN {
	if (inputs.apps === undefined) return UNKNOWN;
	const own =
		row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name
			? row.path.length - 2
			: row.path.length - 1;
	const rows: OpensWithRow[] = [];
	for (let at = rootIndex; at <= own; at++) {
		const workspace = row.path[at]!;
		const held = inputs.levels.get(workspace) ?? inputs.menuLevels.get(workspace);
		if (held === undefined) {
			// A session the tree lists is passed as a held one is: the tree holds a folded one never.
			if (at > rootIndex && sessionsOf(inputs.levels.get(row.path[at - 1]!)).has(workspace)) continue;
			if (treeHolds(row.path, at, rootIndex, inputs)) return UNKNOWN;
			continue;
		}
		if (held.kind === SessionWorkspace.name) continue;
		if (held.opensWith === undefined) return UNKNOWN;
		rows.push({ workspace, opensWith: held.opensWith });
	}
	return appOfMove(inputs.choice, rows, inputs.apps);
}

/** A level on a row's path, or the registry, not known yet (see `moveOf`). */
const UNKNOWN = Symbol("unknown");

/** The sessions among a held level's children (none while it isn't held or its children aren't in). */
function sessionsOf(held: HeldLevel | undefined): ReadonlySet<WorkspaceId> {
	const children = held?.children;
	if (children === undefined) return NO_SESSIONS;
	let kept = sessionIds.get(children);
	if (kept === undefined) {
		kept = new Set(children.filter((child) => child.kind === SessionWorkspace.name).map((child) => child.workspace));
		sessionIds.set(children, kept);
	}
	return kept;
}

/** Each held level's sessions, while the level keeps its children's list (see `sessionsOf`). */
const sessionIds = new WeakMap<readonly ChildRow[], ReadonlySet<WorkspaceId>>();

const NO_SESSIONS: ReadonlySet<WorkspaceId> = new Set();

/**
 * Whether the tree holds (or is about to hold) the level at `path[at]`: every level from the rail's root to its parent
 * is held and open (the root and an inert one always are).
 */
function treeHolds(path: readonly WorkspaceId[], at: number, rootIndex: number, inputs: RailInputs): boolean {
	for (let above = rootIndex; above < at; above++) {
		const level = inputs.levels.get(path[above]!);
		if (level === undefined) return false;
		if (above > rootIndex && level.present && !inputs.expanded(path[above]!)) return false;
	}
	return true;
}

/** The other registered app `row`'s tap opens, if any (see the file's head). */
function opensInOf(row: RailRow, rootIndex: number, inputs: RailInputs): OpensInApp | undefined {
	const to = tapOf(row, rootIndex, inputs);
	return to === UNKNOWN || to.app === inputs.choice.app ? undefined : appOf(to.app, inputs);
}

/** The registered app `app` as a row names it (title and icon), if registered. */
function appOf(app: ViewId, inputs: RailInputs): OpensInApp | undefined {
	const found = inputs.apps?.byId.get(app)?.value;
	return found === undefined ? undefined : { app: found.app, title: found.title, Icon: found.Icon };
}

/** `row`'s link: its full path in the app `to` names; a thing the reader only manages, its Settings face in the app. */
function hrefWith(row: RailRow, to: AppChoice): string {
	if (row.kind === "workspace") return targetPath(row.path, { kind: "workspace", workspace: row.workspace }, to);
	const target = { kind: "thing", workspace: row.workspace, thing: row.thing } as const;
	return row.letIn ? targetPath(row.path, target, to) : targetPath(row.path, target, to, SETTINGS_PIECE);
}

/** The coding app's settings piece (`app-route.ts`). */
export const SETTINGS_PIECE = ["~settings"];

/**
 * A workspace row's settings in the coding app (`-/~settings`), named as the address names it (`choice`, so a pick
 * stays): its level the focus behind the sheet.
 */
function settingsPath(row: Extract<RailRow, { readonly kind: "workspace" }>, choice: AppChoice): string {
	return targetPath(row.path, { kind: "workspace", workspace: row.workspace }, choice, SETTINGS_PIECE);
}

/** `row`'s menu (target §20's table), loading until the ticks it needs are held. */
function menuOf(
	row: RailRow,
	rootIndex: number,
	heldOf: (workspace: WorkspaceId) => HeldLevel | undefined,
	hrefOf: (row: RailRow) => string | undefined,
	inputs: RailInputs,
): RowMenu {
	const { act, root } = inputs;
	const m = messages.message;
	// An inert row is a way through to the reader's places: named, nothing to do on it.
	if (row.kind === "workspace" && row.presence.kind === "inert") return NO_ITEMS;
	const href = hrefOf(row);
	const tap = tapOf(row, rootIndex, inputs);
	const pathApp = pathAppOf(row, rootIndex, inputs);
	if (href === undefined || tap === UNKNOWN || pathApp === UNKNOWN) return LOADING;
	const base: MenuItem[] = [];
	// The one-shot views, each only where it differs from the tap (see the file's head).
	const openIn = tap.app !== inputs.choice.app ? inputs.choice : pathApp.app !== tap.app ? pathApp : undefined;
	const shown = openIn === undefined ? undefined : appOf(openIn.app, inputs);
	if (openIn !== undefined && shown !== undefined)
		base.push({
			id: "pi.coding.open-in",
			title: m("openIn", inputs.appTitle(shown.title)),
			icon: shown.Icon,
			danger: false,
			kind: "run",
			run: async () => act.navigate(hrefWith(row, openIn)),
		});
	let remove: MenuItem | undefined;
	const removeItem = (): MenuItem => ({
		id: "pi.coding.remove",
		title: m("remove"),
		icon: "remove",
		danger: true,
		kind: "dialog",
		dialog: { kind: "remove", row, remove: (ctx) => act.remove(row, ctx) },
	});
	const renameItem = (): MenuItem => ({
		id: "pi.coding.rename",
		title: m("rename"),
		icon: "rename",
		danger: false,
		kind: "dialog",
		dialog: { kind: "rename", name: row.name, rename: (name, ctx) => act.rename(row, name, ctx) },
	});
	if (row.kind === "workspace") {
		const isRoot = row.workspace === root;
		const own = heldOf(row.workspace);
		// The parent's ticks: its level, held while the row shows under it (the root's parent isn't the rail's).
		const parent = isRoot ? undefined : heldOf(row.path.at(-2)!);
		if (own?.may === undefined || own.makes === undefined) return LOADING;
		if (!isRoot && parent?.may === undefined) return LOADING;
		// A session's own settings are its header's ⚙ once open; what it makes, its own composer's.
		if (row.workspaceKind !== SessionWorkspace.name) {
			if (own.makes.length > 0)
				base.push({
					id: "pi.coding.new",
					title: m("newThing"),
					icon: "new",
					danger: false,
					kind: "dialog",
					dialog: { kind: "new", workspace: row.workspace },
				});
			base.push({
				id: "pi.coding.settings",
				title: m("settings"),
				icon: "settings",
				danger: false,
				kind: "run",
				run: async () => act.navigate(settingsPath(row, inputs.choice)),
			});
		}
		// The root's stored name is no one's to read (names.md "The root"): no Rename for it.
		if (own.may.rename && row.workspaceKind !== Pi.name) base.push(renameItem());
		base.push({
			id: "pi.coding.copy-link",
			title: m("copyLink"),
			icon: "link",
			danger: false,
			kind: "run",
			run: () => act.copyLink(href),
		});
		if (!isRoot && own.may.share)
			base.push({
				id: "pi.coding.share",
				title: m("share"),
				icon: "share",
				danger: false,
				kind: "dialog",
				dialog: { kind: "share", workspace: row.workspace, thing: undefined },
			});
		if (!isRoot && parent!.may!.move) {
			base.push({
				id: "pi.coding.move",
				title: m("move"),
				icon: "move",
				danger: false,
				kind: "dialog",
				dialog: {
					kind: "move-workspace",
					parent: row.path.at(-2)!,
					workspace: row.workspace,
					workspaceKind: row.workspaceKind,
					name: row.name,
				},
			});
			base.push({
				id: "pi.coding.archive",
				title: m("archive"),
				icon: "archive",
				danger: false,
				kind: "run",
				run: (ctx) => act.archive(row, ctx),
			});
			remove = removeItem();
		}
	} else {
		const level = heldOf(row.workspace);
		if (level?.may === undefined) return LOADING;
		const may = level.may;
		const here = row.from === null;
		base.push({
			id: "pi.coding.settings",
			title: m("openSettings"),
			icon: "settings",
			danger: false,
			kind: "run",
			run: async () =>
				act.navigate(
					targetPath(
						row.path,
						{ kind: "thing", workspace: row.workspace, thing: row.thing },
						inputs.choice,
						SETTINGS_PIECE,
					),
				),
		});
		if (here && may.rename) base.push(renameItem());
		// A thing the reader isn't let in on is never moved (it would escape a None row by its destination).
		if (here && may.move && !row.fixed && row.letIn)
			base.push({
				id: "pi.coding.move",
				title: m("move"),
				icon: "move",
				danger: false,
				kind: "dialog",
				dialog: { kind: "move-thing", from: row.workspace, thing: row.thing, name: row.name },
			});
		// Hide on any thing from above (one of an override kind hides its kind from above here), Show on a hidden one.
		if (!here && may.hide)
			base.push({
				id: "pi.coding.hide",
				title: m(row.hidden ? "show" : "hide"),
				icon: row.hidden ? "show" : "hide",
				danger: false,
				kind: "run",
				run: (ctx) => act.hide(row, row.hidden, ctx),
			});
		if (here && may.move && !row.fixed) remove = removeItem();
	}
	const kind = row.kind === "workspace" ? row.workspaceKind : row.thingKind;
	// A stable sort: equal orders keep the kind's actions first, then the rest in plugin order.
	const plugin = [...(inputs.rows.get(kind)?.actions ?? []), ...inputs.actions]
		.filter((action) => action.appliesTo === undefined || action.appliesTo(row))
		.sort((a, b) => a.order - b.order)
		.map(
			(action): MenuItem => ({
				id: action.id,
				title: action.title,
				icon: action.Icon,
				danger: false,
				kind: "run",
				run: (ctx) => action.run(row, ctx),
			}),
		);
	return { kind: "ready", items: [...base, ...plugin, ...(remove === undefined ? [] : [remove])] };
}

const NO_ITEMS = { kind: "ready", items: [] } as const;
