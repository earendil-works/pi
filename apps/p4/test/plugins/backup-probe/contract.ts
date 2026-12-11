// The backup end to end's probe plugin: a session worker's object through which the test commits rows to the session's
// store (`BackupProbe`), what the backup then uploads, as a person's message would.

import { int, method, obj, Session, SessionId } from "@earendil-works/p4/v1";
import { backupProbePlugin } from "./plugin.ts";

/** Session `session`'s worker's writer (the server only): `write` commits row `n` to the session's store. */
export const BackupProbe = backupProbePlugin.remote("probe", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { write: method(int()) },
});
