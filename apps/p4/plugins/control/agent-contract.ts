// What a session's agents may do to the server (`pi.control.agent-plugins { session }`, target §21): apply, restart,
// read the config files, list the plugins and turn them on and off, only while the session's agents hold Work on This device: the power of a shell on the server's machine.
// Not in the contract: only the control plugin's own worker facet holds it.

import {
	ApplyRecord,
	arr,
	bool,
	ChangeAnswer,
	ConfigFileReport,
	EpochMs,
	evolve,
	method,
	nul,
	obj,
	opt,
	PluginName,
	PluginOrigin,
	PluginSwitch,
	Server,
	SessionId,
	type Static,
	SwitchRequest,
	str,
	union,
} from "@earendil-works/p4/v1";
import { controlPlugin } from "./plugin.ts";

/** An apply's fields as the agents get them (`AgentApplied`; the apply tool's answer adds its kind). */
export const APPLIED = { plugins: arr(str()), record: ApplyRecord };

/**
 * An apply as the agents get it: the plugins it added, changed or removed on some host (sorted; none when nothing had
 * changed), and its record (each step's hosts with what failed there and Chord's lines, the step that stopped it, the
 * base files that need a restart, whether every base was compared).
 */
export const AgentApplied = obj(APPLIED);

/** An apply as the agents get it (see `AgentApplied`). */
export type AgentApplied = Static<typeof AgentApplied>;

/** A start that died before it served (`ServerRuntime.failedStarts`): when, and how it ended ("exit 1"). */
export const FailedStart = obj({ at: EpochMs, exit: str() });

/**
 * The config files as the agents read them (the config tool's answer): each file's layers, shown parts, problems and
 * owners' entries, all through its display (no value of a credential), and, for a check, whether every file settled
 * and every owner reported.
 */
export const AgentConfig = obj({ files: arr(ConfigFileReport), checked: bool() });

/** The config files as the agents read them (see `AgentConfig`). */
export type AgentConfig = Static<typeof AgentConfig>;

/**
 * A plugin as the agents' list shows it, as `p4 plugin list --json` prints it: its name, title and description, where it
 * comes from, its switch (`null`: refused or shadowed), its state on the Plugins page (its kind), the plugins it
 * requires and those of them that are off.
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
 * `restart()` also on a server no supervisor runs (`unavailable`: it would only stop), and where the checkout would not
 * start (`unavailable`, each problem with what to run: `ServerRuntime.startCheck`). `config({ check? })` answers the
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
		apply: method(obj({}), AgentApplied),
		restart: method(obj({}), obj({})),
		config: method(obj({ check: opt(bool()) }), AgentConfig),
	},
});

/**
 * Version 4 adds `list` (every listed plugin with its switch and state, `AgentPluginRow`) and `switch` (plugins turned on
 * or off through `ServerRuntime.plugins.change`, answered refused, delivered or owed), both only with Work on This
 * device.
 */
export const AgentPlugins = evolve(AgentPluginsV3, (e) =>
	e.addMethod("list", obj({}), AgentPluginList).addMethod("switch", SwitchRequest, ChangeAnswer),
);
