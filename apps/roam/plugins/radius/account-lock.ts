// The Radius account's switches under device policy's lock (target §4, "Values and locks"): each switch's store write
// is checked at its commit against a lock of `pi.radius.account` (`checkLocks`: a locked field keeps its bound value, a
// frozen one refuses any change).

import type { Context, PiRoamPrincipal, Self } from "@earendil-works/pi-roam/v1";
import { checkLocks, OneThing, policySnapshot } from "@earendil-works/pi-roam/v1/server";
import { type AccountSwitch, RadiusAccount } from "./contract.ts";

export type { AccountSwitch } from "./contract.ts";

/**
 * The lock check of the Radius account's switch writes, declared in `self`'s factory: called with a switch's change and
 * the write's call context in a write's `tx.check`, it throws the lock's refusal (the policy and the account's id read
 * at the commit), or the call's cancellation when it was cancelled by then.
 */
export function accountLock(
	self: Pick<Self<PiRoamPrincipal>, "registry" | "get">,
): (field: AccountSwitch, from: boolean, to: boolean, ctx: Pick<Context, "abortSignal">) => void {
	const policy = policySnapshot(self);
	const account = self.get(OneThing, { kind: RadiusAccount.name });
	// The account's id, `""` before it is seeded: then no lock binds it (a lock binds only the seeded thing).
	return (field, from, to, ctx) =>
		checkLocks(policy, RadiusAccount.name, account.thing.value, [{ field, from, to }], ctx);
}
