// The mention kind probe on a session's worker: cards are mentionable, read as their title (Read on the held reference,
// now), pins generically; no harness part.

import { defineFacet, withTicks } from "@earendil-works/p4/v1";
import { thingMention } from "@earendil-works/p4/v1/worker";
import { CardKind, PinKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingMention(self, CardKind, {
		expand: async (held) => {
			const read = withTicks(held.ref, "read");
			if (read === undefined) return { kind: "unavailable" };
			return { kind: "expanded", content: [{ type: "text", text: `title: ${read.title.value}` }] };
		},
	});
	thingMention(self, PinKind);
});
