// The things layer's promised server objects (target §2, §4, §10): `Things`, through which server code of any plugin
// makes a thing (`makeThing`, typed by the kind) and asks a caller's answer now, and `People`, persons' names, a facade
// over the store's named query (ERNDL-1290: a reader holds `People` only). Both trusted, server code only: the store
// they forward to checks no caller.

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
		};
	});
	host.serve(People, (_params, self) => ({ persons: self.get(ThingsStore, {}).personNames }));
}

/**
 * Makes a thing of kind `Kind` as trusted server code (target §8): in `workspace` (for a workspace family member: its
 * parent), named `name`, with `input` typed by the kind (or the family member), made by `by`, the default grants but
 * those `without` names. Answers its id.
 */
export async function makeThing<C extends Contract, I, M = I>(
	things: Reference<typeof Things>,
	Kind: ThingKind<C, I>,
	args: {
		readonly familyMember?: { readonly name: string; readonly "~input"?: M };
		readonly workspace: string;
		readonly name: string;
		readonly input: M;
		readonly by: Source;
		readonly without?: Without;
	},
	ctx: Context,
): Promise<{ readonly thing: string }> {
	const { familyMember, ...rest } = args;
	return things.make(
		{ ...rest, kind: Kind.name, ...(familyMember === undefined ? {} : { familyMember: familyMember.name }) },
		ctx,
	);
}
