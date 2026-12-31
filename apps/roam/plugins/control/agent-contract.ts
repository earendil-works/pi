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
	type Schema,
	Server,
	SessionId,
	type Static,
	SwitchRequest,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { InstallAnswerV1 } from "./answers-v1.ts";
import { InstallAnswer, SOURCE_TEXT, SourceRow, SourcesChanged, SwitchedAnswer } from "./contract.ts";
import { controlPlugin } from "./plugin.ts";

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
export const APPLIED = { plugins: arr(str()), record: ApplyRecord, pageErrors: AppliedPageErrors };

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

/** A new plugin's answer whose install answers as `install`. */
const newPluginAnswer = <S extends Schema>(install: S) =>
	obj({
		kind: lit("made"),
		folder: FolderPath,
		files: arr(str()),
		install: union([install, obj({ kind: lit("not_known"), why: str() })]),
		lines: arr(str()),
		failed: bool(),
	});

/**
 * A new plugin's answer (the agents' `new`, `pi-roam plugin new` through the control plugin's `plugin-new`): the folder
 * the scaffold made, always, with its files; the install of it as a folder source as the sources answered it, or
 * `not_known` (its answer was lost: the sources object released, a disconnect); the lines the command prints and the
 * tool shows after the made folder, and whether it failed (`sourceAnswer`'s verdict; `not_known` always).
 */
export const NewPluginAnswer = newPluginAnswer(InstallAnswer);

/** A new plugin's answer (see `NewPluginAnswer`). */
export type NewPluginAnswer = Static<typeof NewPluginAnswer>;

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
 * The session's agents' control of the server, held by the session's worker only, each member only while the session's
 * agents hold Work on This device (`forbidden` else). `started` is when the server process started (constant for its
 * life, also across a plugin reload), so a restart's caller tells a new server from the one it asked; `howStarted` the
 * starts that died before this one served (its supervisor tried again) and the server's log, which says why (asked only
 * after a restart, never at binding). `apply()` builds the changed plugins and rolls them out (the server, the running workers, this one too,
 * the page) and answers the record and the plugins it touched that have page errors at its answer; `restart()`
 * answers, then the server closes and its supervisor starts it again: refused on a server no supervisor runs
 * (`unavailable`: it would only stop), and where the start would not serve (`unavailable`: the checkout, each problem
 * with what to run, or the device policy's problems: `ServerRuntime.startCheck`). `config({ check? })` answers the
 * config files' report (`check`: read everything again and wait for the owners' reports). `list` gives every listed
 * plugin with its switch and state (`AgentPluginRow`); `switch` turns plugins on or off through
 * `ServerRuntime.plugins.change` and answers each switched plugin's state after the change (`SwitchedAnswer`). The
 * plugin sources (`pi.control.sources`): `sources` (the rows), `install` (look up and install in one call: no confirm,
 * as the call itself shows in the transcript), `removeSource`, `update` (one source, or every source with an update),
 * `retrySource` and `checkUpdates` (reads only; the rows after). `new` writes a plugin repository into a new folder on
 * the server's machine (`ServerRuntime.newPlugin`) and adds it as a folder source (`NewPluginAnswer`). `errors` reads
 * the errors pages hit (`ServerRuntime.plugins.pageErrors`, one plugin's when named).
 */
export const AgentPluginsV1 = controlPlugin.remote("agent-plugins", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { started: EpochMs },
	methods: {
		apply: method(obj({}), AgentApplied),
		restart: method(obj({}), obj({})),
		config: method(obj({ check: opt(bool()) }), AgentConfig),
		list: method(obj({}), AgentPluginList),
		switch: method(SwitchRequest, SwitchedAnswer),
		sources: method(obj({}), arr(SourceRow)),
		install: method(obj({ source: SOURCE_TEXT, turnOn: opt(arr(PluginName)) }), InstallAnswerV1),
		removeSource: method(obj({ source: PluginSourceKey }), SourcesChanged),
		update: method(obj({ source: opt(PluginSourceKey) }), SourcesChanged),
		retrySource: method(obj({ source: PluginSourceKey }), SourcesChanged),
		checkUpdates: method(obj({}), arr(SourceRow)),
		new: method(NewPluginArgs, newPluginAnswer(InstallAnswerV1)),
		howStarted: method(obj({}), ServerStart),
		errors: method(obj({ plugin: opt(PluginName) }), AgentPageErrors),
	},
});

/** What an install takes from the agents; `alone`: refused when it would bring other sources along. */
const AgentInstall = obj({ source: SOURCE_TEXT, turnOn: opt(arr(PluginName)), alone: opt(bool()) });

/**
 * The session's agents' control of the server (`AgentPluginsV1`), version 2: an install brings along what the plugin
 * requires, and says so. A holder of version 1 couldn't be told: its installs are `alone`.
 */
export const AgentPlugins = evolve(AgentPluginsV1, (e) =>
	e.args("install", AgentInstall).result("install", InstallAnswer).result("new", NewPluginAnswer),
);
