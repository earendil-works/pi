// The notes plugin's web facet (target §5): the kind's page entry (its title and icon, its one view, its Settings
// part), its notebooks as mentions (`@` in a composer), the plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, pluginTitle, thingMention, thingPage } from "@earendil-works/p4/v1/web";
import { NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { NotesSettings } from "./notes-settings.tsx";
import { NotesView } from "./notes-view.tsx";
import { notesPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: notesPlugin.name, title: messages.message("plugin"), Icon: DescriptionIcon });
	thingPage(self, NotesKind, {
		title: messages.message("kindTitle"),
		Icon: DescriptionIcon,
		views: [
			{
				view: notesPlugin.view("notes"),
				title: messages.message("view"),
				area: "main",
				View: NotesView,
				follow: ["list"],
			},
		],
		Settings: NotesSettings,
	});
	thingMention(self, NotesKind, { title: messages.message("kindTitle"), Icon: DescriptionIcon });
	self.contribute(Translations, messages.translations);
});
