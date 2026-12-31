// The coding rail's headless model (target §20, "The rail"): every rule the rail draws by, as pure functions of plain
// inputs, so a redesign replaces views and CSS only, and each rule is one test over the fixtures (`fixtures/rail.ts`).
// No React, no markup: the inputs are plain data and callbacks. What the rail shows of each level comes from the
// model's level source (`LevelSource`): hooks the views call where they draw, each holding what it reads, or a
// fixture's named state. A row's link names its target by id: the page resolves it on arrival, so a link reads
// nothing. The row menu is apart from the model, so a memoized row takes it.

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
} from "@earendil-works/pi-roam/v1";
import { compareNames, Pi, sessionOf } from "@earendil-works/pi-roam/v1";
import { type MentionPart, mentionPart, thingMentionType, WorkspaceMention } from "@earendil-works/pi-roam/v1/mentions";
import { SessionMention, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Destination,
	type GroupedRows,
	groupRows,
	inEffectOf,
	KeepIcon,
	KeepOffIcon,
	type KindGrouping,
	type Links,
	type PreHold,
	preHoldLocate,
	type RegisteredApps,
	type Target,
	VisibilityIcon,
	VisibilityOffIcon,
	type WholeHold,
} from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { codingRoute } from "./app-route.ts";
import type { CodingRailRow, CodingRailSection, RailAction, RailRow, RowPresence } from "./contract.web.ts";
import { Hidden } from "./hidden.ts";
import { messages } from "./messages.ts";
import { Pinned } from "./pins.ts";
import { CodingApp } from "./plugin.ts";
import { SESSION_SETTINGS_DESTINATION } from "./session-settings-route.ts";

/**
 * Which things the rail shows (its foot's switch, stored per person on this device: `rail-switches.ts`): none, a
 * level's content alone (things of a kind with a view of its own, at the top of the level), or all of them, each
 * level's other things after its places and each session's own when it is opened.
 */
export type RailThings = "none" | "content" | "all";

/** The rail's switches, stored per person on this device (`rail-switches.ts`). */
export type RailSwitches = { readonly things: RailThings };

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
	/**
	 * An open level no row holds (the root, an inert level), or a session's level its open menu reads (its neighbours):
	 * its children read with it (`undefined`: holds nothing, loading for good).
	 */
	useLevel(workspace: WorkspaceId | undefined, path: readonly WorkspaceId[]): LevelAnswer<HeldLevel>;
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
	/** A place's name as the reader reads it (Pi's: its word), nothing else of it read: an inherited thing's origin. */
	useName(workspace: WorkspaceId): LevelAnswer<string>;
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
 * The rail's state each row reads on its own: what the main area shows, how each level stands.
 * Hooks over the frame's state (`rail-data.tsx`; a fixture's: its named state), so a click or a fold renders
 * again only the rows whose answer changed, never a new model.
 */
export type RailState = {
	/** Whether `row` is what the main area shows (a thing's row: that thing at its row's level). */
	useSelected(row: RailRow): boolean;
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
	/**
	 * Leaving `session` before it is archived or deleted: where the main area shows it (or a thing in it), opens `place`,
	 * its parent (the start composer there), in its place (no history step, so Back never returns to it), the phone's
	 * drawer closed first; elsewhere nothing.
	 */
	readonly leave: (session: WorkspaceId, place: WorkspaceId) => void;
};

/** What the model is computed from: the composed registries, the page's lookups, the frame's state and calls. */
export type RailInputs = {
	readonly root: WorkspaceId;
	/** Pi down to the root. */
	readonly rootPath: readonly WorkspaceId[];
	readonly sections: readonly CodingRailSection[];
	readonly rows: ReadonlyMap<KindName, CodingRailRow>;
	readonly actions: readonly RailAction[];
	/** A kind's own icon (its `workspacePage` / `thingPage`). */
	readonly iconOf: (kind: KindName) => ComponentType;
	/** The registered apps (`Apps`); `undefined` while the registry loads. */
	readonly apps: RegisteredApps | undefined;
	/** The mention types on the page by name (`MentionTypes`); `undefined` while the registry loads. */
	readonly mentionTypes: ReadonlyMap<string, unknown> | undefined;
	/** A thing's name as the reader sees it (a nameless thing: its kind's title). */
	readonly thingName: (kind: KindName, name: string) => string;
	/** A kind's title as the reader sees it (a thing's kind, where its name alone doesn't tell it from another's). */
	readonly kindTitle: (kind: KindName) => string;
	/**
	 * Whether a thing kind has a view of its own (its `thingPage`'s views; none: it opens in its Settings face, as
	 * configuration does): its things living at a level show at the top of it, things on or off.
	 */
	readonly hasViews: (kind: KindName) => boolean;
	/** An app's title in the reader's language (the menu's "Open in <App>"). */
	readonly appTitle: (title: MessageData) => string;
	readonly switches: RailSwitches;
	readonly state: RailState;
	/** Links and moves from the app drawing the rail (`useLinks()`): rows' links, and what plugin actions get. */
	readonly links: Links;
	readonly source: LevelSource;
	readonly act: RailActs;
	/**
	 * A link's `href` as the full address a drag of its row carries: at the Pi's public base once the page knows it
	 * (`usePublicHref`), the page's own meanwhile (a drag is never held back); one function while the origin stays.
	 */
	readonly address: (href: string) => string;
	/** The rows' menus over these inputs (`railMenusOf`). */
	readonly menus: RailMenus;
};

