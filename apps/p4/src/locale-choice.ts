// Adapts Chord's language follower to the person's stored p4 preference, with no second store.

import { constant, defineFacet, forbidden, LocaleChoice } from "@earendil-works/p4/v1";
import { Language } from "../plugins/chrome/language-preference.ts";
import { MyPreferences, readPreferenceValue } from "../plugins/preferences/contract.ts";

/** Serves the kit's existing language contract from the same value that /me edits. */
export const personalLocaleFacet = defineFacet((host) => {
	host.serve(LocaleChoice, (_params, principal, self) => {
		if (principal.kind !== "person")
			return {
				pick: constant(null),
				choose: () => {
					throw forbidden("language: only a person has a language preference");
				},
			};
		// self.get uses this remote object's principal; MyPreferences admits that person, never a supplied id.
		const mine = self.get(MyPreferences, { key: Language.name });
		return {
			pick: self.derive([mine.current], ([current]) => readPreferenceValue(Language, current)),
			choose: (value, ctx) => mine.set({ version: Language.version, value }, ctx),
		};
	});
});
