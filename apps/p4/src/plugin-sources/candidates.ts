// The candidate check of a publication (target §21, "Plugin sources"): the plugins as they would be found once a batch
// of source changes is committed (today's, less each changed source's link, plus its staged plugins under their final
// names in the sources root) judged by the selection's own rules (`judgeFolders`); a change one of whose plugins would
// not be chosen is dropped, and the rest are judged again without it (its old plugins' claims come back), until
// nothing more drops. The required plugins' rule joins it with device policy's required set (planned).

import type { Plugin } from "@earendil-works/chord/plugins";
import type { PluginOrigin } from "@earendil-works/p4/v1";
import { type CandidateRead, judgeFolders } from "../plugin-selection.ts";
import type { StagedPlugin } from "./staging.ts";

/** One change of a batch as the check sees it: its link, and the plugins it would publish there (none: a removal). */
export type CandidateChange = {
	readonly link: string;
	readonly origin: PluginOrigin;
	readonly plugins: readonly StagedPlugin[];
};

/**
 * Why each change of `changes` is refused by the rules over `today` (the last judged discovery's candidates) with the
 * batch applied, by link; a link not in the answer passes. `root` is the sources root's real path.
 */
export function judgeCandidates(
	changes: readonly CandidateChange[],
	today: readonly CandidateRead[],
	root: string,
): ReadonlyMap<string, string> {
	const refused = new Map<string, string>();
	for (;;) {
		const active = changes.filter(({ link }) => !refused.has(link));
		const links = new Set(active.map(({ link }) => link));
		const kept = today.filter(({ plugin }) => !links.has(plugin.name.split("/")[0] ?? ""));
		const added = active.flatMap((change) =>
			change.plugins.map((staged) => ({ change, read: candidateOf(staged, change.origin, root) })),
		);
		const verdicts = judgeFolders([...kept, ...added.map(({ read }) => read)]);
		let dropped = false;
		added.forEach(({ change }, at) => {
			const { verdict } = verdicts[kept.length + at]!;
			if (verdict.kind === "chosen" || refused.has(change.link)) return;
			refused.set(change.link, verdict.kind === "refused" ? verdict.reason : "another plugin's copy is chosen");
			dropped = true;
		});
		if (!dropped) return refused;
	}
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
