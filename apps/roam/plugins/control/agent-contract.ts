// What a session's agents may do to the server (`pi.control.agent-plugins { session }`, target §21): apply, restart,
// read the config files and the errors pages hit, list the plugins, turn them on and off, change the plugin sources
// and make a new plugin, only while the session's agents hold Work on This device: the power of a shell on the
// server's machine.
// Not in the contract: only the control plugin's own worker facet holds it.

import {
	ApplyRecord,
	arr,
	bool,
	Caller,
	ChangeAnswer,
	ConfigFileReport,
	EpochMs,
	evolve,
	FolderPath,
	int,
	lit,
	method,
	NewPluginArgs,
	nul,
	obj,
	opt,
	PageErrorKind,
	PluginName,
	PluginOrigin,
	PluginSourceKey,
	PluginSwitch,
	Server,
	SessionId,
	type Static,
	SwitchRequest,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import {
	InstallAnswer,
	SOURCE_TEXT,
	SourceRow,
	SourceRowV1,
	SourceRowV2,
	SourcesChanged,
	SwitchedAnswer,
} from "./contract.ts";
import { controlPlugin } from "./plugin.ts";

/** An apply's fields as holders of version 9 and before get them: its plugins and its record. */
const APPLIED_V9 = { plugins: arr(str()), record: ApplyRecord };

/** A plugin an apply touched with errors pages hit at its answer: its name as the record's lines name it, how many. */
export const AppliedPageErrors = arr(obj({ plugin: str(), errors: int() }));

/** The plugins an apply touched with errors pages hit (see `AppliedPageErrors`). */
export type AppliedPageErrors = Static<typeof AppliedPageErrors>;

/**
 * An apply's fields as the agents get them (`AgentApplied`; the apply tool's answer adds its kind): the plugins it
 * added, changed or removed on some host (sorted; none when nothing had changed), its record (each step's hosts with
 * what failed there and Chord's lines, the step that stopped it, the base files that need a restart, whether every
 * base was compared), and of the plugins it touched those with errors pages hit at its answer (`pageErrors`: none
 * for an apply that published their scripts anew, which clears them; the pages load the new scripts after it).
 */
export const APPLIED = { ...APPLIED_V9, pageErrors: AppliedPageErrors };

/** An apply as the agents get it (see `APPLIED`). */
export const AgentApplied = obj(APPLIED);

/** An apply as the agents get it (see `AgentApplied`). */
export type AgentApplied = Static<typeof AgentApplied>;

/** A start that died before it served (`ServerRuntime.failedStarts`): when it ended, and how ("exit 1"). */
export const FailedStart = obj({ at: EpochMs, exit: str() });

/** A start that died before it served (see `FailedStart`). */
export type FailedStart = Static<typeof FailedStart>;

/** How this server process started: the starts that died before it served, and the server's log that says why. */
export const ServerStart = obj({ failedStarts: arr(FailedStart), log: str() });

/**
 * The config files as the agents read them (the config tool's answer): each file's layers, shown parts, problems and
 * owners' entries, all through its display (no value of a credential), and, for a check, whether every file settled
 * and every owner reported.
 */
export const AgentConfig = obj({ files: arr(ConfigFileReport), checked: bool() });

/** The config files as the agents read them (see `AgentConfig`). */
export type AgentConfig = Static<typeof AgentConfig>;

/**
 * A plugin as the agents' list shows it, as `pi-roam plugin list --json` prints it: its name, title and description,
 * where it comes from, its switch (`null`: refused or shadowed), its state on the Plugins page (its kind), the plugins
 * it requires and those of them that are off.
 */
export const AgentPluginRow = obj({
	name: PluginName,
	title: str(),
	description: str(),
	origin: PluginOrigin,
	switch: union([nul(), PluginSwitch]),
	state: str(),
	requires: arr(PluginName),
	needs: arr(PluginName),
});

/** The agents' list of plugins (the list tool's answer). */
export const AgentPluginList = obj({ plugins: arr(AgentPluginRow) });

/** The agents' list of plugins (see `AgentPluginList`). */
export type AgentPluginList = Static<typeof AgentPluginList>;

/**
 * The session's agents' control of the server, held by the session's worker only. `started` is when the server
 * process started (constant for its life, also across a plugin reload), so a restart's caller tells a new server from
 * the one it asked; `failedStarts` the starts that died before this one served (its supervisor tried again), and `log`
 * the server's log, which says why. `apply()` builds the changed plugins and rolls them out (the server, the running
 * workers, this one too, the page) and answers the record; `restart()` answers, then the server closes and its
 * supervisor starts it again. Both refuse unless the session's agents hold Work on This device (`forbidden`);
 * `restart()` also on a server no supervisor runs (`unavailable`: it would only stop), and where the start would not
 * serve (`unavailable`: the checkout, each problem with what to run, or the device policy's problems:
 * `ServerRuntime.startCheck`). `config({ check? })` answers the
 * config files' report (`check`: read everything again and wait for the owners' reports), also only with Work on This
 * device. Version 2: `failedStarts`, `log`; version 3: `config`.
 */
const AgentPluginsV3 = controlPlugin.remote("agent-plugins", {
	version: 3,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { started: EpochMs, failedStarts: arr(FailedStart), log: str() },
	methods: {
		apply: method(obj({}), obj(APPLIED_V9)),
		restart: method(obj({}), obj({})),
		config: method(obj({ check: opt(bool()) }), AgentConfig),
	},
});

/**
 * Version 4 adds `list` (every listed plugin with its switch and state, `AgentPluginRow`) and `switch` (plugins turned on
 * or off through `ServerRuntime.plugins.change`, answered refused, delivered or owed), both only with Work on This
 * device.
 */
const AgentPluginsV4 = evolve(AgentPluginsV3, (e) =>
	e.addMethod("list", obj({}), AgentPluginList).addMethod("switch", SwitchRequest, ChangeAnswer),
);

/**
 * Version 5 adds the plugin sources (`pi.control.sources`), each only with Work on This device as apply: `sources` (the
 * rows), `install` (look up and install in one call: no confirm, as the call itself shows in the transcript),
 * `removeSource`, `update` (one source, or every source with an update), `retrySource` and `checkUpdates` (reads
 * only; the rows after).
 */
const AgentPluginsV5 = evolve(AgentPluginsV4, (e) =>
	e
		.addMethod("sources", obj({}), arr(SourceRowV1))
		.addMethod("install", obj({ source: SOURCE_TEXT, turnOn: opt(arr(PluginName)) }), InstallAnswer)
		.addMethod("removeSource", obj({ source: PluginSourceKey }), SourcesChanged)
		.addMethod("update", obj({ source: opt(PluginSourceKey) }), SourcesChanged)
		.addMethod("retrySource", obj({ source: PluginSourceKey }), SourcesChanged)
		.addMethod("checkUpdates", obj({}), arr(SourceRowV1)),
);

/** Version 6: `switch` answers each switched plugin's state after the change too (`SwitchedAnswer`). */
const AgentPluginsV6 = evolve(AgentPluginsV5, (e) => e.result("switch", SwitchedAnswer));

/**
 * A new plugin's answer (the agents' `new`, `pi-roam plugin new` through the control plugin's `plugin-new`): the folder
 * the scaffold made, always, with its files; the install of it as a folder source as the sources answered it, or
 * `not_known` (its answer was lost: the sources object released, a disconnect); the lines the command prints and the
 * tool shows after the made folder, and whether it failed (`sourceAnswer`'s verdict; `not_known` always).
 */
export const NewPluginAnswer = obj({
	kind: lit("made"),
	folder: FolderPath,
	files: arr(str()),
	install: union([InstallAnswer, obj({ kind: lit("not_known"), why: str() })]),
	lines: arr(str()),
	failed: bool(),
});

/** A new plugin's answer (see `NewPluginAnswer`). */
export type NewPluginAnswer = Static<typeof NewPluginAnswer>;

/**
 * Version 7 adds `new`: a plugin repository written into a new folder on the server's machine
 * (`ServerRuntime.newPlugin`) and added as a folder source (`NewPluginAnswer`), only with Work on This device.
 */
const AgentPluginsV7 = evolve(AgentPluginsV6, (e) => e.addMethod("new", NewPluginArgs, NewPluginAnswer));

/** Version 8: the sources' rows say the Pi Roam version that runs beside a `needs_p4` source's range (`SourceRowV2`). */
const AgentPluginsV8 = evolve(AgentPluginsV7, (e) =>
	e.result("sources", arr(SourceRowV2)).result("checkUpdates", arr(SourceRowV2)),
);

/**
 * Version 9: the worker asks how the server started only after a restart. Binding the object must not read the
 * restart check's members: agents can still apply on a running base without them. Like restart, only with Work on
 * This device.
 */
const AgentPluginsV9 = evolve(AgentPluginsV8, (e) =>
	e.removeState("failedStarts").removeState("log").addMethod("howStarted", obj({}), ServerStart),
);

/**
 * An error pages hit as the agents read it (`PageError`): its plugin by its declared name (its Chord name where it has
 * none; `null`: the page's own, no plugin's script threw it), the rest as the base keeps it, who sent it among it.
 */
export const AgentPageError = obj({
	plugin: union([nul(), str()]),
	kind: PageErrorKind,
	message: str(),
	where: union([nul(), str()]),
	component: union([nul(), str()]),
	stack: arr(str()),
	count: int(),
	pages: int(),
	first: EpochMs,
	last: EpochMs,
	by: Caller,
	name: str(),
	owner: bool(),
});

/** An error pages hit as the agents read it (see `AgentPageError`). */
export type AgentPageError = Static<typeof AgentPageError>;

/** The errors pages hit as the agents read them: the newest first, and how many pages or their bounds dropped. */
export const AgentPageErrors = obj({ errors: arr(AgentPageError), dropped: int() });

/** The errors pages hit as the agents read them (see `AgentPageErrors`). */
export type AgentPageErrors = Static<typeof AgentPageErrors>;

/**
 * Version 10 adds `errors` (the errors pages hit, `ServerRuntime.plugins.pageErrors`, one plugin's when named), and an
 * apply answers the plugins it touched that have page errors at its answer (`pageErrors`); both only with Work on This
 * device.
 */
const AgentPluginsV10 = evolve(AgentPluginsV9, (e) =>
	e.addMethod("errors", obj({ plugin: opt(PluginName) }), AgentPageErrors).result("apply", AgentApplied),
);

/** Version 11: a source's state `needs_p4` is `needs_pi_roam`, Pi Roam's name (`SourceRow`'s `SourceState`). */
export const AgentPlugins = evolve(AgentPluginsV10, (e) =>
	e.result("sources", arr(SourceRow)).result("checkUpdates", arr(SourceRow)),
);
