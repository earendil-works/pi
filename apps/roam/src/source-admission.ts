// The selection's step for the plugin sources (target §21 "Plugin sources", the hook's step 2: `SelectionHook`'s
// `sources`), at every discovery: a plugin of an owner's source the device policy doesn't admit now (`allowSources`, or
// a folder source while the owner's folders aren't loaded) is refused with the policy's reason, its link, record, data
// and switch kept, so it runs again once admitted; a top folder of any other root named like a source's link is
// refused, the names being the sources'. The candidate checks (the start's, a publication's) judge the required set
// over the same verdicts, so what they accept is what the selection loads.

import type { PluginVerdict } from "@earendil-works/pi-roam/v1";
import { admitsSource, type PluginPolicy } from "./plugin-policy.ts";
import type { FolderVerdict, SelectionSnapshot } from "./plugin-selection.ts";
import { reservedSourceName } from "./plugin-sources/source.ts";
import type { RootSet } from "./root-set.ts";

const NO_LINKS: ReadonlySet<string> = new Set();

/** `snapshot` with the folders the sources' rules refuse refused (the same snapshot when none is). */
export function admittedSources(
	snapshot: SelectionSnapshot,
	rootSet: Pick<RootSet, "linkedOf">,
	policy: PluginPolicy,
): SelectionSnapshot {
	const verdicts = admittedVerdicts(snapshot.verdicts, rootSet, policy, NO_LINKS);
	if (verdicts === snapshot.verdicts) return snapshot;
	// The rows are the verdicts', in their order: a refused row has no switch.
	const rows = snapshot.rows.map((row, at) =>
		verdicts[at] === snapshot.verdicts[at] ? row : { ...row, verdict: verdicts[at]!.verdict, switch: null },
	);
	return { ...snapshot, verdicts, rows };
}

/**
 * `verdicts` with the folders the sources' rules refuse refused (the same array when none is). `batch`: the links a
 * publication's projection changes; a plugin of one the list doesn't hold yet is a new source's, admitted by its
 * staging (the device policy's gate), its link the source's own.
 */
export function admittedVerdicts(
	verdicts: readonly FolderVerdict[],
	rootSet: Pick<RootSet, "linkedOf">,
	policy: PluginPolicy,
	batch: ReadonlySet<string>,
): readonly FolderVerdict[] {
	let changed = false;
	const admitted = verdicts.map((folder) => {
		if (folder.verdict.kind === "refused") return folder;
		const { plugin } = folder.candidate;
		const linked = rootSet.linkedOf(plugin);
		if (linked === undefined && batch.has(plugin.name.split("/", 1)[0]!)) return folder;
		const refusal = refusalOf(plugin.name, linked, policy);
		if (refusal === undefined) return folder;
		changed = true;
		return { ...folder, verdict: refusal };
	});
	return changed ? admitted : verdicts;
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
