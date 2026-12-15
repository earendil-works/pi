// Failures as `ControlPlugins` and `p4 apply` show them: Chord's messages as Chord formats them, one line each.
// No coordinates are parsed out and none are invented. A thrown value comes from plugin code (a trust boundary): one
// that can't be shown is named by its type.

import type { FailedPlugin, PluginFailure, PluginPath } from "@earendil-works/p4/v1";

/**
 * `error`'s message, a line each: an error's `message`, anything else as text. A value that can't be shown (no
 * prototype, a throwing getter or conversion: what a plugin may throw) is named by its type alone, so formatting one
 * failure never throws past it.
 */
export function linesOf(error: unknown): string[] {
	return messageOf(error).split("\n");
}

/** `error`'s message as `linesOf` reads it (see there). */
function messageOf(error: unknown): string {
	try {
		return String(error instanceof Error ? error.message : error);
	} catch {
		return `a thrown ${typeof error} that can't be shown`;
	}
}

/** A report's failed plugins, each with its error's lines. */
export function failedPlugins(failed: readonly PluginFailure[]): FailedPlugin[] {
	// Chord's report names a plugin it loaded: a plugin's name enters p4 here.
	return failed.map(({ plugin, error }) => ({ plugin: plugin as PluginPath, lines: linesOf(error) }));
}
