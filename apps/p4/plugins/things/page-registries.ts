// The things plugin's page registries, the part of its web facet (`web.tsx`) that holds no component, so a Node test
// loads it on a host of its own: the registries every kind's plugin contributes to (`pi.things.pages`,
// each kind's page entry; `pi.things.workspace-pages`, each workspace kind's;
// `pi.things.plugin-titles`, the add dialog's headings; `pi.things.interface-headings`
// and `pi.things.interface-views`, each plugin's per interface; `pi.things.page-holds`,
// the page's holds; `pi.things.apps`, every app; `pi.things.recommended`, what "+ New" puts first, by place kind), its
// own texts, its heading, the look of its workspace kinds (Pi and a plain workspace) and its recommendations.

import { type FacetHost, type FacetSelf, type P4Principal, Translations } from "@earendil-works/p4/v1";
import { FolderIcon } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { serveApps } from "./apps.ts";
import { collectedByKey, collectedByPlugin } from "./collect.ts";
import type { MakeProps } from "./hooks.ts";
import { byKind, MakeElsewhere } from "./make-elsewhere.ts";
import { messages } from "./messages.ts";
import { MoveOptions } from "./move-options.ts";
import { servePageHolds } from "./page-holds.ts";
import { page } from "./page-messages.ts";
import { PiSettings, piSettingsOf } from "./pi-settings.ts";
import { thingsPlugin } from "./plugin.ts";
import { byPlace, Recommended } from "./recommended.ts";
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

/**
 * Serves the page registries on `host` and contributes the things plugin's own entries and texts through `self`; a
 * plain workspace's make form is `PlainMake` (`plain-make.tsx`: the web facet passes it, a Node test loads no `.tsx`).
 */
export function servePageRegistries(
	host: FacetHost<P4Principal>,
	self: FacetSelf,
	PlainMake: ComponentType<MakeProps<{ readonly private?: boolean }>>,
): void {
	host.serve(ThingPages, {
		compose: (table, { report }) => collectedByKey(table, (page) => page.kind, report),
	});
	// One title per plugin name, as the plugin declares it.
	host.serve(PluginTitles, { compose: (table) => new Map(table.map(({ value }) => [value.plugin, value])) });
	host.serve(MoveOptions, { compose: (table) => table.map(({ value }) => value) });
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
	host.serve(Recommended, { compose: (table) => byPlace(table.flatMap(({ value }) => value)) });
	host.serve(MakeElsewhere, { compose: (table) => byKind(table.flatMap(({ value }) => value)) });
	host.serve(PiSettings, { compose: (table) => piSettingsOf(table.map(({ value }) => value)) });
	// Places below places: a plain workspace first at Pi and in a plain workspace.
	self.contribute(Recommended, [
		{ place: Pi, kinds: [Plain] },
		{ place: Plain, kinds: [Plain] },
	]);
	pluginTitle(self, { plugin: thingsPlugin.name, title: messages.message("workspaces"), Icon: FolderIcon });
	workspacePage(self, Pi, { title: messages.message("root"), Icon: FolderIcon });
	workspacePage(self, Plain, { title: messages.message("plainWorkspace"), Icon: FolderIcon, Make: PlainMake });
	self.contribute(Translations, [...messages.translations, ...page.translations]);
}
