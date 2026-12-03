// The things plugin's page registries, the part of its web facet (`web.tsx`) that holds no component, so a Node test
// loads it on a host of its own: the registries every kind's plugin contributes to (`things.pages`, each kind's page
// entry; `things.workspace-pages`, each workspace kind's; `things.plugin-titles`, the add dialog's headings;
// `things.interface-headings` and `things.interface-views`, each plugin's per interface; `things.page-holds`, the
// page's holds; `things.apps`, every app), its own texts, its heading and the look of its workspace kinds (Pi and a
// plain workspace).

import { type FacetHost, type FacetSelf, type P4Principal, Translations } from "@earendil-works/p4/v1";
import { FolderIcon } from "@earendil-works/p4/v1/web";
import { serveApps } from "./apps.ts";
import { collectedByKey, collectedByPlugin } from "./collect.ts";
import { messages } from "./messages.ts";
import { servePageHolds } from "./page-holds.ts";
import { page } from "./page-messages.ts";
import {
	InterfaceHeadings,
	InterfaceViews,
	PluginTitles,
	pluginTitle,
	ThingPages,
	WorkspacePages,
	workspacePage,
} from "./thing-page.ts";
import { serveViewRegistries } from "./views.ts";
import { Pi, Plain } from "./workspace.ts";

/** Serves the page registries on `host` and contributes the things plugin's own entries and texts through `self`. */
export function servePageRegistries(host: FacetHost<P4Principal>, self: FacetSelf): void {
	host.serve(ThingPages, {
		compose: (table, { report }) => collectedByKey(table, (page) => page.kind, report),
	});
	// One title per plugin: a facet contributes its own once.
	host.serve(PluginTitles, { compose: (table) => new Map(table.map((item) => [item.plugin, item])) });
	host.serve(WorkspacePages, {
		compose: (table, { report }) => collectedByKey(table, (page) => page.kind, report),
	});
	host.serve(InterfaceHeadings, {
		compose: (table, { report }) => collectedByPlugin(table, (heading) => heading.interface.name, report),
	});
	host.serve(InterfaceViews, {
		compose: (table, { report }) => collectedByPlugin(table, (views) => views.interface.name, report),
	});
	serveViewRegistries(host);
	serveApps(host);
	servePageHolds(host);
	pluginTitle(self, { title: messages.message("workspaces"), Icon: FolderIcon });
	// Pi's own view is Super Admin, an all-workspace view, named by id, until it becomes a global app (ERNDL-1274).
	workspacePage(self, Pi, { title: messages.message("pi"), Icon: FolderIcon, views: [{ view: "things.admin" }] });
	workspacePage(self, Plain, { title: messages.message("plainWorkspace"), Icon: FolderIcon });
	self.contribute(Translations, [...messages.translations, ...page.translations]);
}
