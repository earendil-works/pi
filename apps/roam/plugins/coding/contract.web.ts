// The coding app's own registries and view tokens (`@earendil-works/pi-roam/v1/web/coding`, target §19, §20).
// Page-only: entries carry components. The rail's look is component tokens that only render a model (the rail's
// headless `rail-model.ts`, the foot's `rail-foot.tsx`), so every rule lives in the model; a plugin replaces one
// through `Components`, the first declared replacement in plugin order winning. The start composer, the session frame
// and its who-is-here chip are tokens too, so another app starts and shows sessions the way the coding app does.

import type {
	ChildPresence,
	Context,
	KindName,
	MessageData,
	RowAccess,
	SessionId,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type Links, type PreHold, plugin, type Target } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { codingPlugin } from "./plugin.ts";
import type { RailFootModel } from "./rail-foot.tsx";
import type { RailModel } from "./rail-model.ts";
import type { SessionTabs } from "./session-tabs.ts";

export { type DrawerSwipe, useDrawerSwipe } from "./drawer-swipe.ts";
export type { RailFootFrame, RailFootModel } from "./rail-foot.tsx";
export type {
	HeldLevel,
	LevelAnswer,
	LevelFacts,
	LevelModel,
	LevelSource,
	LevelThings,
	MenuLevels,
	RailMenus,
	RailModel,
	RailSelection,
	RowMenu,
} from "./rail-model.ts";
export {
	type SessionTab,
	type SessionTabEntry,
	type SessionTabPick,
	type SessionTabs,
	type SessionTabThings,
	useSessionTabs,
} from "./session-tabs.ts";

/** How the reader stands at a place a rail row shows: a children list's, its own access apart (`RailRow.access`). */
export type RowPresence =
	| Exclude<ChildPresence, { readonly kind: "present" }>
	| Omit<Extract<ChildPresence, { readonly kind: "present" }>, "access">;

/**
 * What a rail row is: a workspace (a level row or a session), or, in the things view, a thing listed at a level
 * (`workspace`: that level; `from`: where it comes from, `null` living there; `letIn: false` a row the reader only
 * manages; `path`: the ids from Pi down to the row's own workspace, or to its level for a thing; a session a Selection
 * lists, which names only its parent, `[parent, session]`: what its menu reads, its level and Move's place).
 */
export type RailRow =
	| {
			readonly kind: "workspace";
			readonly workspace: WorkspaceId;
			readonly workspaceKind: KindName;
			readonly name: string;
			readonly path: readonly WorkspaceId[];
			readonly presence: RowPresence;
			/**
			 * The place's own access (`RowAccess`: Private, how many it gives a role itself), as its level's children list
			 * shows it; `undefined` where none says it: an inert place, a session a Selection lists (Pinned).
			 */
			readonly access: RowAccess | undefined;
	  }
	| {
			readonly kind: "thing";
			readonly workspace: WorkspaceId;
			readonly thing: ThingId;
			readonly thingKind: KindName;
			readonly name: string;
			/**
			 * Its kind's own title (not its group's heading), shown at its end where another of its level's things has
			 * the same name (the rail's model sets it); left out: none.
			 */
			readonly kindTitle?: string;
			readonly from: WorkspaceId | null;
			readonly letIn: boolean;
			/** Whether the reader may share it here (`ThingListRow.shares`), which moving it also asks. */
			readonly shares: boolean;
			/**
			 * Whether the reader reaches what its kind asks here to hide or show, move or remove it
			 * (`ThingListRow.places`): Move, Hide and Remove are offered only then.
			 */
			readonly places: boolean;
			readonly fixed: boolean;
			/** Kept from a config file (target §8, "Kept things"): no Move or Delete, as a fixed one. */
			readonly kept: boolean;
			readonly hidden: boolean;
			readonly path: readonly WorkspaceId[];
			/** Listed below its session (things on): its link opens it in the session's area; left out, at a place. */
			readonly inSession?: true;
	  };

/**
 * A header action draws an Elanor tertiary Button with iconStart and a visible label below New. A body group
 * draws rows through `RailRowView` so they open and have the row menu. A supplied title always draws above a body group.
 * Pinned draws its own label only when there are pins.
 *
 * A section holds what it draws. The rail stays mounted for the app's whole life, so the phone drawer reopens
 * with nothing sent. `model.level(held)` gives every row. The tree alone leaves out
 * sessions shown in Pinned. A refused Pinned list draws nothing and the menus offer neither Pin nor Unpin.
 */
export type CodingRailSection = {
	/** Its name: `<plugin>.<name>` (`pi.coding.pinned-section`, `pi.coding.places`, `acme.boards.recent`). */
	readonly part: string;
	/** Within its slot: Search 2 in the header, Pinned 10, Places 50, Archive 90 in the body. Ties in plugin order. */
	readonly order: number;
	/** Draws the part; `root` is the place the rail is drawn from (an Opens with's place, else Pi). */
	readonly component: ComponentType<{ readonly root: WorkspaceId; readonly model: RailModel }>;
} & ({ readonly slot: "header"; readonly title?: never } | { readonly slot: "body"; readonly title?: MessageData });