/** The rail's model (see the file's head). */
export type RailModel = {
	readonly root: WorkspaceId;
	/** Pi down to the root: the root level's path. */
	readonly rootPath: readonly WorkspaceId[];
	readonly sections: readonly CodingRailSection[];
	/** Which things the rail shows (see `RailThings`). */
	readonly thingsShown: RailThings;
	showThings(things: RailThings): void;
	/** Selection and folds, read row by row. The built-in sections share pin placement privately. */
	readonly state: RailState;
	/** Where the levels come from: the hooks the views call (see `LevelSource`). */
	readonly source: LevelSource;
	/** All rows of a held level, including sessions also listed by a section. */
	level(held: HeldLevel): LevelModel;
	/** The things of level `workspace` (Pi down to it: `path`) from its listing and the grouping. */
	things(
		workspace: WorkspaceId,
		path: readonly WorkspaceId[],
		listed: WholeHold<ManagedRow>,
		grouping: KindGrouping | undefined,
	): LevelThings;
	/**
	 * The things living in session `workspace` (Pi down to it: `path`) but its fixed ones, by group (`here` only), from
	 * its listing: what its header's Things · N lists, its rows opening in the session's area.
	 */
	sessionThings(
		workspace: WorkspaceId,
		path: readonly WorkspaceId[],
		listed: WholeHold<ManagedRow>,
		grouping: KindGrouping | undefined,
	): LevelThings;
	toggle(workspace: WorkspaceId, open: boolean): void;
	/** Whether a row has a fold: a present place, and with things on a present session (its things). */
	folds(row: RailRow): boolean;
	/** Whether a row's own workspace is held while it shows (a present place: its "+" and its Opens with). */
	holdsOwn(row: RailRow): boolean;
	/** The row's lead, icon, mark and end line: its kind's `CodingRailRows` entry, else the kind's own icon. */
	look(row: RailRow): RowLook;
	/** The row's link's `href` (see the file's head). */
	linkOf(row: RailRow): string;
	/**
	 * A press on the row's link, before its click: holds ahead (`preHold`) the row's place, which the page locates first,
	 * and what the row's kind's `CodingRailRows` entry holds for its screen (`prehold`).
	 */
	press(row: RailRow, preHold: PreHold): void;
	/** A link's `href` as the full address a drag carries (`RailInputs.address`): one function while it stays. */
	readonly addressOf: (href: string) => string;
	/**
	 * The mention a drag of the row carries, labelled by its name: a place's workspace mention, a session's session
	 * mention, a thing's its kind's; `undefined` where that type is not on the page (a kind no plugin made mentionable)
	 * or the row has no name. The same object for the same row.
	 */
	mentionOf(row: RailRow): MentionPart | undefined;
	/** The other app a place row opens in, given its own facts (`source.useFacts`), if any. */
	opensIn(row: RailRow, own: LevelFacts | undefined): OpensInApp | undefined;
	/** The rows' menus: one object while what they are made of stays, so a memoized row may take it. */
	readonly menus: RailMenus;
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
	 * above the root), a thing row's level as `own`; for a session row also its level's path, whose sessions give the
	 * one opened after it leaves.
	 */
	levelsOf(row: RailRow): {
		readonly own: WorkspaceId;
		readonly parent: WorkspaceId | undefined;
		readonly sessions: readonly WorkspaceId[] | undefined;
	};
	/** The row's menu over the levels its open menu holds (`levelsOf`). */
	menu(row: RailRow, levels: MenuLevels): RowMenu;
};

/** What the menus are computed from: the part of the model's inputs a menu reads. */
export type MenuInputs = Pick<
	RailInputs,
	"root" | "rows" | "actions" | "apps" | "appTitle" | "links" | "source" | "act"
>;

/** The rows' menus over `inputs` (see `RailMenus`). */
export function railMenusOf(inputs: MenuInputs): RailMenus {
	const { root } = inputs;
	return {
		source: inputs.source,
		levelsOf: (row) =>
			row.kind === "thing" || row.workspace === root
				? { own: row.workspace, parent: undefined, sessions: undefined }
				: {
						own: row.workspace,
						parent: row.path.at(-2),
						sessions: row.workspaceKind === SessionWorkspace.name ? row.path.slice(0, -1) : undefined,
					},
		menu: (row, levels) => menuOf(row, levels, inputs),
	};
}

/**
 * The levels a row's open menu reads its ticks from: a workspace row's own and its parent's (none above the root: not
 * read), a thing row's level as `own`; a session row's level with its sessions (`sessions`; any other row's never
 * read), the menu not waiting for it.
 */
