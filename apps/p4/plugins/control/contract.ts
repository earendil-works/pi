// The owner's live view of plugins and Apply (`pi.control.plugins`, target §21): what every plugin is,
// what is changed, what fails now on each host that runs, the last apply as the base recorded it (history), and
// `apply()`. Data only, promised through `/v1`: the chrome's Plugins chip and Plugins page hold it, and
// read a plugin's state with `failingPlugins` and `pluginState`, so the one rule (failed wins over changed; a failure
// counts only while it is a running host's current one) is written once.

import {
	arr,
	bool,
	EpochMs,
	evolve,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	PluginPath,
	Server,
	SessionId,
	type Static,
	str,
	union,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { controlPlugin } from "./plugin.ts";

/**
 * One plugin's failure on one host: Chord's message as Chord formats it (`file:line:column: text` where located), a
 * line each.
 */
export const FailedPlugin = obj({ plugin: PluginPath, lines: arr(str()) });

/** One plugin's failure on one host (see `FailedPlugin`). */
export type FailedPlugin = Static<typeof FailedPlugin>;

/** What one host of an apply did: reloaded (the plugins whose new code failed there), stopped during it, or failed. */
export const AppliedHost = union([
	obj({ kind: lit("reloaded"), host: str(), failed: arr(FailedPlugin) }),
	obj({ kind: lit("stopped"), host: str() }),
	obj({ kind: lit("failed"), host: str(), lines: arr(str()) }),
]);

/** What one host of an apply did (see `AppliedHost`). */
export type AppliedHost = Static<typeof AppliedHost>;

/** p4's bases: the page's base bundle, the server's own code, the session workers' base. */
export const ServerBase = oneOf("web", "server", "worker");

/** p4's bases (see `ServerBase`). */
export type ServerBase = Static<typeof ServerBase>;

/**
 * Whether an apply compared every base: one whose scan failed or passed its deadline is not compared (its edits go
 * unseen until a scan succeeds: the next apply tries again), as is the page's while its build runs past its deadline;
 * each named with why.
 */
export const BaseComparison = union([
	obj({ kind: lit("compared") }),
	obj({ kind: lit("not_compared"), failed: arr(obj({ base: ServerBase, error: str() })) }),
]);

/** Whether an apply compared every base (see `BaseComparison`). */
export type BaseComparison = Static<typeof BaseComparison>;

/**
 * One settled apply, as the base's one apply path records it (the Apply button, `p4 apply`, an agent's shell alike):
 * its number (rising across restarts), when it settled, each step's hosts (the server, each worker, the page's
 * publish), the step that stopped it, the base files that need a restart, and whether every base was compared.
 */
export const ApplyRecord = obj({
	seq: int(),
	appliedAt: EpochMs,
	steps: arr(obj({ name: str(), hosts: arr(AppliedHost) })),
	stopped: union([nul(), obj({ step: str(), lines: arr(str()) })]),
	restartNeeded: arr(str()),
	comparison: BaseComparison,
});

/** One settled apply (see `ApplyRecord`). */
export type ApplyRecord = Static<typeof ApplyRecord>;

/**
 * A host that runs, by a tagged identity: the base's server, its page, or a session's worker (a session may be named
 * `server`: it is still a session).
 */
export const RunningHost = union([
	obj({ kind: lit("server") }),
	obj({ kind: lit("web") }),
	obj({ kind: lit("session"), session: SessionId }),
]);

/** A host that runs (see `RunningHost`). */
export type RunningHost = Static<typeof RunningHost>;

/**
 * A host that runs (the server; the page once its first set is published; each running worker by its session),
 * with the plugins failing there now (empty when none): exactly what that host last reported, each report its complete
 * list against the set it was told to run (its start's, then each apply step's), the latest replacing the one before.
 */
export const HostFailures = obj({ host: RunningHost, failed: arr(FailedPlugin) });

/** A host that runs, with its failures (see `HostFailures`). */
export type HostFailures = Static<typeof HostFailures>;

/** A plugin the last discovery found: its name, the real path of its root, its facet kinds (sorted). */
export const PluginRow = obj({ plugin: PluginPath, root: str(), facets: arr(str()) });

/** A plugin the last discovery found (see `PluginRow`). */
export type PluginRow = Static<typeof PluginRow>;

/** A path discovery reported (not a plugin, or a plugin left out), its root, and why. */
export const ProblemRow = obj({ path: str(), root: str(), error: str() });

/** A path discovery reported (see `ProblemRow`). */
export type ProblemRow = Static<typeof ProblemRow>;

/** The plugins' marks: to rebuild, to install, whether to discover again, the base files that differ from what runs. */
export const PluginMarks = obj({ dirty: arr(PluginPath), install: arr(PluginPath), set: bool(), base: arr(str()) });

/** The plugins' marks (see `PluginMarks`). */
export type PluginMarks = Static<typeof PluginMarks>;

/**
 * `pi.control.plugins` version 1: the live view and `apply()`, before Restart (see `ControlPlugins`); what a page from
 * before the restart holds. Not in `/v1`.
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