/**
 * Every plugin's rail sections, by `order`, ties in plugin order; a `part` contributed twice is reported, the first
 * kept.
 */
export const CodingRailSections = codingPlugin.registry<readonly CodingRailSection[], readonly CodingRailSection[]>(
	"rail-sections",
	{ version: 1 },
);

/**
 * A menu item of the rail's rows: on every row, or where `appliesTo` holds; among the base items by `order` (Pin or
 * Unpin 2, Open in 10, New 20, Rename 30, Move 40, Share 60, Disable here 65, Settings 90; a tie after
 * the base's), 70-89 its usual place, between Share and Settings. Archive and Delete… always end the menu, apart:
 * they have no undo.
 */
export type RailAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly order: number;
	/** Its icon in the menu; left out: none (its row keeps the icon column). */
	readonly icon?: ComponentType;
	/** Left out: every row. */
	readonly appliesTo?: (row: RailRow) => boolean;
	/**
	 * Runs the item on `row`: a call (a refusal it throws shows above the menu's items), or a move through `links` (the
	 * rail's own `useLinks().open`, from the component the menu is drawn in).
	 */
	readonly run: (row: RailRow, ctx: Context, links: Pick<Links, "open">) => Promise<void>;
};

/** How rows of one kind (a workspace kind, or a thing kind in the things view) look and what their menu adds. */
export type CodingRailRow = {
	readonly kind: KindName;
	/** Its icon (its lead, its sheet's head); left out: the kind's own (`workspacePage` / `thingPage`). */
	readonly icon?: ComponentType<{ readonly row: RailRow }>;
	/**
	 * Its status mark (nothing while it has none): drawn at the row's end in its line's place while it draws one (no
	 * box kept for it otherwise), so marks and lines end at one edge; given, a row that doesn't fold (a session's) has
	 * no lead, starting with its name, where a present place keeps its fold as its lead (a fold needs one).
	 */
	readonly mark?: ComponentType<{ readonly row: RailRow }>;
	/** The row's end: a count, a time. */
	readonly line?: ComponentType<{ readonly row: RailRow }>;
	/** Menu items for rows of this kind. */
	readonly actions?: readonly RailAction[];
	/**
	 * What a press on a row of this kind holds ahead of the screen its link opens (`preHold`, which lingers until the
	 * screen takes it): called on the press, before its click, beside the rail's own hold of the row's place.
	 */
	readonly prehold?: (row: RailRow, preHold: PreHold) => void;
};

/** Every plugin's row looks by kind: the first in plugin order wins a kind, a second is reported. */
export const CodingRailRows = codingPlugin.registry<readonly CodingRailRow[], ReadonlyMap<KindName, CodingRailRow>>(
	"rail-rows",
	{ version: 1 },
);

/** Every plugin's menu items, by `order`, ties in plugin order; an id contributed twice is reported, the first kept. */
export const CodingRailActions = codingPlugin.registry<readonly RailAction[], readonly RailAction[]>("rail-actions", {
	version: 1,
});

/** What a `CodingRailRowExtension` component gets: the row it stands around, the rail's model, and whether it is active. */
export type CodingRailRowExtensionProps = {
	readonly row: RailRow;
	readonly model: RailModel;
	/** Whether the main area shows this row (`RailState.useSelected`: the selected row). */
	readonly active: boolean;
};

/**
 * Rows a plugin draws immediately around a matching row in the rail's tree (`Places`). `appliesTo` decides which rows
 * take the entry. `before` renders its `SideNavigation.Item`s above the row in its level list, at the row's own depth;
 * `after` renders its `SideNavigation.Item`s below the row, nested one level deeper (as the row's children would be).
 * Both components draw each row through `RailRowView` so it opens, shows its mark and time, and has its row menu; they
 * get the row, the rail's model and `active` (they draw nothing for a row not their own). Entries come in `order`, ties
 * in plugin order; an `id` contributed twice is reported and the first kept. The tree applies entries to workspace rows
 * only, not to a Pinned section or the things view.
 */
export type CodingRailRowExtension = {
	/** Its name: `<plugin>.<name>` (`acme.family.rail-row`). */
	readonly id: string;
	/** Within one row's extensions; ties in plugin order. */
	readonly order: number;
	/** Whether the entry wraps `row`. Called for workspace rows in the tree; `model` is the rail's current model. */
	readonly appliesTo: (row: RailRow, model: RailModel) => boolean;
	/** Rows drawn immediately above `row`, at its depth: return `SideNavigation.Item`s (or nothing). */
	readonly before?: ComponentType<CodingRailRowExtensionProps>;
	/** Rows drawn below `row`, nested one level deeper: return `SideNavigation.Item`s (or nothing). */
	readonly after?: ComponentType<CodingRailRowExtensionProps>;
};

