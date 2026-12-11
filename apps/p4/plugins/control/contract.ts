// The control plugin's contract (`@earendil-works/p4/v1/control`): the owner's live view of plugins and Apply
// (`pi.control.plugins`, target §21): what every plugin is, what is changed, what fails now on each host that runs, the
// last apply as the base recorded it (history), and `apply()`. Data only: the base's plugin state (`/v1`'s
// `ApplyRecord`, `HostFailures`, `PluginRow`, ...) shown to the owner. The chrome's Plugins chip and Plugins page hold
// it, and read a plugin's state with `failingPlugins` and `pluginState`, so the one rule (failed wins over changed; a
// failure counts only while it is a running host's current one) is written once.

import {
	ApplyRecord,
	arr,
	bool,
	evolve,
	HostFailures,
	int,
	method,
	nul,
	obj,
	PluginMarks,
	type PluginPath,
	PluginRow,
	ProblemRow,
	Server,
	union,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { controlPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * `pi.control.plugins` version 1: the live view and `apply()`, before Restart (see `ControlPlugins`); what a page from
 * before the restart holds. Exported for the plugin's own old-store tests.
 */
export const ControlPluginsV1 = controlPlugin.remote("plugins", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: {
		plugins: whileFollowed(arr(PluginRow)),
		problems: whileFollowed(arr(ProblemRow)),
		marks: PluginMarks,
		failures: arr(HostFailures),
		lastApply: union([nul(), ApplyRecord]),
	},
	methods: {
		/** Builds the changed plugins and rolls them out, as `p4 apply` does: the record's number. */
		apply: method(obj({}), obj({ seq: int() })),
	},
});

/**
 * The owner's live view of plugins, for the owner only (the things plugin's `admitOwner`): `plugins` and `problems`
 * are followed only while watched (a holder showing only a status never gets them); `failures` is each running host's
 * current failures, `lastApply` the last apply as recorded (history: a host it names may have restarted since);
 * `apply()` runs the base's one apply path and answers its record's number, the record itself arriving as `lastApply`.
 * Version 2 adds `supervised` (whether a supervisor runs the server, `ServerRuntime.supervised`) and `restart()`,
 * which restarts a supervised server once it answered (refused `unavailable` on a server no supervisor would start
 * again); the server serves version 1 too, so a page still open from before a restart binds until it reloads.
 */
export const ControlPlugins = evolve(ControlPluginsV1, (e) =>
	e.addState("supervised", bool()).addMethod("restart", obj({}), obj({})),
);

/**
 * The plugins failing now on some host that runs (`pi.control.plugins`' `failures`); the last apply is
 * not read.
 */
export function failingPlugins(failures: readonly HostFailures[]): ReadonlySet<PluginPath> {
	const failing = new Set<PluginPath>();
	for (const { failed } of failures) for (const { plugin } of failed) failing.add(plugin);
	return failing;
}

/** A plugin's state on the owner's Plugins tab: the first that applies (see `pluginState`). */
export type PluginState =
	| { readonly kind: "needs_install" }
	| { readonly kind: "failed"; readonly changedSince: boolean }
	| { readonly kind: "changed" }
	| { readonly kind: "loaded" };

/**
 * Plugin `plugin`'s state, the first that applies: needs install (`marks.install`); failed (`failing`, from
 * `failingPlugins`), `changedSince` when it is also dirty (a failed build Chord keeps dirty is never shown as merely
 * changed); changed (`marks.dirty`); loaded.
 */
export function pluginState(plugin: PluginPath, marks: PluginMarks, failing: ReadonlySet<PluginPath>): PluginState {
	if (marks.install.includes(plugin)) return { kind: "needs_install" };
	const dirty = marks.dirty.includes(plugin);
	if (failing.has(plugin)) return { kind: "failed", changedSince: dirty };
	return dirty ? { kind: "changed" } : { kind: "loaded" };
}
