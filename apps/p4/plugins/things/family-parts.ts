// A family member's part on a worker or a page, as the server decides it (target §7: pages and workers follow the
// server). Their registries keep every plugin's part of a member (`FamilyPartsTable`); the part a host uses is the
// one of the plugin the server installed the member from (`ThingKindsView`'s `familyMembers`), and none for a member
// the server lacks. So a host's first-by-plugin choice never differs from the server's: plugin A bringing only a page
// part and plugin B a server and a page part make B's member, shown with B's page part.

import type { FamilyPartsTable } from "./family.ts";
import type { KindView } from "./kinds-view.ts";

/**
 * The part of family member `familyMember` of family `kind` (its data as the server sends it) on this host, from the
 * plugin the server installed it from; `undefined` when the server lacks the member or that plugin brings no part here.
 */
export function memberPartOf(kind: KindView | undefined, table: FamilyPartsTable, familyMember: string): unknown {
	if (kind === undefined) return undefined;
	// A family's members are few: its row is found by name in the server's list.
	const installed = kind.familyMembers.find((member) => member.familyMember === familyMember);
	return installed === undefined ? undefined : table.get(kind.name)?.get(familyMember)?.get(installed.plugin)?.part;
}
