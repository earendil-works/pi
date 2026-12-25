// Who a call acts for, asked by the tests of a person renamed on their open links: one object on the server, one on a
// session's worker, each answering the name of the call's principal, at once or once the test lets it.

import { method, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { callerProbePlugin } from "./plugin.ts";

const methods = {
	/** The caller's name. */
	name: method(undefined, str()),
	/** The caller's name, answered once `letGo` was called. */
	held: method(undefined, str()),
	/** Lets every `held` under way answer; answers how many there were. */
	letGo: method(undefined, str()),
};

/** On the server. */
export const ServerCaller = callerProbePlugin.remote("server-caller", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods,
});

/** On session `session`'s worker. */
export const WorkerCaller = callerProbePlugin.remote("worker-caller", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	methods,
});
