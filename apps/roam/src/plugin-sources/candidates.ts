// The candidate check of a publication (target §21, "Plugin sources"): the plugins as they would be found once a batch
// of source changes is committed (today's, less each changed source's link, plus its staged plugins under their final
// names in the sources root) judged by the selection's own rules (`judgeFolders`) and the required set (device policy's
// and the base's, over that projection); a change one of whose plugins would not be chosen is dropped, and the rest are
// judged again without it (its old plugins' claims come back), until nothing more drops. A batch the required set
// refuses keeps, in order, each change with which it still holds.

import type { Plugin } from "@earendil-works/chord/plugins";
import type { PluginOrigin } from "@earendil-works/pi-roam/v1";
import { type CandidateRead, type FolderVerdict, judgeFolders } from "../plugin-selection.ts";
import type { StagedPlugin } from "./staging.ts";

/** One change of a batch as the check sees it: its link, and the plugins it would publish there (none: a removal). */
export type CandidateChange = {
	readonly link: string;
	readonly origin: PluginOrigin;
	readonly plugins: readonly StagedPlugin[];
};

/**
 * The required set's problems over projected `verdicts` (none: it holds), the links whose plugins changed in `links`
 * (discovery's problems under them no longer count).
 */
export type RequiredCheck = (verdicts: readonly FolderVerdict[], links: ReadonlySet<string>) => readonly string[];

/**
 * Why each change of `changes` is refused over `today` (the last judged discovery's candidates) with the batch applied,
 * by link; a link not in the answer passes. `root` is the sources root's real path. The required set's problems count
 * only where today's plugins alone don't have them (a change is refused for what it breaks, never for what was).
 */
export function judgeCandidates(
	changes: readonly CandidateChange[],
	today: readonly CandidateRead[],
	root: string,
	required: RequiredCheck,
): ReadonlyMap<string, string> {
	const before = new Set(required(judgeFolders(today), new Set()));
	const judge = (active: readonly CandidateChange[]) => judged(active, today, root, before, required);
	const refused = new Map<string, string>();
	let active = changes;
	for (;;) {
		const { rules, problems } = judge(active);
		if (rules.size > 0) {
			for (const [link, why] of rules) refused.set(link, why);
			active = active.filter(({ link }) => !refused.has(link));
			continue;
		}
		if (problems.length === 0) return refused;
		// The batch breaks the required set: which change does is told by keeping, in order, each with which it holds.
		const kept: CandidateChange[] = [];
		for (const change of active) {
			const tried = judge([...kept, change]);
			if (tried.rules.size === 0 && tried.problems.length === 0) kept.push(change);
			else
				refused.set(
					change.link,
					tried.rules.get(change.link) ?? [...tried.rules.values(), ...tried.problems].join("; "),
				);
		}
		return refused;
	}
}

/**
 * `active` applied over `today`: why the selection's rules refuse each change, by link, and the required set's new
 * problems (those not in `before`).
 */
function judged(
	active: readonly CandidateChange[],
	today: readonly CandidateRead[],
	root: string,
	before: ReadonlySet<string>,
	required: RequiredCheck,
): { readonly rules: ReadonlyMap<string, string>; readonly problems: readonly string[] } {
	const links = new Set(active.map(({ link }) => link));
	const kept = today.filter(({ plugin }) => !links.has(plugin.name.split("/")[0] ?? ""));
	const added = active.flatMap((change) =>
		change.plugins.map((staged) => ({ change, read: candidateOf(staged, change.origin, root) })),
	);
	const verdicts = judgeFolders([...kept, ...added.map(({ read }) => read)]);
	const rules = new Map<string, string>();
	added.forEach(({ change }, at) => {
		const { verdict } = verdicts[kept.length + at]!;
		if (verdict.kind === "chosen" || rules.has(change.link)) return;
		rules.set(change.link, verdict.kind === "refused" ? verdict.reason : "another plugin's copy is chosen");
	});
	if (rules.size > 0) return { rules, problems: [] };
	return { rules, problems: required(verdicts, links).filter((problem) => !before.has(problem)) };
}

/** A staged plugin as the selection would read it in the sources root: its manifest read and its maker naming it. */
function candidateOf(staged: StagedPlugin, origin: PluginOrigin, root: string): CandidateRead {
	const plugin: Plugin = { ...staged.plugin, root };
	return {
		plugin,
		root: { origin, required: false, layer: undefined },
		// Staging read the manifest and checked the maker against it.
		manifest: { kind: "read", manifest: staged.manifest, warnings: [] },
		maker: { kind: "name", name: staged.manifest.name },
		lastClaim: undefined,
		docs: { readme: false, changelog: false },
	};
}
