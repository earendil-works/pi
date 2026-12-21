// The control plugin's contract (`@earendil-works/pi-roam/v1/control`): the owner's live view of plugins and Apply.
// Data, and the one pass/fail rule of a rollout and a source change every surface shares (the page, the command, the
// agents' tools): each plugin's state and the chip's status are worked out on the server by the one rule (refused and
// shadowed folders first; failed wins over changed; a failure counts only while it is a running host's current one).
// Every field of a row is bounded: a plugin's warnings, requirements, files and topics come per plugin on demand.

import {
	ApplyRecord,
	Artifact,
	arr,
	bool,
	ChangeAnswer,
	EpochMs,
	evolve,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	ordered,
	PageError,
	PluginManifestFields,
	PluginMarks,
	PluginName,
	PluginOnOff,
	PluginOrigin,
	PluginPath,
	PluginRowKey,
	PluginSourceKey,
	PluginSwitch,
	PluginsPolicy,
	PluginText,
	ProblemRow,
	RecheckAnswer,
	Rollout,
	RunningHost,
	Server,
	ShadowedBy,
	SOURCE_TEXT_MAX,
	SourceLayer,
	SourceOutcome,
	SourceOutcomeEntry,
	type Static,
	SwitchRefusal,
	SwitchRequest,
	str,
	UnshownWhy,
	UpdateCheck,
	union,
} from "@earendil-works/pi-roam/v1";
import { switchSchemas, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { controlPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** `PluginState`'s members, which `PluginEntryState` ends with. */
const PLUGIN_STATES = [
	obj({ kind: lit("needs_install") }),
	obj({ kind: lit("failed"), changedSince: bool() }),
	obj({ kind: lit("changed") }),
	obj({ kind: lit("loaded") }),
] as const;

/**
 * A plugin's state on the owner's Plugins page, the first that applies: needs install; failed now on a running host
 * (`changedSince` when it is also changed since: a failed build Chord keeps dirty is never shown as merely changed);
 * changed; loaded.
 */
export const PluginState = union(PLUGIN_STATES);

/** A plugin's state (see `PluginState`). */
export type PluginState = Static<typeof PluginState>;

/**
 * How a plugin folder stands, the first that applies: refused (why); refused but its old code still runs (until an
 * apply, or until loading checks it); shadowed (the Pi's own copy of its name loads: no problem); off; off but still
 * running or its removal not delivered everywhere; on but not running everywhere yet; else `PluginState`'s.
 */
export const PluginEntryState = union([
	obj({ kind: lit("refused"), reason: str() }),
	obj({ kind: lit("refused_running"), reason: str() }),
	obj({ kind: lit("shadowed"), by: ShadowedBy }),
	obj({ kind: lit("off") }),
	obj({ kind: lit("off_pending") }),
	obj({ kind: lit("on_pending") }),
	...PLUGIN_STATES,
]);

/** How a plugin folder stands (see `PluginEntryState`). */
export type PluginEntryState = Static<typeof PluginEntryState>;

/**
 * A plugin folder as the owner's Plugins page lists it: its Chord name and root's real path (together its key: a copy
 * shadowed in a stack shares its winner's Chord name), where it comes from, whether its root is required, its
 * manifest's display fields (`null`: none read), how many warnings its manifest has and how many of its requirements
 * are off (their texts and names: `details`), its state and its switch (`null`: refused or shadowed).
 */
export const PluginEntry = obj({
	plugin: PluginPath,
	root: str(),
	origin: PluginOrigin,
	rootRequired: bool(),
	manifest: union([nul(), PluginManifestFields]),
	warnings: int({ min: 0 }),
	needs: int({ min: 0 }),
	state: PluginEntryState,
	switch: union([nul(), PluginSwitch]),
});

/** A plugin's state's kind (see `PluginEntryState`): what a switch's answer and `pi-roam plugin list` say of it. */
export const PluginEntryStateKind = oneOf(
	"refused",
	"refused_running",
	"shadowed",
	"off",
	"off_pending",
	"on_pending",
	"needs_install",
	"failed",
	"changed",
	"loaded",
);

/** A plugin's state's kind (see `PluginEntryStateKind`). */
export type PluginEntryStateKind = Static<typeof PluginEntryStateKind>;

/** Each switched plugin's state after a change, by the page's one rule. */
const SwitchedStates = arr(obj({ plugin: PluginName, state: PluginEntryStateKind }));

/**
 * A switch as the control plugin answers it (`ChangeAnswer`, the base's): refused, nothing written; or delivered or
 * owed, with each switched plugin's state after the change (`states`, by the page's one rule).
 */
export const SwitchedAnswer = union([
	obj({ kind: lit("refused"), refusals: arr(SwitchRefusal) }),
	obj({
		kind: lit("delivered"),
		switched: arr(PluginOnOff),
		sources: arr(SourceOutcomeEntry),
		record: union([nul(), ApplyRecord]),
		states: SwitchedStates,
	}),
	obj({
		kind: lit("owed"),
		switched: arr(PluginOnOff),
		sources: arr(SourceOutcomeEntry),
		record: union([nul(), ApplyRecord]),
		why: str(),
		states: SwitchedStates,
	}),
]);

/** A switch as the control plugin answers it (see `SwitchedAnswer`). */
export type SwitchedAnswer = Static<typeof SwitchedAnswer>;

/** A plugin folder as the page lists it (see `PluginEntry`). */
export type PluginEntry = Static<typeof PluginEntry>;

/** A row's key's fields (as `PluginRowKey`, `/v1`'s), which the methods' arguments start with. */
const ROW_KEY = { plugin: PluginPath, root: str() };

/** One of a plugin's texts, by what it is: its README, its CHANGELOG, or a topic of its `docs/`. */
export const PluginFileRef = union([
	obj({ kind: lit("readme") }),
	obj({ kind: lit("changelog") }),
	obj({ kind: lit("topic"), topic: str() }),
]);

/** One of a plugin's texts (see `PluginFileRef`). */
export type PluginFileRef = Static<typeof PluginFileRef>;

/** A topic of a plugin's `docs/`: its name, its size where known, and why it isn't shown (`null`: it is). */
export const TopicRow = obj({
	topic: str(),
	bytes: union([int({ min: 0 }), nul()]),
	unshown: union([UnshownWhy, nul()]),
});

/** A topic of a plugin (see `TopicRow`). */
export type TopicRow = Static<typeof TopicRow>;

/**
 * What one plugin's view reads of it on demand: its manifest's warnings; the plugins it requires; those of them that
 * are off; the chosen plugins requiring it; which of README and CHANGELOG it has; its folder's real path.
 */
export const PluginDetails = obj({
	warnings: arr(str()),
	requires: arr(PluginName),
	needs: arr(PluginName),
	neededBy: arr(PluginName),
	docs: obj({ readme: bool(), changelog: bool() }),
	folder: str(),
});

/** What one plugin's view reads of it (see `PluginDetails`). */
export type PluginDetails = Static<typeof PluginDetails>;

/** How many topics one `topics` call answers at most. */
export const TOPICS_PAGE = 500;

/**
 * A plugin failing now on one running host: the plugin, the host (`hostKey` names it among the hosts: `server`, `web`,
 * `session:<id>`) and Chord's lines of its failure there.
 */
export const FailingPlugin = obj({ plugin: PluginPath, hostKey: str(), host: RunningHost, lines: arr(str()) });

/** A plugin failing on a host (see `FailingPlugin`). */
export type FailingPlugin = Static<typeof FailingPlugin>;

/**
 * What the owner's chip says, the first that applies: plugins failing now (how many); the device policy's file has a
 * problem the next start would refuse; a restart needed (base files changed, or the device policy over plugins); plugins
 * changed (how many); updates of plugin sources (how many); nothing. Every kind is declared here, also those no part of
 * the base says yet: a state's kinds can't grow.
 */
export const PluginsStatus = union([
	obj({ kind: lit("failed"), count: int({ min: 1 }) }),
	obj({ kind: lit("policy") }),
	obj({ kind: lit("restart") }),
	obj({ kind: lit("changed"), count: int({ min: 1 }) }),
	obj({ kind: lit("updates"), count: int({ min: 1 }) }),
	obj({ kind: lit("none") }),
]);

/** What the owner's chip says (see `PluginsStatus`). */
export type PluginsStatus = Static<typeof PluginsStatus>;

/**
 * Why a plugin is among an Apply's changes: its files changed since it was built (`files`), its dependencies are to
 * install (`install`), a switch on or off not delivered everywhere yet (`on`, `off`), its source installed or updated
 * and not rolled out yet (`source`).
 */
export const ApplyWhy = oneOf("files", "install", "on", "off", "source");

/** Why a plugin is among an Apply's changes (see `ApplyWhy`). */
export type ApplyWhy = Static<typeof ApplyWhy>;

/**
 * One change an Apply would take now (`toApplyOf` counts them): a plugin folder by its Chord name (its declared name
 * when a chosen row has one) and why; a plugin owed by its name alone, no row showing it; a source's repository
 * published with no plugin folder under it yet.
 */
export const ApplyChange = union([
	obj({ kind: lit("plugin"), plugin: PluginPath, name: union([nul(), PluginName]), why: arr(ApplyWhy) }),
	obj({ kind: lit("named"), name: PluginName, why: arr(ApplyWhy) }),
	obj({ kind: lit("repository"), repository: str(), source: PluginSourceKey }),
]);

/** One change an Apply would take now (see `ApplyChange`). */
export type ApplyChange = Static<typeof ApplyChange>;

/**
 * The lists' orders: plugins by Chord name then root, problems by path, failures by plugin then host, page errors by
 * number.
 */
export const PluginEntryOrder = ordered(PluginEntry, { key: ["plugin", "root"] });
export const ProblemOrder = ordered(ProblemRow, { key: ["path"] });
export const FailingOrder = ordered(FailingPlugin, { key: ["plugin", "hostKey"] });
/** The errors pages hit, by number: the oldest first. */
export const PageErrorOrder = ordered(PageError, { key: ["id"] });

/** Where a plugin source is listed: its layer, the file listing it (the admin's or the Pi's), the weaker layers it shadows. */
export const SourceListing = obj({ layer: SourceLayer, file: union([nul(), str()]), shadows: arr(SourceLayer) });

/** Where a plugin source is listed (see `SourceListing`). */
export type SourceListing = Static<typeof SourceListing>;

/**
 * How a plugin source stands on the page: ready; being looked up, fetched, installed, published or removed; committed
 * but not on disk yet (`pending`: a link that failed to change, a change Windows makes at the next start); its last
 * attempt failed; its folder gone; refused by device policy; its copy asking for another Pi Roam version; a folder source whose
 * dependencies changed (run npm install there, then restart).
 */
const SourceStateV1 = union([
	obj({ kind: lit("ready") }),
	obj({ kind: lit("working"), step: oneOf("looking", "fetching", "installing", "publishing", "removing") }),
	obj({ kind: lit("pending"), pending: oneOf("install", "remove"), why: str() }),
	obj({ kind: lit("failed"), why: str(), at: EpochMs }),
	obj({ kind: lit("missing") }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("needs_p4"), range: str() }),
	obj({ kind: lit("deps_changed") }),
]);

/**
 * How a plugin source stands (see `SourceStateV1`); `needs_p4` says the Pi Roam version that runs (`runs`) beside the
 * range.
 */
const SourceStateV2 = union([
	obj({ kind: lit("ready") }),
	obj({ kind: lit("working"), step: oneOf("looking", "fetching", "installing", "publishing", "removing") }),
	obj({ kind: lit("pending"), pending: oneOf("install", "remove"), why: str() }),
	obj({ kind: lit("failed"), why: str(), at: EpochMs }),
	obj({ kind: lit("missing") }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("needs_p4"), range: str(), runs: str() }),
	obj({ kind: lit("deps_changed") }),
]);

