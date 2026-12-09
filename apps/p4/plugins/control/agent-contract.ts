// What a session's agents may do to the server (target §21, "Plugins"; target §6, "The control plugin's tools"):
// `pi.control.agent-plugins { session }`, the object the control plugin's worker tools call. Its `apply()` is the base's
// one apply path, as `p4 apply` is, and its `restart()` restarts a supervised server, both only while the session's
// agents hold Work on This device: the power of a shell on the server's machine. Plugin-internal (not in `/v1`): only
// the control plugin's own worker facet holds it.

import { ApplyRecord, arr, EpochMs, method, obj, Server, SessionId, type Static, str } from "@earendil-works/p4/v1";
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

/**
 * The session's agents' control of the server, held by the session's worker only. `started` is when the server
 * process started (constant for its life, also across a plugin reload), so a restart's caller tells a new server from
 * the one it asked. `apply()` builds the changed plugins and rolls them out (the server, the running workers, this one
 * too, the page) and answers the record; `restart()` answers, then the server closes and its supervisor starts it
 * again. Both refuse unless the session's agents hold Work on This device (`forbidden`); `restart()` also on a server
 * no supervisor runs (`unavailable`: it would only stop).
 */
export const AgentPlugins = controlPlugin.remote("agent-plugins", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { started: EpochMs },
	methods: {
		apply: method(obj({}), AgentApplied),
		restart: method(obj({}), obj({})),
	},
});
