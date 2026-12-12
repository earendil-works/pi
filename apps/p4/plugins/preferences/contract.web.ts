// The preferences plugin's page contract (`@earendil-works/p4/v1/web/preferences`): personal preference bindings on the
// page and the registry of their /me editors.

import {
	type Context,
	collect,
	type FacetSelf,
	invalid,
	type JsonValue,
	type MessageData,
	type Preference,
} from "@earendil-works/p4/v1";
import { useHeld, useLive, useWatch } from "@earendil-works/p4/v1/web";
import { type ComponentType, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { MyPreferences, readPreferenceValue } from "./contract.ts";
import { messages } from "./messages.ts";
import { preferencesPlugin } from "./plugin.ts";

/** An editor for a personal preference, shown on the signed-in person's /me page. */
export type PreferenceView = {
	readonly preference: Preference;
	readonly title: MessageData;
	readonly View: ComponentType;
};

/** The /me preference editors in plugin and contribution order. */
export const PreferenceViews = preferencesPlugin.registry<readonly PreferenceView[], readonly PreferenceView[]>(
	"views",
	{ version: 1 },
);

/** Adds the preference's editor to /me. */
export function preferenceView(self: FacetSelf, entry: PreferenceView): void {
	collect(self, PreferenceViews, [entry]);
}

/** The person's live preference (its default until known) and a setter which rejects on refusal. */
export function usePreference<T extends JsonValue>(
	preference: Preference<T>,
): readonly [T, (value: T, ctx: Context) => Promise<void>] {
	const held = useHeld(MyPreferences, { key: preference.name });
	const ref = useLive(held);
	const current = useWatch(held?.current);
	const last = useRef<{ readonly held: typeof held; readonly value: T } | undefined>(undefined);
	const value = useMemo(
		() => (current === undefined ? undefined : readPreferenceValue(preference, current)),
		[preference, current],
	);
	// Keep the last value of this reference if its provider becomes unavailable.
	useLayoutEffect(() => {
		if (value !== undefined) last.current = { held, value };
	}, [held, value]);
	const shown =
		value !== undefined
			? value
			: last.current?.held === held && last.current !== undefined
				? last.current.value
				: preference.default;
	// One setter per reference and preference, one pair while both stay: a memo or an effect keyed on them runs again
	// only when the value or the reference changed.
	const set = useCallback(
		async (next: T, ctx: Context) => {
			if (ref === undefined)
				throw invalid("args", "preferences: not connected", { message: messages.message("saveFailed") });
			await ref.set({ version: preference.version, value: next }, ctx);
		},
		[ref, preference],
	);
	return useMemo(() => [shown, set] as const, [shown, set]);
}
