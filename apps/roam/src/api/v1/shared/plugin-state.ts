// The base's plugin state as data (target §21), which the control plugin shows to the owner.
// The base keeps it (`ServerRuntime.plugins`); server code only reads it.

import {
	arr,
	type Brand,
	bool,
	int,
	lit,
	nul,
	obj,
	oneOf,
	opt,
	type Schema,
	type Static,
	str,
	union,
} from "@earendil-works/chord";
import { ConfigSource } from "./config-layer.ts";
import { EpochMs, PluginName, PluginPath, SessionId } from "./ids.ts";
import { PluginManifest, PluginManifestV2, PluginOrigin } from "./plugin-manifest.ts";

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
 * or failed (its lines; the page's step fails "base code changed: restart first", then the page base's changed files,
 * while one changed, publishing nothing).
 */
export const AppliedHost = union([
	obj({ kind: lit("reloaded"), host: str(), failed: arr(FailedPlugin) }),
	obj({ kind: lit("stopped"), host: str() }),
	obj({ kind: lit("failed"), host: str(), lines: arr(str()) }),
]);

/** What one host of an apply did (see `AppliedHost`). */
export type AppliedHost = Static<typeof AppliedHost>;

/** Pi Roam's bases: the page's base bundle, the server's own code, the session workers' base. */
export const ServerBase = oneOf("web", "server", "worker");

/** Pi Roam's bases (see `ServerBase`). */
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

/** A plugin source's key: the repository it names, without transport, account or what it asks for. */
export type PluginSourceKey = Brand<string, "pi.plugin-source">;

/** A plugin source's key (see the type). */
export const PluginSourceKey = str<PluginSourceKey>();

/**
 * What a targeted apply rolled out (an apply without one is Apply: every pending edit), named by the change that
 * started it: the plugins a switch or a `pi.json` change owes, the plugin sources a publication owes, the plugins of one
 * row's "Check again". The rollout takes everything owed then, of either kind: a switch's rollout also ships the
 * sources still owed, a publication's the plugins still owed, which its scope doesn't name.
 */
export const ApplyScope = union([
	obj({ kind: lit("switch"), plugins: arr(PluginName) }),
	obj({ kind: lit("config"), plugins: arr(PluginName) }),
	obj({ kind: lit("source"), sources: arr(PluginSourceKey) }),
	obj({ kind: lit("recheck"), plugins: arr(PluginName) }),
]);

/** What a targeted apply rolled out (see `ApplyScope`). */
export type ApplyScope = Static<typeof ApplyScope>;

/**
 * One settled apply, as the base's one apply path records it (the Apply button, `pi-roam apply`, an agent's shell
 * alike): its number (rising across restarts), when it settled, each step's hosts (the server, each worker, the page's
 * publish) and `unreported`, the plugins whose build for the step's kinds failed that no host of it reported (no host
 * ran to load them: the `workers` step while no session's worker runs; absent when none, so a failure shows once, on
 * the host that reported it), the step that stopped it, the base files that need a restart, whether every base was
 * compared, what it rolled out when it was targeted (`scope`; absent: Apply, every pending edit; a record from before
 * scopes reads so), and the folder plugins' installs Apply left marked (`installs`, by Chord name: `waiting` for the
 * author's `npm install`, which npm's lockfiles don't show yet; `restart`, which only a restart of Pi loads, their
 * install top listing `chord.external` packages; absent for a targeted apply, which accepts no install).
 */
