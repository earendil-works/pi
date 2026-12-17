// Config files' layers, their states' generations, where a layer's values come from, and what is wrong with a source
// (target §28): the names every host shares (the policy's layer of a kept thing, a switch's lock, a report).
// Browser-safe.

import { int, lit, obj, oneOf, opt, type Static, str, union } from "@earendil-works/chord";

/** A config layer, strongest first: the machine's device policy, the organization (later), the Pi's own file. */
export type ConfigLayer = "admin" | "organization" | "pi";

/** A config layer (see the type); nothing produces `"organization"` until the organization's document is read. */
export const ConfigLayer = oneOf("admin", "organization", "pi");

/** A config file's published states, numbered from one process-wide sequence: a later state has a higher number. */
export type ConfigGeneration = number;

/** The layers, strongest first. */
export const CONFIG_LAYERS: readonly ConfigLayer[] = ["admin", "organization", "pi"];

/**
 * Where a layer's value came from: a file (its path as found: `pi-roam config` shows where its chain of links ends),
 * macOS's managed preferences, or Windows' registry.
 */
export const ConfigSource = union([
	obj({ kind: lit("file"), path: str() }),
	obj({ kind: lit("managed-preferences"), domain: str(), plist: str(), key: lit("Policy") }),
	obj({ kind: lit("registry"), key: str(), value: lit("Policy") }),
]);

/** Where a layer's value came from (see the schema). */
export type ConfigSource = Static<typeof ConfigSource>;

/** A source as a line names it: its path, or the OS store's place. */
export function configSourceText(source: ConfigSource): string {
	switch (source.kind) {
		case "file":
			return source.path;
		case "managed-preferences":
			return `the managed preferences ${source.domain}`;
		case "registry":
			return source.key;
	}
}

/**
 * What is wrong with a source, where, and what was done about it, in words free of values: the layer and source, a
 * JSON pointer into its value (`at`) or the line and column of a syntax error, its kind, the text, and whether the
 * source's last good value applies, the source is left out, or the layer is held.
 */
export const ConfigProblem = obj({
	layer: ConfigLayer,
	source: ConfigSource,
	at: opt(str()),
	line: opt(int()),
	column: opt(int()),
	kind: oneOf("unreadable", "syntax", "schema", "ownership", "watching"),
	text: str(),
	applied: oneOf("last-good", "left-out", "held"),
});

/** What is wrong with a source (see the schema). */
export type ConfigProblem = Static<typeof ConfigProblem>;
