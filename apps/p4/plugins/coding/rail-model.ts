// The coding rail's headless model (target §20, "The rail"): every rule the rail draws by, as pure functions of plain
// inputs, so a redesign replaces views and CSS only, and each rule is one test over the fixtures (`fixtures/rail.ts`).
// No React, no markup: the inputs are plain data and callbacks. What the rail shows of each level comes from the
// model's level source (`LevelSource`): hooks the views call where they draw (a level while it is open, a place row's
// own facts while it shows, an open menu's levels), each holding what it reads (`rail-data.tsx`), or a fixture's named
// state; the model's per-level functions (`level`, `things`, `menus.menu`) turn their answers into rows and items.
// - Sections: `CodingRailSections` as composed.
// - Levels: a held level's sessions (newest activity first; past the first `RECENT`, folded behind "N older" by the
//   view), then its places (by name); with things on, its things after them: living here, then from above, each in
//   groups by kind as a place's Settings face groups them (`groupRows` over the page's `KindGrouping`: a kind, or the
//   kinds implementing an interface under its heading; `override` kinds first, then the rest, by title; a group's rows
//   by name); the hidden ones, a Hide holder's only, apart and ungrouped, folded by the view.
// - Links (`linkOf`): a row's link to its target by id from the app drawing the rail (`Links.href`: the page resolves
//   it on arrival, so a link reads nothing): a place whose own Opens with names a registered app opens in that app,
//   anything else stays in the drawing app. A thing the reader only manages opens its Settings face in the app.
//   `opensIn` names the other app a place's tap opens (the row draws its icon), from the place's own facts.
// - "Open in Coding" in the menu, only where it does something the tap doesn't: on a row whose tap leaves the coding
//   app, a view of it in the coding app (`?app=`, a push).
// - The row menu (`RailMenus.menu`, apart from the model, so a memoized row takes it): the base items by the roles
//   rules (a session: Rename, Copy link, Share, Move, Archive; a place: New, Settings, then the session's; a thing:
//   Open settings, Rename, Move, Hide or Show; "Open in Coding" first where it applies), then the row kind's
//   `CodingRailRows` actions and every `CodingRailActions` item that applies, by `order`, then Delete (target §20's
//   table); each item with its icon, Delete the one destructive item. Its ticks come from the levels the open menu
//   holds (`MenuLevels`: a workspace row's own and its parent's, a thing row's level), `loading` until they are in,
//   `unavailable` or `failed` when the row's own level is (a parent refused gives no Move); each item's call is the
//   granted tick's own.
// - The source answers a hold's states (`LevelAnswer`): only a level still on its way draws as loading; one refused or
//   failed says so.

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
	type Destination,
	type GroupedRows,
	groupRows,
	type KindGrouping,
	type Links,
	type RegisteredApps,
	type Target,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { CodingRailRow, CodingRailSection, RailAction, RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** The rail's two switches, stored per person on this device (`rail-switches.ts`). */
export type RailSwitches = { readonly showThings: boolean };

/** A call the rail makes on a level, as a granted tick gives it. */
type LevelCall<A> = (args: A, context: Context) => Promise<unknown>;

/**
 * What the reader may do at a level, as the rail's rules read it: each tick's calls the rail makes while it is granted
 * (`undefined`: not granted), and whether Share is.
 */
export type LevelMay = {
	readonly rename:
		| {
				readonly setName: LevelCall<{ readonly name: string }>;
				readonly renameThing: LevelCall<{ readonly thing: ThingId; readonly name: string }>;
		  }
		| undefined;
	readonly move:
		| {
				readonly archiveWorkspace: LevelCall<{ readonly workspace: WorkspaceId; readonly archived: boolean }>;
				readonly removeWorkspace: LevelCall<{ readonly workspace: WorkspaceId }>;
				readonly removeThing: LevelCall<{ readonly thing: ThingId }>;
		  }
		| undefined;
	readonly hide: { readonly hideThing: LevelCall<{ readonly thing: ThingId; readonly shown: boolean }> } | undefined;
	readonly share: boolean;
};

/** A workspace's own facts as the rail reads them: its info's, what the reader may make and do there. */
export type LevelFacts = {
	readonly kind: KindName;
	readonly name: string;
	readonly opensWith: OpensWith;
	/** Present there (else inert). */
	readonly present: boolean;
	/** What the reader may make there (none where they aren't present). */
	readonly makes: readonly KindName[];
	readonly may: LevelMay;
};

/**
 * A level the rail draws open: Pi down to it, whether the reader is present there (its things show only then), and its
 * children (none while they load). Only what an open level draws: a change of the level's other facts (what the reader
 * may make there) answers the same object, so its rows aren't sorted again.
 */
export type HeldLevel = {
	readonly path: readonly WorkspaceId[];
	readonly present: boolean;
	readonly children: readonly ChildRow[] | undefined;
};

/**
 * What the source answers for a level or a workspace's facts: its hold's states (on its way, refused with the host's
 * words if any, failed with its words), or ready with its value.
 */
export type LevelAnswer<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: T };

