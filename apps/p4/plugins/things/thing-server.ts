// `thingServer` (target §4): a kind's whole server side in one call. The kind's data goes to `ThingKinds` and its
// hooks to `ThingHooks`, from one host-lifetime contributor object per kind (a facet may serve several kinds: each is
// its own contributor), and its object, one per thing and caller, is served with the one admission (`admitThing`).
// The kind writes only `implement` and its hooks: no admission, no table of who may. `name` is on every reference,
// served from the admission's value (D6).

import {
	type Contract,
	type Ctx,
	constant,
	contribute,
	type FacetHost,
	type FacetSelf,
	type GrantedName,
	type Implementation,
	type P4Principal,
	type Self,
} from "@earendil-works/p4/v1";
import { admitThing, type ThingAdmitted } from "./admission.ts";
import { ThingHooks, ThingKinds } from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import { contributeMember, type MemberPart } from "./family.ts";
import type { ServerHooks } from "./hooks.ts";
import type { ThingKind } from "./kind.ts";

/** What `implement` gets: the thing, where the caller holds it, who calls, what they were granted, and `self`. */
export type ThingImplementArgs<C extends Contract> = {
	readonly thing: string;
	readonly workspace: string;
	readonly caller: Caller;
	/** The ticks granted, the ticks those give, and the members they give (Chord's one set, D149). */
	readonly granted: ReadonlySet<GrantedName<C>>;
	readonly self: Self<P4Principal>;
};

/** A kind's server side: its object's members for one thing and caller (`name` is the things layer's), and its hooks. */
export type ThingImplementation<C extends Contract, I> = ServerHooks<I> & {
	/** The members of one thing for one caller; members a tick gives as builders, run only for a granted caller. */
	readonly implement: (args: ThingImplementArgs<C>) => Omit<Implementation<C, Ctx<P4Principal>>, "name">;
};

/** Serves kind `Kind` on `host`: registers its data and hooks, and serves its object with the one admission. */
export function thingServer<C extends Contract, I>(
	host: FacetHost<P4Principal>,
	Kind: ThingKind<C, I>,
	{ implement, ...hooks }: ThingImplementation<C, I>,
): void {
	contribute(host, `${Kind.name}.kind`, (self) => {
		self.contribute(ThingKinds, Kind.info);
		// The store hands `making` an input checked against `Kind.info.input`: the registry's hooks take any.
		self.contribute(ThingHooks, { kind: Kind.name, ...(hooks as ServerHooks<unknown>) });
	});
	const factory = (
		{ workspace, thing }: { readonly workspace: string; readonly thing: string },
		_principal: P4Principal,
		{ granted, caller, name }: Omit<ThingAdmitted, "granted"> & { readonly granted: ReadonlySet<GrantedName<C>> },
		self: Self<P4Principal>,
	) => ({ ...implement({ thing, workspace, caller, granted, self }), name: constant(name) });
	// `C` is generic here: Chord's factory and option types cannot be resolved for it; `ThingImplementation` checks the
	// members against the contract at the call.
	(host.serve as (type: Contract, factory: unknown, options: unknown) => void)(Kind.contract, factory, {
		admit: admitThing(Kind.contract),
	});
}

/**
 * Contributes family member `member`'s server part (target §7, D289): the family's server functions, each with the
 * thing's stored config first, and the member's hooks (its `making` gets its input typed). Every call of a facet's
 * setup goes into its one contribution to the server's shared family-member registry, so a plugin may bring members of
 * several families.
 */
export function thingFamilyMemberServer<
	Member extends { readonly family: string; readonly name: string; readonly data: unknown },
>(self: FacetSelf, member: Member, part: MemberPart<Member, "server">): void {
	contributeMember(self, "server", member, part);
}
