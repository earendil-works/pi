// The things layer's `PluginInfo` on page stand-ins: the plugins a test names, as every signed-in person sees them,
// each by its name (`null` for any other name), so a list showing plugins by their manifests' titles draws them.

import { allow, constant, PluginInfo, type PluginInfoRow } from "@earendil-works/pi-roam/v1";
import type { StandIn } from "@earendil-works/pi-roam/v1/testing/page";

/** `PluginInfo` answering each of `plugins` by its name, any other name `null`. */
export function pluginInfoStandIn(plugins: readonly PluginInfoRow[]): StandIn {
	const byName = new Map(plugins.map((info) => [info.name as string, info]));
	return {
		serve: (host) =>
			host.serve(PluginInfo, ({ name }) => ({ info: constant(byName.get(name) ?? null) }), {
				admit: () => constant(allow({})),
			}),
	};
}

/** A plugin someone made, named `name` and titled `title`: what `pluginInfoStandIn` takes. */
export function infoOf(name: string, title: string): PluginInfoRow {
	return {
		name: name as PluginInfoRow["name"],
		version: "1.0.0",
		title,
		description: `The ${title} plugin.`,
		icon: null,
		origin: "yours",
	};
}
