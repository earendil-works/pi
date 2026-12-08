// The coding app's own registries and view tokens (target §19 "an app's own registries", §20). Page-only: entries carry
// components. `/v1/web` re-exports them, so any plugin contributes:
// - `CodingRailSections`: the groups of the rail, in order (Active and Places are the coding plugin's own entries);
// - `CodingRailRows`: how rows of one kind look in the rail and what their menu adds;
// - `CodingRailActions`: menu items on rows of any kind;
// - `CodingSettings`: the sections of the app's settings sheet (standard sections over a kind or an interface, or a
//   plugin's own component).
// The rail's and the sheet's look are four component tokens (`RailView`, `RailRowView`, `SettingsSheet`,
// `SettingsSectionView`) that only render a headless model (`rail-model.ts`, `settings-model.ts`): a plugin replaces
// one through `Components`, the first in plugin order winning. Every rule lives in the models.

import type { ChildPresence, Context, KindName, MessageData, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { plugin } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { codingPlugin } from "./plugin.ts";
import type { RailModel } from "./rail-model.ts";
import type { SettingsModel, SettingsSectionModel } from "./settings-model.ts";

/**
 * What a rail row is: a workspace (a level row or a session), or, in the things view, a thing listed at a level
 * (`workspace`: that level; `from`: where it comes from, `null` living there; `letIn: false` a row the reader only
 * manages; `path`: the ids from Pi down to the row's own workspace, or to its level for a thing).
 */
export type RailRow =
	| {
			readonly kind: "workspace";
			readonly workspace: WorkspaceId;
			readonly workspaceKind: KindName;
			readonly name: string;
			readonly path: readonly WorkspaceId[];
			readonly presence: ChildPresence;
	  }
	| {
			readonly kind: "thing";
			readonly workspace: WorkspaceId;
			readonly thing: ThingId;
			readonly thingKind: KindName;
			readonly name: string;
			readonly from: WorkspaceId | null;
			readonly letIn: boolean;
			readonly fixed: boolean;
			readonly hidden: boolean;
			readonly path: readonly WorkspaceId[];
	  };

/**
 * A group of the rail, in order: the tree of places, Active, a plugin's own. `Section` draws it from the rail's model
 * (a plugin's section draws rows with `RailRowView`, so they open and have the row menu); `Hold`, when given, is
 * rendered by the app's frame for the app's whole life, outside the rail (which a phone's drawer unmounts), so what the
 * section holds through `useHeld` stays held while the drawer is closed and reopens with nothing sent.
 */
export type CodingRailSection = {
	/** Its id: `<plugin>.<name>` (`p4.coding.active`, `p4.coding.places`, `acme.pins.pinned`). */
	readonly id: string;
	/** Its heading; none: no heading. */
	readonly title?: MessageData;
	/** Its slot: Active 10, Places 50; ties in plugin order. */
	readonly order: number;
	/** Draws the section; `root` is the place the rail is drawn from (an Opens with's place, else Pi). */
	readonly Section: ComponentType<{ readonly root: WorkspaceId; readonly model: RailModel }>;
	/** What the section holds for the app's life (see the type's head). */
	readonly Hold?: ComponentType<{ readonly root: WorkspaceId }>;
};

/**
 * Every plugin's rail sections, by `order`, ties in plugin order; an id contributed twice is reported, the first
 * kept.
 */
export const CodingRailSections = codingPlugin.registry<readonly CodingRailSection[], readonly CodingRailSection[]>(
	"rail-sections",
	{ version: 1 },
);

/** A menu item of the rail's rows: on every row, or where `appliesTo` holds; `order` 50-89 sits between the base's. */
export type RailAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly order: number;
	/** Its icon in the menu; left out: none (its row keeps the icon column). */
	readonly Icon?: ComponentType;
	/** Left out: every row. */
	readonly appliesTo?: (row: RailRow) => boolean;
	readonly run: (row: RailRow, ctx: Context) => Promise<void>;
};

/** How rows of one kind (a workspace kind, or a thing kind in the things view) look and what their menu adds. */
export type CodingRailRow = {
	readonly kind: KindName;
	/** Its icon; left out: the kind's own (`workspacePage` / `thingPage`). */
	readonly Icon?: ComponentType<{ readonly row: RailRow }>;
	/** The row's end: a count, a status, a time. */
	readonly Line?: ComponentType<{ readonly row: RailRow }>;
	/** Menu items for rows of this kind. */
	readonly actions?: readonly RailAction[];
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

/** Where a settings section shows: the app's root, a place below it, a session. */
export type SettingsLevel = "root" | "place" | "session";

/** A thing kind or an interface, as a standard section claims its things (`SessionDefaultsKind`, `ModelProviderV1`). */
export type SectionKind = { readonly kind: "thing" | "interface"; readonly name: KindName };

/** A section of the coding app's settings sheet. */
export type CodingSettingsSection = {
	/** Its id: `<plugin>.<name>` (`p4.sessions.defaults`, `acme.ports.ports`); the route names it. */
	readonly id: string;
	readonly title: MessageData;
	/** The line under the title ("What new sessions here start with."). */
	readonly description?: MessageData;
	readonly order: number;
	readonly levels: readonly SettingsLevel[];
	/** Shown to the install's owners alone (the start app). */
	readonly owners?: boolean;
} & (
	| {
			/**
			 * A standard section over a kind or an interface: an override kind's the one in effect, a one-per-place
			 * kind's the stacked ones, an additive kind's the list; each thing drawn by its kind's own Settings part.
			 * `Summary`: the phone list's line; left out, the model's.
			 */
			readonly type: "kind";
			readonly kind: SectionKind;
			readonly Summary?: ComponentType<{ readonly workspace: WorkspaceId }>;
	  }
	| {
			/** Its own component, for what isn't a thing (ports, logs). */
			readonly type: "custom";
			readonly Section: ComponentType<{ readonly workspace: WorkspaceId }>;
			readonly Summary: ComponentType<{ readonly workspace: WorkspaceId }>;
	  }
);

/** Every plugin's settings sections, by `order`, ties in plugin order; an id contributed twice is reported. */
export const CodingSettings = codingPlugin.registry<readonly CodingSettingsSection[], readonly CodingSettingsSection[]>(
	"settings",
	{ version: 1 },
);

/** The coding app's web maker: its component tokens. */
const codingWeb = plugin("p4.coding");

/** The rail: the sections its model gives, the switches, "+ New" at its root; desktop sidebar or phone drawer. */
export const RailView = codingWeb.component<{ readonly model: RailModel }>("rail-view");

/** One rail row over the model: its icon, name (a link), line, fold, ⚙ and "+", and its menu. */
export const RailRowView = codingWeb.component<{ readonly row: RailRow; readonly model: RailModel }>("rail-row-view");

/** The settings sheet: a modal with a section list on a desktop, a list then a section full screen on a phone. */
export const SettingsSheet = codingWeb.component<{ readonly model: SettingsModel }>("settings-sheet");

/** One section of the settings sheet over the model. */
export const SettingsSectionView = codingWeb.component<{
	readonly section: SettingsSectionModel;
	readonly model: SettingsModel;
}>("settings-section-view");