/**
 * Every plugin's row extensions, by `order`, ties in plugin order; an `id` contributed twice is reported, the first
 * kept.
 */
export const CodingRailRowExtensions = codingPlugin.registry<
	readonly CodingRailRowExtension[],
	readonly CodingRailRowExtension[]
>("rail-row-extensions", { version: 1 });

/** The coding app's web maker: its component tokens. */
const codingWeb = plugin("pi.coding");

/**
 * The id of the coding app's title bar item opening the rail on a phone (☰, `TitleBarItem`'s `id`), for a
 * `TitleBarView` replacement that leaves it out or places it elsewhere. Without it the rail still opens by a swipe from
 * the screen's start edge; in a phone bar shared with the host the rail's button is the host's left slot instead
 * (`usePhoneNavigation`), no item.
 */
export const RailOpenItem = "pi.coding.rail-open";

/** The rail: the sections its model gives, the switches, "+ New" at its root; desktop sidebar or phone drawer. */
export const RailView = codingWeb.component<{ readonly model: RailModel }>("rail-view");

/** One rail row over the model. Pin and Unpin belong to the built-in row view, not a replacement's menu. */
export const RailRowView = codingWeb.component<{ readonly row: RailRow; readonly model: RailModel }>("rail-row-view");

/**
 * The rail's foot below the rail, the sidebar's or the phone drawer's, over its model (`RailFootModel`: where it is
 * drawn, Pi's Settings, Inbox, the things switch); the built-in draws the Pi mark, Collapse, Inbox, the things switch and ⚙.
 */
export const RailFootView = codingWeb.component<{ readonly model: RailFootModel }>("rail-foot-view");

/** What `StartComposer` takes: the place its Where starts at, and what follows the send that made a session. */
export type StartComposerProps = {
	readonly place: WorkspaceId;
	/**
	 * Called with the session its first message made, once sent while the composer still shows; left out, the session
	 * opens (`useLinks().open`).
	 */
	readonly onStarted?: ((session: SessionId) => void) | undefined;
};

/**
 * The coding app's start composer (`start-composer.tsx`): "What do you want to do?", where the session is made and
 * works, the first-login ask, and the composer whose first message makes the session there (its files held until
 * then, uploaded into that session). Layout for the placing view: it brings its own column, the conversation's
 * (`TranscriptColumn`), so it fills its place's width (a place sized to its content gives it none) and its composer
 * stands where a session's does when its place is as wide as a session's view and adds no side inset of its own.
 * The coding app leaves the full width to the start layout both directly and in a hosted view.
 */
export const StartComposer = codingWeb.component<StartComposerProps>("start-composer");

/** What `SessionFrame` takes: the session it shows. */
export type SessionFrameProps = { readonly session: SessionId };

/**
 * The coding app's session frame (`session-frame.tsx`) for another app's pane: the header, the area with its side views,
 * the subagents' bar, Things · N and the composer. Its focused view and conversation are its own state, never the
 * address; several on one page keep theirs apart.
 */
export const SessionFrame = codingWeb.component<SessionFrameProps>("session-frame");

/** What the coding app's main area shows, for its title: a session, or the focus (a place, a thing, a person, a group). */
export type CodingScreenShows =
	| { readonly kind: "session"; readonly session: SessionId }
	| { readonly kind: "focus"; readonly target: Target };

/** What `CodingScreenTitle` takes: what shows, and the built-in title (`BuiltIn`), for a replacement to fall back on. */
export type CodingScreenTitleProps = {
	readonly shows: CodingScreenShows;
	readonly BuiltIn: ComponentType<{ readonly shows: CodingScreenShows }>;
};

/**
 * The coding app's title in the window's title bar while its rail is out of view (a phone, a collapsed sidebar): the
 * built-in renders a `TitleBarTitle` of the session (its status mark, its name, the place it is in) or of the focus
 * (its kind's icon, its name, its place). A replacement renders a `TitleBarTitle` of its own, none, or `BuiltIn`.
 */
export const CodingScreenTitle = codingWeb.component<CodingScreenTitleProps>("screen-title");

/**
 * A session's tabs on a phone, above the view shown (the built-in: the transcript pinned, the other views scrolling, a
 * "+" for side entries and unopened things), over the area's tabs (`SessionTabs`, the same model
 * `useSessionTabs` gives anywhere in the area). A replacement may draw nothing here and the tabs elsewhere: Back from
 * any view returns to the transcript. The built-in tab is an Elanor `Tabs.Tab`: the area holds the strip in
 * `Tabs.Root`, its value the shown pane.
 */
export const SessionStripView = codingWeb.component<{ readonly tabs: SessionTabs }>("session-strip-view");

/**
 * Who is in a session, the chip above its composer (`session-here.tsx`): the others here, how many have access, or,
 * alone, Share's person-add glyph; its press opens Share.
 */
export const SessionHere = codingWeb.component<{ readonly session: SessionId }>("session-here");
