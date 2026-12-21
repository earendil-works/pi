// The mention kind probe on a session's worker: cards are mentionable, read as their title (Read on the reference
// opened for the call, now), pins generically; no harness part and no tools.

import { defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { CardKind, PinKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingMention(self, CardKind, {
		expand: async (ref) => {
			const read = withTicks(ref, "read");
			if (read === undefined) return { kind: "unavailable" };
			return { kind: "expanded", content: [{ type: "text", text: `title: ${read.title.value}` }] };
		},
	});
	thingMention(self, PinKind);
});
