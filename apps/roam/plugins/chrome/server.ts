// The chrome on the server: its personal preferences, the page's language from the person's, and the head scripts that
// draw the person's theme from the first frame (`theme-head.ts`) and keep the browser's prompt for an app
// (`install-prompt-head.ts`).
// Chord's active language follows `LocaleChoice`, served from the `Language` preference (no second store); the base
// reads no preference. The chrome is required on every page, so it serves the language; a test server that leaves it
// out serves `LocaleChoice` with no pick in its place (`/v1/testing`).

import { constant, defineFacet, forbidden, LocaleChoice } from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { INSTALL_PROMPT_SCRIPT } from "./install-prompt-head.ts";
import { Language } from "./language-preference.ts";
import { Theme } from "./preferences.ts";
import { THEME_HEAD_SCRIPT } from "./theme-head.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [Theme, Language]);
	// One contribution to a registry each object has.
	self.contribute(PageHeadScripts, { source: `${THEME_HEAD_SCRIPT}\n${INSTALL_PROMPT_SCRIPT}`, when: "always" });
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
