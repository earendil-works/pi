// The things layer on the page, a core facet of the base's page (`thingsPageFacet`): two page holds, the install's
// default app (`DefaultApp`, held for the page's life, so home reads it without a fetch) and the page's view host
// bound to what the page shows (`PageHostBinding`); and its registries (no component, so a Node test loads them on a
// host of its own): the registries every kind's plugin contributes to (`pi.things.pages`,
// each kind's page entry; `pi.things.workspace-pages`, each workspace kind's;
// `pi.things.plugin-titles`, the add dialog's headings; `pi.things.interface-headings`
// and `pi.things.interface-views`, each plugin's per interface; `pi.things.page-holds`,
// the page's holds; `pi.things.apps`, every app; `pi.things.recommended`, what "+ New" puts first, by place kind), its
// own texts, its heading and the look of its workspace kind, Pi.

import { defineFacet, type FacetHost, type FacetSelf, type P4Principal, Translations } from "@earendil-works/p4/v1";
import { FolderIcon, useHeld } from "@earendil-works/p4/v1/web";
import { serveApps } from "./apps.ts";
import { collectedByKey, collectedByPlugin } from "./collect.ts";
import { DefaultApp } from "./default-app.ts";
import { byKind, MakeElsewhere } from "./make-elsewhere.ts";
import { messages } from "./messages.ts";
import { MoveOptions } from "./move-options.ts";
import { pageHold, servePageHolds } from "./page-holds.ts";
import { PageHostBinding } from "./page-view.ts";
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
import { Pi } from "./workspace.ts";

/** The things layer on the page, a core facet of the base's page: its registries, texts and Pi's look. */
export const thingsPageFacet = defineFacet((host, self) => {
	servePageRegistries(host, self);
	pageHold(self, DefaultAppHold);
	pageHold(self, PageHostBinding);
});

/**
 * The install's default app, held for the page's life (home's pick, the switcher's owner item): it reads nothing
 * itself, so its value's changes render only the components that read it.
 */
function DefaultAppHold(): null {
	useHeld(DefaultApp, {}, NO_READ);
	return null;
}

/** Serves the page registries on `host` and contributes the things layer's own entries and texts through `self`. */
export function servePageRegistries(host: FacetHost<P4Principal>, self: FacetSelf): void {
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
	pluginTitle(self, { plugin: thingsPlugin.name, title: messages.message("workspaces"), Icon: FolderIcon });
	workspacePage(self, Pi, { title: messages.message("root"), Icon: FolderIcon });
	self.contribute(Translations, messages.translations);
}

/** Nothing read: a hold kept for its readers. */
const NO_READ = [] as const;
