// The things layer on the page (`thingsPageFacet`): its page holds and the registries the kinds' plugins contribute to.
// The install's default app is held for the page's life, so home reads it without a fetch. The registries carry no
// component, so a Node test loads them on a host of its own.

import { defineFacet, type FacetHost, type FacetSelf, type P4Principal, Translations } from "@earendil-works/p4/v1";
import { FolderIcon, useHeld } from "@earendil-works/p4/v1/web";
import { NO_READ } from "../api/v1/web/access.ts";
import { serveApps } from "./apps.ts";
import { collectedByKey, collectedByPlugin } from "./collect.ts";
import { DefaultApp } from "./default-app.ts";
import { byKind, MakeElsewhere } from "./make-elsewhere.ts";
import { messages } from "./messages.ts";
import { serveModalRoutes } from "./modal-routes.ts";
import { MoveOptions } from "./move-options.ts";
import { pageHold, servePageHolds } from "./page-holds.ts";
import { PageHostBinding } from "./page-view.ts";
import { PiSettings, piSettingsOf } from "./pi-settings.ts";
import { byPlace, Recommended } from "./recommended.ts";
import { RequestViews } from "./request-forms.ts";
import { composePluginTexts, PluginTexts } from "./shown-plugins.ts";
import { InterfaceHeadings, ThingPages, WorkspacePages, workspacePage } from "./thing-page.ts";
import { serveViewRegistries } from "./views.ts";
import { Pi } from "./workspace.ts";

/** The things layer on the page, a core facet of the base's page: its registries, texts and Pi's look. */
export const thingsPageFacet = defineFacet((host, self) => {
	servePageRegistries(host, self);
	pageHold(self, DefaultAppHold);
	pageHold(self, PageHostBinding);
});

/**
 * The install's default app, held for the page's life (home's pick, Start app in Preferences): it reads nothing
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
	host.serve(PluginTexts, { compose: composePluginTexts });
	host.serve(MoveOptions, { compose: (table) => table.map(({ value }) => value) });
	host.serve(WorkspacePages, {
		compose: (table, { report }) => collectedByKey(table, (page) => page.kind, report),
	});
	host.serve(InterfaceHeadings, {
		compose: (table, { report }) => collectedByPlugin(table, (heading) => heading.interface.name, report),
	});
	host.serve(RequestViews, {
		compose: (table, { report }) => collectedByKey(table, (entry) => entry.type.name, report),
	});
	serveViewRegistries(host);
	serveApps(host);
	serveModalRoutes(host);
	servePageHolds(host);
	host.serve(Recommended, { compose: (table) => byPlace(table.flatMap(({ value }) => value)) });
	host.serve(MakeElsewhere, { compose: (table) => byKind(table.flatMap(({ value }) => value)) });
	host.serve(PiSettings, { compose: (table) => piSettingsOf(table.map(({ value }) => value)) });
	workspacePage(self, Pi, { title: messages.message("root"), icon: FolderIcon });
	self.contribute(Translations, messages.translations);
}