/** How a plugin source stands (see `SourceStateV2`); `needs_pi_roam` is `needs_p4` under Pi Roam's name. */
export const SourceState = union([
	obj({ kind: lit("ready") }),
	obj({ kind: lit("working"), step: oneOf("looking", "fetching", "installing", "publishing", "removing") }),
	obj({ kind: lit("pending"), pending: oneOf("install", "remove"), why: str() }),
	obj({ kind: lit("failed"), why: str(), at: EpochMs }),
	obj({ kind: lit("missing") }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("needs_pi_roam"), range: str(), runs: str() }),
	obj({ kind: lit("deps_changed") }),
]);

/** How a plugin source stands (see `SourceState`). */
export type SourceState = Static<typeof SourceState>;

/**
 * One plugin source as the owner, the command and the agents see it: its key and label, where it is listed, whether it
 * is pinned, what runs (`running`) and what it asks for when that differs (`wanted`), its link's name, the plugins found
 * under it (declared names), What's new's boundary per plugin, its state, and its last update check (while it judged
 * what is listed now).
 */
export const SourceRowV1 = obj({
	source: PluginSourceKey,
	label: str(),
	listing: SourceListing,
	pinned: bool(),
	running: union([nul(), Artifact]),
	wanted: union([nul(), Artifact]),
	repository: str(),
	plugins: arr(PluginName),
	boundary: arr(obj({ plugin: PluginName, version: str() })),
	state: SourceStateV1,
	update: union([nul(), obj({ checkedAt: EpochMs, result: UpdateCheck })]),
});

