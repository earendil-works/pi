// The mentions plugin on a session's worker.
// `MentionExpanders` and `SlashRewrites` keep the first by plugin name; a second is reported. `collectedByKey` is
// imported from the things layer's file as `/v1` doesn't export it (the same for every collected registry; exporting
// it is Mario's to decide).

import { collectedByKey, defineFacet } from "@earendil-works/pi-roam/v1";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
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
