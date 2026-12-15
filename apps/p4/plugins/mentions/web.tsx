// The mentions plugin's web facet.
// `MentionTypes` keeps the first by plugin name for a type name; a second is reported. The composer's `@` query may
// hold two single spaces, so "@Anna Smith" and a file name with a space complete. `collectedByKey` is imported from the
// things layer's file as `/v1` doesn't export it (the same for every collected registry; exporting it is Mario's to
// decide).

import { collectedByKey, defineFacet, Translations } from "@earendil-works/p4/v1";
import { ForumIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { composerPart } from "@earendil-works/p4/v1/web/transcript";
import { type MentionTypeEntry, MentionTypes } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { partyPage } from "./party-web.tsx";
import { mentionsPlugin } from "./plugin.ts";
import { workspaceMentionPage } from "./workspace-web.ts";

export default defineFacet((host, self) => {
	pluginTitle(self, { plugin: mentionsPlugin.name, title: messages.message("plugin"), icon: ForumIcon });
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
