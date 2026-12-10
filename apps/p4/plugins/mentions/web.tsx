// The mentions plugin's web facet: the page registry of mention types (`MentionTypes`: by type name, the first by
// plugin name, a second reported), people and agents as the first type, workspaces, the composer's `@` (a
// `ComposerParts` entry completing every mention type; its query may hold two single spaces, so "@Anna Smith",
// "@Claude Opus 5.5" and a file name with a space complete), and its texts. `collectedByKey` is the things layer's compose of collected
// registries, imported from its file as `/v1` doesn't export it (the same rule for every collected registry; exporting
// it is Mario's to decide).

import { collectedByKey, defineFacet, Translations } from "@earendil-works/p4/v1";
import { ForumIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { composerPart } from "@earendil-works/p4/v1/web/transcript";
import { type MentionTypeEntry, MentionTypes } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { partyPage } from "./party-web.tsx";
import { mentionsPlugin } from "./plugin.ts";
import { workspaceMentionPage } from "./workspace-web.ts";

export default defineFacet((host, self) => {
	pluginTitle(self, { plugin: mentionsPlugin.name, title: messages.message("plugin"), Icon: ForumIcon });
	host.serve(MentionTypes, {
		compose: (table, { report }) => collectedByKey<MentionTypeEntry>(table, (entry) => entry.type.name, report),
	});
	partyPage(self);
	workspaceMentionPage(self);
	composerPart(self, {
		slot: "suggestions",
		part: mentionsPlugin.id("at"),
		// Two single spaces: names of up to three words; a third space ends the query (the transcript's list shows
		// nothing for a spaced query that finds nothing, so words typed after an `@` not picked stay quiet).
		trigger: { character: "@", spaces: 2 },
		completes: { kind: "mentions", types: "all" },
	});
	self.contribute(Translations, messages.translations);
});
