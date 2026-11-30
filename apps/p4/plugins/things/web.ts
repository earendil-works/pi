// The things plugin's web facet: the page registries every kind's plugin contributes to (`things.pages`, each kind's
// page entry; `things.plugin-titles`, the add dialog's headings; the page's shared family-member registry), its own
// texts, its heading and the look of its workspace family members (Pi and a plain workspace). The views' host is
// ERNDL-1254's, the page's components ERNDL-1311's.

import { defineFacet, keyedEntries, Translations } from "@earendil-works/p4/v1";
import { FolderIcon } from "@earendil-works/p4/v1/web";
import { familyMembers, serveFamilyMembers } from "./family.ts";
import { messages } from "./messages.ts";
import { PluginTitles, pluginTitle, ThingPages } from "./thing-page.ts";
import { Pi, Plain, WorkspaceKind } from "./workspace.ts";

export default defineFacet((host, self) => {
	host.serve(ThingPages, {
		compose: (table, { report }) =>
			keyedEntries(table, (pages) => Object.fromEntries(pages.map((page) => [page.kind, page])), report),
	});
	// One title per plugin: a facet contributes its own once.
	host.serve(PluginTitles, { compose: (table) => new Map(table.map((item) => [item.plugin, item])) });
	serveFamilyMembers(host, "page");
	pluginTitle(self, { title: messages.message("workspaces"), Icon: FolderIcon });
	familyMembers(self, WorkspaceKind.familyMembers.page, [
		Pi.page({ title: messages.message("pi"), Icon: FolderIcon }),
		Plain.page({ title: messages.message("plainWorkspace"), Icon: FolderIcon }),
	]);
	self.contribute(Translations, messages.translations);
});
