// The mentions plugin's web facet: the page registry of mention types (`MentionTypes`: by type name, the first by
// plugin name, a second reported), people and agents as the first type, the composer's `@` (a `ComposerParts` entry
// completing every mention type), and its texts. `collectedByKey` is the things layer's compose of collected
// registries, imported from its file as `/v1` doesn't export it (the same rule for every collected registry; exporting
// it is Mario's to decide).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { composerPart, ForumIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { collectedByKey } from "../things/collect.ts";
import { type MentionTypeEntry, MentionTypes } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { partyPage } from "./party-web.tsx";
import { mentionsPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	pluginTitle(self, { plugin: mentionsPlugin.name, title: messages.message("plugin"), Icon: ForumIcon });
	host.serve(MentionTypes, {
		compose: (table, { report }) => collectedByKey<MentionTypeEntry>(table, (entry) => entry.type.name, report),
	});
	partyPage(self);
	composerPart(self, {
		slot: "suggestions",
		part: mentionsPlugin.id("at"),
		trigger: { character: "@" },
		completes: { kind: "mentions", types: "all" },
	});
	self.contribute(Translations, messages.translations);
});
