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
	PluginNeed,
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
	WrittenFor,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { InstallAnswerV1, PluginDetailsV1, SourcePreviewV1 } from "./answers-v1.ts";
import { controlPlugin } from "./plugin.ts";

// Version 1's answers.
export { InstallAnswerV1, PluginDetailsV1, PreviewPluginV1, SourcePreviewV1 } from "./answers-v1.ts";
// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** `PluginState`'s members, which `PluginEntryState` ends with. */
const PLUGIN_STATES = [
	obj({ kind: lit("needs_install"), next: oneOf("apply", "restart") }),
	obj({ kind: lit("failed"), changedSince: bool() }),
	obj({ kind: lit("changed") }),
	obj({ kind: lit("loaded") }),
] as const;

/**
 * A plugin's state on the owner's Plugins page, the first that applies: needs install (`next`: what takes it, Apply
 * once its author ran `npm install`, or a restart of Pi where its install top lists `chord.external` packages,
 * `PluginMarks.restart`); failed now on a running host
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
 * don't run as it needs (their texts and names: `details`), its state and its switch (`null`: refused or shadowed).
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
 * What one plugin's view reads of it on demand: its manifest's warnings; the plugins it requires; what those that don't
 * run as it needs lack; the chosen plugins requiring it; which of README and CHANGELOG it has; its folder's real path;
 * the Pi Roam it was written for (`null`: one of this Pi Roam's own).
 */
export const PluginDetails = obj({
	warnings: arr(str()),
	requires: arr(PluginName),
	lacking: arr(PluginNeed),
	neededBy: arr(PluginName),
	docs: obj({ readme: bool(), changelog: bool() }),
	folder: str(),
	writtenFor: union([nul(), WrittenFor]),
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
 * attempt failed; its folder gone; refused by device policy; its copy asking for another Pi Roam version
 * (`needs_pi_roam`: the range it asks for, and the version that runs); a folder source whose dependencies changed (run
 * npm install there, then Apply, which accepts that install once npm's lockfiles show it; `next: "restart"` where its
 * install top lists `chord.external` packages, which only a restart of Pi loads).
 */
export const SourceState = union([
	obj({ kind: lit("ready") }),
	obj({ kind: lit("working"), step: oneOf("looking", "fetching", "installing", "publishing", "removing") }),
	obj({ kind: lit("pending"), pending: oneOf("install", "remove"), why: str() }),
	obj({ kind: lit("failed"), why: str(), at: EpochMs }),
	obj({ kind: lit("missing") }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("needs_pi_roam"), range: str(), runs: str() }),
	obj({ kind: lit("deps_changed"), next: oneOf("apply", "restart") }),
]);

/** How a plugin source stands (see `SourceState`). */
export type SourceState = Static<typeof SourceState>;

/**
 * One plugin source as the owner, the command and the agents see it: its key and label, where it is listed, whether it
 * is pinned, what runs (`running`) and what it asks for when that differs (`wanted`), its link's name, the plugins found
 * under it (declared names), What's new's boundary per plugin, its state, and its last update check (while it judged
 * what is listed now).
 */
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

/**
 * A staged plugin as the preview shows it: its name, title, description, version and its requirements' states: on, off
 * or missing now, `added` (not here yet, installed with it) or `updated` (here and too old, updated with it).
 */
export const PreviewPlugin = obj({
	name: PluginName,
	title: str(),
	description: str(),
	version: str(),
	requires: arr(obj({ name: PluginName, state: oneOf("on", "off", "missing", "added", "updated") })),
});

/** A staged plugin as the preview shows it (see `PreviewPlugin`). */
export type PreviewPlugin = Static<typeof PreviewPlugin>;

/** A looked-up source's fields: the one asked for, and each that comes with it. */
const PREVIEW_SOURCE = { source: PluginSourceKey, label: str(), artifact: Artifact, pinned: bool() };

/**
 * A source an install brings along, as its plugins say where a required plugin comes from (`requiresFrom`): what it
 * resolved to, what it runs now when it is here already and gets updated (`replaces`), its plugins, its warnings.
 */
export const PreviewWith = obj({
	...PREVIEW_SOURCE,
	replaces: union([nul(), Artifact]),
	plugins: arr(PreviewPlugin),
	warnings: arr(str()),
});

/** A source an install brings along (see `PreviewWith`). */
export type PreviewWith = Static<typeof PreviewWith>;

/** What a lookup and an install answer when there is no preview or nothing installed. */
const NOT_READY = [
	obj({ kind: lit("listed"), source: PluginSourceKey }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("failed"), why: str() }),
] as const;

