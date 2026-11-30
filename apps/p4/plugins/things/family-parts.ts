// A family member's part on a worker or a page, as the server decides it (target §7: pages and workers follow the
// server). Their registries keep every plugin's part of a member (`FamilyPartsTable`); the part a host uses is the
// one of the plugin the server installed the member from (`ThingKindsView`'s `familyMembers`), and none for a member
// the server lacks. So a host's first-by-plugin choice never differs from the server's: plugin A bringing only a page
// part and plugin B a server and a page part make B's member, shown with B's page part. A held thing's part also
// follows the server per thing: none for a thing whose config was written under a declaration of its member the
// installed one can't read (a newer version, or this version declared otherwise: the server counts it as not
// installed, target §7). And a host uses only a part of the server's declaration: in a rollout across hosts the
// plugin's code here may still be the one before (another version, or another config schema), whose part would read
// what the server stores otherwise; it gives none until the host has the matching code.

import { type Declared, declaredOf, type FamilyMemberEntry, type FamilyPartsTable, fitOf } from "./family.ts";
import type { KindView } from "./kinds-view.ts";

/** A held thing as its answer has it: its family member and the declaration its config was written under. */
export type WrittenThing = {
	readonly familyMember: string;
	readonly memberVersion: number;
	readonly memberFingerprint: string;
};

/**
 * The part on this host of thing `thing` (its answer) of family `kind` (its data as the server sends it): the part of
 * the plugin the server installed the thing's member from; `undefined` when the server lacks the member, the installed
 * one can't read the thing's declaration (a newer version, or this version declared otherwise: the server counts the
 * thing as not installed), or that plugin brings no part here of the server's declaration (none, or its code here is
 * another version's or config schema's: a rollout not done on this host). What the holding (ERNDL-1250) fills
 * `HeldThing.familyMemberPart` with.
 */
export function memberPartOf(kind: KindView | undefined, table: FamilyPartsTable, thing: WrittenThing): unknown {
	if (kind === undefined) return undefined;
	const { familyMember, memberVersion, memberFingerprint } = thing;
	// A family's members are few: its row is found by name in the server's list.
	const installed = kind.familyMembers.find((member) => member.familyMember === familyMember);
	if (installed === undefined) return undefined;
	if (fitOf({ version: memberVersion, fingerprint: memberFingerprint }, installed) === "other") return undefined;
	return partOf(table.get(kind.name)?.get(familyMember)?.get(installed.plugin), installed);
}

/**
 * The part of this host's entry `entry` (of the plugin the server installed the member from) when it is of the
 * server's declaration `installed` (the same version and fingerprint); `undefined` otherwise, or without an entry.
 */
export function partOf(entry: FamilyMemberEntry | undefined, installed: Declared): unknown {
	return entry !== undefined && fitOf(declaredOf(entry), installed) === "current" ? entry.part : undefined;
}
