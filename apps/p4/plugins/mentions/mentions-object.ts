// `Mentions` on the session's worker (target §6, "Access"): `check` says, per mention, whether the session's agent may
// read it now, from each type's cheap `available`, run as the agent once the harness is ready; it reads no content.
// The composer asks it while a person writes, to mark the chips the agent can't read before they are sent. Admitted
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
import { admitBySessionAccess, SessionHarness } from "@earendil-works/p4/v1/worker";
import { type MentionAvailability, Mentions } from "./contract.ts";
import { type ExpandAt, MentionExpanders } from "./contract.worker.ts";

/** Serves `Mentions` on the session's worker. */
export function serveMentions(host: FacetHost<P4Principal>): void {
	host.serve(
		Mentions,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const expanders = self.registry(MentionExpanders);
			return {
				check: async ({ mentions }, ctx) => {
					if (ctx.principal?.kind !== "person")
						throw forbidden(`mentions: a ${ctx.principal?.kind} has no composer`);
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					// No holding came in time: nothing can be vouched for either way, so the composer keeps its marks.
					const session = open.session;
					if (session === undefined)
						throw new ChordError({ code: "unavailable", message: "mentions: the session is not ready" });
					const at: ExpandAt = { session, conversation };
					const types = expanders.value;
					return Promise.all(
						mentions.map(async ({ type, subject }): Promise<MentionAvailability> => {
							const entry = types.get(type)?.value;
							// Wire input: a subject its type's schema refuses is nothing the agent could read.
							if (entry === undefined || checkValue(entry.type.subject, subject) !== undefined)
								return "unavailable";
							try {
								return (await entry.worker.available(subject as JsonValue, at)).kind;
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
