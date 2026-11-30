// A kind's harness part (target §6): `thingHarness` gives a session's agent tools and prompt text for the things of a
// kind it holds. Every call of a facet's setup goes into the facet's one contribution to `things.harness-parts` (the
// collector, target §19); the first by plugin name wins a kind, a second is reported. The holding that publishes the
// held things and the harness that calls the parts are ERNDL-1250's and ERNDL-1265's. A family member's worker part
// comes with `thingFamilyMemberHarness` (D289).

import { defineRegistry, type FacetSelf, type TableItem } from "@earendil-works/p4/v1";
import { collect } from "./collect.ts";
import type { HarnessPart, HarnessSession, HeldThing } from "./contract.worker.ts";
import { contributeMember, type FamilyParts, type MemberPart } from "./family.ts";
import type { ThingKind } from "./kind.ts";

/** A kind's harness part as `things.harness-parts` holds it: the kind's name, and its part over the held things. */
export type ThingHarness = {
	readonly kind: string;
	readonly part: (things: readonly HeldThing[], session: HarnessSession) => HarnessPart;
};

/** The kinds' harness parts, by kind name (the first by plugin name wins a kind; a second is reported). */
export const ThingHarnessParts = defineRegistry<readonly ThingHarness[], ReadonlyMap<string, TableItem<ThingHarness>>>(
	"things.harness-parts",
	{ version: 1 },
);

/**
 * The worker part a family's members supply (`familyMemberPart` of its held things); `undefined` for a kind declared
 * with `defineThing`.
 */
export type FamilyWorkerPart<K> = K extends { readonly "~parts"?: infer P extends FamilyParts }
	? P["worker"]
	: undefined;

/**
 * Gives the agent what the things of `Kind` it holds give: `part` is called with every held thing of the kind, nearest
 * last (by depth, then id), again whenever that list or a grant changes, and also with none.
 */
export function thingHarness<K extends ThingKind>(
	self: FacetSelf,
	Kind: K,
	part: (things: readonly HeldThing<K>[], session: HarnessSession) => HarnessPart,
): void {
	// The holding gives a kind's part only things of that kind: of its contract, with its family members' worker parts.
	collect(self, ThingHarnessParts, [{ kind: Kind.name, part: part as ThingHarness["part"] }]);
}

/**
 * Contributes family member `member`'s worker part (target §7, D289): what its family's harness part reaches as
 * `HeldThing.familyMemberPart` for a thing of that member. Every call of a facet's setup goes into its one contribution
 * to the worker's shared family-member registry, so a plugin may bring members of several families.
 */
export function thingFamilyMemberHarness<Member extends ContributedMember>(
	self: FacetSelf,
	member: Member,
	part: MemberPart<Member, "worker">,
): void {
	contributeMember(self, "worker", member, part);
}

/** A family member as the host helpers take it: its family, name and data (its parts' types ride on it). */
type ContributedMember = { readonly family: string; readonly name: string; readonly data: unknown };
