// The things plugin on a session's worker: the registries the harness reads there, `things.harness-parts` (each kind's
// part, by kind name) and the worker's shared family-member registry (`things.family-members.worker`, by family and
// member: what the holding resolves `HeldThing.familyMemberPart` from).

import { defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { serveFamilyMembers } from "./family.ts";
import { ThingHarnessParts } from "./thing-harness.ts";

export default defineFacet((host) => {
	host.serve(ThingHarnessParts, {
		compose: (table, { report }) =>
			keyedEntries(table, (parts) => Object.fromEntries(parts.map((part) => [part.kind, part])), report),
	});
	serveFamilyMembers(host, "worker");
});
