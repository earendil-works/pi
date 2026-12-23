// The owner's Plugins app in a page of its own on the real server, drawn at its address as the page root draws it, for its
// component tests: registered from its source, as the chrome registers it, with German titles of acme's plugins.

import type { PluginName, PluginPath } from "@earendil-works/pi-roam/v1";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { appView, PageView, PluginTexts, ShapesIcon, usePageView } from "@earendil-works/pi-roam/v1/web";
import { PluginsApp } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { PluginsAppView } from "../plugins-page.tsx";
import { type PluginId, pluginsPath, pluginsRoute } from "../plugins-route.ts";

/** The list's address. */
export const LIST = pluginsPath({ kind: "list" });

/** The plugin that says it is `name`, as an address names it. */
export const pluginNamed = (name: string): PluginId => ({ kind: "plugin", name: name as PluginName });

/** The plugin folder `path`, as an address names one that holds no name, or (`shadowed`) one another copy shadows. */
export const folderOf = (path: string, kind: "folder" | "shadowed" = "folder"): PluginId => ({
	kind,
	path: path as PluginPath,
});

/** The address of the view of plugin `id`, or of its topic `topic`. */
export const viewAt = (id: PluginId, topic?: string): string =>
	pluginsPath(topic === undefined ? { kind: "view", id } : { kind: "topic", id, topic });

/** The page drawing the address, as the page root does. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The app at `address` (the list), read by the Pi's owner unless said. */
export async function pluginsApp({
	address = LIST,
	as = "owner",
	...options
}: Pick<ComponentPageOptions, "viewport" | "as" | "language" | "expectErrors"> & {
	readonly address?: string;
} = {}): Promise<ComponentPage> {
	const page = await componentPage({
		as,
		address,
		// German texts of the page's own words and of the built-ins, for a reader asking for German.
		builtIns: ["things", "translations"],
		facets: [
			{
				name: "plugins-app",
				facet: defineFacet((_host, self) =>
					appView(self, {
						id: PluginsApp,
						title: messages.message("plugins"),
						icon: ShapesIcon,
						component: PluginsAppView,
						route: pluginsRoute,
						listed: false,
					}),
				),
			},
			{
				name: "acme-de",
				facet: defineFacet((_host, self) =>
					self.contribute(PluginTexts, [
						{
							locale: "de",
							plugins: { "acme.polls": { title: "Umfragen" }, "acme.folders": { title: "Ordner" } },
						},
					]),
				),
			},
		],
		...options,
	});
	page.render(<Page />);
	return page;
}

/** The page's calls of `methods` on the owner's plugins, in order: each its method and first argument. */
export const callsOf = (page: ComponentPage, ...methods: readonly string[]) =>
	page.calls.log.flatMap(({ contract, method, args }) =>
		contract === ControlPlugins.name && methods.includes(method) ? [{ method, args: args[0] }] : [],
	);