export type MenuLevels = {
	readonly own: LevelAnswer<LevelFacts>;
	readonly parent: LevelAnswer<LevelFacts>;
	readonly sessions: LevelAnswer<HeldLevel>;
};

/** The built-in row's call on the reader's own marks. */
export type PinCall = (session: WorkspaceId, pinned: boolean, ctx: Context) => Promise<void>;

/** The built-in row's call on the reader's own Hidden mark (keep a session out of the sidebar, or bring it back). */
export type HideCall = (session: WorkspaceId, hidden: boolean, ctx: Context) => Promise<void>;

// Only the built-in row supplies these extra inputs. RailMenus.menu and MenuLevels stay the same for replacements.
type BuiltInMenuLevels = MenuLevels & { readonly pin?: PinCall; readonly hide?: HideCall };

/** Check the built-in row's inputs here; menuOf orders its Pin alongside every other item. */
export function builtInMenu(menus: RailMenus, row: RailRow, levels: BuiltInMenuLevels): RowMenu {
	return menus.menu(row, levels);
}

/** All sessions newest first, then places by name. The tree leaves out the rows the Pinned section draws. */
export type LevelModel = {
	readonly workspace: WorkspaceId;
	readonly sessions: readonly RailRow[];
	readonly places: readonly RailRow[];
};

/**
 * A level's things: its content living here (`content`, by name: things of a kind with a view of its own, a document,
 * a board, shown at the top of the level, things on or off), its other things living here, then those from above that
 * apply there (of an `override` kind only the one in effect), each in groups by kind (a group with one row draws the
 * row, one with more a line folding them like a place's), how many come from above; the hidden ones a Hide holder sees,
 * apart, by name.
 */
export type LevelThings =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly content: readonly ThingRow[];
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

/**
 * How a row looks: its lead, its icon (its kind's `CodingRailRows` one, given the row, else the kind's own; its lead's
 * where it shows one, always its sheet's head), its mark and its line.
 */
export type RowLook = {
	readonly lead: RowLead;
	readonly icon:
		| { readonly kind: "row"; readonly component: ComponentType<{ readonly row: RailRow }> }
		| { readonly kind: "kind"; readonly component: ComponentType };
	readonly mark: ComponentType<{ readonly row: RailRow }> | undefined;
	readonly line: ComponentType<{ readonly row: RailRow }> | undefined;
};

/**
 * What starts a row's line: a present place's fold (its icon at rest, a chevron while hovered or focused, always on a
 * device without hover), a present session's fold with things on (`disclosure`: no icon, its chevron while open,
 * hovered or focused), its icon, or nothing (a row whose kind gives a mark: it starts with its name). A row that folds
 * keeps its fold whatever its kind gives (a fold needs a lead): its mark, if any, draws at its end as any row's.
 */
export type RowLead = "fold" | "disclosure" | "icon" | "none";

/** The registered app other than the coding app a row's tap opens. */
export type OpensInApp = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly icon: ComponentType;
};

/**
 * A row's menu: loading until the ticks it needs are in, then its items in order and, last and apart, its `end`: the
 * acts that take the row out of the list (Archive, then Delete…), which have no undo, so they stand apart from the
 * everyday ones (as every other harness's menu puts them); `unavailable` when the row's own level went for the reader,
 * `failed` with the words of a level that failed.
 */
export type RowMenu =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly items: readonly MenuItem[]; readonly end: readonly MenuItem[] };

/** A base item's icon, by name (the view draws it). */
export type MenuIconName =
	| "new"
	| "settings"
	| "rename"
	| "share"
	| "move"
	| "archive"
	| "remove"
	| "restore"
	| "hide"
	| "show";

