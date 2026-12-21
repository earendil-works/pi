// Failures as `ControlPlugins`, `pi-roam apply` and the server's log show them: Chord's messages as Chord formats them,
// one line each. No coordinates are parsed out and none are invented. A thrown value comes from plugin code (a trust
// boundary): one that can't be shown is named by its type, so printing a failure never fails what reports it.

import { type FailedPlugin, isChordError, type PluginFailure, type PluginPath } from "@earendil-works/pi-roam/v1";

/**
 * `error` as printable lines: a Chord error by its code and message, any other error by its message, anything else as
 * text. A value that can't be read (no prototype, a throwing getter or conversion: what a plugin may throw) is
 * `[an unprintable <type>]`; the whole read, conversion and split is guarded, so it never throws.
 */
export function failureLines(error: unknown): string[] {
	try {
		if (isChordError(error)) return `${error.code}: ${error.message}`.split("\n");
		return String(error instanceof Error ? error.message : error).split("\n");
	} catch {
		return [`[an unprintable ${typeof error}]`];
	}
}

/** A report's failed plugins, each with its error's lines. */
export function failedPlugins(failed: readonly PluginFailure[]): FailedPlugin[] {
	// Chord's report names a plugin it loaded: a plugin's name enters Pi Roam here.
	return failed.map(({ plugin, error }) => ({ plugin: plugin as PluginPath, lines: failureLines(error) }));
}
