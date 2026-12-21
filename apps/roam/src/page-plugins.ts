// `pi.page-plugins` (target §21, "Plugins"): where a page tells the server which plugins' web facets failed to
// load there. The base declares and serves it (`page-plugins-server.ts`) and its page entry calls it
// (`web/page-plugins.ts`); no plugin uses it. Data only: the page bundle imports it.

import { arr, method, nul, obj, remote } from "@earendil-works/chord";
import { FailedPlugin, Server } from "@earendil-works/pi-roam/v1";

/**
 * The owner's pages' reports of their plugins: `failed` names each plugin whose web facet failed to load in a page (its
 * script threw, or its default export was no facet), with its error's lines. Owners only (the lines reach the server's
 * log and the agents' apply answers).
 */
export const PagePlugins = remote("pi.page-plugins", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** Plugins that failed to load in the page just now (a load or a reload with new scripts). */
		failed: method(obj({ failed: arr(FailedPlugin) }), nul()),
	},
});