/**
 * Where the rail's levels come from: hooks a view calls where it draws, each holding what it reads for as long as the
 * caller is mounted (the frame's, `rail-data.tsx`), or answering a fixture's named state.
 */
export type LevelSource = {
	/** An open level no row holds (the root, an inert level): its children read with it. */
	useLevel(workspace: WorkspaceId, path: readonly WorkspaceId[]): LevelAnswer<HeldLevel>;
	/**
	 * An open level its own row holds already (a present place) the person opened: its children watched while it is
	 * open, so a fold stops them.
	 */
	useRowLevel(workspace: WorkspaceId, path: readonly WorkspaceId[]): LevelAnswer<HeldLevel>;
	/**
	 * An open level its own row holds already that the address's path opened: its children read, so its first answer
	 * carries them (they stay followed until its row unmounts).
	 */
	usePathLevel(workspace: WorkspaceId, path: readonly WorkspaceId[]): LevelAnswer<HeldLevel>;
	/** A workspace's own facts (`undefined`: holds nothing, loading for good). */
	useFacts(workspace: WorkspaceId | undefined): LevelAnswer<LevelFacts>;
	/** A level's management listing, whole and live. */
	useThings(workspace: WorkspaceId): WholeHold<ManagedRow>;
	/** How things group by kind; `undefined` while the kinds' data loads. */
	useGrouping(): KindGrouping | undefined;
};

/** How a level stands in the rail: folded, opened as the address's path reached it, or opened by the person. */
export type Opening = "folded" | "path" | "person";

/**
 * What the main area shows, as the rail matches its rows to it: a workspace, or a thing at the place it is shown in
 * (the same thing listed at another level, inherited there, is another row: its settings in effect differ).
 */
export type RailSelection =
	| { readonly kind: "workspace"; readonly workspace: WorkspaceId }
	| { readonly kind: "thing"; readonly workspace: WorkspaceId; readonly thing: ThingId };

/**
 * The rail's state each row reads on its own: what the main area shows, how each level stands. Hooks over the frame's
 * state (`rail-data.tsx`; a fixture's: its named state), so a click or a fold renders again only the rows whose answer
 * changed, never a new model.
 */
export type RailState = {
	/** Whether `row` is what the main area shows (a thing's row: that thing at its row's level). */
	useSelected(row: RailRow): boolean;
	/** Whether one of `rows` is what the main area shows (a level's older sessions: their fold opens by itself). */
	useSelectedAmong(rows: readonly RailRow[]): boolean;
	/** How level `workspace` stands. */
	useOpening(workspace: WorkspaceId): Opening;
};

