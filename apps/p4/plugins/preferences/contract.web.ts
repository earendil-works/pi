// Preferences' page contract (`@earendil-works/p4/v1/web/preferences`): bindings, the rows the person's own modal route
// (the chrome's) puts in its Preferences section by group (`PreferenceViews`), the sections a plugin adds under
// "Your preferences" (`PreferenceSections`), the rows a plugin adds to its profile (`ProfileRows`, drawn with
// `ProfileValueRow`, a token the chrome implements), and the one choice row those preferences draw
// (`PreferenceChoice`, a token: its implementation comes with the plugin's web facet).

import {
	type Context,
	collect,
	type FacetSelf,
	invalid,
	type JsonValue,
	type MessageData,
	type Preference,
} from "@earendil-works/p4/v1";
import { type OnPiece, plugin, useHeld } from "@earendil-works/p4/v1/web";
import type { ComponentToken, RowData } from "@earendil-works/p4/v1/web/kit";
import { type ComponentType, type ReactNode, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { MyPreferences, readPreferenceValue } from "./contract.ts";
import { messages } from "./messages.ts";
import { preferencesPlugin } from "./plugin.ts";

/**
 * A personal preference in the person's own modal route: its title, the group it is listed in (a heading over the
 * group's rows; none: with the others of none, last) and a line saying what it means, as data, and its row. The modal
 * route groups and orders the rows, each group a list of rows (`RowList`), as a Settings face's; the plugin's
 * `component` draws the preference's row in it from its title and line (`PreferenceControlProps`): a choice among values
 * is `PreferenceChoice`, any other editor a row of the kit's (`SwitchRow`, `ValueRow` with a `control`), its failure
 * under it.
 */
export type PreferenceView = {
	readonly preference: Preference;
	readonly title: MessageData;
	readonly group?: MessageData;
	readonly description?: MessageData;
	readonly component: ComponentType<PreferenceControlProps>;
};

/** What a preference's row gets: its title and its line (`undefined`: none), as the person reads them. */
export type PreferenceControlProps = { readonly label: string; readonly description: string | undefined };

/** The preferences' rows of the person's own modal route, in plugin and contribution order. */
export const PreferenceViews = preferencesPlugin.registry<readonly PreferenceView[], readonly PreferenceView[]>(
	"views",
	{ version: 1 },
);

/** Adds the preference's row to the person's own modal route, in its group. */
export function preferenceView(self: FacetSelf, entry: PreferenceView): void {
	collect(self, PreferenceViews, [entry]);
}

/**
 * A section a plugin adds to the person's own modal route, under "Your preferences" after Preferences (the keys
 * editor's): its `name`, its piece of the address (`?modal=pi.chrome.me/<name>`: kebab case, none of the modal route's
 * own sections' names, `profile`, `preferences`, `sign-ins`), its title and icon in the navigation, and its component,
 * drawn in the section's pane under its title.
 */
export type PreferenceSection = {
	readonly name: string;
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly component: ComponentType<PreferenceSectionProps>;
};

/**
 * What a section gets: the segments after its name (`piece`, its own: `[]` at its start) and how it changes them
 * (`onPiece`: in place, as every change inside the modal route is); `useHostedRoute(shape, piece, onPiece)` reads them
 * with a shape of its own.
 */
export type PreferenceSectionProps = { readonly piece: readonly string[]; readonly onPiece: OnPiece };

/** The sections plugins add to the person's own modal route, in plugin order, one per name. */
export const PreferenceSections = preferencesPlugin.registry<
	readonly PreferenceSection[],
	readonly PreferenceSection[]
>("sections", { version: 1 });

/** Adds a section to the person's own modal route, under "Your preferences". */
export function preferenceSection(self: FacetSelf, entry: PreferenceSection): void {
	collect(self, PreferenceSections, [entry]);
}

/**
 * A row a plugin adds to the profile of the person's own modal route (`slot: "profile"`), after their name, role and
 * groups (a linked account): its `part`, `<plugin>.<name>`, one row per part, and its `component`, which draws the row
 * with `ProfileValueRow` where it has something to say of the person, else nothing.
 */
export type ProfileRow = { readonly slot: "profile"; readonly part: string; readonly component: ComponentType };

/** The rows plugins add to the profile of the person's own modal route, in plugin order, one per part. */
// 2: `slot` and `part` (it was `name`).
export const ProfileRows = preferencesPlugin.registry<readonly ProfileRow[], readonly ProfileRow[]>("profile-rows", {
	version: 2,
});

/** Adds a row to the profile of the person's own modal route. */
export function profileRow(self: FacetSelf, entry: ProfileRow): void {
	collect(self, ProfileRows, [entry]);
}

/** One of a choice's values and its label as the person reads it. */
export type ChoiceOption<T extends string | number> = { readonly value: T; readonly label: string };

/** The choice's values are `T`s. A null value shows the placeholder as the chosen one. */
export type PreferenceChoiceProps<T extends string | number> = PreferenceControlProps & {
	readonly value: T | null;
	readonly placeholder?: string;
	readonly options: readonly ChoiceOption<T>[];
	readonly onPick: (value: T, ctx: Context) => Promise<void>;
	readonly data?: RowData;
};

/** The page's names of the preferences plugin: its component token. */
const preferencesWeb = plugin("pi.preferences");

/**
 * A row of the profile read only, as its role and groups are: `label` at its start, `value` (a text, a link) at its
 * end. The chrome implements it, with the kit's `ValueRow`.
 */
export const ProfileValueRow = preferencesWeb.component<{
	readonly label: ReactNode;
	readonly value: ReactNode;
	readonly data?: RowData;
}>("profile-value-row");

/** `PreferenceChoice`'s token, over values of either type (`PreferenceChoice` gives it its callers' value type). */
const PreferenceChoiceToken = preferencesWeb.component<PreferenceChoiceProps<string | number>>("choice");

/**
 * A preference's choice among `options` as a row of the kit's (`PickRow`): its title (`label`, its line under it), the
 * chosen value at its end; a press opens the values, the chosen one checked (a menu on a wide viewport, a small sheet
 * on a phone). A pick other than `value` is saved at once (`onPick`, through an action of its own: the latest pick
 * wins), a refusal under the row.
 */
export const PreferenceChoice = PreferenceChoiceToken as ComponentToken<PreferenceChoiceProps<string | number>> &
	// A token can't be generic; the choice hands `onPick` only values of `options`, the caller's `T`s. Texts or numbers,
	// never both: the row's values are texts, and `1` and `"1"` would be one.
	(<T extends string>(props: PreferenceChoiceProps<T>) => ReactNode) &
	(<T extends number>(props: PreferenceChoiceProps<T>) => ReactNode);

/**
 * The person's live preference (its default until known, its last value while its provider is away) and a setter which
 * rejects on refusal.
 */
export function usePreference<T extends JsonValue>(
	preference: Preference<T>,
): readonly [T, (value: T, ctx: Context) => Promise<void>] {
	const hold = useHeld(MyPreferences, { key: preference.name }, CURRENT);
	const current = hold.kind === "ready" ? hold.held.data.current : undefined;
	const setter = hold.kind === "ready" ? hold.held.plain.set : undefined;
	const last = useRef<{ readonly name: string; readonly value: T } | undefined>(undefined);
	const value = useMemo(
		() => (current === undefined ? undefined : readPreferenceValue(preference, current)),
		[preference, current],
	);
	// Keep the last value of this preference while its provider is away (a transient failure loads again: no value).
	useLayoutEffect(() => {
		if (value !== undefined) last.current = { name: preference.name, value };
	}, [preference.name, value]);
	const shown =
		value !== undefined ? value : last.current?.name === preference.name ? last.current.value : preference.default;
	const set = useCallback(
		async (next: T, ctx: Context) => {
			if (setter === undefined)
				throw invalid("args", "preferences: not connected", { message: messages.message("saveFailed") });
			await setter({ version: preference.version, value: next }, ctx);
		},
		[setter, preference],
	);
	return useMemo(() => [shown, set] as const, [shown, set]);
}

/** What a preference's hold reads: its current value. */
const CURRENT = ["current"] as const;
