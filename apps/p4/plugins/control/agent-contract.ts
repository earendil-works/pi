// What a session's agents may do to the server (`pi.control.agent-plugins { session }`, target §21): apply and
// restart, only while the session's agents hold Work on This device: the power of a shell on the server's machine.
// Not in the contract: only the control plugin's own worker facet holds it.

import {
	ApplyRecord,
	arr,
	bool,
	ConfigFileReport,
	EpochMs,
	method,
	obj,
	opt,
	Server,
	SessionId,
	type Static,
	str,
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
export const AgentPlugins = controlPlugin.remote("agent-plugins", {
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
