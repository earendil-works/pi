// The plugins' steps for removed persons, a persisted job of the things store: a commit that removes persons (the
// cleanup of a source, an owner's removal) starts `pi.things.sign-out` with them; its run waits until a plugin
// contributes a step to `PersonsRemoved` (none: nobody has anything of them to clear yet) and runs every contributed
// step, the whole attempt tried again with backoff when one throws (`retrying`). A crash or a reload resumes it
// (`rerun`: every step is safe to repeat); a run cut off by crashes waits for new steps (new code) before it runs again
// (`jobs.ts`). The job's stored name says what its only step did first (the sign-in plugin's sign-outs).

import {
	arr,
	type JobHandle,
	obj,
	type P4Principal,
	PersonId,
	type RegistryValue,
	type Static,
	type StoreSelf,
	type Tx,
	until,
} from "@earendil-works/p4/v1";
import type { PersonsRemovedStep } from "./contract.server.ts";
import { CHAINED, chainOnRestartLimit, passCrashGate, RetryState, retrying } from "./jobs.ts";
import { thingsPlugin } from "./plugin.ts";

/** The persons a commit removed. */
export const PersonsRemovedArgs = obj({ persons: arr(PersonId), ...CHAINED });

/** What a `pi.things.sign-out` run tells (see `PersonsRemovedArgs`). */
export type PersonsRemovedArgs = Static<typeof PersonsRemovedArgs>;

/** The plugins' steps for removed persons (see the file's head). */
export const PersonsRemovedJob = thingsPlugin.job("sign-out", {
	version: 1,
	args: PersonsRemovedArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** What the job needs of the store: the contributed steps and the process's incarnation. */
export type PersonsRemovedStore = {
	readonly steps: RegistryValue<readonly PersonsRemovedStep[]>;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
};

/** Starts the plugins' steps for removed persons in a transaction, with its commit. */
export type PersonsRemovedRuns = {
	/** In `tx`: the steps for `persons`, whom `tx` removes, run after the commit. */
	removedIn(tx: Tx, persons: readonly PersonId[]): void;
};

/** Declares the things store's `pi.things.sign-out` job on `self` (see the file's head). */
export function servePersonsRemoved(self: StoreSelf<P4Principal>, store: PersonsRemovedStore): PersonsRemovedRuns {
	const { steps } = store;
	const job: JobHandle<PersonsRemovedArgs, unknown, unknown> = self.job(PersonsRemovedJob, {
		run: async ({ persons, crashedIn }, ctx) => {
			await passCrashGate(
				crashedIn,
				async (gate) => {
					const crashed = steps.value;
					await until(steps, (now) => now !== crashed, gate);
				},
				ctx,
			);
			await retrying(
				"things: the steps for removed persons",
				async (once) => {
					const now = await until(steps, (contributed) => contributed.length > 0, once);
					for (const step of now) await step(persons, once);
				},
				ctx,
			);
			return {};
		},
		// Unkeyed: one run per commit that removed persons.
		finish: chainOnRestartLimit(
			() => job,
			() => undefined,
			store.incarnation,
		),
	});
	return { removedIn: (tx, persons) => void tx.start(job, { persons: [...persons] }) };
}
