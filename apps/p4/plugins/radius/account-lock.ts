// The Radius account's switches under device policy's lock (target §4, "Values and locks"): each switch's store write
// is checked at its commit against a lock of `pi.radius.account` (`checkLocks`: a locked field keeps its bound value,
// a frozen one any change refused), and a write refused by one is told apart from the others, for the kept things'
// fallbacks (`kept-thing.ts`).

import { isChordError, type P4Principal, type Self } from "@earendil-works/p4/v1";
import { checkLocks, OneThing, policySnapshot } from "@earendil-works/p4/v1/server";
import { RadiusAccount } from "./contract.ts";

/** A switch of the Radius account device policy may lock (its `policy.value` fields). */
export type AccountSwitch = "sync" | "models" | "tools" | "remote";

/**
 * The lock check of the Radius account's switch writes, declared in `self`'s factory: `check(field, from, to)` throws
 * the lock's refusal, run in a write's `tx.check` (the policy and the account's id read at the commit).
 */
export function accountLock(self: Pick<Self<P4Principal>, "registry" | "get">): {
	check(field: AccountSwitch, from: boolean, to: boolean): void;
} {
	const policy = policySnapshot(self);
	const account = self.get(OneThing, { kind: RadiusAccount.name });
	return {
		check: (field, from, to) =>
			// The account's id, `""` before it is seeded: then no lock binds it (a lock binds only the seeded thing).
			checkLocks(policy, RadiusAccount.name, account.thing.value, [{ field, from, to }]),
	};
}

/** Whether `error` is a refusal by a lock of device policy (`checkLocks`, `policyLocked`). */
export function lockedOut(error: unknown): boolean {
	if (!isChordError(error, "forbidden")) return false;
	// The refusal's details as the things layer writes them (`policy.ts` `lockRefusal`).
	const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
	return details?.message?.key === "policyLocked";
}