/**
 * The inert preview of a source looked up or of a listed one's update: its ticket for the install, what it resolved to,
 * what it runs now (`replaces`: an update's), its plugins, the sources its install brings along, the switches it may turn
 * on, warnings.
 */
export const ReadyPreview = obj({
	kind: lit("ready"),
	ticket: str(),
	...PREVIEW_SOURCE,
	replaces: union([nul(), Artifact]),
	plugins: arr(PreviewPlugin),
	with: arr(PreviewWith),
	offered: arr(PluginName),
	warnings: arr(str()),
});

/** The inert preview of an install or update (see `ReadyPreview`). */
export type ReadyPreview = Static<typeof ReadyPreview>;

/**
 * A lookup's answer: the inert preview (`ReadyPreview`), the source listed already, a refusal (nothing kept), or
 * a failure (npm, git).
 */
export const SourcePreview = union([ReadyPreview, ...NOT_READY]);

/** A lookup's answer (see `SourcePreview`). */
export type SourcePreview = Static<typeof SourcePreview>;

/** What an install did to one source: its outcome and its plugins. */
const INSTALLED_SOURCE = { source: PluginSourceKey, label: str(), outcome: SourceOutcome, plugins: arr(PluginName) };

/**
 * Every install path's one answer (the page's Install, the agents' install, the command): installed (its outcome, its
 * plugins, what it brought along (`with`: installed or updated), what the person should know of it as the preview's
 * warnings said (`notes`: a plugin removed with an update, one that stays off or comes on), the batch's rollout, the answer of the switch turning
 * its requirements on, whether a restart is needed), listed already, refused before the commit (nothing kept), or
 * failed (nothing installed). It is installed whole or not at all, but for one case: an install that failed at a link and
 * could not be taken back stands, that source's outcome `pending` with what to do.
 */
export const InstallAnswer = union([
	obj({
		kind: lit("installed"),
		...INSTALLED_SOURCE,
		with: arr(obj(INSTALLED_SOURCE)),
		notes: arr(str()),
		rollout: Rollout,
		switched: union([nul(), ChangeAnswer]),
		restartNeeded: bool(),
	}),
	...NOT_READY,
]);

/** Every install path's answer (see `InstallAnswer`). */
export type InstallAnswer = Static<typeof InstallAnswer>;

/** Who requires which of some plugins: what is left without one when it goes. */
export const NeededBy = arr(obj({ plugin: PluginName, requires: PluginName }));

/** Who requires which of some plugins (see `NeededBy`). */
export type NeededBy = Static<typeof NeededBy>;

/**
 * What an update, a removal or a retry answers: each source's outcome, the plugins needing a removed one (prompts only),
 * the batch's rollout, whether a restart is needed.
 */
export const SourcesChanged = obj({
	kind: lit("changed"),
	sources: arr(obj({ source: PluginSourceKey, label: str(), outcome: SourceOutcome })),
	neededBy: NeededBy,
	rollout: Rollout,
	restartNeeded: bool(),
});

/** What an update, a removal or a retry answers (see `SourcesChanged`). */
export type SourcesChanged = Static<typeof SourcesChanged>;

/**
 * What an update answers: done (each source's outcome, those it brought along among them, and what the person should
 * know of it, as an install's `notes`), or nothing done yet, as the one source it was asked for needs a yes: it would
 * bring or update others or take a plugin away (`asks`: what, in words, and its preview, whose ticket `install` takes).
 */
