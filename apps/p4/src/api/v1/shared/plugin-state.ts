// The base's plugin state as data (target §21), which the control plugin shows to the owner.
// The base keeps it (`ServerRuntime.plugins`); server code only reads it.

import { arr, type Brand, bool, int, lit, nul, obj, oneOf, type Static, str, union } from "@earendil-works/chord";
import { EpochMs, PluginName, PluginPath, SessionId } from "./ids.ts";

/**
 * One plugin's failure on one host: Chord's message as Chord formats it (`file:line:column: text` where located), a
 * line each; a failure to load in an owner's page is what the plugin threw there, its first line starting
 * `failed to load in a page: `.
 */
export const FailedPlugin = obj({ plugin: PluginPath, lines: arr(str()) });

/** One plugin's failure on one host (see `FailedPlugin`). */
export type FailedPlugin = Static<typeof FailedPlugin>;

/**
 * What one host of an apply did: reloaded (the plugins whose new code failed there; the page's step also lists the
 * plugins that failed to load in the owner's pages, reported since and not published anew by it), stopped during it,
 * or failed.
 */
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
 * A host that runs (the server; the page once its first set is published or an owner's page reported a plugin failing
 * to load; each running worker by its session), with the plugins failing there now (empty when none): what that host
 * last reported, each report its complete list against the set it was told to run (its start's, then each apply
 * step's), the latest replacing the one before. The page's entry also holds the plugins that failed to load in the
 * owner's pages, each kept until an apply's page step publishes that plugin anew (a plugin whose build fails shows
 * that failure alone meanwhile).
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

/** A plugin by its declared name, on or off: a stored switch and a request's entry. */
export const PluginOnOff = obj({ plugin: PluginName, on: bool() });

/** A plugin by its declared name, on or off (see `PluginOnOff`). */
export type PluginOnOff = Static<typeof PluginOnOff>;

/** A plugin source's key: the repository it names, without transport, account or what it asks for. */
export type PluginSourceKey = Brand<string, "pi.plugin-source">;

/** A plugin source's key (see the type). */
export const PluginSourceKey = str<PluginSourceKey>();

/** What a plugin source resolved to: the exact thing installed (an npm version, a git commit, a folder). */
export const Artifact = union([
	obj({ kind: lit("npm"), name: str(), version: str() }),
	obj({
		kind: lit("git"),
		url: str(),
		ref: union([
			obj({ kind: lit("branch"), name: str() }),
			obj({ kind: lit("tag"), name: str() }),
			obj({ kind: lit("head") }),
			obj({ kind: lit("commit") }),
		]),
		commit: str(),
	}),
	obj({ kind: lit("dir"), path: str() }),
]);

/** What a plugin source resolved to (see `Artifact`). */
export type Artifact = Static<typeof Artifact>;