/** One plugin source (see `SourceRowV1`), its state `SourceStateV2`. */
export const SourceRowV2 = obj({
	source: PluginSourceKey,
	label: str(),
	listing: SourceListing,
	pinned: bool(),
	running: union([nul(), Artifact]),
	wanted: union([nul(), Artifact]),
	repository: str(),
	plugins: arr(PluginName),
	boundary: arr(obj({ plugin: PluginName, version: str() })),
	state: SourceStateV2,
	update: union([nul(), obj({ checkedAt: EpochMs, result: UpdateCheck })]),
});

/** One plugin source (see `SourceRowV1`), its state `SourceState`. */
export const SourceRow = obj({
	source: PluginSourceKey,
	label: str(),
	listing: SourceListing,
	pinned: bool(),
	running: union([nul(), Artifact]),
	wanted: union([nul(), Artifact]),
	repository: str(),
	plugins: arr(PluginName),
	boundary: arr(obj({ plugin: PluginName, version: str() })),
	state: SourceState,
	update: union([nul(), obj({ checkedAt: EpochMs, result: UpdateCheck })]),
});

/** One plugin source as listed (see `SourceRow`). */
export type SourceRow = Static<typeof SourceRow>;

/** The plugin sources' rows' order: by key. */
export const SourceRowOrder = ordered(SourceRow, { key: ["source"] });

