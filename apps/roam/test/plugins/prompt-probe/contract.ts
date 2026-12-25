// The prompt probe: the system prompt of a session on its own worker, for a test whose server runs real workers. The
// transcript's feed sends no prompt, and `testHarness`, which has it, runs its worker itself.

import { arr, method, nul, obj, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { promptProbePlugin } from "./plugin.ts";

/**
 * Session `session`'s worker's probe (the server only): `changes(section)` answers what each system entry of the root
 * conversation that names prompt section `section` says of it, oldest first: its text, or `null` where it removes it.
 */
export const PromptProbe = promptProbePlugin.remote("probe", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { changes: method(str(), arr(union([str(), nul()]))) },
});
