// The selection's step for the plugin sources (target §21 "Plugin sources", the hook's step 2: `SelectionHook`'s
// `sources`), at every discovery: a plugin of an owner's source the device policy doesn't admit now (`allowSources`, or
// a folder source while the owner's folders aren't loaded) is refused with the policy's reason, its link, record, data
// and switch kept, so it runs again once admitted; a top folder of any other root named like a source's link is
// refused, the names being the sources'.

import type { PluginVerdict } from "@earendil-works/p4/v1";
import { admitsSource, type PluginPolicy } from "./plugin-policy.ts";
import type { SelectionSnapshot } from "./plugin-selection.ts";
import { reservedSourceName } from "./plugin-sources/source.ts";
import type { RootSet } from "./root-set.ts";

/** `snapshot` with the folders the sources' rules refuse refused (the same snapshot when none is). */
export function admittedSources(
	snapshot: SelectionSnapshot,
	rootSet: Pick<RootSet, "linkedOf">,
	policy: PluginPolicy,
): SelectionSnapshot {
	let changed = false;
	const verdicts = snapshot.verdicts.map((folder) => {
		if (folder.verdict.kind === "refused") return folder;
		const refusal = refusalOf(folder.candidate.plugin.name, rootSet.linkedOf(folder.candidate.plugin), policy);
		if (refusal === undefined) return folder;
		changed = true;
		return { ...folder, verdict: refusal };
	});
	if (!changed) return snapshot;
	// The rows are the verdicts', in their order: a refused row has no switch.
	const rows = snapshot.rows.map((row, at) =>
		verdicts[at] === snapshot.verdicts[at] ? row : { ...row, verdict: verdicts[at]!.verdict, switch: null },
	);
	return { ...snapshot, verdicts, rows };
}

/** Why the sources' rules refuse the plugin with Chord name `name` (`linked`: its source, in the sources root). */
function refusalOf(
	name: string,
	linked: ReturnType<RootSet["linkedOf"]>,
	policy: PluginPolicy,
): PluginVerdict | undefined {
	if (linked === undefined) {
		const top = name.split("/", 1)[0]!;
		return reservedSourceName(top) ? { kind: "refused", reason: RESERVED } : undefined;
	}
	if (linked.admitted) return undefined;
	const admission = admitsSource(policy, linked.source);
	// The list's admission is the policy's: a source it doesn't admit gets the policy's reason.
	return { kind: "refused", reason: admission.kind === "refused" ? admission.why : NOT_ADMITTED };
}

/** A top folder of another root named like a source's link. */
const RESERVED = "this name is reserved for plugin sources: rename the folder";

/** A source the list doesn't admit, when the policy now would (the list is made again at the next generation). */
const NOT_ADMITTED = "Not allowed by device policy";
