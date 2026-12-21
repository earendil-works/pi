// The control plugin's one restart rule, for `pi.control.plugins` and `pi.control.agent-plugins`.
// A restart needs a supervisor and a base with a start check. The checkout and device policy must both pass.
// Refused, the server keeps running; else it restarts once the call's answer is out.

import { ChordError, type Context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

/**
 * Use the running base's check (the plugin gets its `/v1/server`), even if the checkout has a stricter one:
 * restarting is how a Pi loads that stricter check. Only a base before version 5 has no check at all. Refuse there
 * rather than restart unchecked; a person can run `pi-roam restart` in a terminal to check the checkout first.
 */
const CHECKED_BASE = 5;

/** A person must do it: an agent's shell runs inside the server the command stops. */
const OLDER_BASE =
	"control: not restarted: the server runs an older base than its control plugin; it keeps running. Restart it " +
	"once from a terminal on its machine with pi-roam restart. Ask a person: an agent's shell runs inside the server it stops.";

/**
 * Restarts the server after this turn, so the caller's answer goes out before the close ends its link; refused
 * `unavailable` with `refusal` where no supervisor would start it again, on an older base (`CHECKED_BASE`), and with
 * the start check's problems where the restart would not start.
 */
export async function restartSupervised(
	runtime: ServerRuntime,
	refusal: string,
	context: Context,
): Promise<Record<string, never>> {
	if (!runtime.supervised) throw new ChordError({ code: "unavailable", message: refusal });
	if (ServerRuntime.version < CHECKED_BASE) {
		throw new ChordError({
			code: "unavailable",
			message: OLDER_BASE,
			details: { message: messages.message("olderBase") },
		});
	}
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
