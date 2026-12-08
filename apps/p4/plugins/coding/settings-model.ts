// The coding app's settings sheet's headless model (target §20, "The settings sheet"): every rule of one level's
// settings as a pure function of what the sheet holds (`settings-data.tsx`), so a redesign replaces views and CSS only
// and each rule is one test over the fixtures (`fixtures/settings.ts`). No React, no markup, no reads.
// - Sections: `CodingSettings` as composed, those naming the level's place (`root`: the rail's root; `session`: a
//   session; else `place`), by `order`. A standard section claims the things of its kind (a thing kind: its things; an
//   interface: every kind implementing it): an override kind's section is the one in effect (`overrideStateOf`), a
//   one-per-place kind's the stacked ones (`onePerPlaceStateOf`), any other's (and an interface's) the list here and
//   from above, the hidden ones apart. A custom section is its component. Without a tick a section is read only, never
//   left out: the person sees what applies; a section for the install's owners (`owners`: the start app) shows to them
//   alone.
// - Then the sheet's own: Other things here (the things living here no section shown here claims), From above (the
//   unclaimed things coming down, the hidden ones apart, and the level's "Show things from above"), People, You.
// - Summaries, the phone list's line: an override kind's where the one in effect comes from (none: "None"), an
//   additive or one-per-place kind's the count applying here; a section's own `Summary` where it gives one.

import type {
	Context,
	KindName,
	KindView,
	ManagedRow,
	MessageData,
	PersonId,
	ThingId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	compareNames,
	type OnePerPlaceState,
	type OverrideState,
	onePerPlaceStateOf,
	overrideStateOf,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { CodingSettingsSection, SectionKind, SettingsLevel } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";

/** The sheet's own sections' ids: the route names them as it names the registry's. */
export const OTHER_SECTION = codingPlugin.id("other");
export const FROM_ABOVE_SECTION = codingPlugin.id("from-above");
export const PEOPLE_SECTION = codingPlugin.id("people");
export const YOU_SECTION = codingPlugin.id("you");

/** What the reader may do at the level: its `Workspace` ticks. */
export type SettingsMay = {
	readonly rename: boolean;
	readonly move: boolean;
	readonly hide: boolean;
};

/** What the sheet does that touches a reference or the route: bound by `settings-data.tsx`. */
export type SettingsActs = {
	/** Shows a section (the route's piece; `undefined`: the list), as a history step or in place. */
	readonly open: (section: string | undefined, how: "push" | "replace") => void;
	/** Closes the sheet (the app's main piece). */
	readonly close: () => void;
	readonly hide: (thing: ThingId, shown: boolean, ctx: Context) => Promise<unknown>;
	readonly remove: (thing: ThingId, ctx: Context) => Promise<unknown>;
	readonly rename: (thing: ThingId, name: string, ctx: Context) => Promise<unknown>;
	readonly setShowsThings: (shown: boolean, ctx: Context) => Promise<unknown>;
	/**
	 * Opens a thing listed at the level: its view by the order, or for a row the reader only manages its Settings
	 * face.
	 */
	readonly openThing: (row: ManagedRow) => void;
};

/** What the model is computed from. */
export type SettingsInputs = {
	readonly level: WorkspaceId;
	readonly at: SettingsLevel;
	/** The level's name, once in. */
	readonly name: string | undefined;
	readonly sections: readonly CodingSettingsSection[];
	/** The level's management listing, whole, nearest last. */
	readonly rows: WholeHold<ManagedRow>;
	readonly makes: readonly KindName[] | undefined;
	readonly may: SettingsMay | undefined;
	readonly kinds: Readonly<Record<string, KindView>> | undefined;
	/** The level's "Show things from above", once in (a present reader's). */
	readonly showsThings: boolean | undefined;
	readonly person: PersonId | undefined;
	/** A kind's own icon (its `thingPage`). */
	readonly iconOf: (kind: KindName) => ComponentType;
	/** A thing's name as the reader sees it (a nameless thing: its kind's title). */
	readonly thingName: (kind: KindName, name: string) => string;
	/** Whether the reader is the install's owner (an `owners` section shows to them alone). */
	readonly owner: boolean;
	/** The section the route names (checked here: an unknown one reads as the list). */
	readonly shown: string | undefined;
	readonly act: SettingsActs;
};

/** The settings sheet's model of one level (see the file's head). */
export type SettingsModel = {
	readonly level: WorkspaceId;
	readonly at: SettingsLevel;
	readonly name: string | undefined;
	/** Everything a section is drawn from is in (the level's reference, `makes`, the kinds, the listing). */
	readonly ready: boolean;
	/** The level isn't readable for the reader (gone, archived): "Not available". */
	readonly denied: boolean;
	readonly sections: readonly SettingsSectionModel[];
	readonly other: OtherHere;
	readonly fromAbove: FromAbove;
	readonly people: { readonly workspace: WorkspaceId };
	readonly you: { readonly person: PersonId | undefined };
	/** Every entry of the sheet's list, in order: the registry's sections, then This place's three, then You. */
	readonly entries: readonly SheetEntry[];
	/** The open section's id; `undefined`: the list (a phone) or the first section (a desktop). */
	readonly shown: string | undefined;
	/** Whether `id` names an entry here: an unknown section in the address is replaced by the list. */
	known(id: string): boolean;
	/** A listed thing's icon and name. */
	iconOf(kind: KindName): ComponentType;
	nameOf(row: ManagedRow): string;
	/** Opens a listed thing (see `SettingsActs.openThing`). */
	openThing(row: ManagedRow): void;
	/** Hides or shows a thing from above here (Hide held). */
	hideThing(thing: ThingId, shown: boolean, ctx: Context): Promise<unknown>;
	/** Removes (deletes) a thing living here (Move held). */
	removeThing(thing: ThingId, ctx: Context): Promise<unknown>;
	/** Renames a thing living here (Rename held). */
	renameThing(thing: ThingId, name: string, ctx: Context): Promise<unknown>;
	/** Shows a section (`undefined`: the list): a step (a phone's section) or in place (a desktop's pick, a fallback). */
	open(section: string | undefined, how: "push" | "replace"): void;
	/** Closes the sheet: the app's main piece, in place. */
	close(): void;
};

/** One entry of the sheet's list: its id, title, group and the phone list's line. */
export type SheetEntry = {
	readonly id: string;
	readonly title: MessageData;
	readonly group: "sections" | "place" | "you";
	readonly summary: Summary;
};

/** A section's one line: where the one in effect comes from, a count, none, loading, or the section's own component. */
export type Summary =
	| { readonly kind: "loading" }
	| { readonly kind: "from"; readonly from: WorkspaceId | null }
	| { readonly kind: "none" }
	| { readonly kind: "count"; readonly count: number }
	| { readonly kind: "own"; readonly Summary: ComponentType<{ readonly workspace: WorkspaceId }> }
	| { readonly kind: "nothing" };

/** A section of the sheet over the registry (see the file's head). */
export type SettingsSectionModel = {
	readonly id: string;
	readonly title: MessageData;
	readonly description: MessageData | undefined;
	readonly summary: Summary;
} & (
	| { readonly type: "loading" }
	| { readonly type: "override"; readonly kind: KindName; readonly state: OverrideState }
	| { readonly type: "onePerPlace"; readonly kind: KindName; readonly state: OnePerPlaceState }
	| {
			readonly type: "additive";
			readonly kind: SectionKind;
			readonly here: readonly ManagedRow[];
			readonly above: readonly ManagedRow[];
			readonly hidden: readonly ManagedRow[];
			readonly can: { readonly add: boolean; readonly hide: boolean };
	  }
	| { readonly type: "custom"; readonly Section: ComponentType<{ readonly workspace: WorkspaceId }> }
);

/** Other things here: the things living at the level no section claims, by name, each with what the reader may do. */
export type OtherHere =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly rows: readonly OtherRow[];
			/** "+ New" there: `makes` not empty. */
			readonly add: boolean;
	  };

