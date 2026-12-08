// The coding rail's headless model (target §20, "The rail"): every rule the rail draws by, as a pure function of what
// the app's frame holds (`rail-data.tsx`), so a redesign replaces views and CSS only, and each rule is one test over
// the fixtures (`fixtures/rail.ts`). No React, no markup, no reads: the inputs are plain data and callbacks.
// - Sections: `CodingRailSections` as composed, the coding plugin's Places left out while the tree is hidden.
// - Levels: a held level's places (by name) and sessions (newest activity first); with things on, its things (living
//   here, then from above, each by name; the hidden ones, a Hide holder's only, apart, folded by the view).
// - Links (`hrefOf`): a row's full path naming the app a move from the coding app goes to there (the base's `appOfMove`
//   from how the address names the app, `choice`): picked from the switcher (`?pick=`), the coding app with `?pick=`
//   kept, at once, no level read; else (`?app=`) the app the row's levels from the rail's root down pick through Opens
//   with (the rail's root is the top of the run naming the coding app, so no row above it changes the answer), the row
//   itself if it is a place, else its levels (a session's own Opens with never read, held or not), else the coding app.
//   There a level on the way that the frame holds, or that the tree is about to hold, whose Opens with isn't in yet
//   gives no link yet (`undefined`), nor does a registry not in yet: a link given before would name the wrong app. A
//   thing the reader only manages opens its Settings face. `linkOf` is the link's `href`, under the host's link base
//   (`linkHref`). `opensIn` says which other app, and whether the row's own Opens with names it (the row then draws
//   that app's icon).
// - The row menu (`menu`): the base items by the roles rules, then the row kind's `CodingRailRows` actions and every
//   `CodingRailActions` item that applies, by `order` (target §20's table). Ticks come from the frame's held
//   `Workspace`s: a level row's own and its level's are held already while the tree shows them; any other the row
//   needs (a session's own, a level the tree doesn't hold, the kinds a thing row's Hide asks about) only while its menu
//   or a dialog it opened is open (`openMenu`), `loading` until it is in.

import type {
	ChildRow,
	Context,
	KindName,
	ManagedRow,
	MessageData,
	OpensWith,
	SelectionRow,
	ThingId,
	ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	appOfMove,
	compareNames,
	type OpensWithRow,
	type PagedHold,
	type RegisteredApps,
	targetPath,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { CodingRailRow, CodingRailSection, RailAction, RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";

/** The coding plugin's Places section's id: the tree, which the tree switch hides. */
export const PLACES_SECTION = "p4.coding.places";

/** The coding plugin's Active section's id. */
const ACTIVE_SECTION = "p4.coding.active";

/** The rail's two switches, stored per person on this device (`rail-switches.ts`). */
export type RailSwitches = { readonly showTree: boolean; readonly showThings: boolean };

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
	/** How the address names the app (`AppProps.choice`; `?pick=`: picked from the switcher), what links move from. */
	readonly choice: AppChoice;
	readonly sections: readonly CodingRailSection[];
	readonly rows: ReadonlyMap<KindName, CodingRailRow>;
	readonly actions: readonly RailAction[];
	/** A kind's own icon (its `workspacePage` / `thingPage`). */
	readonly iconOf: (kind: KindName) => ComponentType;
	/** The registered apps (`Apps`); `undefined` while the registry loads. */
	readonly apps: RegisteredApps | undefined;
	/** Whether a thing kind is `override` (no Hide on a shown one); `undefined` while the kinds aren't in. */
	readonly isOverride: (kind: KindName) => boolean | undefined;
	/** A thing's name as the reader sees it (a nameless thing: its kind's title). */
	readonly thingName: (kind: KindName, name: string) => string;
	readonly switches: RailSwitches;
	readonly levels: ReadonlyMap<WorkspaceId, HeldLevel>;
	readonly expanded: (workspace: WorkspaceId) => boolean;
	readonly selected: WorkspaceId | ThingId | undefined;
	readonly active: PagedHold<SelectionRow>;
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
	readonly showTree: boolean;
	setShowTree(on: boolean): void;
	/**
	 * The tree hidden and no plugin's section to take its place (Active alone, often empty): the rail offers "Show
	 * places" below Active rather than a blank column.
	 */
	readonly blank: boolean;
	/** Read only while `showTree`: the things switch acts on the tree. */
	readonly showThings: boolean;
	setShowThings(on: boolean): void;
	/** What the main area shows. */
	readonly selected: WorkspaceId | ThingId | undefined;
	/** A held level (the root always; others while expanded); none with the tree hidden but the root. */
	level(workspace: WorkspaceId): LevelModel | undefined;
	expanded(workspace: WorkspaceId): boolean;
	toggle(workspace: WorkspaceId, open: boolean): void;
	/** Whether a row has a fold: a present place, or a present session with things on. */
	folds(row: RailRow): boolean;
	readonly active: PagedHold<SelectionRow>;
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
	/** A present place's settings in the coding app (its ⚙: `-/~settings`); none for a session, a thing, an inert row. */
	settingsOf(row: RailRow): string | undefined;
};

/** A level's rows: its places by name, its sessions newest first, its things with things on. */
export type LevelModel = {
	readonly workspace: WorkspaceId;
	readonly places: readonly RailRow[];
	readonly sessions: readonly RailRow[];
	readonly things: LevelThings | undefined;
};

/** A level's things: living here, then from above, each by name; the hidden ones a Hide holder sees, apart. */
export type LevelThings =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly here: readonly RailRow[];
			readonly above: readonly RailRow[];
			readonly hidden: readonly RailRow[];
	  }
	| { readonly kind: "failed"; readonly error: unknown };