/** Whether `row` is `selection`'s row (see `RailSelection`). */
export function isSelected(row: RailRow, selection: RailSelection | undefined): boolean {
	if (selection === undefined || selection.kind !== row.kind || selection.workspace !== row.workspace) return false;
	return selection.kind === "workspace" || (row.kind === "thing" && row.thing === selection.thing);
}

/** What the rail does on the page: the frame binds them (`rail-data.tsx`). */
export type RailActs = {
	readonly setSwitches: (switches: RailSwitches) => void;
	readonly toggle: (workspace: WorkspaceId, open: boolean) => void;
	/** Copies a link's `href` as a full address. */
	readonly copyLink: (href: string) => Promise<void>;
};

/** What the model is computed from: the composed registries, the page's lookups, the frame's state and calls. */
export type RailInputs = {
	readonly root: WorkspaceId;
	/** Pi down to the root. */
	readonly rootPath: readonly WorkspaceId[];
	/** How the address names the app drawing the rail (`AppProps.choice`). */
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
	/** An app's title in the reader's language (the menu's "Open in <App>"). */
	readonly appTitle: (title: MessageData) => string;
	readonly switches: RailSwitches;
	readonly state: RailState;
	/** Links and moves from the app drawing the rail (`useLinks()`): rows' links, and what plugin actions get. */
	readonly links: Links;
	readonly source: LevelSource;
	readonly act: RailActs;
	/** The rows' menus over these inputs (`railMenusOf`). */
	readonly menus: RailMenus;
};

/** The rail's model (see the file's head). */
export type RailModel = {
	readonly root: WorkspaceId;
	/** Pi down to the root: the root level's path. */
	readonly rootPath: readonly WorkspaceId[];
	readonly sections: readonly CodingRailSection[];
	readonly showThings: boolean;
	setShowThings(on: boolean): void;
	/** What the main area shows and how each level stands, read row by row (see `RailState`). */
	readonly state: RailState;
	/** Where the levels come from: the hooks the views call (see `LevelSource`). */
	readonly source: LevelSource;
	/** A held level's rows (`source.useLevel`'s answer). */
	level(held: HeldLevel): LevelModel;
	/** The things of level `workspace` (Pi down to it: `path`) from its listing and the grouping. */
	things(
		workspace: WorkspaceId,
		path: readonly WorkspaceId[],
		listed: WholeHold<ManagedRow>,
		grouping: KindGrouping | undefined,
	): LevelThings;
	toggle(workspace: WorkspaceId, open: boolean): void;
	/** Whether a row has a fold: a present place, or a present session with things on. */
	folds(row: RailRow): boolean;
	/** Whether a row's own workspace is held while it shows (a present place: its "+" and its Opens with). */
	holdsOwn(row: RailRow): boolean;
	/** The row's icon and end line: its kind's `CodingRailRows` entry, else the kind's own icon. */
	look(row: RailRow): RowLook;
	/** The row's link's `href` (see the file's head). */
	linkOf(row: RailRow): string;
	/** The other app a place row opens in, given its own facts (`source.useFacts`), if any. */
	opensIn(row: RailRow, own: LevelFacts | undefined): OpensInApp | undefined;
	/** The rows' menus: one object while what they are made of stays, so a memoized row may take it. */
	readonly menus: RailMenus;
	/** "+ New" offered on a row, given its own facts: a present workspace whose `makes` offers anything. */
	newIn(row: RailRow, own: LevelFacts | undefined): boolean;
	/** Whether the reader may make anything at a level, given its facts (its `makes` offers something). */
	offersAny(facts: LevelFacts | undefined): boolean;
	/** A present place's settings in the app (its ⚙: its Settings face); none for a session, a thing, an inert row. */
	settingsOf(row: RailRow): string | undefined;
};

