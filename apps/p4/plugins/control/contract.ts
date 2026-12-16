// The control plugin's contract (`@earendil-works/p4/v1/control`): the owner's live view of plugins and Apply.
// Data only: each plugin's state and the chip's status are worked out on the server by the one rule (refused and
// shadowed folders first; failed wins over changed; a failure counts only while it is a running host's current one).
// Every field of a row is bounded: a plugin's warnings, requirements, files and topics come per plugin on demand.

import {
	ApplyRecord,
	arr,
	bool,
	ChangeAnswer,
	evolve,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	ordered,
	PluginManifestFields,
	PluginMarks,
	PluginName,
	PluginOrigin,
	PluginPath,
	PluginSwitch,
	PluginsPolicy,
	PluginText,
	ProblemRow,
	RunningHost,
	Server,
	ShadowedBy,
	type Static,
	SwitchRequest,
	str,
	UnshownWhy,
	union,
} from "@earendil-works/p4/v1";
import { controlPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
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

/** A plugin folder as the page lists it (see `PluginEntry`). */
export type PluginEntry = Static<typeof PluginEntry>;

/** A row's key's fields, which the methods' arguments start with. */
const ROW_KEY = { plugin: PluginPath, root: str() };

/** A row of the Plugins page by its key: its Chord name and its root's real path. */
export const PluginRowKey = obj(ROW_KEY);

/** A row's key (see `PluginRowKey`). */
export type PluginRowKey = Static<typeof PluginRowKey>;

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

/** The lists' orders: plugins by Chord name then root, problems by path, failures by plugin then host. */
export const PluginEntryOrder = ordered(PluginEntry, { key: ["plugin", "root"] });
export const ProblemOrder = ordered(ProblemRow, { key: ["path"] });
export const FailingOrder = ordered(FailingPlugin, { key: ["plugin", "hostKey"] });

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
		/** Builds the changed plugins and rolls them out, as `p4 apply` does: the record's number. */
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
export const ControlPlugins = evolve(ControlPluginsV5, (e) => e.addMethod("switch", SwitchRequest, ChangeAnswer));
