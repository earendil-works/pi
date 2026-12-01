// The things plugin's web facet: the page registries every kind's plugin contributes to (`things.pages`, each kind's
// page entry; `things.workspace-pages`, each workspace kind's; `things.plugin-titles`, the add dialog's headings), its
// own texts, its heading and the look of its workspace kinds (Pi and a plain workspace). The views' host is
// ERNDL-1254's, the page's components ERNDL-1311's.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { FolderIcon } from "@earendil-works/p4/v1/web";
import { collectedByKey } from "./collect.ts";
import { messages } from "./messages.ts";
import { PluginTitles, pluginTitle, ThingPages, WorkspacePages, workspacePage } from "./thing-page.ts";
import { Pi, Plain } from "./workspace.ts";

export default defineFacet((host, self) => {
	host.serve(ThingPages, {
		compose: (table, { report }) => collectedByKey(table, (page) => page.kind, report),
	});
	// One title per plugin: a facet contributes its own once.
	host.serve(PluginTitles, { compose: (table) => new Map(table.map((item) => [item.plugin, item])) });
	host.serve(WorkspacePages, {
		compose: (table, { report }) => collectedByKey(table, (page) => page.kind, report),
	});
	pluginTitle(self, { title: messages.message("workspaces"), Icon: FolderIcon });
	workspacePage(self, Pi, { title: messages.message("pi"), Icon: FolderIcon });
	workspacePage(self, Plain, { title: messages.message("plainWorkspace"), Icon: FolderIcon });
	self.contribute(Translations, messages.translations);
});
