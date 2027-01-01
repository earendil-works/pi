// A plugin's manifest (`plugin.json`) as the base reads it, its bounds, where a plugin comes from, and a plugin's text
// file as read (target §21, "Plugins"). Browser-safe: plain schemas and constants, no Node module; the reader is the
// base's `src/plugin-manifest.ts`.

import { arr, int, lit, nul, obj, oneOf, opt, type Static, str, union } from "@earendil-works/chord";
import { PluginName } from "./ids.ts";
import { pluginNameMax } from "./plugin.ts";

/** What every manifest says. */
const MANIFEST = {
	name: PluginName,
	version: str(),
	title: str(),
	description: str(),
	// A name of Pi Roam's icon set, or null (none, or an unknown name: a warning).
	icon: union([str(), nul()]),
	requires: arr(PluginName),
};

/** A plugin's manifest as 1.12.0 released it, which plugins may store: never changed. What came since: `PluginManifestV2`. */
export const PluginManifest = obj({ ...MANIFEST, default: oneOf("on", "off") });

/** A plugin's manifest as 1.12.0 released it (see `PluginManifestV2`). */
export type PluginManifest = Static<typeof PluginManifest>;

/** A plugin's manifest as the base read it (`plugin.json`): defaults applied, a shipped plugin's version Pi Roam's. */
export const PluginManifestV2 = obj({
	...MANIFEST,
	// Where plugins of `requires` come from, in the file's order; absent when it says none. `source` is the request an
	// install fetches (npm or git), `atLeast` the lowest version (of its manifest) that will do.
	requiresFrom: opt(arr(obj({ plugin: PluginName, source: str(), atLeast: opt(str()) }))),
	default: oneOf("on", "off"),
});

/** A plugin's manifest (see `PluginManifestV2`). */
export type PluginManifestV2 = Static<typeof PluginManifestV2>;

/**
 * The manifest's bounds: the file (and the maker beside it) 16 KiB, read before anything is trusted, for every folder of
 * every root; a name 128 characters (every name a plugin makes is `<name>.<short>`, and a view id is at most 256); a
 * title 200 (a thing's name bound: titles sit in the same rows and headings); a description 600 (the agents' docs list's
 * summary of the plugin); a version 256 (npm's semver bound). One definition for the base's reader and the scaffold's
 * check. A manifest past one is refused, never cut.
 */
export const MANIFEST_BOUNDS = {
	file: 16_384,
	name: pluginNameMax(),
	title: 200,
	description: 600,
	version: 256,
} as const;

/** Where a plugin comes from: by the root Pi Roam found it in, never by its file. */
export const PluginOrigin = oneOf("earendil", "installed", "yours");

/** Where a plugin comes from (see `PluginOrigin`). */
export type PluginOrigin = Static<typeof PluginOrigin>;

/** Why a plugin's file isn't shown: too large, not UTF-8 text, not a regular file, outside its folder, unreadable. */
export const UnshownWhy = oneOf("too_large", "not_utf8", "not_a_file", "outside", "unreadable");

/** Why a plugin's file isn't shown (see `UnshownWhy`). */
export type UnshownWhy = Static<typeof UnshownWhy>;

/** A plugin's text file as read: none there, its text, or present but not shown, and why (its size where known). */
export const PluginText = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("text"), text: str() }),
	obj({ kind: lit("unshown"), why: UnshownWhy, bytes: union([int(), nul()]) }),
]);

/** A plugin's text file as read (see `PluginText`). */
export type PluginText = Static<typeof PluginText>;