/** How a row looks: its icon (its kind's `CodingRailRows` one, given the row, else the kind's own) and its line. */
export type RowLook = {
	readonly icon:
		| { readonly kind: "row"; readonly Icon: ComponentType<{ readonly row: RailRow }> }
		| { readonly kind: "kind"; readonly Icon: ComponentType };
	readonly Line: ComponentType<{ readonly row: RailRow }> | undefined;
};

/** The registered app other than the coding app a row opens in; `own`: the row's own Opens with names it. */
export type OpensInApp = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly own: boolean;
};

/** A row's menu: loading until the ticks it needs are in, then its items in order. */
export type RowMenu = { readonly kind: "loading" } | { readonly kind: "ready"; readonly items: readonly MenuItem[] };

/** A menu item: it runs (navigates, calls) or opens a dialog the view draws. */
export type MenuItem = {
	readonly id: string;
	readonly title: MessageData;
	readonly group: "open" | "change" | "plugin" | "manage" | "danger";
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
	const showThings = switches.showTree && switches.showThings;
	const rootLevel = levels.get(root);
	const rootIndex = rootLevel === undefined ? 0 : rootLevel.path.length - 1;
	const heldOf = (workspace: WorkspaceId) => levels.get(workspace) ?? inputs.menuLevels.get(workspace);
	const hrefOf = (row: RailRow) => {
		const to = moveOf(row, rootIndex, inputs);
		return to === UNKNOWN ? undefined : hrefWith(row, to);
	};
	const model: RailModel = {
		root,
		rootName: rootLevel?.name,
		sections: switches.showTree ? inputs.sections : inputs.sections.filter((s) => s.id !== PLACES_SECTION),
		showTree: switches.showTree,
		blank: !switches.showTree && inputs.sections.every((s) => s.id === ACTIVE_SECTION || s.id === PLACES_SECTION),
		setShowTree: (on) => act.setSwitches({ ...switches, showTree: on }),
		showThings: switches.showThings,
		setShowThings: (on) => act.setSwitches({ ...switches, showThings: on }),
		selected: inputs.selected,
		level: (workspace) => {
			if (!switches.showTree && workspace !== root) return undefined;
			const held = levels.get(workspace);
			return held === undefined ? undefined : levelModel(workspace, held, showThings, inputs);
		},
		expanded: inputs.expanded,
		toggle: act.toggle,
		folds: (row) =>
			row.kind === "workspace" &&
			row.presence.kind === "present" &&
			(row.workspaceKind !== SessionWorkspace.name || showThings),
		active: inputs.active,
		look: (row) => lookOf(row, inputs),
		hrefOf,
		linkOf: (row) => {
			const href = hrefOf(row);
			return href === undefined ? undefined : inputs.linkHref(href);
		},
		opensIn: (row) => opensInOf(row, rootIndex, heldOf, inputs),
		menu: (row) => menuOf(row, heldOf, hrefOf, inputs),
		openMenu: act.openMenu,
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
 * A held level's rows (see `LevelModel`), kept per held level (and per things switch and thing names): a model computed
 * again for another level's change gives this level, and each unchanged row, the same objects, so the views' memoized
 * rows render again only for their own change.
 */
function levelModel(workspace: WorkspaceId, held: HeldLevel, showThings: boolean, inputs: RailInputs): LevelModel {
	const kept = levelModels.get(held);
	if (kept !== undefined && kept.showThings === showThings && kept.thingName === inputs.thingName) return kept.level;
	const children = held.children ?? [];
	const level: LevelModel = {
		workspace,
		places: children
			.filter((child) => child.kind !== SessionWorkspace.name)
			.sort(compareNames)
			.map((child) => childRowOf(child, held.path)),
		sessions: children
			.filter((child) => child.kind === SessionWorkspace.name)
			.sort((a, b) => touchedAt(b) - touchedAt(a))
			.map((child) => childRowOf(child, held.path)),
		things: showThings ? thingsOf(workspace, held, inputs) : undefined,
	};
	levelModels.set(held, { showThings, thingName: inputs.thingName, level });
	return level;
}

/** Each held level's rows, while the frame holds that level's object (see `levelModel`). */
const levelModels = new WeakMap<
	HeldLevel,
	{ readonly showThings: boolean; readonly thingName: RailInputs["thingName"]; readonly level: LevelModel }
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

/** A level's things (see `LevelThings`); loading while its list isn't held yet. */
function thingsOf(workspace: WorkspaceId, held: HeldLevel, inputs: RailInputs): LevelThings {
	const listed = held.things;
	if (listed === undefined || listed.kind === "loading") return LOADING;
	if (listed.kind === "failed") return { kind: "failed", error: listed.error };
	// Denied: the level went away for the reader; its rows go with it.
	const rows = listed.kind === "denied" ? [] : [...listed.rows].sort(compareNames);
	const rowOf = (row: ManagedRow): RailRow => {
		const kept = thingRows.get(row);
		if (kept !== undefined && kept.thingName === inputs.thingName && kept.row.path === held.path) return kept.row;
		const made: RailRow = {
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
	return {
		kind: "ready",
		here: rows.filter((row) => row.from === null).map(rowOf),
		above: rows.filter((row) => row.from !== null && !row.hidden).map(rowOf),
		hidden: rows.filter((row) => row.hidden).map(rowOf),
	};
}

/** Each listed thing's row, while its level's listing keeps the row's object (and the names and the path stay). */
const thingRows = new WeakMap<ManagedRow, { readonly thingName: RailInputs["thingName"]; readonly row: RailRow }>();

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
 * How the address names the app a move from the coding app to `row` goes to (`appOfMove`): picked, the coding app at
 * once; else over its path's levels from the rail's root down to its own workspace (a place's; for a session or a
 * thing, its level), sessions passed held or not (a held one by its kind, one the tree lists by its parent's children:
 * a folded one is never held, so never read); `UNKNOWN`: the registry, or a level on the way, isn't known yet (see the
 * file's head).
 */
function moveOf(row: RailRow, rootIndex: number, inputs: RailInputs): AppChoice | typeof UNKNOWN {
	// A pick stays whatever the levels say: nothing to wait for, nothing to read.
	if (inputs.choice.kind === "pick") return inputs.choice;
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
		// Held, its `info` not in yet: its Opens with may name another app.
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
 * Whether the tree holds (or is about to hold) the level at `path[at]`: the tree shows, and every level from the
 * rail's root to its parent is held and open (the root and an inert one always are).
 */
function treeHolds(path: readonly WorkspaceId[], at: number, rootIndex: number, inputs: RailInputs): boolean {
	if (!inputs.switches.showTree) return false;
	for (let above = rootIndex; above < at; above++) {
		const level = inputs.levels.get(path[above]!);
		if (level === undefined) return false;
		if (above > rootIndex && level.present && !inputs.expanded(path[above]!)) return false;
	}
	return true;
}

/**
 * The other registered app `row` opens in, if any (see the file's head), its own Opens with read as its link's walk
 * reads it (`heldOf`: the tree's level, else the open menu's).
 */
function opensInOf(
	row: RailRow,
	rootIndex: number,
	heldOf: (workspace: WorkspaceId) => HeldLevel | undefined,
	inputs: RailInputs,
): OpensInApp | undefined {
	const to = moveOf(row, rootIndex, inputs);
	if (to === UNKNOWN || to.app === CodingApp) return undefined;
	// Another app than the coding app: the path picked it among the registered ones.
	const app = inputs.apps?.byId.get(to.app)?.value;
	if (app === undefined) return undefined;
	const opensWith = row.kind === "workspace" ? heldOf(row.workspace)?.opensWith : undefined;
	return {
		app: app.app,
		title: app.title,
		Icon: app.Icon,
		own: opensWith?.kind === "app" && opensWith.app === app.app,
	};
}

/** `row`'s link: its full path in the app `to` names; a thing the reader only manages, its Settings face. */
function hrefWith(row: RailRow, to: AppChoice): string {
	if (row.kind === "workspace") return targetPath(row.path, { kind: "workspace", workspace: row.workspace }, to);
	const target = { kind: "thing", workspace: row.workspace, thing: row.thing } as const;
	return row.letIn ? targetPath(row.path, target, to) : targetPath(row.path, target, SETTINGS_FACE);
}

const SETTINGS_FACE = { kind: "settings" } as const;

/** The coding app's settings piece (`app-route.ts`). */
const SETTINGS_PIECE = ["~settings"];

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
	heldOf: (workspace: WorkspaceId) => HeldLevel | undefined,
	hrefOf: (row: RailRow) => string | undefined,
	inputs: RailInputs,
): RowMenu {
	const { act, root } = inputs;
	const m = messages.message;
	// An inert row is a way through to the reader's places: named, nothing to do on it.
	if (row.kind === "workspace" && row.presence.kind === "inert") return NO_ITEMS;
	const href = hrefOf(row);
	if (href === undefined) return LOADING;
	const ordered: Ordered[] = [];
	ordered.push({
		id: "p4.coding.open",
		title: m("open"),
		group: "open",
		order: 10,
		kind: "run",
		run: async () => act.navigate(href),
	});
	ordered.push({
		id: "p4.coding.copy-link",
		title: m("copyLink"),
		group: "open",
		order: 45,
		kind: "run",
		run: () => act.copyLink(href),
	});
	if (row.kind === "workspace") {
		const isRoot = row.workspace === root;
		const own = heldOf(row.workspace);
		// The parent's ticks: its level, held while the row shows under it (the root's parent isn't the rail's).
		const parent = isRoot ? undefined : heldOf(row.path.at(-2)!);
		if (own?.may === undefined || own.makes === undefined) return LOADING;
		if (!isRoot && parent?.may === undefined) return LOADING;
		if (own.makes.length > 0)
			ordered.push({
				id: "p4.coding.new",
				title: m("newIn", row.name),
				group: "open",
				order: 20,
				kind: "dialog",
				dialog: { kind: "new", workspace: row.workspace },
			});
		ordered.push({
			id: "p4.coding.settings",
			title: m("settings"),
			group: "open",
			order: 30,
			kind: "run",
			run: async () => act.navigate(settingsPath(row, inputs.choice)),
		});
		if (own.may.rename)
			ordered.push({
				id: "p4.coding.rename",
				title: m("rename"),
				group: "change",
				order: 40,
				kind: "dialog",
				dialog: { kind: "rename", name: row.name, rename: (name, ctx) => act.rename(row, name, ctx) },
			});
		if (!isRoot && own.may.share)
			ordered.push({
				id: "p4.coding.share",
				title: m("share"),
				group: "manage",
				order: 91,
				kind: "dialog",
				dialog: { kind: "share", workspace: row.workspace, thing: undefined },
			});
		if (!isRoot && parent!.may!.move) {
			ordered.push({
				id: "p4.coding.move",
				title: m("move"),
				group: "manage",
				order: 92,
				kind: "dialog",
				dialog: {
					kind: "move-workspace",
					parent: row.path.at(-2)!,
					workspace: row.workspace,
					workspaceKind: row.workspaceKind,
					name: row.name,
				},
			});
			ordered.push({
				id: "p4.coding.archive",
				title: m("archive"),
				group: "danger",
				order: 93,
				kind: "run",
				run: (ctx) => act.archive(row, ctx),
			});
			ordered.push({
				id: "p4.coding.remove",
				title: m("remove"),
				group: "danger",
				order: 99,
				kind: "dialog",
				dialog: { kind: "remove", row, remove: (ctx) => act.remove(row, ctx) },
			});
		}
	} else {
		const level = heldOf(row.workspace);
		if (level?.may === undefined) return LOADING;
		const may = level.may;
		const here = row.from === null;
		ordered.push({
			id: "p4.coding.settings",
			title: m("settings"),
			group: "open",
			order: 30,
			kind: "run",
			run: async () =>
				act.navigate(
					targetPath(row.path, { kind: "thing", workspace: row.workspace, thing: row.thing }, SETTINGS_FACE),
				),
		});
		if (here && may.rename)
			ordered.push({
				id: "p4.coding.rename",
				title: m("rename"),
				group: "change",
				order: 40,
				kind: "dialog",
				dialog: { kind: "rename", name: row.name, rename: (name, ctx) => act.rename(row, name, ctx) },
			});
		// Hide is never offered on a shown override thing (Override here instead); Show on a hidden one is.
		const override = !here && may.hide && !row.hidden ? inputs.isOverride(row.thingKind) : false;
		if (override === undefined) return LOADING;
		if (!here && may.hide && (row.hidden || !override))
			ordered.push({
				id: "p4.coding.hide",
				title: m(row.hidden ? "show" : "hide"),
				group: "manage",
				order: 90,
				kind: "run",
				run: (ctx) => act.hide(row, row.hidden, ctx),
			});
		if (here && may.share)
			ordered.push({
				id: "p4.coding.share",
				title: m("share"),
				group: "manage",
				order: 91,
				kind: "dialog",
				dialog: { kind: "share", workspace: row.workspace, thing: row.thing },
			});
		// A thing the reader isn't let in on is never moved (it would escape a None row by its destination).
		if (here && may.move && !row.fixed && row.letIn)
			ordered.push({
				id: "p4.coding.move",
				title: m("move"),
				group: "manage",
				order: 92,
				kind: "dialog",
				dialog: { kind: "move-thing", from: row.workspace, thing: row.thing, name: row.name },
			});
		if (here && may.move && !row.fixed)
			ordered.push({
				id: "p4.coding.remove",
				title: m("remove"),
				group: "danger",
				order: 99,
				kind: "dialog",
				dialog: { kind: "remove", row, remove: (ctx) => act.remove(row, ctx) },
			});
	}
	const kind = row.kind === "workspace" ? row.workspaceKind : row.thingKind;
	const plugin = [...(inputs.rows.get(kind)?.actions ?? []), ...inputs.actions].filter(
		(action) => action.appliesTo === undefined || action.appliesTo(row),
	);
	for (const action of plugin)
		ordered.push({
			id: action.id,
			title: action.title,
			group: "plugin",
			order: action.order,
			kind: "run",
			run: (ctx) => action.run(row, ctx),
		});
	// A stable sort: equal orders keep the base items first, then the kind's actions, then the rest in plugin order.
	return { kind: "ready", items: ordered.sort((a, b) => a.order - b.order) };
}

const NO_ITEMS = { kind: "ready", items: [] } as const;

/** A menu item with its place in the menu. */
type Ordered = MenuItem & { readonly order: number };
