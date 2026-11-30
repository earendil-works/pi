// A family member's part on a worker or a page, as the server decides it (target §7: pages and workers follow the
// server). Their registries keep every plugin's part of a member (`FamilyPartsTable`); the part a host uses is the
// one of the plugin the server installed the member from (`ThingKindsView`'s `familyMembers`), and none for a member
// the server lacks. So a host's first-by-plugin choice never differs from the server's: plugin A bringing only a page
// part and plugin B a server and a page part make B's member, shown with B's page part. A held thing's part also
// follows the server per thing: none for a thing whose config was written at a newer version of its member than the
// installed one (the server counts it as not installed, target §7).

import type { FamilyPartsTable } from "./family.ts";
import type { KindView } from "./kinds-view.ts";

/**
 * The part on this host of a thing of family `kind` (its data as the server sends it) whose family member is
 * `familyMember` and whose config was written at that member's version `memberVersion` (the thing's answer carries
 * both): the part of the plugin the server installed the member from; `undefined` when the server lacks the member,
 * installed it at an older version than the thing's (a downgrade: the server counts the thing as not installed), or
 * that plugin brings no part here. What the holding (ERNDL-1250) fills `HeldThing.familyMemberPart` with.
 */
export function memberPartOf(
	kind: KindView | undefined,
	table: FamilyPartsTable,
	familyMember: string,
	memberVersion: number,
): unknown {
	if (kind === undefined) return undefined;
	// A family's members are few: its row is found by name in the server's list.
	const installed = kind.familyMembers.find((member) => member.familyMember === familyMember);
	if (installed === undefined || installed.version < memberVersion) return undefined;
	return table.get(kind.name)?.get(familyMember)?.get(installed.plugin)?.part;
}
