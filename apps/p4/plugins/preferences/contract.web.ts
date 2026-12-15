// Preferences' page contract (`@earendil-works/p4/v1/web/preferences`): bindings and the registry of the rows the
// person's own modal route lists in its Preferences section (the chrome's), by group.

import {
	type Context,
	collect,
	type FacetSelf,
	invalid,
	type JsonValue,
	type MessageData,
	type Preference,
} from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
import { type ComponentType, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { MyPreferences, readPreferenceValue } from "./contract.ts";
import { messages } from "./messages.ts";
import { preferencesPlugin } from "./plugin.ts";

/**
 * A personal preference's row in the person's own modal route: its title, the group it is listed in (a heading over the
 * group's rows; none: with the others of none, last) and a line saying what it means, as data (the modal route groups
 * and orders by them, and a grown group may later become a section of its own); its `component` draws its rows, given
 * the title and the line as they read: a choice among values is the kit's `PickRow` (a menu on a desktop, a pick sheet
 * on a phone), any other editor the plugin's own control in a `ValueRow` (`control`) or a `ValueRow` whose press opens
 * it in a sheet of its own (the keys'), its failure under them.
 */
export type PreferenceView = {
	readonly preference: Preference;
	readonly title: MessageData;
	readonly group?: MessageData;
	readonly description?: MessageData;
	readonly component: ComponentType<PreferenceRowProps>;
};

/** What a preference's `component` gets: its title and its line (`undefined`: none), in the person's language. */
export type PreferenceRowProps = { readonly label: string; readonly description: string | undefined };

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
