// The control plugin's one restart rule, for the owner's `pi.control.plugins` and the agents' `pi.control.agent-plugins`:
// refused where no supervisor runs the server (a restart would only stop it), else the server restarts once the call's
// answer is out.

import { ChordError } from "@earendil-works/p4/v1";
import type { ServerRuntime } from "@earendil-works/p4/v1/server";

/**
 * Restarts the server after this turn, so the caller's answer goes out before the close ends its link; refused
 * `unavailable` with `refusal` where no supervisor would start it again.
 */
export function restartSupervised(runtime: ServerRuntime, refusal: string): Record<string, never> {
	if (!runtime.supervised) throw new ChordError({ code: "unavailable", message: refusal });
	setImmediate(() => runtime.restart());
	return {};
}
