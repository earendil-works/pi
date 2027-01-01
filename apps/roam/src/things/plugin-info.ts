// What every signed-in person may see of the plugins (target §21, "Plugins"): one plugin's manifest by its name, and
// the names of the plugins that are off. Data only: every host imports it.

import { arr, nul, obj, PluginName, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
// From its module: `/v1`'s index evaluates this file before its own export of the manifest's schemas.
import { type PluginManifestV2, PluginOrigin } from "../api/v1/shared/plugin-manifest.ts";
import { thingsPlugin } from "./plugin.ts";

/** The display fields' schemas, shared by `PluginManifestFields` and `PluginInfoRow`. */
const DISPLAY_FIELDS = {
	name: PluginName,
	version: str(),
	title: str(),
	description: str(),
	icon: union([str(), nul()]),
};

/** A manifest's display fields, each bounded by the manifest's rules: what list rows carry (no `requires`, no `default`). */
export const PluginManifestFields = obj(DISPLAY_FIELDS);

/** A manifest's display fields (see `PluginManifestFields`). */
export type PluginManifestFields = Static<typeof PluginManifestFields>;

/** What everyone may see of a plugin: its manifest's display fields and where it comes from. */
export const PluginInfoRow = obj({ ...DISPLAY_FIELDS, origin: PluginOrigin });

/** What everyone may see of a plugin (see `PluginInfoRow`). */
export type PluginInfoRow = Static<typeof PluginInfoRow>;

/** `manifest`'s display fields (see `PluginManifestFields`): what a row or an answer carries of it. */
export function manifestFields(manifest: PluginManifestV2): PluginManifestFields {
	const { name, version, title, description, icon } = manifest;
	return { name, version, title, description, icon };
}

/**
 * Plugin `name` as every signed-in person sees it (`null`: no chosen plugin of that name now). The add sheet's headings
 * and the people lists' "Managed by" hold the plugins they show, so no answer grows with the number of plugins.
 */
export const PluginInfo = thingsPlugin.remote("plugin-info", {
	version: 1,
	params: { name: PluginName },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { info: union([nul(), PluginInfoRow]) },
});

/**
 * The names of the plugins that are off, for every signed-in person (each page's reporters stay quiet about them).
 * Plugin names are no secret: the page's scripts list every loaded plugin.
 */
export const OffPlugins = thingsPlugin.remote("off-plugins", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { names: arr(PluginName) },
});
