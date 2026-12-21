// The end-to-end walk's test plugin (ERNDL-1250 test 18): a model provider kind (`roam-test-walk.provider`: its worker
// part gives a faux provider scripted with the document tools' turn), the session worker's object a test sends to the
// agent through (`Walk`), and a gate on the server a script's `walk__wait` call waits at (`WalkGate`), so a test changes
// a tick while the script waits.

import { arr, bool, method, obj, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import type { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { walkPlugin } from "./plugin.ts";

/** A model provider for the walk: the agents use it. */
export const WalkProvider = walkPlugin.thing("provider", {
	version: 1,
	ticks: { use: { label: { namespace: walkPlugin.name, key: "use", params: [] }, for: "agents", atLeast: "viewer" } },
});

/** The session worker's object a test sends to the agent through (the server only). */
export const Walk = walkPlugin.remote("walk", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Sends `text` to the main conversation; answers how its run settled and the last tool result's text. */
		send: method(obj({ text: str(), document: str<DocumentId>() }), obj({ status: str(), tool: str() })),
		/** The document tools the main conversation's agent has installed now (what its next request offers), sorted. */
		documentTools: method(undefined, arr(str())),
	},
});

/** The gate a script waits at: entered by the script's `walk__wait`, opened by the test. */
export const WalkGate = walkPlugin.remote("gate", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { entered: bool(), opened: bool() },
	methods: { enter: method(), open: method() },
});
