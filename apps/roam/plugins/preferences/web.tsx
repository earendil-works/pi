// Serves the registries of personal preferences' rows, of the sections plugins add to the person's settings and of the
// rows they add to their profile, and implements the choice row those preferences draw (`PreferenceChoice`).

import {
	type ComposeContext,
	collectedByKey,
	defineFacet,
	type RegistryTable,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { PreferenceChoicePart } from "./choice.tsx";
import {
	PreferenceChoice,
	type PreferenceSection,
	PreferenceSections,
	type PreferenceView,
	PreferenceViews,
	type ProfileRow,
	ProfileRows,
} from "./contract.web.ts";
import { messages } from "./messages.ts";

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Components, [componentOf(PreferenceChoice, PreferenceChoicePart)]);
	host.serve(
		PreferenceViews,
		onePerKey<PreferenceView>(({ preference }) => preference.name),
	);
	host.serve(
		PreferenceSections,
		onePerKey<PreferenceSection>(({ name }) => name),
	);
	host.serve(
		ProfileRows,
		onePerKey<ProfileRow>(({ part }) => part),
	);
});

/** A registry of entries in plugin order, one per key (`keyOf`): a second entry of a key is reported and left out. */
function onePerKey<T>(keyOf: (entry: T) => string) {
	return {
		compose: (table: RegistryTable<readonly T[]>, { report }: ComposeContext): readonly T[] =>
			Array.from(collectedByKey(table, keyOf, report).values(), ({ value }) => value),
	};
}