/** A staged plugin as the preview shows it: its name, title, description, version and its requirements' states. */
export const PreviewPlugin = obj({
	name: PluginName,
	title: str(),
	description: str(),
	version: str(),
	requires: arr(obj({ name: PluginName, state: oneOf("on", "off", "missing") })),
});

/** A staged plugin as the preview shows it (see `PreviewPlugin`). */
export type PreviewPlugin = Static<typeof PreviewPlugin>;

/**
 * A lookup's answer: the inert preview (its ticket for the install, what it resolved to, its plugins, the switches its
 * install may turn on, warnings), the source listed already, a refusal (nothing kept), or a failure (npm, git).
 */
export const SourcePreview = union([
	obj({
		kind: lit("ready"),
		ticket: str(),
		source: PluginSourceKey,
		label: str(),
		artifact: Artifact,
		pinned: bool(),
		plugins: arr(PreviewPlugin),
		offered: arr(PluginName),
		warnings: arr(str()),
	}),
	obj({ kind: lit("listed"), source: PluginSourceKey }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("failed"), why: str() }),
]);

/** A lookup's answer (see `SourcePreview`). */
export type SourcePreview = Static<typeof SourcePreview>;

/**
 * Every install path's one answer (the page's Install, the agents' install, the command): installed (its outcome, its
 * plugins, the batch's rollout, the answer of the switch turning its requirements on, whether a restart is needed),
 * listed already, refused before the commit (nothing kept), or failed before the commit.
 */
