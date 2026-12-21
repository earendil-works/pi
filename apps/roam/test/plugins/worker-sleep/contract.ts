// The worker sleep probe (test/worker-sleep.test.ts): calls a gate parks until a person answers, as an approvals plugin
// would (target §12), a mailbox on the server that keeps one request per gated call across the worker's stops, and the
// session worker's probe through which the test submits, answers, and reads what Durable and the worker hold.

import { bool, int, method, obj, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { workerSleepPlugin } from "./plugin.ts";

/**
 * The server's mailbox (the server only): `raise(key)` answers the request for a gated call's key, made at its first
 * raise and the same at every later one; `close(key)` withdraws it; `requests(session)` lists that session's as JSON
 * (`[key, { request, closed, raises }][]`). It lives on the server, so it outlives every worker.
 */
export const Mailbox = workerSleepPlugin.remote("mailbox", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { raise: method(str(), str()), close: method(str()), requests: method(SessionId, str()) },
});

/**
 * Session `session`'s worker's probe (the server only): its `pid`; `submit` sends the main conversation an input;
 * `inspect` answers JSON of the worker and its Durable (`wake`, `WorkerBusy`, `pi.live`, the tasks, the gate's passes
 * and the tools' runs, the transcript); `answer` delivers a decision to a parked call's request in a transaction, as an
 * inbox's delivery does (which leaves a paused harness paused); `signal` delivers it with Durable's `signal()`, which
 * starts scheduling at once.
 */
export const WorkerSleepProbe = workerSleepPlugin.remote("probe", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { pid: int() },
	methods: {
		submit: method(obj({}), int()),
		inspect: method(obj({}), str()),
		answer: method(obj({ task: int(), request: str(), allow: bool() }), str()),
		signal: method(obj({ task: int(), request: str(), allow: bool() }), str()),
	},
});
