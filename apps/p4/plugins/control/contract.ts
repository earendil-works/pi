// The control plugin's contract (`@earendil-works/p4/v1/control`): the owner's live view of plugins and Apply
// (`pi.control.plugins`, target §21): what every plugin is and how it stands, what fails now on each host that runs, the
// last apply as the base recorded it (history), and `apply()`. Data only: the base's plugin state (`/v1`'s
// `ApplyRecord`, `PluginMarks`, `RunningHost`, ...) shown to the owner, each plugin's state and the chip's status worked
// out on the server by the one rule (failed wins over changed; a failure counts only while it is a running host's
// current one). The chrome's Plugins chip reads `status`, its Plugins page the lists.

import {
	ApplyRecord,
	arr,
	bool,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	ordered,
	PluginMarks,
	PluginPath,
	ProblemRow,
	RunningHost,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { controlPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * A plugin's state on the owner's Plugins page, the first that applies: needs install; failed now on a running host
 * (`changedSince` when it is also changed since: a failed build Chord keeps dirty is never shown as merely changed);
 * changed; loaded.
 */
export const PluginState = union([
	obj({ kind: lit("needs_install") }),
	obj({ kind: lit("failed"), changedSince: bool() }),
	obj({ kind: lit("changed") }),
	obj({ kind: lit("loaded") }),
]);

/** A plugin's state (see `PluginState`). */
export type PluginState = Static<typeof PluginState>;

/** A plugin the last discovery found, as the page lists it: its name, its root's real path, its facet kinds, its state. */
export const ListedPlugin = obj({ plugin: PluginPath, root: str(), facets: arr(str()), state: PluginState });

/** A plugin as the page lists it (see `ListedPlugin`). */
export type ListedPlugin = Static<typeof ListedPlugin>;

/**
 * A plugin failing now on one running host: the plugin, the host (`hostKey` names it among the hosts: `server`, `web`,
 * `session:<id>`) and Chord's lines of its failure there.
 */
export const FailingPlugin = obj({ plugin: PluginPath, hostKey: str(), host: RunningHost, lines: arr(str()) });

/** A plugin failing on a host (see `FailingPlugin`). */
export type FailingPlugin = Static<typeof FailingPlugin>;

/** What the owner's chip says: a plugin failing now, a restart needed, how many plugins changed, or nothing. */
export const PluginsStatus = union([
	obj({ kind: lit("failed") }),
	obj({ kind: lit("restart") }),
	obj({ kind: lit("changed"), count: int({ min: 1 }) }),
	obj({ kind: lit("none") }),
]);

/** What the owner's chip says (see `PluginsStatus`). */
export type PluginsStatus = Static<typeof PluginsStatus>;

/** The lists' orders: plugins by name, problems by path, failures by plugin then host. */
export const ListedPluginOrder = ordered(ListedPlugin, { key: ["plugin"] });
export const ProblemOrder = ordered(ProblemRow, { key: ["path"] });
export const FailingOrder = ordered(FailingPlugin, { key: ["plugin", "hostKey"] });

/**
 * The owner's live view of plugins, for the owner only (the things plugin's `admitOwner`): `status` the chip's (a
 * small value, the same while nothing it says changes); `plugins`, `problems` and `failing` the page's lists, whole,
 * each row told on its own as it changes (only while a list is watched); `marks` the plugins' marks (the base files a
 * restart would load); `lastApply` the last apply as recorded (history: a host it names may have restarted since);
 * `supervised` whether a supervisor runs the server (`ServerRuntime.supervised`). `apply()` runs the base's one apply
 * path and answers its record's number, the record itself arriving as `lastApply`; `restart()` restarts a supervised
 * server once it answered (refused `unavailable` on a server no supervisor would start again). Version 3: the status
 * and each plugin's state served, the rows as lists (a page from before reloads).
 */
export const ControlPlugins = controlPlugin.remote("plugins", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: {
		status: PluginsStatus,
		plugins: listOf(ListedPlugin),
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
	},
});
