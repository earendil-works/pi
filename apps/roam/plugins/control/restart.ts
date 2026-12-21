// The control plugin's one restart rule, for `pi.control.plugins` and `pi.control.agent-plugins`.
// A restart needs a supervisor. The checkout and device policy must both pass.
// Refused, the server keeps running; else it restarts once the call's answer is out.

import { ChordError, type Context } from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

/**
 * Restarts the server after this turn, so the caller's answer goes out before the close ends its link; refused
 * `unavailable` with `refusal` where no supervisor would start it again, and with the start check's problems where the
 * restart would not start.
 */
export async function restartSupervised(
	runtime: ServerRuntime,
	refusal: string,
	context: Context,
): Promise<Record<string, never>> {
	if (!runtime.supervised) throw new ChordError({ code: "unavailable", message: refusal });
	const check = await runtime.startCheck(context);
	if (check.kind !== "ready") {
		const problems = check.problems.map((problem) => `- ${problem}`).join("\n");
		const why =
			check.kind === "unbuilt"
				? "the server would not start on the checkout as it is"
				: "the device policy has a problem the start would refuse";
		throw new ChordError({
			code: "unavailable",
			message: `control: not restarted: ${why}; it keeps running.\n${problems}`,
			details: {
				message: messages.message(
					check.kind === "unbuilt" ? "notStartable" : "policyRefuses",
					check.problems.join("; "),
				),
			},
		});
	}
	setImmediate(() => runtime.restart());
	return {};
}