/** The rows' menus (see the file's head), apart from the model: they change with no fold, switch or focus. */
export type RailMenus = {
	/** Where the levels come from (the open menu holds its levels through `useFacts`). */
	readonly source: LevelSource;
	/**
	 * The workspaces whose facts `row`'s open menu reads (`MenuLevels`): a workspace row's own and its parent's (none
	 * above the root), a thing row's level as `own`.
	 */
	levelsOf(row: RailRow): { readonly own: WorkspaceId; readonly parent: WorkspaceId | undefined };
	/** The row's menu over the levels its open menu holds (`levelsOf`). */
	menu(row: RailRow, levels: MenuLevels): RowMenu;
};

/** What the menus are computed from: the part of the model's inputs a menu reads. */
export type MenuInputs = Pick<
	RailInputs,
	"root" | "choice" | "rows" | "actions" | "apps" | "appTitle" | "links" | "source" | "act"
>;

/** The rows' menus over `inputs` (see `RailMenus`). */
export function railMenusOf(inputs: MenuInputs): RailMenus {
	const { root } = inputs;
	return {
		source: inputs.source,
		levelsOf: (row) =>
			row.kind === "thing" || row.workspace === root
				? { own: row.workspace, parent: undefined }
				: { own: row.workspace, parent: row.path.at(-2) },
		menu: (row, levels) => menuOf(row, levels, inputs),
	};
}

/**
 * The levels a row's open menu reads its ticks from: a workspace row's own and its parent's (none above the root: not
 * read), a thing row's level as `own`.
 */
export type MenuLevels = { readonly own: LevelAnswer<LevelFacts>; readonly parent: LevelAnswer<LevelFacts> };

/**
 * A level's rows: its sessions newest first (the first `RECENT`, the rest `older`), then its places by name; its
 * things are `RailModel.things`'.
 */
export type LevelModel = {
	readonly workspace: WorkspaceId;
	readonly sessions: readonly RailRow[];
	readonly older: readonly RailRow[];
	readonly places: readonly RailRow[];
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
	| { readonly kind: "failed"; readonly error: string };

/** A thing's row. */
export type ThingRow = Extract<RailRow, { readonly kind: "thing" }>;

/** A group of a level's things: its kind or interface (key, title, icon) and its rows, by name. */
export type ThingGroup = GroupedRows<ThingRow>;

/** How a row looks: its icon (its kind's `CodingRailRows` one, given the row, else the kind's own) and its line. */
export type RowLook = {
	readonly icon:
		| { readonly kind: "row"; readonly component: ComponentType<{ readonly row: RailRow }> }
		| { readonly kind: "kind"; readonly component: ComponentType };
	readonly line: ComponentType<{ readonly row: RailRow }> | undefined;
};

/** The registered app other than the coding app a row's tap opens. */
export type OpensInApp = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly icon: ComponentType;
};

/**
 * A row's menu: loading until the ticks it needs are in, then its items in order; `unavailable` when the row's own
 * level went for the reader, `failed` with the words of a level that failed.
 */
export type RowMenu =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly items: readonly MenuItem[] };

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
 * A menu item: a link to a target (Settings, "Open in": its `href`, so it can be copied or opened elsewhere), a call it
 * runs, or a dialog the view draws; its icon (a base item's by name, a plugin action's own, none if it gave none) and
 * whether it destroys (Delete: last, apart, in the danger colour).
 */
