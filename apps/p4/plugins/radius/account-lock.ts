// The Radius account's switches under device policy's lock (target §4, "Values and locks"): each switch's store write
// is checked at its commit against a lock of `pi.radius.account` (`checkLocks`: a locked field keeps its bound value, a
// frozen one refuses any change).

import type { P4Principal, Self } from "@earendil-works/p4/v1";
import { checkLocks, OneThing, policySnapshot } from "@earendil-works/p4/v1/server";
import { type AccountSwitch, RadiusAccount } from "./contract.ts";

export type { AccountSwitch } from "./contract.ts";

/**
 * The lock check of the Radius account's switch writes, declared in `self`'s factory: called with a switch's change in
 * a write's `tx.check`, it throws the lock's refusal (the policy and the account's id read at the commit).
 */
export function accountLock(
	self: Pick<Self<P4Principal>, "registry" | "get">,
): (field: AccountSwitch, from: boolean, to: boolean) => void {
	const policy = policySnapshot(self);
	const account = self.get(OneThing, { kind: RadiusAccount.name });
	// The account's id, `""` before it is seeded: then no lock binds it (a lock binds only the seeded thing).
	return (field, from, to) => checkLocks(policy, RadiusAccount.name, account.thing.value, [{ field, from, to }]);
}