/**
 * A thing living here, in Other things here: its Settings part on demand (`part`: one the reader is let in on),
 * Rename (the level's Rename, as the server's `renameThing` and the rail's menu: a bare row too), Move (the level's
 * Move, let in, not fixed: a bare row never moves) and Remove (the level's Move, not fixed: a bare row can be deleted).
 */
export type OtherRow = {
	readonly row: ManagedRow;
	readonly part: boolean;
	readonly rename: boolean;
	readonly move: boolean;
	readonly remove: boolean;
};

/** From above: the unclaimed things coming down, by name, the hidden ones apart; the level's switch. */
export type FromAbove =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly rows: readonly AboveRow[];
			readonly hidden: readonly AboveRow[];
			/** The level's "Show things from above" offered (Hide held); its value `undefined` while it isn't in. */
			readonly switchable: boolean;
			readonly showsThings: boolean | undefined;
			setShowsThings(shown: boolean, ctx: Context): Promise<unknown>;
	  };

/** A thing from above: whether its Hide (a shown one: never an override kind's) or Show (a hidden one) is offered. */
export type AboveRow = { readonly row: ManagedRow; readonly hide: boolean };

/** The sheet's model over `inputs` (see the file's head). */
export function settingsModelOf(inputs: SettingsInputs): SettingsModel {
	const { level, at, kinds, makes, may, act } = inputs;
	const rows = inputs.rows.kind === "ready" ? inputs.rows.rows : undefined;
	const ready = rows !== undefined && kinds !== undefined && makes !== undefined && may !== undefined;
	const registry = inputs.sections.filter(
		(section) => section.levels.includes(at) && (section.owners !== true || inputs.owner),
	);
	const sections = registry.map((section) =>
		ready ? sectionOf(section, rows, kinds, makes, may) : loadingSection(section),
	);
	const claimed = (row: ManagedRow) =>
		kinds !== undefined &&
		registry.some(
			(section) =>
				section.type === "kind" &&
				(row.kind === section.kind.name || kinds[row.kind]?.implements === section.kind.name),
		);
	const other: OtherHere = ready
		? {
				kind: "ready",
				rows: rows
					.filter((row) => row.from === null && !claimed(row))
					.sort(compareNames)
					.map((row) => ({
						row,
						part: row.letIn,
						rename: may.rename,
						move: may.move && row.letIn && !row.fixed,
						remove: may.move && !row.fixed,
					})),
				add: makes.length > 0,
			}
		: LOADING;
	const unclaimedAbove = rows?.filter((row) => row.from !== null && !claimed(row)).sort(compareNames);
	const fromAbove: FromAbove =
		ready && unclaimedAbove !== undefined
			? {
					kind: "ready",
					rows: unclaimedAbove
						.filter((row) => !row.hidden)
						.map((row) => ({ row, hide: may.hide && kinds[row.kind]?.override !== true })),
					hidden: unclaimedAbove.filter((row) => row.hidden).map((row) => ({ row, hide: may.hide })),
					switchable: may.hide,
					showsThings: inputs.showsThings,
					setShowsThings: act.setShowsThings,
				}
			: LOADING;
	const entries: SheetEntry[] = [
		...sections.map((section) => ({
			id: section.id,
			title: section.title,
			group: "sections" as const,
			summary: section.summary,
		})),
		{ id: OTHER_SECTION, title: m("otherHere"), group: "place", summary: countOf(other) },
		{ id: FROM_ABOVE_SECTION, title: m("fromAbove"), group: "place", summary: countOf(fromAbove) },
		{ id: PEOPLE_SECTION, title: m("people"), group: "place", summary: NOTHING },
		{ id: YOU_SECTION, title: m("yourName"), group: "you", summary: NOTHING },
	];
	const known = (id: string) => entries.some((entry) => entry.id === id);
	return {
		level,
		at,
		name: inputs.name,
		ready,
		denied: inputs.rows.kind === "denied",
		sections,
		other,
		fromAbove,
		people: { workspace: level },
		you: { person: inputs.person },
		entries,
		shown: inputs.shown !== undefined && known(inputs.shown) ? inputs.shown : undefined,
		known,
		iconOf: inputs.iconOf,
		nameOf: (row) => inputs.thingName(row.kind, row.name),
		openThing: act.openThing,
		hideThing: act.hide,
		removeThing: act.remove,
		renameThing: act.rename,
		open: act.open,
		close: act.close,
	};
}

