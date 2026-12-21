// The mention probe on a session's worker: plans read as `plan <id>`, the secret one unavailable; a slow find read
// as its id.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { PlanMention, SlowMention } from "./contract.ts";

export default defineFacet((_host, self) => {
	mentionExpander(self, PlanMention, {
		ids: ({ id }) => [["plan", id]],
		available: ({ id }) => ({ kind: id === "secret" ? "unavailable" : "readable" }),
		expand: async ({ id }) =>
			id === "secret"
				? { kind: "unavailable" }
				: { kind: "expanded", attributes: [], content: [{ type: "text", text: `plan ${id}` }] },
	});
	mentionExpander(self, SlowMention, {
		ids: ({ id }) => [["find", id]],
		available: () => ({ kind: "readable" }),
		expand: async () => ({ kind: "expanded", attributes: [], content: [] }),
	});
});