export type MenuItem = {
	readonly id: string;
	readonly title: MessageData;
	readonly icon: MenuIconName | ComponentType | undefined;
	readonly danger: boolean;
} & (
	| { readonly kind: "link"; readonly href: string }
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
	const { root, switches, act, source } = inputs;
	const { showThings } = switches;
	return {
		root,
		rootPath: inputs.rootPath,
		sections: inputs.sections,
		showThings,
		setShowThings: (on) => act.setSwitches({ showThings: on }),
		state: inputs.state,
		source,
		level: levelModel,
		things: (workspace, path, listed, grouping) => thingsOf(workspace, path, listed, grouping, inputs.thingName),
		toggle: act.toggle,
		folds: (row) =>
			row.kind === "workspace" &&
			row.presence.kind === "present" &&
			(row.workspaceKind !== SessionWorkspace.name || showThings),
		holdsOwn,
		look: (row) => lookOf(row, inputs),
		linkOf: (row) => inputs.links.href(targetOf(row), row.kind === "thing" && !row.letIn ? SETTINGS_FACE : undefined),
		opensIn: (row, own) => {
			const app = holdsOwn(row) ? ownApp(own?.opensWith ?? null, inputs) : undefined;
			return app === undefined ? undefined : appOf(app, inputs);
		},
		menus: inputs.menus,
		offersAny: (facts) => (facts?.makes.length ?? 0) > 0,
		newIn: (row, own) => holdsOwn(row) && (own?.makes.length ?? 0) > 0,
		settingsOf: (row) =>
			row.kind === "workspace" && row.presence.kind === "present" && row.workspaceKind !== SessionWorkspace.name
				? inputs.links.href(targetOf(row), SETTINGS_FACE)
				: undefined,
	};
}

/** A Settings face as a link or a move names it: the drawing app's Settings piece (the coding app's `~settings`). */
const SETTINGS_FACE: Destination = { kind: "settings" };

/** A present place's row (not a session): its own workspace is held while it shows. */
function holdsOwn(row: RailRow): boolean {
	return row.kind === "workspace" && row.presence.kind === "present" && row.workspaceKind !== SessionWorkspace.name;
}

/** The target a row names. */
function targetOf(row: RailRow): Target {
	return row.kind === "workspace"
		? { kind: "workspace", workspace: row.workspace }
		: { kind: "thing", workspace: row.workspace, thing: row.thing };
}

/**
 * A held level's rows (see `LevelModel`), kept per held level: a level answered again only for another level's change
 * gives the same object, and each unchanged row the same object, so the views' memoized rows render again only for
 * their own change.
 */
function levelModel(held: HeldLevel): LevelModel {
	const kept = levelModels.get(held);
	if (kept !== undefined) return kept;
	const children = held.children ?? [];
	const sessions = children
		.filter((child) => child.kind === SessionWorkspace.name)
		.sort((a, b) => touchedAt(b) - touchedAt(a));
	const places = children.filter((child) => child.kind !== SessionWorkspace.name).sort(compareNames);
	const rowOf = (child: ChildRow) => childRowOf(child, held.path);
	const level: LevelModel = {
		workspace: held.path.at(-1)!,
		sessions: sessions.slice(0, RECENT).map(rowOf),
		older: sessions.slice(RECENT).map(rowOf),
		places: places.map(rowOf),
	};
	levelModels.set(held, level);
	return level;
}

/** Each held level's rows, while its holder keeps that level's object (see `levelModel`). */
const levelModels = new WeakMap<HeldLevel, LevelModel>();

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

/**
 * A level's things (see `LevelThings`); loading while its listing isn't in, or the grouping isn't known. Kept per
 * listing value, grouping and names, so a level answered again gives the same object.
 */
