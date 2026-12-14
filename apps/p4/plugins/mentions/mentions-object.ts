// `Mentions` on the session's worker (target §6, "Access"): `check` says, per mention, whether the session's agents may
// read it now, from each type's `available`, run as the agents (each in a call scope of the session's worker of its
// own) once the harness is ready; it reads no content. The composer asks it while a person writes, when the set of
// chips changes (`mention-marks.ts`: only the chips it has no answer for), to mark the chips the agents can't read
// before they are sent. Admitted
// from the caller's answer on the session's agent thing (Send gives `check`); a person's only: the server and the
// session's own worker are admitted (every tick) but have no composer.

import {
	BACKGROUND_CONTEXT,
	ChordError,
	checkValue,
	type FacetHost,
	forbidden,
	type JsonValue,
	type P4Principal,
	reportError,
	until,
} from "@earendil-works/p4/v1";
import { admitBySessionAccess, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { SessionHarness } from "@earendil-works/p4/v1/worker/harness";
import { type MentionAvailability, Mentions } from "./contract.ts";
import { MentionExpanders } from "./contract.worker.ts";
import { expandAt } from "./expansion.ts";

/** Serves `Mentions` on the session's worker. */
export function serveMentions(host: FacetHost<P4Principal>): void {
	host.serve(
		Mentions,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const expanders = self.registry(MentionExpanders);
			const runtime = self.registry(WorkerRuntime);
			return {
				check: async ({ mentions }, ctx) => {
					if (ctx.principal?.kind !== "person")
						throw forbidden(`mentions: a ${ctx.principal?.kind} has no composer`);
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					// No holding came in time: nothing can be vouched for either way, so the composer keeps its marks.
					const objects = open.objects;
					if (objects === undefined)
						throw new ChordError({ code: "unavailable", message: "mentions: the session is not ready" });
					const at = expandAt(open, objects, conversation);
					// Each check in a call scope of the worker of its own: what `available` opens goes when it settles.
					const worker = runtime.value.host;
					const types = expanders.value;
					return Promise.all(
						mentions.map(async ({ type, subject }): Promise<MentionAvailability> => {
							const entry = types.get(type)?.value;
							// Wire input: a subject its type's schema refuses is nothing the agent could read.
							if (entry === undefined || checkValue(entry.type.subject, subject) !== undefined)
								return "unavailable";
							try {
								// Checked against its type's schema above.
								const checked = subject as JsonValue;
								return (await worker.root(async (as) => entry.worker.available(checked, at, as), ctx)).kind;
							} catch (error) {
								// A check that fails marks nothing it can't vouch for; the send decides again.
								reportError(`mentions: checking a ${type} mention`, error, BACKGROUND_CONTEXT);
								return "unavailable";
							}
						}),
					);
				},
			};
		},
		{ admit: admitBySessionAccess(Mentions) },
	);
}
