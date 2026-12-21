// The backup end to end's probe plugin: a session worker's object through which the test commits rows to the session's
// store (`BackupProbe`), what the backup then uploads, as a person's message would; and a text a restore carries over
// (`CarryProbe`).

import { int, method, nul, obj, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { backupProbePlugin } from "./plugin.ts";

/** Session `session`'s worker's writer (the server only): `write` commits row `n` to the session's store. */
export const BackupProbe = backupProbePlugin.remote("probe", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { write: method(int()) },
});

/** The text a restore carries over (the server only): `set` on the new Pi, `applied` on the restored one. */
export const CarryProbe = backupProbePlugin.local("carry", {
	version: 1,
	params: {},
	members: { set: method(str()), applied: method(obj({}), union([str(), nul()])) },
});