export const UpdateAnswer = union([
	obj({ kind: lit("updated"), changed: SourcesChanged, notes: arr(str()) }),
	obj({ kind: lit("asks"), preview: ReadyPreview, why: str() }),
]);

/** What an update answers (see `UpdateAnswer`). */
export type UpdateAnswer = Static<typeof UpdateAnswer>;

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

/** A lookup's and an install's arguments; `holds`: refused unless the source holds that plugin. */
const LOOK_UP_FOR = obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT), holds: opt(PluginName) });
const LOOK_UP = obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT) });
const INSTALL = obj({ ticket: str({ max: 64 }), turnOn: arr(PluginName) });

/** The plugin sources' methods' arguments and answers, shared by `ControlPlugins` and the sources object. */
export const SOURCE_METHODS = {
	/**
	 * Looks a source up, and with it what its plugins say a required plugin comes from: the inert preview of all of it
	 * and its ticket (an hour), or why not. A relative folder needs `base`.
	 */
	lookUp: method(LOOK_UP_FOR, SourcePreview),
	/** Drops a looked-up source's ticket the person declined: its staged copies go at once (none waiting: nothing). */
	cancel: method(obj({ ticket: str({ max: 64 }) }), obj({})),
	/**
	 * Installs a looked-up source by its ticket with everything its preview says comes with it, all or nothing, turning
	 * on `turnOn` (within its preview's `offered`).
	 */
	install: method(INSTALL, InstallAnswer),
	/** Removes an app source: its plugins stop, their data stays. */
	removeSource: method(obj({ source: PluginSourceKey }), SourcesChanged),
	/**
	 * Updates a source to what its last check found (none: every source with an update). One that would bring or update
	 * others, or take a plugin away, asks first (`asks`), or, among every source, is left with why; `yes`: it is told to
	 * do all of that.
	 */
	update: method(obj({ source: opt(PluginSourceKey), yes: opt(bool()) }), UpdateAnswer),
	/** Who requires a listed source's plugins: asked before its removal. */
	neededBy: method(obj({ source: PluginSourceKey }), NeededBy),
	/** Tries a source's install or link again: it installs and rolls out code. */
	retrySource: method(obj({ source: PluginSourceKey }), SourcesChanged),
	/** Checks every source for updates now (reads only, never installs); the rows after. */
	checkUpdates: method(obj({}), arr(SourceRow)),
	/** Turns the update checks' own runs on or off; refused while the Pi's `pi.json` sets it. */
	setAutomatic: method(obj({ on: bool() }), obj({})),
} as const;

/** The plugin sources' methods as version 1 has them (see `SOURCE_METHODS`). */
export const SOURCE_METHODS_V1 = {
	lookUp: method(LOOK_UP, SourcePreviewV1),
	cancel: SOURCE_METHODS.cancel,
	install: method(INSTALL, InstallAnswerV1),
	removeSource: SOURCE_METHODS.removeSource,
	update: method(obj({ source: opt(PluginSourceKey) }), SourcesChanged),
	retrySource: SOURCE_METHODS.retrySource,
	checkUpdates: SOURCE_METHODS.checkUpdates,
	setAutomatic: SOURCE_METHODS.setAutomatic,
} as const;

