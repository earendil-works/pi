// Failures as `@earendil-works/p4-control.plugins` and `p4 apply` show them: Chord's messages as Chord formats them (a
// failed build's `file:line:column: text` where esbuild located it, an evaluation or activation error's message), one
// line each. No coordinates are parsed out and none are invented.

import type { FailedPlugin, PluginFailure, PluginName } from "@earendil-works/p4/v1";

/** `error`'s message, a line each: an error's `message`, anything else as text. */
export function linesOf(error: unknown): string[] {
	return (error instanceof Error ? error.message : String(error)).split("\n");
}

/** A report's failed plugins, each with its error's lines. */
export function failedPlugins(failed: readonly PluginFailure[]): FailedPlugin[] {
	// Chord's report names a plugin it loaded: a plugin's name enters p4 here.
	return failed.map(({ plugin, error }) => ({ plugin: plugin as PluginName, lines: linesOf(error) }));
}
