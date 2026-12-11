// The chrome on the server: its personal preferences, and the page's language from the person's: Chord's active
// language follows `LocaleChoice`, which the chrome serves from its `Language` preference (the one value /me edits, no
// second store). The base reads no preference. The chrome is required on every page (the base page renders only the
// `PageRoot` it fills), so it is also what serves the page's language; a test server that leaves it out serves
// `LocaleChoice` with no pick in its place (`/v1/testing`).

import { constant, defineFacet, forbidden, LocaleChoice } from "@earendil-works/p4/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/p4/v1/preferences";
import { Preferences } from "@earendil-works/p4/v1/server/preferences";
import { Language } from "./language-preference.ts";
import { Theme } from "./preferences.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [Theme, Language]);
	host.serve(LocaleChoice, (_params, principal, self) => {
		if (principal.kind !== "person")
			return {
				pick: constant(null),
				choose: () => {
					throw forbidden("language: only a person has a language preference");
				},
			};
		// `self.get` holds as this object's principal: MyPreferences admits that person, never a supplied id.
		const mine = self.get(MyPreferences, { key: Language.name });
		return {
			pick: self.derive([mine.current], ([current]) => readPreferenceValue(Language, current)),
			choose: (value, ctx) => mine.set({ version: Language.version, value }, ctx),
		};
	});
});
