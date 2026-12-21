// People and agents on the session's worker (target §6): always readable, as a mention of one carries only who it
// names (the id and the sender's own label: no lookup, no content); the session's own agent (its workspace's id is
// the session's) is told it is the one meant.

import { type FacetSelf, sessionOf } from "@earendil-works/pi-roam/v1";
import { PartyMention } from "./contract.ts";
import { type Availability, mentionExpander } from "./contract.worker.ts";

const READABLE: Availability = { kind: "readable" };

/** Registers people and agents on the worker. */
export function partyExpander(self: FacetSelf): void {
	mentionExpander(self, PartyMention, {
		ids: (subject) => (subject.kind === "person" ? [["person", subject.person]] : [["session", subject.session]]),
		available: () => READABLE,
		expand: async (subject, at) => {
			if (subject.kind === "person") return { kind: "expanded", attributes: [], content: [] };
			const own = subject.session === sessionOf(at.objects.here.info.value.workspace);
			return {
				kind: "expanded",
				attributes: [],
				content: [{ type: "text", text: own ? "You: this session's agent." : "Another session's agent." }],
			};
		},
	});
}
