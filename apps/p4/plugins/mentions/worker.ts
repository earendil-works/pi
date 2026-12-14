// The mentions plugin on a session's worker: the worker registry of mention types (`MentionExpanders`: by type name,
// the first by plugin name, a second reported), the one rewrite of a send starting with `/` (`SlashRewrites`: the
// first by plugin name, a second reported), the expansion of a send's mentions (`Expansion`), the composer's
// check (`Mentions`), people and agents as the first type, workspaces, and the `mentions` prompt section in every
// conversation. `collectedByKey` is the things layer's compose of collected registries, imported from its file as
// `/v1` doesn't export it (the same rule for every collected registry; exporting it is Mario's to decide).

import { collectedByKey, defineFacet } from "@earendil-works/p4/v1";
import { HarnessPlugins } from "@earendil-works/p4/v1/worker/harness";
import { type MentionExpanderEntry, MentionExpanders, SlashRewrites } from "./contract.worker.ts";
import { serveExpansion } from "./expansion.ts";
import { serveMentions } from "./mentions-object.ts";
import { partyExpander } from "./party.ts";
import { MENTIONS } from "./section.ts";
import { workspaceExpander } from "./workspace.ts";

export default defineFacet((host, self) => {
	host.serve(MentionExpanders, {
		compose: (table, { report }) => collectedByKey<MentionExpanderEntry>(table, (entry) => entry.type.name, report),
	});
	host.serve(SlashRewrites, {
		compose: (table, { report }) => {
			if (table.length > 1)
				report({ message: "only one plugin rewrites a send", plugins: table.map(({ plugin }) => plugin) });
			return table[0]?.value ?? null;
		},
	});
	serveExpansion(host);
	serveMentions(host);
	partyExpander(self);
	workspaceExpander(self);
	self.contribute(HarnessPlugins, [MENTIONS]);
});
