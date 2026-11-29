// The probe's contracts: what the tests drive a session's worker with (`Probe`), and the answers the probe's server
// facet serves as `SessionAgent` (`ProbeAgents`), which the route to session workers holds before it admits a caller
// (the harness plugin serves `SessionAgent` in a Pi; p4's base serves none).

import { arr, bool, local, method, num, obj, queries, remote, Session, str } from "@earendil-works/p4/v1";

/** The probe on a session's worker, for whoever the route let reach that worker. */
export const Probe = remote("probe.probe", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	state: { pid: num() },
	methods: {
		/** Sets the probe's `WorkerBusy` count. */
		busy: method(num()),
		/** Exits the worker with code 1. */
		crash: method(),
		/** Switches the session store's outbox, as the backup plugin does (`store.setOutbox`). */
		outbox: method(bool()),
		/** Every line the worker reported since it loaded the probe (`reportError`, the host's `onError`). */
		reported: method(obj({}), arr(str())),
	},
});

/** Who the probe lets in on a session's agent thing (server code only): what `SessionAgent` answers, by caller. */
export const ProbeAgents = local("probe.agents", {
	version: 1,
	params: {},
	members: {
		/** The ticks a caller (`callerKey`) holds on a session's agent thing: no row, not let in. */
		answers: queries(obj({ ticks: arr(str()) }), { one: obj({ session: str(), caller: str() }) }),
		/** Lets `caller` in on session `session`'s agent thing with `ticks`. */
		letIn: method(obj({ session: str(), caller: str(), ticks: arr(str()) })),
		/** Takes `caller` out again: `SessionAgent` answers `null`. */
		shut: method(obj({ session: str(), caller: str() })),
	},
});