function thingsOf(
	workspace: WorkspaceId,
	path: readonly WorkspaceId[],
	listed: WholeHold<ManagedRow>,
	grouping: KindGrouping | undefined,
	thingName: RailInputs["thingName"],
): LevelThings {
	if (listed.kind === "loading" || grouping === undefined) return LOADING;
	if (listed.kind === "failed") return { kind: "failed", error: listed.error };
	const kept = levelThings.get(listed);
	if (kept !== undefined && kept.grouping === grouping && kept.thingName === thingName && kept.path === path)
		return kept.things;
	// Unavailable: the level went away for the reader; its rows go with it.
	const rows = listed.kind === "unavailable" ? [] : [...listed.rows].sort(compareNames);
	const rowOf = (row: ManagedRow): ThingRow => {
		const known = thingRows.get(row);
		if (known !== undefined && known.thingName === thingName && known.row.path === path) return known.row;
		const made: ThingRow = {
			kind: "thing",
			workspace,
			thing: row.thing,
			thingKind: row.kind,
			name: thingName(row.kind, row.name),
			from: row.from,
			letIn: row.letIn,
			fixed: row.fixed,
			hidden: row.hidden,
			path,
		};
		thingRows.set(row, { thingName, row: made });
		return made;
	};
	const above = rows.filter((row) => row.from !== null && !row.hidden).map(rowOf);
	const things: LevelThings = {
		kind: "ready",
		here: groupRows(rows.filter((row) => row.from === null).map(rowOf), thingKindOf, grouping),
		above: groupRows(above, thingKindOf, grouping),
		aboveCount: above.length,
		hidden: rows.filter((row) => row.hidden).map(rowOf),
	};
	levelThings.set(listed, { grouping, thingName, path, things });
	return things;
}

/** Each listing value's things, while its holder keeps it (and the grouping, names and path it was made for). */
const levelThings = new WeakMap<
	WholeHold<ManagedRow>,
	{
		readonly grouping: KindGrouping;
		readonly thingName: RailInputs["thingName"];
		readonly path: readonly WorkspaceId[];
		readonly things: LevelThings;
	}
>();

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
		icon:
			entry?.icon === undefined
				? { kind: "kind", component: inputs.iconOf(kind) }
				: { kind: "row", component: entry.icon },
		line: entry?.line,
	};
}

/**
 * The registered app other than the one drawing the rail that a place whose own Opens with is `own` opens in, as an
 * arrival from the rail resolves its tap (a place's own Opens with naming a registered app wins, anything else stays in
 * the drawing app); `undefined` while the registry loads.
 */
function ownApp(own: OpensWith, inputs: Pick<RailInputs, "apps" | "choice">): ViewId | undefined {
	if (own?.kind !== "app" || inputs.apps?.byId.has(own.app) !== true) return undefined;
	return own.app === inputs.choice.app ? undefined : own.app;
}

/** The registered app `app` as a row names it (title and icon), if registered. */
function appOf(app: ViewId, inputs: Pick<RailInputs, "apps">): OpensInApp | undefined {
	const found = inputs.apps?.byId.get(app)?.value;
	return found === undefined ? undefined : { app: found.id, title: found.title, icon: found.icon };
}

/**
 * `row`'s menu (target §20's table), loading until the levels it reads are in; unavailable or failed as its own level
 * is, and failed as a parent that failed (a parent refused gives no Move).
 */
function menuOf(row: RailRow, { own, parent }: MenuLevels, inputs: MenuInputs): RowMenu {
	// An inert row is a way through to the reader's places: named, nothing to do on it.
	if (row.kind === "workspace" && row.presence.kind === "inert") return NO_ITEMS;
	// The parent counts for a workspace row below the root (its Move); a thing row reads its level alone.
	const withParent = row.kind === "workspace" && row.workspace !== inputs.root;
	if (own.kind === "failed") return { kind: "failed", error: own.error };
	if (withParent && parent.kind === "failed") return { kind: "failed", error: parent.error };
	if (own.kind === "unavailable") return UNAVAILABLE;
	if (own.kind === "loading" || (withParent && parent.kind === "loading")) return LOADING_MENU;
	return itemsOf(row, own.value, withParent && parent.kind === "ready" ? parent.value : undefined, inputs);
}

const UNAVAILABLE = { kind: "unavailable" } as const;

const LOADING_MENU = { kind: "loading" } as const;