/** The sheet's own texts, as data the views render. */
const m = messages.message;

const LOADING = { kind: "loading" } as const;

const NOTHING = { kind: "nothing" } as const;

/** A part's count for the phone list: how many it lists (none while loading). */
function countOf(part: OtherHere | FromAbove): Summary {
	return part.kind === "loading" ? LOADING : { kind: "count", count: part.rows.length };
}

/** A registry section while what it is drawn from loads: its title, a loading line, nothing else. */
function loadingSection(section: CodingSettingsSection): SettingsSectionModel {
	return { ...headOf(section), summary: LOADING, type: "loading" };
}

/** A section's id, title and description. */
function headOf(section: CodingSettingsSection) {
	return { id: section.id, title: section.title, description: section.description };
}

/** A registry section at the level, its things claimed from `rows` (see the file's head). */
function sectionOf(
	section: CodingSettingsSection,
	rows: readonly ManagedRow[],
	kinds: Readonly<Record<string, KindView>>,
	makes: readonly KindName[],
	may: SettingsMay,
): SettingsSectionModel {
	const head = headOf(section);
	if (section.type === "custom")
		return { ...head, summary: { kind: "own", Summary: section.Summary }, type: "custom", Section: section.Section };
	const own = section.Summary === undefined ? undefined : ({ kind: "own", Summary: section.Summary } as const);
	const name = section.kind.name;
	const view = section.kind.kind === "thing" ? kinds[name] : undefined;
	if (view?.override === true) {
		const state = overrideStateOf(rows, name, makes, may);
		const from = state.inEffect === undefined ? NONE : ({ kind: "from", from: state.inEffect.from } as const);
		return { ...head, summary: own ?? from, type: "override", kind: name, state };
	}
	if (view?.onePerPlace === true) {
		const state = onePerPlaceStateOf(rows, name, makes, may);
		const count = state.above.length + (state.here === undefined ? 0 : 1);
		return { ...head, summary: own ?? { kind: "count", count }, type: "onePerPlace", kind: name, state };
	}
	const claims = (kind: KindName) => kind === name || kinds[kind]?.implements === name;
	const mine = rows.filter((row) => claims(row.kind)).sort(compareNames);
	const here = mine.filter((row) => row.from === null);
	const above = mine.filter((row) => row.from !== null && !row.hidden);
	return {
		...head,
		summary: own ?? { kind: "count", count: here.length + above.length },
		type: "additive",
		kind: section.kind,
		here,
		above,
		hidden: mine.filter((row) => row.hidden),
		can: { add: makes.some(claims), hide: may.hide },
	};
}

const NONE = { kind: "none" } as const;
