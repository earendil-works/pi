// The plugins' steps for removed persons, a persisted job of the things store: a commit that removes persons (the
// cleanup of a source, an owner's removal) starts `pi.things.sign-out` with them; its run waits until a plugin
// contributes a step to `PersonsRemoved` (none: nobody has anything of them to clear yet), then calls the step of each
// contributor there, looked up as it is called (things-decisions: a reloaded hook runs its new code, one gone is
// skipped), the whole attempt tried again with backoff when one throws (`retrying`). A crash or a reload resumes it
// (`rerun`: every step is safe to repeat); a run cut off by crashes waits for another contributor or another step of
// one (new code, compared by value) before it runs again (`jobs.ts`). The job's stored name says what its only step
// did first (the sign-in plugin's sign-outs).

import {
	arr,
	type JobHandle,
	obj,
	type P4Principal,
	PersonId,
	type RegistryTable,
	type RegistryValue,
	type Static,
	type StoreSelf,
	type TableItem,
	type Tx,
	until,
} from "@earendil-works/p4/v1";
import type { PersonsRemovedStep } from "./contract.server.ts";
import { CHAINED, chainOnRestartLimit, passCrashGate, RetryState, retrying, sameValues } from "./jobs.ts";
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

/** `PersonsRemoved`' composed value: each contributor's step, keyed by the contributor (its plugin, and its type). */
export type StepsByContributor = ReadonlyMap<string, TableItem<PersonsRemovedStep>>;

/** Composes `PersonsRemoved`: each entry keyed by its contributor, in the table's (plugin) order. */
export function stepsByContributor(table: RegistryTable<PersonsRemovedStep>): StepsByContributor {
	return new Map(
		table.map((entry) => [entry.type === undefined ? entry.plugin : `${entry.plugin} ${entry.type}`, entry]),
	);
}

/** What the job needs of the store: the contributed steps and the process's incarnation. */
export type PersonsRemovedStore = {
	readonly steps: RegistryValue<StepsByContributor>;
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
					// A new table alone is no new code: compose makes one for a contributor that changed nothing.
					const crashed = steps.value;
					await until(steps, (now) => !sameValues(now, crashed), gate);
				},
				ctx,
			);
			await retrying(
				"things: the steps for removed persons",
				async (once) => {
					const contributors = [...(await until(steps, (contributed) => contributed.size > 0, once)).keys()];
					for (const contributor of contributors) await steps.value.get(contributor)?.value(persons, once);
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
