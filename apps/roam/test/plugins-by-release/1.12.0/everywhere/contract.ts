import { method, obj, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { everywherePlugin } from "./plugin.ts";

/** Which versions of Pi's contracts the server's code asks for, and that it is answered. */
export const AtServer = everywherePlugin.remote("at-server", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {},
	methods: { asked: method(obj({}), str()) },
});

/** The same of a session's worker. */
export const AtWorker = everywherePlugin.remote("at-worker", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: {},
	methods: { asked: method(obj({}), str()) },
});
