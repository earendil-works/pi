import { method, obj, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ownFilePlugin } from "./plugin.ts";

/** What the server's code reads of its file, and the version of a Pi contract it asks for. */
export const AtServer = ownFilePlugin.remote("at-server", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {},
	methods: { read: method(obj({}), str()) },
});

/** The same of a session's worker. */
export const AtWorker = ownFilePlugin.remote("at-worker", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: {},
	methods: { read: method(obj({}), str()) },
});
