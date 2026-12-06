// The sign-outs of removed persons, a persisted job of the things store: a commit that removes persons (the cleanup of
// a source) starts `@earendil-works/p4-things.sign-out` with them; its run waits for the sign-in plugin's `SignOuts`
// (none: nothing to end yet) and ends their sign-ins through it, tried again with backoff when it throws (`retrying`).
// A crash or a reload resumes it (`rerun`: ending sign-ins is safe to repeat); a run cut off by crashes waits for
// another `SignOuts` (new code) before it runs again (`jobs.ts`).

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
import type { SignOut } from "./contract.server.ts";
import { CHAINED, chainOnRestartLimit, passCrashGate, RetryState, retrying } from "./jobs.ts";
import { thingsPlugin } from "./plugin.ts";

/** The persons a commit removed, whose sign-ins end. */
export const SignOutArgs = obj({ persons: arr(PersonId), ...CHAINED });

/** What a `@earendil-works/p4-things.sign-out` run ends (see `SignOutArgs`). */
export type SignOutArgs = Static<typeof SignOutArgs>;

/** The sign-ins of removed persons ended (see the file's head). */
export const SignOutJob = thingsPlugin.job("sign-out", {
	version: 1,
	args: SignOutArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** What the sign-outs need of the store: the sign-in plugin's `SignOuts` and the process's incarnation. */
export type SignOutStore = {
	readonly signOuts: RegistryValue<SignOut | undefined>;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
};

/** Starts the ending of removed persons' sign-ins in a transaction, with its commit. */
export type SignOutRuns = {
	/** In `tx`: the sign-ins of `persons`, whom `tx` removes, end after the commit. */
	endIn(tx: Tx, persons: readonly PersonId[]): void;
};

/** Declares the things store's `@earendil-works/p4-things.sign-out` job on `self` (see the file's head). */
export function serveSignOuts(self: StoreSelf<P4Principal>, store: SignOutStore): SignOutRuns {
	const { signOuts } = store;
	const job: JobHandle<SignOutArgs, unknown, unknown> = self.job(SignOutJob, {
		run: async ({ persons, crashedIn }, ctx) => {
			await passCrashGate(
				crashedIn,
				async (gate) => {
					const crashed = signOuts.value;
					await until(signOuts, (now) => now !== crashed, gate);
				},
				ctx,
			);
			await retrying(
				"things: the sign-ins of removed persons",
				async (once) => {
					// `until` answers a value its test passed: the plugin's `SignOut`.
					const end = await until(signOuts, (now) => now !== undefined, once);
					await end!(persons, once);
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
	return { endIn: (tx, persons) => void tx.start(job, { persons: [...persons] }) };
}
