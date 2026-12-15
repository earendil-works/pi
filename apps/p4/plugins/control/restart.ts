// The control plugin's one restart rule, for `pi.control.plugins` and `pi.control.agent-plugins`.
// Refused where no supervisor runs the server (a restart would only stop it), on a base without `startCheck`, or where the start would not serve
// (`ServerRuntime.startCheck`: the checkout not installed or built as it is now, or the device policy's file with a
// problem the start refuses; the server keeps running); else the server restarts once the call's answer is out.

import { ChordError, type Context } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";

/**
 * The first `ServerRuntime` version with `startCheck`. This plugin is applied live while a base change waits for its
 * restart (a pull, then an apply), so it may run on the previous base, whose `ServerRuntime` (the running base's
 * registry: a plugin gets the running `/v1/server`) has no check. A restart there would start the new checkout
 * unchecked: it is refused, and a person restarts once with `pi-roam restart`, which checks first and loads this base.
 */
const CHECKED_BASE = 5;

/** What a restart on an older base than this plugin's says (see `CHECKED_BASE`). */
const OLDER_BASE =
	"control: not restarted: the server runs an older base than this control plugin, which can't check the checkout " +
	"before a restart; it keeps running. Restart it once from a terminal on the server's machine with `pi-roam restart` " +
	"(it checks first); a person must: an agent's shell runs inside the server it would stop";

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
				message: messages.message(check.kind === "unbuilt" ? "notStartable" : "policyRefuses", check.problems.join("; ")),
			},
		});
	}
	setImmediate(() => runtime.restart());
	return {};
}