/**
 * A menu item: a link to a target (Settings, "Open in": its `href`, so it can be copied or opened elsewhere), a call it
 * runs, or a dialog the view draws; its icon (a base item's by name, a plugin action's own, none if it gave none) and
 * whether it destroys (Delete…, in the danger colour).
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
	| {
			readonly kind: "remove";
			readonly name: string;
			readonly removing: "workspace" | "thing";
			remove(ctx: Context): Promise<unknown>;
	  }
	| { readonly kind: "share"; readonly workspace: WorkspaceId; readonly thing: ThingId | undefined }
	| {
			readonly kind: "move-workspace";
			readonly parent: WorkspaceId;
			readonly workspace: WorkspaceId;
			readonly workspaceKind: KindName;
			readonly name: string;
	  }
	| {
			readonly kind: "move-thing";
			readonly from: WorkspaceId;
			readonly thing: ThingId;
			readonly thingKind: KindName;
			readonly name: string;
	  };

/** The rail's model over `inputs` (see the file's head). */
export function railModelOf(inputs: RailInputs): RailModel {
	const { root, switches, act, source } = inputs;
	const { things: shown } = switches;
	return {
		root,
		rootPath: inputs.rootPath,
		sections: inputs.sections,
		thingsShown: shown,
		showThings: (next) => act.setSwitches({ things: next }),
		state: inputs.state,
		source,
		level: levelModel,
		things: (workspace, path, listed, grouping) => thingsOf(workspace, path, listed, grouping, "place", inputs),
		sessionThings: (workspace, path, listed, grouping) =>
			thingsOf(workspace, path, listed, grouping, "session", inputs),
		toggle: act.toggle,
		folds: (row) => holdsOwn(row) || (shown === "all" && isPresentSession(row)),
		holdsOwn,
		look: (row) => lookOf(row, shown, inputs),
		linkOf: (row) => linkOf(row, inputs.links),
		press: (row, preHold) => {
			preHoldLocate(preHold, targetOf(row));
			inputs.rows.get(row.kind === "workspace" ? row.workspaceKind : row.thingKind)?.prehold?.(row, preHold);
		},
		addressOf: inputs.address,
		mentionOf: (row) => {
			const part = row.name === "" ? undefined : partOf(row);
			return part !== undefined && inputs.mentionTypes?.has(part.type) ? part : undefined;
		},
		opensIn: (row, own) => {
			const app = holdsOwn(row) ? ownApp(own?.opensWith ?? null, inputs) : undefined;
			return app === undefined ? undefined : appOf(app, inputs);
		},
		menus: inputs.menus,
		offersAny: (facts) => (facts?.makes.length ?? 0) > 0,
		settingsOf: (row) =>
			row.kind === "workspace" && row.presence.kind === "present" && row.workspaceKind !== SessionWorkspace.name
				? inputs.links.href(targetOf(row), SETTINGS_FACE)
				: undefined,
	};
}

/** A Settings face as a link or a move names it: the drawing app's Settings piece (the coding app's `~settings`). */
const SETTINGS_FACE: Destination = { kind: "settings" };

/** A present place's row (not a session): its own workspace is held while it shows, and it folds. */
function holdsOwn(row: RailRow): boolean {
	return row.kind === "workspace" && row.presence.kind === "present" && row.workspaceKind !== SessionWorkspace.name;
}

/** A present session's row: with things on it folds over its things. */
function isPresentSession(row: RailRow): boolean {
	return row.kind === "workspace" && row.presence.kind === "present" && row.workspaceKind === SessionWorkspace.name;
}

/** The target a row names. */
function targetOf(row: RailRow): Target {
	return row.kind === "workspace"
		? { kind: "workspace", workspace: row.workspace }
		: { kind: "thing", workspace: row.workspace, thing: row.thing };
}

/**
 * A row's link: its target; a session's thing the session with the thing's view focused in its area (`~thing/<thing>`,
 * as its header's Things · N opens it); a thing the reader isn't let in on its Settings face.
 */
function linkOf(row: RailRow, links: Links): string {
	if (row.kind === "workspace") return links.href(targetOf(row));
	if (row.inSession === true)
		return links.href(
			{ kind: "workspace", workspace: row.workspace },
			{ kind: "piece", piece: codingRoute.format({ kind: "thing", thing: row.thing }) },
		);
	return links.href(targetOf(row), row.letIn ? undefined : SETTINGS_FACE);
}

/** The mention naming `row` (see `RailModel.mentionOf`), kept per row so a memoized line takes it. */
function partOf(row: RailRow): MentionPart {
	const known = rowParts.get(row);
	if (known !== undefined) return known;
	const part =
		row.kind === "thing"
			? mentionPart(
					thingMentionType({ name: row.thingKind }),
					{ workspace: row.workspace, thing: row.thing },
					row.name,
				)
			: row.workspaceKind === SessionWorkspace.name
				? mentionPart(SessionMention, { session: sessionOf(row.workspace) }, row.name)
				: mentionPart(WorkspaceMention, { workspace: row.workspace }, row.name);
	rowParts.set(row, part);
	return part;
}

/** Each row's mention, while its level keeps the row's object (see `partOf`). */
const rowParts = new WeakMap<RailRow, MentionPart>();

/** Each held level's rows, kept while its holder keeps that level's object. */
const levelModels = new WeakMap<HeldLevel, LevelModel>();

/** One answer per held level, with the same row for each unchanged child so memoized lines stay put. */
function levelModel(held: HeldLevel): LevelModel {
	const kept = levelModels.get(held);
	if (kept !== undefined) return kept;
	const children = held.children ?? [];
	const places = children.filter((child) => child.kind !== SessionWorkspace.name).sort(compareNames);
	const rowOf = (child: ChildRow) => childRowOf(child, held.path);
	const level = {
		workspace: held.path.at(-1)!,
		sessions: newestFirst(children).map(rowOf),
		places: places.map(rowOf),
	};
	levelModels.set(held, level);
	return level;
}

/** Whether the reader's own mark pins this session. */
export function isPinned(row: { readonly presence: RowPresence }): boolean {
	return row.presence.kind === "present" && row.presence.marks[Pinned.name] === true;
}

/** Whether the reader's own mark hides this session from the sidebar. */
export function isHidden(row: { readonly presence: RowPresence }): boolean {
	return row.presence.kind === "present" && row.presence.marks[Hidden.name] === true;
}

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
		access: child.presence.kind === "present" ? child.presence.access : undefined,
	};
	childRows.set(child, row);
	return row;
}