export const InstallAnswer = union([
	obj({
		kind: lit("installed"),
		source: PluginSourceKey,
		label: str(),
		outcome: SourceOutcome,
		plugins: arr(PluginName),
		rollout: Rollout,
		switched: union([nul(), ChangeAnswer]),
		restartNeeded: bool(),
	}),
	obj({ kind: lit("listed"), source: PluginSourceKey }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("failed"), why: str() }),
]);

/** Every install path's answer (see `InstallAnswer`). */
export type InstallAnswer = Static<typeof InstallAnswer>;

/**
 * What an update, a removal or a retry answers: each source's outcome, the plugins needing a removed one (prompts only),
 * the batch's rollout, whether a restart is needed.
 */
export const SourcesChanged = obj({
	kind: lit("changed"),
	sources: arr(obj({ source: PluginSourceKey, label: str(), outcome: SourceOutcome })),
	neededBy: arr(obj({ plugin: PluginName, requires: PluginName })),
	rollout: Rollout,
	restartNeeded: bool(),
});

/** What an update, a removal or a retry answers (see `SourcesChanged`). */
export type SourcesChanged = Static<typeof SourcesChanged>;

/**
 * The update checks' schedule: when they last ran, whether they run on their own (the app's switch), the file that sets
 * it instead (the Pi's `pi.json`: read only here), whether a run is under way.
 */
export const UpdatesState = obj({
	lastRunAt: EpochMs,
	automatic: bool(),
	setIn: union([nul(), str()]),
	running: bool(),
});

/** The update checks' schedule (see `UpdatesState`). */
export type UpdatesState = Static<typeof UpdatesState>;

/** A source's text where it crosses the wire: a URL or a path. */
export const SOURCE_TEXT = str({ max: SOURCE_TEXT_MAX });

/** The plugin sources' methods' arguments and answers, shared by `ControlPlugins` and the sources object. */
export const SOURCE_METHODS = {
	/** Looks a source up: the inert preview and its ticket (an hour), or why not. A relative folder needs `base`. */
	lookUp: method(obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT) }), SourcePreview),
	/** Drops a looked-up source's ticket the person declined: its staged copy is deleted at once (none waiting: nothing). */
	cancel: method(obj({ ticket: str({ max: 64 }) }), obj({})),
	/** Installs a looked-up source by its ticket, turning on `turnOn` (within its preview's `offered`). */
	install: method(obj({ ticket: str({ max: 64 }), turnOn: arr(PluginName) }), InstallAnswer),
	/** Removes an app source: its plugins stop, their data stays. */
	removeSource: method(obj({ source: PluginSourceKey }), SourcesChanged),
	/** Updates a source to what its last check found (none: every source with an update). */
	update: method(obj({ source: opt(PluginSourceKey) }), SourcesChanged),
	/** Tries a source's install or link again: it installs and rolls out code. */
	retrySource: method(obj({ source: PluginSourceKey }), SourcesChanged),
	/** Checks every source for updates now (reads only, never installs); the rows after. */
	checkUpdates: method(obj({}), arr(SourceRow)),
	/** Turns the update checks' own runs on or off; refused while the Pi's `pi.json` sets it. */
	setAutomatic: method(obj({ on: bool() }), obj({})),
} as const;

/**
 * The owner's live view of plugins, for the owner only (the things plugin's `admitOwner`): `status` the chip's (a
 * small value, the same while nothing it says changes); `plugins` the plugin folders a window at a time (`more` loads
 * the next), `problems` and `failing` whole, each row told on its own as it changes (only while a list is watched);
 * `marks` the plugins' marks (the base files a restart would load); `lastApply` the last apply as recorded (history: a
 * host it names may have restarted since); `supervised` whether a supervisor runs the server
 * (`ServerRuntime.supervised`). `apply()` runs the base's one apply path and answers its record's number, the record
 * itself arriving as `lastApply`; `restart()` restarts a supervised server once it answered (refused `unavailable` on a
 * server no supervisor would start again). `details`, `file` and `topics` read one listed plugin's own files now
 * (an unknown row, or a topic it doesn't list, refused `invalid`). Version 4: the plugin folders with their manifests,
 * verdicts and switches, a new base (the base's landing restarts the server: no page of version 3 survives it).
 */
