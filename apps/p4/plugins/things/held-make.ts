// A make through a held `Workspace` (target §8): the wire method `makeThing`, which checks the kind against the
// caller's `makes` at the commit and the input on the server. The page's `makeIn` (`useMakeIn`) holds the workspace as
// the person for the call; the agents' make tools go through `agent-make.ts`.

import { type Context, forbidden, type Reference, type ThingId } from "@earendil-works/p4/v1";
import type { AnyKind } from "./kind.ts";
import type { Workspace } from "./workspace.ts";

/**
 * What a make on the page or by an agent names besides the kind (target §8): the name, the input (typed `I` by the
 * kind).
 */
export type MakeFields<I> = { readonly name: string; readonly input: I };

/**
 * Makes a thing of `Kind` through `workspace`'s `makeThing` as its holder; refused `forbidden` when the holder has no
 * Make there (the method is absent: the internal tick `make`, granted while `makes` offers anything).
 */
export async function makeThrough(
	workspace: Reference<typeof Workspace>,
	Kind: AnyKind,
	{ name, input }: MakeFields<unknown>,
	context: Context,
): Promise<{ readonly thing: ThingId }> {
	if (workspace.makeThing === undefined) throw forbidden(`things: no Make for ${Kind.name} in this workspace`);
	return workspace.makeThing({ kind: Kind.name, name, input }, context);
}
