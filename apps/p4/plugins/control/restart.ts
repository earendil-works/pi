// The control plugin's one restart rule, for `pi.control.plugins` and `pi.control.agent-plugins`.
// Refused where no supervisor runs the server (a restart would only stop it), and where the checkout would not start
// (`ServerRuntime.startCheck`: not installed or built as it is now; the server keeps running); else the server restarts
// once the call's answer is out.

import { ChordError, type Context } from "@earendil-works/p4/v1";
import type { ServerRuntime } from "@earendil-works/p4/v1/server";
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
	if (check.kind === "unbuilt") {
		const problems = check.problems.map((problem) => `- ${problem}`).join("\n");
		throw new ChordError({
			code: "unavailable",
			message: `control: not restarted: the server would not start on the checkout as it is; it keeps running.\n${problems}`,
			details: { message: messages.message("notStartable", problems) },
		});
	}
	setImmediate(() => runtime.restart());
	return {};
}
