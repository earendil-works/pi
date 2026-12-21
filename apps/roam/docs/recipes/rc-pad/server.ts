// The pad kind on the server: its text, kept by the base (one per pad, stored, retired with the pad), and what a pad
// is for one caller (the things layer admits; nothing here checks a caller).
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { PadKind, PadText } from "./contract.ts";
import { padPlugin } from "./plugin.ts";

/** Every pad's text, in the base's store (`documentSource`, the default source). */
const Text = padPlugin.textServer(PadKind, PadText);

export default defineFacet((host) => {
	thingServer(host, PadKind, {
		texts: [Text],
		implement: ({ thing, caller, self }) => {
			const text = Text.at(self, thing, caller);
			// An agent's replacement shows on every page as its cursor, named by its session, for a moment.
			return { ...text.members, replace: async ({ edits }, ctx) => (await text.replace(edits, ctx)).counter };
		},
	});
});