/** Each child's row, while its level's list keeps the child's object (see `childRowOf`). */
const childRows = new WeakMap<ChildRow, RailRow>();

/** The sessions among `children`, the newest activity first. */
function newestFirst(children: readonly ChildRow[]): ChildRow[] {
	return children.filter((child) => child.kind === SessionWorkspace.name).sort((a, b) => touchedAt(b) - touchedAt(a));
}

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
	level: LevelOf,
	{ thingName, kindTitle: titleOf, hasViews }: Pick<RailInputs, "thingName" | "kindTitle" | "hasViews">,
): LevelThings {
	if (listed.kind === "loading" || grouping === undefined) return LOADING;
	if (listed.kind === "failed") return { kind: "failed", error: listed.error };
	const kept = levelThings.get(listed);
	if (
		kept !== undefined &&
		kept.grouping === grouping &&
		kept.thingName === thingName &&
		kept.kindTitle === titleOf &&
		kept.hasViews === hasViews &&
		kept.path === path &&
		kept.level === level
	)
		return kept.things;
	// Unavailable: the level went away for the reader; its rows go with it. `listing` stays nearest last, as the
	// override rule reads it; `rows` by name.
	// A session lists what lives there alone, its fixed parts (its agent) left out.
	const all = listed.kind === "unavailable" ? [] : listed.rows;
	const listing = level === "session" ? all.filter((row) => row.from === null && !row.fixed) : all;
	const rows = [...listing].sort(compareNames);
	const overridden = overriddenAt(listing, grouping);
	const shown = rows.filter((row) => !overridden.has(row)).map((row) => namedOf(row, thingName));
	const twice = namesTwice(shown);
	const rowOf = ({ row, name, key }: Named): ThingRow => {
		const kindTitle = twice.has(key) ? kindTitleOf(row.kind, name, titleOf) : undefined;
		const known = thingRows.get(row);
		if (
			known !== undefined &&
			known.thingName === thingName &&
			known.row.path === path &&
			known.row.kindTitle === kindTitle &&
			(known.row.inSession === true) === (level === "session")
		)
			return known.row;
		const made: ThingRow = {
			kind: "thing",
			workspace,
			thing: row.thing,
			thingKind: row.kind,
			name,
			kindTitle,
			from: row.from,
			letIn: row.letIn,
			shares: row.shares,
			places: row.places,
			fixed: row.fixed,
			kept: row.kept !== null,
			hidden: row.hidden,
			path,
			...(level === "session" ? IN_SESSION : undefined),
		};
		thingRows.set(row, { thingName, row: made });
		return made;
	};
	const above = shown.filter(({ row }) => row.from !== null && !row.hidden).map(rowOf);
	const things: LevelThings = {
		kind: "ready",
		content: shown.filter(({ row }) => row.from === null && hasViews(row.kind)).map(rowOf),
		here: groupRows(
			shown.filter(({ row }) => row.from === null && !hasViews(row.kind)).map(rowOf),
			thingKindOf,
			grouping,
		),
		above: groupRows(above, thingKindOf, grouping),
		aboveCount: above.length,
		hidden: shown.filter(({ row }) => row.hidden).map(rowOf),
	};
	levelThings.set(listed, { grouping, thingName, kindTitle: titleOf, hasViews, path, level, things });
	return things;
}

/** Which level a listing is a place's (its things, from above and disabled ones too) or a session's (its own). */
type LevelOf = "place" | "session";

/** A session's thing row's mark (`RailRow`'s `inSession`). */
const IN_SESSION = { inSession: true } as const;

/**
 * The things from above at the level `rows` list (nearest last) that don't apply there: of an `override` kind, every
 * one shown but the one in effect (`inEffectOf`, once per kind: the rule a place's Settings face lists by), so a nearer
 * one overrides those above it.
 */
function overriddenAt(rows: readonly ManagedRow[], grouping: KindGrouping): ReadonlySet<ManagedRow> {
	const overridden = new Set<ManagedRow>();
	const inEffect = new Map<KindName, ManagedRow | undefined>();
	for (const row of rows) {
		if (row.from === null || row.hidden || !grouping.override(row.kind)) continue;
		if (!inEffect.has(row.kind)) inEffect.set(row.kind, inEffectOf(rows, row.kind));
		if (inEffect.get(row.kind) !== row) overridden.add(row);
	}
	return overridden;
}

/** A shown thing with its name as the reader sees it and its key, its name as `namesTwice` compares it. */
type Named = { readonly row: ManagedRow; readonly name: string; readonly key: string };

/** `row` named (see `Named`): its key in lower case, a disabled one's apart. */
function namedOf(row: ManagedRow, thingName: RailInputs["thingName"]): Named {
	const name = thingName(row.kind, row.name);
	return { row, name, key: `${row.hidden ? "disabled:" : ""}${name.toLocaleLowerCase()}` };
}

/**
 * The kind's title a thing whose name another's has shows at its end: none where it is the thing's own name too
 * ("Radius" of the kind Radius), which would only say the name again; the other thing's kind tells them apart.
 */
