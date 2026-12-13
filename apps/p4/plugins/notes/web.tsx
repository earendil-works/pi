// The notes plugin's web facet (target §5): the kind's page entry (its title and icon, its one view, its Settings
// part), its notebooks as mentions (`@` in a composer), the plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { thingMention } from "@earendil-works/p4/v1/web/mentions";
import { NotesKind, NotesView } from "./contract.ts";
import { messages } from "./messages.ts";
import { NotesSettings } from "./notes-settings.tsx";
import { NOTES_READ, NotesScreen } from "./notes-view.tsx";
import { notesPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: notesPlugin.name, title: messages.message("plugin"), icon: DescriptionIcon });
	thingPage(self, NotesKind, {
		title: messages.message("kindTitle"),
		icon: DescriptionIcon,
		views: [
			{
				id: NotesView,
				title: messages.message("view"),
				area: "main",
				component: NotesScreen,
				read: NOTES_READ,
			},
		],
		settings: { component: NotesSettings },
	});
	thingMention(self, NotesKind, { title: messages.message("kindTitle"), icon: DescriptionIcon });
	self.contribute(Translations, messages.translations);
});