const ControlPluginsV4 = controlPlugin.remote("plugins", {
	version: 4,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: {
		status: PluginsStatus,
		plugins: listOf(PluginEntry),
		problems: listOf(ProblemRow),
		failing: listOf(FailingPlugin),
		marks: PluginMarks,
		lastApply: union([nul(), ApplyRecord]),
		supervised: bool(),
	},
	methods: {
		/** Builds the changed plugins and rolls them out, as `pi-roam apply` does: the record's number. */
		apply: method(obj({}), obj({ seq: int() })),
		restart: method(obj({}), obj({})),
		/** Loads the next window of `plugins`. */
		more: method(),
		/** The plugin's warnings, requirements, who requires it, which of README and CHANGELOG it has, its folder. */
		details: method(PluginRowKey, PluginDetails),
		/** One text of the plugin, read now: its README, its CHANGELOG or a topic. */
		file: method(obj({ ...ROW_KEY, file: PluginFileRef }), PluginText),
		/** The plugin's topics after `after` (`null`: from the first), `TOPICS_PAGE` at a time, each as `TopicRow`. */
		topics: method(obj({ ...ROW_KEY, after: union([nul(), str()]) }), obj({ topics: arr(TopicRow), more: bool() })),
	},
});

/**
 * Version 5 adds `policy`: the device policy over plugins (`ServerRuntime.plugins.policy`): whether the owner's plugin
 * roots load, and what the device policy's files now would change at the next start.
 */
const ControlPluginsV5 = evolve(ControlPluginsV4, (e) => e.addState("policy", PluginsPolicy));

/**
 * Version 6 adds `switch`: plugins turned on or off (`ServerRuntime.plugins.change`), answered refused (with why,
 * nothing written), delivered, or owed (written, not on or off on every host yet: Apply or the same switch retries).
 */
const ControlPluginsV6 = evolve(ControlPluginsV5, (e) => e.addMethod("switch", SwitchRequest, ChangeAnswer));

/**
 * Version 7 adds the plugin sources: `sources` (each as `SourceRow`, whole), `updates` (the update checks' schedule) and
 * the source methods (`SOURCE_METHODS`), each passed to the sources object's.
 */
const ControlPluginsV7 = evolve(ControlPluginsV6, (e) =>
	e
		.addState("sources", listOf(SourceRowV1))
		.addState("updates", UpdatesState)
		.addMethod("lookUp", SOURCE_METHODS.lookUp.args, SOURCE_METHODS.lookUp.result)
		.addMethod("install", SOURCE_METHODS.install.args, SOURCE_METHODS.install.result)
		.addMethod("removeSource", SOURCE_METHODS.removeSource.args, SOURCE_METHODS.removeSource.result)
		.addMethod("update", SOURCE_METHODS.update.args, SOURCE_METHODS.update.result)
		.addMethod("retrySource", SOURCE_METHODS.retrySource.args, SOURCE_METHODS.retrySource.result)
		.addMethod("checkUpdates", SOURCE_METHODS.checkUpdates.args, arr(SourceRowV1))
		.addMethod("setAutomatic", SOURCE_METHODS.setAutomatic.args, SOURCE_METHODS.setAutomatic.result),
);

/**
 * Version 8: `switch` answers each switched plugin's state after the change too (`SwitchedAnswer`, by the page's one
 * rule), and `toApply` says how many changes an Apply would take now, over every row (`toApplyOf`): the Apply button
 * and its count, also for owed work no row shows.
 */
const ControlPluginsV8 = evolve(ControlPluginsV7, (e) =>
	e.result("switch", SwitchedAnswer).addState("toApply", int({ min: 0 })),
);

/**
 * Version 9 adds `recheck`: Check again on one plugin folder (`ServerRuntime.plugins.recheck`), a targeted apply of it
 * and the folders claiming its name, answered applied or refused with why (`RecheckAnswer`: nothing built).
 */
const ControlPluginsV9 = evolve(ControlPluginsV8, (e) => e.addMethod("recheck", PluginRowKey, RecheckAnswer));