function kindTitleOf(kind: KindName, name: string, titleOf: RailInputs["kindTitle"]): string | undefined {
	const title = titleOf(kind);
	return title.toLocaleLowerCase() === name.toLocaleLowerCase() ? undefined : title;
}

/**
 * The keys more than one of a level's shown things has where they show together (those living here with the
 * inherited ones, the disabled ones apart).
 */
function namesTwice(rows: readonly Named[]): ReadonlySet<string> {
	const seen = new Set<string>();
	const twice = new Set<string>();
	for (const { key } of rows) {
		if (seen.has(key)) twice.add(key);
		seen.add(key);
	}
	return twice;
}

/** Each listing value's things, while its holder keeps it (and the grouping, names and path it was made for). */
const levelThings = new WeakMap<
	WholeHold<ManagedRow>,
	{
		readonly grouping: KindGrouping;
		readonly thingName: RailInputs["thingName"];
		readonly kindTitle: RailInputs["kindTitle"];
		readonly hasViews: RailInputs["hasViews"];
		readonly path: readonly WorkspaceId[];
		readonly level: LevelOf;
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

/** The row's look (see `RowLook`), `things` deciding whether a session folds (all of them shown). */
function lookOf(row: RailRow, things: RailThings, inputs: RailInputs): RowLook {
	const kind = row.kind === "workspace" ? row.workspaceKind : row.thingKind;
	const entry = inputs.rows.get(kind);
	return {
		lead: holdsOwn(row)
			? "fold"
			: things === "all" && isPresentSession(row)
				? "disclosure"
				: entry?.mark === undefined
					? "icon"
					: "none",
		icon:
			entry?.icon === undefined
				? { kind: "kind", component: inputs.iconOf(kind) }
				: { kind: "row", component: entry.icon },
		mark: entry?.mark,
		line: entry?.line,
	};
}

/**
 * The registered app other than the one drawing the rail that a place whose own Opens with is `own` opens in, as an
 * arrival from the rail resolves its tap (a place's own Opens with naming a registered app wins, anything else stays in
 * the drawing app); `undefined` while the registry loads.
 */
function ownApp(own: OpensWith, inputs: Pick<RailInputs, "apps">): ViewId | undefined {
	if (own?.kind !== "app" || inputs.apps?.byId.has(own.app) !== true) return undefined;
	return own.app === CodingApp ? undefined : own.app;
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
function menuOf(row: RailRow, { own, parent, pin, hide }: BuiltInMenuLevels, inputs: MenuInputs): RowMenu {
	// An inert row is a way through to the reader's places: named, nothing to do on it.
	if (row.kind === "workspace" && row.presence.kind === "inert") return NO_ITEMS;
	// The parent counts for a workspace row below the root (its Move); a thing row reads its level alone.
	const withParent = row.kind === "workspace" && row.workspace !== inputs.root;
	if (own.kind === "failed") return { kind: "failed", error: own.error };
	if (withParent && parent.kind === "failed") return { kind: "failed", error: parent.error };
	if (own.kind === "unavailable") return UNAVAILABLE;
	if (own.kind === "loading" || (withParent && parent.kind === "loading")) return LOADING_MENU;
	const base =
		row.kind === "workspace"
			? workspaceItems(
					row,
					{ own: own.value, parent: withParent && parent.kind === "ready" ? parent.value : undefined },
					pin,
					hide,
					inputs,
				)
			: thingItems(row, own.value, inputs);
	const items = [...base.items, ...pluginItems(row, inputs)].sort((a, b) => a.order - b.order).map(({ item }) => item);
	return { kind: "ready", items, end: base.end };
}

const UNAVAILABLE = { kind: "unavailable" } as const;

const LOADING_MENU = { kind: "loading" } as const;

/**
 * The session the rail's focus goes to when `row` leaves (archived or deleted): the present session below it in its
 * level, else the one above; none while the level loads, or with no other. Its level's sessions by time, pinned or not
 * (shown in Pinned or in the level alike): the next one is of the same place, wherever it shows, and a pinned row's
 * menu, which only knows its parent, reads the same list. Read from the level's children, not its rows: a row a
 * Selection lists names its level by its parent alone (`RailRow`'s `path`), and rows made for that path would take the
 * tree's rows' place in their cache.
 */
export function nextOf(
	row: RailRow & { readonly kind: "workspace" },
	sessions: LevelAnswer<HeldLevel>,
): WorkspaceId | undefined {
	if (sessions.kind !== "ready" || !sessions.value.children) return undefined;
	const ids: WorkspaceId[] = [];
	for (const each of newestFirst(sessions.value.children))
		if (each.workspace === row.workspace || each.presence.kind === "present") ids.push(each.workspace);
	const at = ids.indexOf(row.workspace);
	return at === -1 ? undefined : (ids[at + 1] ?? ids[at - 1]);
}

/** A menu item at its slot among the others (`RailAction.order`'s scale, `SLOT`). */
type Slotted = { readonly order: number; readonly item: MenuItem };

/** A row's base items at their slots, and its menu's `end` (`RowMenu`): its Archive and Delete… where offered. */
type BaseItems = { readonly items: readonly Slotted[]; readonly end: readonly MenuItem[] };

/**
 * The base items' slots on `RailAction.order`'s scale: a plugin's item sits among them by its `order` (a tie after the
 * base's); Archive and Delete… always end the menu, apart (`RowMenu`'s `end`).
 */
const SLOT = {
	pin: 2,
	hideSession: 3,
	openIn: 10,
	new: 20,
	rename: 30,
	move: 40,
	share: 60,
	hide: 65,
	settings: 90,
} as const;

/** A workspace row's base items over its own level's facts and its parent's (`undefined`: none, or refused: no Move). */
function workspaceItems(
	row: RailRow & { readonly kind: "workspace" },
	{ own, parent }: { readonly own: LevelFacts; readonly parent: LevelFacts | undefined },
	pin: PinCall | undefined,
	hide: HideCall | undefined,
	inputs: MenuInputs,
): BaseItems {
	const { act, root } = inputs;
	const m = messages.message;
	const target = targetOf(row);
	const items: Slotted[] = [];
	// Pin or Unpin, first: a session's, by the reader's own mark (an inert row has no menu, an archived one its own).
	// A hidden session offers no Pin: Pinned leaves it out until it is unhidden.
	if (row.workspaceKind === SessionWorkspace.name && pin !== undefined && !isHidden(row))
		items.push(pinItem(row, pin));
	// Hide or Unhide a session, by the reader's own mark: keep it out of the sidebar without archiving it.
	if (row.workspaceKind === SessionWorkspace.name && hide !== undefined) items.push(hideItem(row, hide));
	// "Open in Coding": the row in the app drawing the rail, where its tap leaves it (a place's own Opens with).
	const away = row.workspaceKind === SessionWorkspace.name ? undefined : ownApp(own.opensWith, inputs);
	const shown = away === undefined ? undefined : appOf(CodingApp, inputs);
	if (shown !== undefined)
		items.push({
			order: SLOT.openIn,
			item: {
				id: "pi.coding.open-in",
				title: m("openIn", inputs.appTitle(shown.title)),
				icon: shown.icon,
				danger: false,
				kind: "link",
				href: inputs.links.href(target, { kind: "app", app: CodingApp }),
			},
		});
	// What a session makes is its own composer's; its Settings are here, as a place's (its header has no ⚙).
	if (row.workspaceKind !== SessionWorkspace.name && own.makes.length > 0)
		items.push({
			order: SLOT.new,
			item: {
				id: "pi.coding.new",
				title: m("newThing"),
				icon: "new",
				danger: false,
				kind: "dialog",
				dialog: { kind: "new", workspace: row.workspace },
			},
		});
	const settings = row.workspaceKind === SessionWorkspace.name ? SESSION_SETTINGS_DESTINATION : SETTINGS_FACE;
	items.push(settingsItem(inputs.links.href(target, settings), "settings"));
	const rename = own.may.rename;
	// The root's stored name is no one's to read (names.md "The root"): no Rename for it.
	if (rename !== undefined && row.workspaceKind !== Pi.name)
		items.push(renameItem(row, (name, ctx) => rename.setName({ name }, ctx)));
	const isRoot = row.workspace === root;
	if (!isRoot && own.may.share)
		items.push({
			order: SLOT.share,
			item: {
				id: "pi.coding.share",
				title: m("share"),
				icon: "share",
				danger: false,
				kind: "dialog",
				dialog: { kind: "share", workspace: row.workspace, thing: undefined },
			},
		});
	const move = isRoot ? undefined : parent?.may.move;
	if (move === undefined) return { items, end: NO_END };
	// Leaving before the call: the page is at the place above (its start composer) before the session's hold says it
	// went, so it never shows another session or "Not available" in between (a refusal says so in the menu).
	const leave = () => {
		if (row.workspaceKind === SessionWorkspace.name) act.leave(row.workspace, row.path.at(-2)!);
	};
	// A move changes who gets the workspace: offered to who may share it (`moveWorkspace`'s check); Archive and Remove
	// need only Move above.
	if (own.may.share)
		items.push({
			order: SLOT.move,
			item: {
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
			},
		});
	const archive: MenuItem = {
		id: "pi.coding.archive",
		title: m("archive"),
		icon: "archive",
		danger: false,
		kind: "run",
		run: (ctx) => {
			leave();
			return move.archiveWorkspace({ workspace: row.workspace, archived: true }, ctx);
		},
	};
	const remove = removeItem(row, (ctx) => {
		leave();
		return move.removeWorkspace({ workspace: row.workspace }, ctx);
	});
	return { items, end: [archive, remove] };
}

const NO_END: readonly MenuItem[] = [];

/** A thing row's base items over its level's facts. */
function thingItems(row: ThingRow, own: LevelFacts, inputs: MenuInputs): BaseItems {
	const m = messages.message;
	const { may } = own;
	const here = row.from === null;
	const items: Slotted[] = [settingsItem(inputs.links.href(targetOf(row), SETTINGS_FACE), "openSettings")];
	const rename = may.rename;
	if (here && rename !== undefined)
		items.push(renameItem(row, (name, ctx) => rename.renameThing({ thing: row.thing, name }, ctx)));
	const move = may.move;
	// A move changes who gets the thing: offered to who may share it (`moveThing`'s check), never on a row the reader
	// isn't let in on (it would escape a None row by its destination).
	if (here && move !== undefined && !row.fixed && !row.kept && row.letIn && row.shares && row.places)
		items.push({
			order: SLOT.move,
			item: {
				id: "pi.coding.move",
				title: m("move"),
				icon: "move",
				danger: false,
				kind: "dialog",
				dialog: {
					kind: "move-thing",
					from: row.workspace,
					thing: row.thing,
					thingKind: row.thingKind,
					name: row.name,
				},
			},
		});
	const hide = may.hide;
	// Hide on any thing from above (one of an override kind hides its kind from above here), Show on a hidden one.
	if (!here && hide !== undefined && row.places)
		items.push({
			order: SLOT.hide,
			item: {
				id: "pi.coding.hide",
				title: m(row.hidden ? "show" : "hide"),
				icon: row.hidden ? "show" : "hide",
				danger: false,
				kind: "run",
				run: (ctx) => hide.hideThing({ thing: row.thing, shown: row.hidden }, ctx),
			},
		});
	const removes = here && move !== undefined && !row.fixed && !row.kept && row.places;
	return {
		items,
		end: removes ? [removeItem(row, (ctx) => move.removeThing({ thing: row.thing }, ctx))] : NO_END,
	};
}

/** Pin, or Unpin where the reader's own mark has `row` pinned, ending with `pin`. */
function pinItem(row: RailRow & { readonly kind: "workspace" }, pin: PinCall): Slotted {
	const pinned = isPinned(row);
	return {
		order: SLOT.pin,
		item: {
			id: pinned ? "pi.coding.unpin" : "pi.coding.pin",
			title: messages.message(pinned ? "unpin" : "pin"),
			icon: pinned ? KeepOffIcon : KeepIcon,
			danger: false,
			kind: "run",
			run: (ctx) => pin(row.workspace, !pinned, ctx),
		},
	};
}

/** Hide, or Unhide where the reader's own mark has `row` hidden, ending with `hide`. */
function hideItem(row: RailRow & { readonly kind: "workspace" }, hide: HideCall): Slotted {
	const hidden = isHidden(row);
	return {
		order: SLOT.hideSession,
		item: {
			id: hidden ? "pi.coding.unhide" : "pi.coding.hide",
			title: messages.message(hidden ? "unhideSession" : "hideSession"),
			icon: hidden ? VisibilityIcon : VisibilityOffIcon,
			danger: false,
			kind: "run",
			run: (ctx) => hide(row.workspace, !hidden, ctx),
		},
	};
}

/** Settings: a link to the row's Settings face in the app, titled `title`. */
function settingsItem(href: string, title: "settings" | "openSettings"): Slotted {
	return {
		order: SLOT.settings,
		item: {
			id: "pi.coding.settings",
			title: messages.message(title),
			icon: "settings",
			danger: false,
			kind: "link",
			href,
		},
	};
}

/** Rename: in place (a phone's sheet head, a desktop's rail row), ending with `rename`. */
function renameItem(row: RailRow, rename: (name: string, ctx: Context) => Promise<unknown>): Slotted {
	return {
		order: SLOT.rename,
		item: {
			id: "pi.coding.rename",
			title: messages.message("rename"),
			icon: "rename",
			danger: false,
			kind: "dialog",
			dialog: { kind: "rename", name: row.name, rename },
		},
	};
}

/** Delete…: its one question (`ConfirmSheet`), ending with `remove`. */
function removeItem(row: RailRow, remove: (ctx: Context) => Promise<unknown>): MenuItem {
	return {
		id: "pi.coding.remove",
		title: messages.message("remove"),
		icon: "remove",
		danger: true,
		kind: "dialog",
		dialog: { kind: "remove", name: row.name, removing: row.kind, remove },
	};
}

/** The plugins' items that apply to `row`: the row kind's `CodingRailRows` actions, then the `CodingRailActions`. */
function pluginItems(row: RailRow, inputs: MenuInputs): Slotted[] {
	const kind = row.kind === "workspace" ? row.workspaceKind : row.thingKind;
	// The caller's stable sort keeps the kind's actions first among equal orders, then the rest in plugin order.
	return [...(inputs.rows.get(kind)?.actions ?? []), ...inputs.actions]
		.filter((action) => action.appliesTo === undefined || action.appliesTo(row))
		.map((action) => ({
			order: action.order,
			item: {
				id: action.id,
				title: action.title,
				icon: action.icon,
				danger: false,
				kind: "run",
				run: (ctx) => action.run(row, ctx, inputs.links),
			},
		}));
}

const NO_ITEMS = { kind: "ready", items: [], end: [] } as const;
