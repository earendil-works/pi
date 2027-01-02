// The bench chat's object on a session's worker: it writes what the bench's own server would show (`fake-server.ts`): entries as
// Durable keeps them, and what the conversation is doing now (`pi.live`).

import { method, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { benchChatPlugin } from "./plugin.ts";

export const BenchChat = benchChatPlugin.remote("chat", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Commits `json`: `{ entries: { kind, data?, model? }[], live?: LiveState }`, in one commit. */
		write: method(obj({ json: str() })),
	},
});