/** `row`'s items over its own level's facts and its parent's (`undefined`: none, or refused: no Move). */
function itemsOf(row: RailRow, own: LevelFacts, parent: LevelFacts | undefined, inputs: MenuInputs): RowMenu {
	const { act, root } = inputs;
	const m = messages.message;
	const target = targetOf(row);
	const href = inputs.links.href(target, row.kind === "thing" && !row.letIn ? SETTINGS_FACE : undefined);
	const base: MenuItem[] = [];
	let remove: MenuItem | undefined;
	const removeItem = (call: (ctx: Context) => Promise<unknown>): MenuItem => ({
		id: "pi.coding.remove",
		title: m("remove"),
		icon: "remove",
		danger: true,
		kind: "dialog",
		dialog: { kind: "remove", row, remove: call },
	});
	const renameItem = (call: (name: string, ctx: Context) => Promise<unknown>): MenuItem => ({
		id: "pi.coding.rename",
		title: m("rename"),
		icon: "rename",
		danger: false,
		kind: "dialog",
		dialog: { kind: "rename", name: row.name, rename: call },
	});
	if (row.kind === "workspace") {
		const isRoot = row.workspace === root;
		// "Open in Coding": the row in the app drawing the rail, where its tap leaves it (a place's own Opens with).
		const away = row.workspaceKind === SessionWorkspace.name ? undefined : ownApp(own.opensWith, inputs);
		const shown = away === undefined ? undefined : appOf(inputs.choice.app, inputs);
		if (shown !== undefined)
			base.push({
				id: "pi.coding.open-in",
				title: m("openIn", inputs.appTitle(shown.title)),
				icon: shown.icon,
				danger: false,
				kind: "link",
				href: inputs.links.href(target, { kind: "app", app: inputs.choice.app }),
			});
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
				kind: "link",
				href: inputs.links.href(target, SETTINGS_FACE),
			});
		}
		const rename = own.may.rename;
		// The root's stored name is no one's to read (names.md "The root"): no Rename for it.
		if (rename !== undefined && row.workspaceKind !== Pi.name)
			base.push(renameItem((name, ctx) => rename.setName({ name }, ctx)));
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
		const move = isRoot ? undefined : parent?.may.move;
		if (move !== undefined) {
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
				run: (ctx) => move.archiveWorkspace({ workspace: row.workspace, archived: true }, ctx),
			});
			remove = removeItem((ctx) => move.removeWorkspace({ workspace: row.workspace }, ctx));
		}
	} else {
		const { may } = own;
		const here = row.from === null;
		base.push({
			id: "pi.coding.settings",
			title: m("openSettings"),
			icon: "settings",
			danger: false,
			kind: "link",
			href: inputs.links.href(target, SETTINGS_FACE),
		});
		const rename = may.rename;
		if (here && rename !== undefined)
			base.push(renameItem((name, ctx) => rename.renameThing({ thing: row.thing, name }, ctx)));
		const move = may.move;
		// A thing the reader isn't let in on is never moved (it would escape a None row by its destination).
		if (here && move !== undefined && !row.fixed && row.letIn)
			base.push({
				id: "pi.coding.move",
				title: m("move"),
				icon: "move",
				danger: false,
				kind: "dialog",
				dialog: { kind: "move-thing", from: row.workspace, thing: row.thing, name: row.name },
			});
		const hide = may.hide;
		// Hide on any thing from above (one of an override kind hides its kind from above here), Show on a hidden one.
		if (!here && hide !== undefined)
			base.push({
				id: "pi.coding.hide",
				title: m(row.hidden ? "show" : "hide"),
				icon: row.hidden ? "show" : "hide",
				danger: false,
				kind: "run",
				run: (ctx) => hide.hideThing({ thing: row.thing, shown: row.hidden }, ctx),
			});
		if (here && move !== undefined && !row.fixed)
			remove = removeItem((ctx) => move.removeThing({ thing: row.thing }, ctx));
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
				icon: action.icon,
				danger: false,
				kind: "run",
				run: (ctx) => action.run(row, ctx, inputs.links),
			}),
		);
	return { kind: "ready", items: [...base, ...plugin, ...(remove === undefined ? [] : [remove])] };
}

const NO_ITEMS = { kind: "ready", items: [] } as const;