export const ApplyRecord = obj({
	seq: int(),
	appliedAt: EpochMs,
	steps: arr(obj({ name: str(), hosts: arr(AppliedHost), unreported: opt(arr(FailedPlugin)) })),
	stopped: union([nul(), obj({ step: str(), lines: arr(str()) })]),
	restartNeeded: arr(str()),
	comparison: BaseComparison,
	scope: opt(ApplyScope),
	installs: opt(obj({ waiting: arr(PluginPath), restart: arr(PluginPath) })),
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

/**
 * Why a plugin is required: the base needs it, the machine's admin requires it (by name, or every plugin of an admin
 * source), or a required plugin requires it (`parent`, on the way from the required `seed`).
 */
export const RequiredWhy = union([
	obj({ kind: lit("base") }),
	obj({ kind: lit("admin"), origin: ConfigSource }),
	obj({ kind: lit("admin_source"), source: str(), origin: ConfigSource }),
	obj({ kind: lit("required_by"), parent: PluginName, seed: PluginName }),
]);

/** Why a plugin is required (see `RequiredWhy`). */
export type RequiredWhy = Static<typeof RequiredWhy>;

/**
 * What decides a plugin's on or off when it isn't required: a config file, the admin's deny, or the base (no switch:
 * Backup, which the stores' outboxes need, with why).
 */
export const SwitchLock = union([
	obj({ kind: lit("file"), origin: ConfigSource }),
	obj({ kind: lit("denied"), origin: ConfigSource }),
	obj({ kind: lit("base"), reason: str() }),
]);

/** What decides a plugin's on or off (see `SwitchLock`). */
export type SwitchLock = Static<typeof SwitchLock>;

/**
 * A plugin's switch: required (no switch, and why), free (on or off, by the app's switch or the manifest's default), or
 * locked (by `SwitchLock`). A row with nothing to switch (refused, shadowed) holds `null`, not a switch.
 */
export const PluginSwitch = union([
	obj({ kind: lit("required"), why: RequiredWhy }),
	obj({ kind: lit("free"), on: bool(), from: oneOf("app", "default") }),
	obj({ kind: lit("locked"), on: bool(), by: SwitchLock }),
]);

/** A plugin's switch (see `PluginSwitch`). */
export type PluginSwitch = Static<typeof PluginSwitch>;

/**
 * Whether `current` turns its plugin off: free or locked, and not on. A required plugin has none to turn, a row with
 * nothing to switch (`null`: a refused or shadowed folder) none at all.
 */
export function switchedOff(current: PluginSwitch | null): boolean {
	return current !== null && current.kind !== "required" && !current.on;
}

/**
 * What a shadowed folder is shadowed by: the Pi's own copy of its name as a row (its Chord name and root), or the more
 * specific copy's discovery problem (its path: a broken repository, nothing to link).
 */
export const ShadowedBy = union([
	obj({ kind: lit("row"), plugin: PluginPath, root: str() }),
	obj({ kind: lit("problem"), path: str() }),
]);

/** What a shadowed folder is shadowed by (see `ShadowedBy`). */
export type ShadowedBy = Static<typeof ShadowedBy>;

/**
 * Whether folder `plugin` (a Chord name), shadowed `by`, is shadowed by Chord's stack (the same Chord name in the more
 * specific root: a row of that name, or a broken folder that is no row), not by a copy of its manifest's name in a
 * folder of another name (the manifest's rule): the one reading of a `ShadowedBy`'s cause.
 */
export function shadowedInStack(plugin: PluginPath, by: ShadowedBy): boolean {
	return by.kind === "problem" || by.plugin === plugin;
}

/**
 * The selection's verdict on a folder's files: chosen; shadowed by the Pi's own copy of its name (a copy in the shared
 * plugin folder: no problem); or refused (why). On and off are the switch's.
 */
export const PluginVerdict = union([
	obj({ kind: lit("chosen") }),
	obj({ kind: lit("shadowed"), by: ShadowedBy }),
	obj({ kind: lit("refused"), reason: str() }),
]);

/** The selection's verdict on a folder (see `PluginVerdict`). */
export type PluginVerdict = Static<typeof PluginVerdict>;

/**
 * A plugin folder of the last discovery: its Chord name, its root's and folder's real paths, whether its root is
 * required (the shipped root, a test's tested root), its facet kinds (sorted), where it comes from, its manifest
 * (`null`: none could be read whole), the manifest's warnings, which of README and CHANGELOG it has, the selection's
 * verdict and its switch (`null`: refused or shadowed, nothing to switch).
 */
export const PluginRowV2 = obj(rowWith(PluginManifestV2));

/**
 * The Pi Roam whose contracts of built-in plugins a plugin builds with, and where that is from: installed in its
 * `node_modules`, named by its `package.json` or its lockfile, or nowhere (`none`: the oldest there are). `names`: the
 * version its `package.json` names where it gets another (an earlier one than the oldest, or another than installed).
 */
export const WrittenFor = obj({
	version: str(),
	by: oneOf("node_modules", "package.json", "lockfile", "none"),
	names: union([nul(), str()]),
});

/** The Pi Roam a plugin was written for (see `WrittenFor`). */
export type WrittenFor = Static<typeof WrittenFor>;

/** A plugin folder's row as 1.12.0 released it, which plugins may store: never changed. What came since: `PluginRowV2`. */
export const PluginRow = obj(rowWith(PluginManifest));

/** A plugin folder's row as 1.12.0 released it (see `PluginRowV2`). */
export type PluginRow = Static<typeof PluginRow>;

/** A row's fields, its manifest's schema `manifest`. */
function rowWith<M extends Schema>(manifest: M) {
	return {
		plugin: PluginPath,
		root: str(),
		rootRequired: bool(),
		dir: str(),
		facets: arr(str()),
		origin: PluginOrigin,
		manifest: union([nul(), manifest]),
		warnings: arr(str()),
		docs: obj({ readme: bool(), changelog: bool() }),
		verdict: PluginVerdict,
		switch: union([nul(), PluginSwitch]),
	};
}

/** A plugin the last discovery found (see `PluginRowV2`). */
export type PluginRowV2 = Static<typeof PluginRowV2>;

/** A path discovery reported (not a plugin, or a plugin left out), its root, and why. */
export const ProblemRow = obj({ path: str(), root: str(), error: str() });

/** A path discovery reported (see `ProblemRow`). */
export type ProblemRow = Static<typeof ProblemRow>;

/**
 * The plugins' marks: to rebuild, to install, whether to discover again, the base files that differ from what runs, and
 * `restart`: the plugins among `install` whose install only a restart loads (a plugin sharing their install top, a
 * switched-off one too, lists `chord.external` packages, which Node keeps loaded: Apply never accepts that install),
 * judged on the last discovery.
 */
export const PluginMarks = obj({
	dirty: arr(PluginPath),
	install: arr(PluginPath),
	restart: arr(PluginPath),
	set: bool(),
	base: arr(str()),
});

/** The plugins' marks (see `PluginMarks`). */
export type PluginMarks = Static<typeof PluginMarks>;

/**
 * The device policy over plugins as the owner's Plugins page shows it: whether the owner's plugin roots load (and the
 * file that says so: `null` when nothing does), and what its plugins section in the device policy's files now would
 * change at the next start: nothing, some fields (and the files that set them), or nothing it could apply (its
 * problems, value-free: the next start refuses until they are fixed).
 */
export const PluginsPolicy = obj({
	ownFolder: obj({ on: bool(), origin: union([nul(), str()]) }),
	change: union([
		obj({ kind: lit("same") }),
		obj({ kind: lit("changed"), fields: arr(str()), origins: arr(str()) }),
		obj({ kind: lit("invalid"), problems: arr(str()) }),
	]),
});

/** The device policy over plugins (see `PluginsPolicy`). */
export type PluginsPolicy = Static<typeof PluginsPolicy>;

/** A switch asked for: these plugins on or off; `others: "leave"` switches no dependent or requirement with them. */
export const SwitchRequest = obj({ plugins: arr(str(), { min: 1 }), on: bool(), others: opt(oneOf("ask", "leave")) });

/** A switch asked for (see `SwitchRequest`). */
export type SwitchRequest = Static<typeof SwitchRequest>;

/** What makes a switch's proposal impossible: a plugin denied, locked, required, or that no plugin is. */
export const Blocker = union([
	obj({ kind: lit("denied"), origin: ConfigSource }),
	obj({ kind: lit("locked"), by: SwitchLock }),
	obj({ kind: lit("required"), why: RequiredWhy }),
	obj({ kind: lit("missing") }),
]);

/** What makes a switch's proposal impossible (see `Blocker`). */
export type Blocker = Static<typeof Blocker>;

/**
 * Why a switch was refused (nothing written): a name no plugin has, a named plugin required or locked the other way,
 * the plugins it needs switched with it (`also`: asking again with them, or with `others: "leave"`, passes), a plugin
 * that can't follow (`blocked`, with the chain from the named plugin to it), or a name two plugins claim (`identity`).
 */
export const SwitchRefusal = union([
	obj({ kind: lit("unknown"), name: str(), why: str() }),
	obj({ kind: lit("required"), plugin: PluginName, why: RequiredWhy }),
	obj({ kind: lit("locked"), plugin: PluginName, by: SwitchLock }),
	obj({ kind: lit("also"), off: arr(PluginName), on: arr(PluginName) }),
	obj({ kind: lit("blocked"), plugin: PluginName, through: arr(PluginName), reason: Blocker }),
	obj({ kind: lit("identity"), plugin: PluginName, words: str() }),
]);

/** Why a switch was refused (see `SwitchRefusal`). */
export type SwitchRefusal = Static<typeof SwitchRefusal>;

/** A plugin by its declared name, on or off: a stored switch and a request's entry. */
export const PluginOnOff = obj({ plugin: PluginName, on: bool() });

/** A plugin by its declared name, on or off (see `PluginOnOff`). */
export type PluginOnOff = Static<typeof PluginOnOff>;

/**
 * The most characters a plugin source's text may have where it crosses a wire (a page's lookup, an agent's tool, the
 * command, a scaffold's folder): a URL's or a path's bound.
 */
export const SOURCE_TEXT_MAX = 4096;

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

/** Where a plugin source is listed: the admin's file, the Pi's `pi.json`, or the app's own list. */
export const SourceLayer = oneOf("admin", "file", "app");

/** Where a plugin source is listed (see `SourceLayer`). */
export type SourceLayer = Static<typeof SourceLayer>;

/** How many characters of a commit are shown. */
const SHORT_COMMIT = 7;

/**
 * An artifact's version as every surface shows it: an npm package's version, a git tag's name, else the commit's first
 * seven characters; a folder has none (empty).
 */
export function shownVersion(artifact: Artifact): string {
	switch (artifact.kind) {
		case "npm":
			return artifact.version;
		case "git":
			return artifact.ref.kind === "tag" ? artifact.ref.name : artifact.commit.slice(0, SHORT_COMMIT);
		case "dir":
			return "";
	}
}

/**
 * What a plugin source's last update check found: nothing newer, an update (and a newer version beside it that this
 * Pi can't run), only a newer version this Pi can't run (`needs`: the Pi Roam version range it asks for), or a failed
 * check.
 */
export const UpdateCheck = union([
	obj({ kind: lit("current") }),
	obj({ kind: lit("available"), to: Artifact, blocked: union([nul(), obj({ to: Artifact, needs: str() })]) }),
	obj({ kind: lit("blocked"), to: Artifact, needs: str() }),
	obj({ kind: lit("failed"), why: str() }),
]);

/** What a plugin source's last update check found (see `UpdateCheck`). */
export type UpdateCheck = Static<typeof UpdateCheck>;

/**
 * What a change did to one plugin source: installed, updated, removed, retried (what it fetched, if anything),
 * committed but not on disk yet (`pending`: a link that failed to change, or a change Windows makes at the next start),
 * refused, or failed before anything was committed.
 */
export const SourceOutcome = union([
	obj({ kind: lit("installed"), artifact: Artifact }),
	obj({ kind: lit("updated"), from: Artifact, to: Artifact }),
	obj({ kind: lit("removed") }),
	obj({ kind: lit("retried"), artifact: union([nul(), Artifact]) }),
	obj({ kind: lit("pending"), why: str() }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("failed"), why: str() }),
]);

/** What a change did to one plugin source (see `SourceOutcome`). */
export type SourceOutcome = Static<typeof SourceOutcome>;

/**
 * How a batch of source changes rolled out: applied (its record; null when there was nothing to roll out), owed (the
 * plugins wait for an Apply or a later change: why, with the record when an apply ran), or none (nothing committed).
 */
export const Rollout = union([
	obj({ kind: lit("applied"), record: union([nul(), ApplyRecord]) }),
	obj({ kind: lit("owed"), record: union([nul(), ApplyRecord]), why: str() }),
	obj({ kind: lit("none") }),
]);

/** How a batch of source changes rolled out (see `Rollout`). */
export type Rollout = Static<typeof Rollout>;

/** One plugin source's outcome in a change's answer: the source and what the change did to it. */
export const SourceOutcomeEntry = obj({ source: PluginSourceKey, outcome: SourceOutcome });

/** One plugin source's outcome in a change's answer (see `SourceOutcomeEntry`). */
export type SourceOutcomeEntry = Static<typeof SourceOutcomeEntry>;

/**
 * A change of what runs, answered once it settled: refused (a switch, nothing written), delivered (written, and everything it owed rolled out; `record`
 * null when nothing was owed), or owed (written, not rolled out everywhere: the rollout's record when one ran, and why:
 * a rejected discovery or build, a stopped rollout, a failed host). `switched` is the switches it wrote (none for a
 * source change); `sources` each source's outcome as its publication answered it (none for a switch).
 */
export const ChangeAnswer = union([
	obj({ kind: lit("refused"), refusals: arr(SwitchRefusal) }),
	obj({
		kind: lit("delivered"),
		switched: arr(PluginOnOff),
		sources: arr(SourceOutcomeEntry),
		record: union([nul(), ApplyRecord]),
	}),
	obj({
		kind: lit("owed"),
		switched: arr(PluginOnOff),
		sources: arr(SourceOutcomeEntry),
		record: union([nul(), ApplyRecord]),
		why: str(),
	}),
]);

/** A change of what runs, answered (see `ChangeAnswer`). */
export type ChangeAnswer = Static<typeof ChangeAnswer>;

/** A plugin folder's row by its key: its Chord name and its root (two owner roots may share a Chord name). */
export const PluginRowKey = obj({ plugin: PluginPath, root: str() });

/** A row's key (see `PluginRowKey`). */
export type PluginRowKey = Static<typeof PluginRowKey>;

/**
 * Check again on one plugin folder, answered: applied (a targeted apply of that folder and the folders claiming its
 * name, its record's number), or refused, nothing built: the name moved to another folder since it was applied or
 * moved while it was checked, two folders claim it, only a copy the Pi's own shadows holds it, or the folder is no
 * longer listed. Each of those is a full Apply's.
 */
export const RecheckAnswer = union([
	obj({ kind: lit("applied"), seq: int() }),
	obj({ kind: lit("refused"), why: oneOf("moved", "ambiguous", "shadowed", "gone"), plugins: arr(PluginPath) }),
]);

/** Check again, answered (see `RecheckAnswer`). */
export type RecheckAnswer = Static<typeof RecheckAnswer>;

/**
 * A requirement that doesn't run as a plugin needs it: missing, off, or older than the version asked for (`atLeast`,
 * `null`: any); with where the plugin's manifest says it comes from (`null`: it doesn't), as an install takes it
 * (`request`) and as people read it (`label`).
 */
export const PluginNeed = obj({
	plugin: PluginName,
	state: oneOf("missing", "off", "old"),
	source: union([nul(), obj({ request: str(), label: str() })]),
	atLeast: union([nul(), str()]),
});

/** A requirement that doesn't run as a plugin needs it (see `PluginNeed`). */
export type PluginNeed = Static<typeof PluginNeed>;