/**
 * Version 10: `cancel` drops a declined preview's ticket (its copy deleted at once, not at its hour), and a source's
 * `needs_p4` state says the Pi Roam version that runs beside the range it asks for (`SourceRowV2`'s `SourceStateV2`).
 */
const ControlPluginsV10 = evolve(ControlPluginsV9, (e) =>
	e
		.state("sources", listOf(SourceRowV2))
		.result("checkUpdates", arr(SourceRowV2))
		.addMethod("cancel", SOURCE_METHODS.cancel.args, SOURCE_METHODS.cancel.result),
);

/**
 * Version 11 adds `changes`: what an Apply would take now, read on demand (the Plugins page's "What changed"), each
 * change `toApply` counts once (`ApplyChange`).
 */
const ControlPluginsV11 = evolve(ControlPluginsV10, (e) => e.addMethod("changes", obj({}), arr(ApplyChange)));

/**
 * Version 12 adds `pageErrors`: the errors signed-in people's pages hit, each attributed to its plugin (`PageError`,
 * `ServerRuntime.plugins.pageErrors`), whole (at most 20 a plugin), followed only while followed.
 */
const ControlPluginsV12 = evolve(ControlPluginsV11, (e) => e.addState("pageErrors", listOf(PageError)));

/** Version 13: a source's state `needs_p4` is `needs_pi_roam`, Pi Roam's name (`SourceRow`'s `SourceState`). */
export const ControlPlugins = evolve(ControlPluginsV12, (e) =>
	e.state("sources", listOf(SourceRow)).result("checkUpdates", arr(SourceRow)),
);

/**
 * Whether an apply's record failed somewhere: it stopped, a host failed, or a plugin failed on one (a host that stopped
 * during it, a session's worker ending, did not fail).
 */
export function recordFailed(record: ApplyRecord): boolean {
	return (
		record.stopped !== null ||
		record.steps.some(({ hosts }) =>
			hosts.some((host) => host.kind === "failed" || (host.kind === "reloaded" && host.failed.length > 0)),
		)
	);
}

/** Whether a source change's `outcome` leaves its source other than asked: refused, failed, or not on disk yet. */
export function outcomeUnsettled(
	outcome: SourceOutcome,
): outcome is Extract<SourceOutcome, { kind: "refused" | "failed" | "pending" }> {
	return outcome.kind === "refused" || outcome.kind === "failed" || outcome.kind === "pending";
}

/** The plugin tools' switches of version 1: the history's base (`PluginToolsKind`). */
export const PLUGIN_SWITCHES_V1 = [
	"apply",
	"restart",
	"config",
	"list",
	"switch",
	"sources",
	"check_updates",
	"install",
	"remove",
	"update",
	"retry",
	"new",
] as const;

/** The plugin tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const PLUGIN_SWITCHES = [
	"apply",
	"restart",
	"config",
	"errors",
	"list",
	"switch",
	"sources",
	"check_updates",
	"install",
	"remove",
	"update",
	"retry",
	"new",
] as const;

/**
 * The plugin tools (`pi.control.tools`), version 1: one switch per tool, seeded in Pi with every tool on; Use gives the
 * agents those switched on (`toolSwitches`). Each call still needs Work on This device.
 */
export const PluginToolsKindV1 = controlPlugin.thing("tools", toolSwitches(PLUGIN_SWITCHES_V1, "Plugin tools"));

/** One plugin tools switch and the switches off, of the current version. */
const { Tool: PluginToolSwitch, Disabled: PluginToolsOff } = switchSchemas(PLUGIN_SWITCHES);

/**
 * The plugin tools, version 2: the switch `errors` (the errors pages hit, `pi__control__plugins__errors`). Things made
 * at version 1 keep their switches (the value migrates as it is); version 1's holders read and are answered the
 * switches they know alone (`plugin-tools.ts` maps them).
 */
export const PluginToolsKind = PluginToolsKindV1.evolve(
	(e) =>
		e
			.state("disabled", PluginToolsOff)
			.method("switchTool", obj({ tool: PluginToolSwitch, on: bool() }), PluginToolsOff),
	{ input: obj({ disabled: PluginToolsOff }) },
);
