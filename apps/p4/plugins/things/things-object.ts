// The things layer's promised server objects (target §2, §4, §10): `Things`, through which server code of any plugin
// makes a thing (`makeThing`, typed by the kind), asks a caller's answer now and whether workspaces are archived, and
// `People`, persons' names, a facade over the store's named query (ERNDL-1290: a reader holds `People` only). Both
// trusted, server code only: the store they forward to checks no caller.

import type { Context, Contract, FacetHost, P4Principal, Reference } from "@earendil-works/p4/v1";
import { People, Things, ThingsStore } from "./contract.server.ts";
import type { Source } from "./contract.ts";
import type { ThingKind } from "./kind.ts";
import type { Without } from "./workspace.ts";

/** Serves `Things` and `People` on `host`. */
export function serveThingsObjects(host: FacetHost<P4Principal>): void {
	host.serve(Things, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			make: async (args, ctx) => ({ thing: await store.make(args, ctx) }),
			answerOf: (args, ctx) => store.answerOf(args, ctx),
			archivedOf: (args, ctx) => store.archivedOf(args, ctx),
		};
	});
	host.serve(People, (_params, self) => ({ persons: self.get(ThingsStore, {}).personNames }));
}

/** What `makeThing` takes besides the kind: where, the name, the input (typed `I`), who makes it, what is left out. */
type MakeThingArgs<I> = {
	readonly workspace: string;
	readonly name: string;
	readonly input: I;
	readonly by: Source;
	readonly without?: Without;
};

/**
 * Makes a thing of kind `Kind` as trusted server code (target §8): in `workspace` (for a workspace family member: its
 * parent), named `name`, with `input` typed by the kind (a family's: by the family member named, which a family's
 * thing needs), made by `by`, the default ticks but those `without` names. Answers its id. The input is checked
 * against the kind's schema in the store too (`checkValue`): the types serve the author, the check the wire.
 */
export function makeThing<C extends Contract, I>(
	things: Reference<typeof Things>,
	Kind: ThingKind<C, I> & { readonly familyMember?: undefined },
	args: MakeThingArgs<NoInfer<I>> & { readonly familyMember?: undefined },
	ctx: Context,
): Promise<{ readonly thing: string }>;
export function makeThing<C extends Contract, M>(
	things: Reference<typeof Things>,
	Kind: ThingKind<C> & { readonly familyMember: unknown },
	args: MakeThingArgs<NoInfer<M>> & {
		/** A member of the kind's own family (its declaration names the family). */
		readonly familyMember: { readonly name: string; readonly family: C["name"]; readonly "~input"?: M };
	},
	ctx: Context,
): Promise<{ readonly thing: string }>;
export async function makeThing(
	things: Reference<typeof Things>,
	Kind: ThingKind,
	args: MakeThingArgs<unknown> & { readonly familyMember?: { readonly name: string } },
	ctx: Context,
): Promise<{ readonly thing: string }> {
	const { familyMember, ...rest } = args;
	return things.make(
		{ ...rest, kind: Kind.name, ...(familyMember === undefined ? {} : { familyMember: familyMember.name }) },
		ctx,
	);
}
