// The base's plugin state as data (target §21): what the base records of each apply (`ApplyRecord`), what fails now on
// each host that runs (`HostFailures`), what the last discovery found (`PluginRow`, `ProblemRow`) and the plugins'
// marks (`PluginMarks`). The base keeps them (`ServerRuntime.plugins`, read-only for server code); the control plugin's
// `pi.control.plugins` shows them to the owner.

import { arr, bool, int, lit, nul, obj, oneOf, type Static, str, union } from "@earendil-works/chord";
import { EpochMs, PluginPath, SessionId } from "./ids.ts";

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