/**
 * The owner's live view of plugins, for the owner only (the things plugin's `admitOwner`): `status` the chip's (a
 * small value, the same while nothing it says changes); `plugins` the plugin folders with their manifests, verdicts and
 * switches, a window at a time (`more` loads the next), `problems` and `failing` whole, each row told on its own as it
 * changes (only while a list is watched); `marks` the plugins' marks (the base files a restart would load);
 * `lastApply` the last apply as recorded (history: a host it names may have restarted since); `supervised` whether a
 * supervisor runs the server (`ServerRuntime.supervised`); `policy` the device policy over plugins
 * (`ServerRuntime.plugins.policy`: whether the owner's plugin roots load, and what the device policy's files now would
 * change at the next start); `sources` the plugin sources (each as `SourceRow`, whole) and `updates` the update checks'
 * schedule; `toApply` how many changes an Apply would take now, over every row (`toApplyOf`: the Apply button and its
 * count, also for owed work no row shows); `pageErrors` the errors signed-in people's pages hit, each attributed to its
 * plugin (`PageError`, `ServerRuntime.plugins.pageErrors`), whole (at most 20 a plugin), followed only while followed.
 * `apply()` runs the base's one apply path and answers its record's number, the record itself arriving as
 * `lastApply`; `restart()` restarts a supervised server once it answered (refused `unavailable` on a server no
 * supervisor would start again). `details`, `file` and `topics` read one listed plugin's own files now (an unknown
 * row, or a topic it doesn't list, refused `invalid`). `switch` turns plugins on or off
 * (`ServerRuntime.plugins.change`) and answers each switched plugin's state after the change (`SwitchedAnswer`, by the
 * page's one rule). `recheck` is Check again on one plugin folder (`ServerRuntime.plugins.recheck`), a targeted apply
 * of it and the folders claiming its name, answered applied or refused with why (`RecheckAnswer`: nothing built).
 * `changes` reads what an Apply would take now (the Plugins page's "What changed"), each change `toApply` counts once
 * (`ApplyChange`). The source methods (`SOURCE_METHODS`) pass to the sources object's.
 */
export const ControlPluginsV1 = controlPlugin.remote("plugins", {
	version: 1,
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
		policy: PluginsPolicy,
		sources: listOf(SourceRow),
		updates: UpdatesState,
		toApply: int({ min: 0 }),
		pageErrors: listOf(PageError),
	},
	methods: {
		/** Builds the changed plugins and rolls them out, as `pi-roam apply` does: the record's number. */
		apply: method(obj({}), obj({ seq: int() })),
		restart: method(obj({}), obj({})),
		/** Loads the next window of `plugins`. */
		more: method(),
		/** The plugin's warnings, requirements, who requires it, which of README and CHANGELOG it has, its folder. */
		details: method(PluginRowKey, PluginDetailsV1),
		/** One text of the plugin, read now: its README, its CHANGELOG or a topic. */
		file: method(obj({ ...ROW_KEY, file: PluginFileRef }), PluginText),
		/** The plugin's topics after `after` (`null`: from the first), `TOPICS_PAGE` at a time, each as `TopicRow`. */
		topics: method(obj({ ...ROW_KEY, after: union([nul(), str()]) }), obj({ topics: arr(TopicRow), more: bool() })),
		switch: method(SwitchRequest, SwitchedAnswer),
		...SOURCE_METHODS_V1,
		recheck: method(PluginRowKey, RecheckAnswer),
		changes: method(obj({}), arr(ApplyChange)),
	},
});

/**
 * The owner's live view of plugins (`ControlPluginsV1`), version 2: a lookup, an install and an update say what comes
 * with it, a plugin's details what each requirement lacks, and `neededBy` who needs a source before it is removed.
 */
export const ControlPlugins = evolve(ControlPluginsV1, (e) =>
	e
		.method("lookUp", SOURCE_METHODS.lookUp.args, SOURCE_METHODS.lookUp.result)
		.result("install", InstallAnswer)
		.method("update", SOURCE_METHODS.update.args, SOURCE_METHODS.update.result)
		.result("details", PluginDetails)
		.addMethod("neededBy", SOURCE_METHODS.neededBy.args, SOURCE_METHODS.neededBy.result),
);

/**
 * Whether an apply's record failed somewhere: it stopped, a host failed, a plugin failed on one (a host that stopped
 * during it, a session's worker ending, did not fail), or a build failed that no host ran.
 */
export function recordFailed(record: ApplyRecord): boolean {
	return (
		record.stopped !== null ||
		record.steps.some(
			({ hosts, unreported = [] }) =>
				unreported.length > 0 ||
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
 * The plugin tools (`pi.control.tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents
 * those switched on (`toolSwitches`). Each call still needs Work on This device.
 */
export const PluginToolsKind = controlPlugin.thing("tools", toolSwitches(PLUGIN_SWITCHES, "Plugin tools"));
