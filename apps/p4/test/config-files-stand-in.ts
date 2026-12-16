// The declared config files on a test host that serves the base's runtime itself (`vault-world.ts`,
// `sessions-server.ts`): `ConfigFiles` composed as the base composes it (each name's declarers with their plugins, in
// table order), so a plugin that declares a file (the providers plugin's models.json) and follows it loads there.

import type { FacetHost, P4Principal, PluginPath } from "@earendil-works/p4/v1";
import { ConfigFiles, type ConfigFileToken } from "@earendil-works/p4/v1/server";

/** Serves `ConfigFiles` on `host` (see the file's head). */
export function serveConfigFiles(host: FacetHost<P4Principal>): void {
	host.serve(ConfigFiles, {
		compose: (table) => {
			const candidates = new Map<string, { readonly token: ConfigFileToken; readonly plugin: PluginPath }[]>();
			for (const { plugin, value } of table) {
				for (const token of value) {
					const declarers = candidates.get(token.name) ?? [];
					// Chord's registry rows name their plugin as text: its folder's path in its root.
					declarers.push({ token, plugin: plugin as PluginPath });
					candidates.set(token.name, declarers);
				}
			}
			return candidates;
		},
	});
}
