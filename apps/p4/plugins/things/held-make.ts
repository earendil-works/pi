// A make through a held `Workspace` (target §6, §8): the wire method `makeThing`, which checks the pair against the
// caller's `makes` at the commit and the input on the server. The page's `makeIn` (`useMakeIn`) holds the workspace as
// the person for the call; the agent's `session.make`, what the holding (ERNDL-1250) wires as `HarnessSession.make`,
// holds the session's `Workspace` as its worker and then waits until the new thing is in the published held list:
// `makes` offers an agent only kinds that give agents a tick (decision 168), and a thing just made has no tick row that
// could withhold one (decision 170), so the held list gets it; a tool never waits for it itself.

import { type Context, forbidden, type NativeWatchable, type Reference, until } from "@earendil-works/p4/v1";
import type { AgentMade, HeldThing } from "./contract.worker.ts";
import type { ThingKind } from "./kind.ts";
import type { Without, Workspace } from "./workspace.ts";

/**
 * What a make on the page or by an agent names besides the kind (target §8): the name, the input (typed `I`, by the
 * kind or by the family member named), and the default ticks to leave out.
 */
export type MakeFields<I> = { readonly name: string; readonly input: I; readonly without?: Without };

/** The family member a make of a family names: one of the kind's own family (its declaration names it), input `M`. */
export type MemberOf<C extends { readonly name: string }, M> = {
	readonly name: string;
	readonly family: C["name"];
	readonly "~input"?: M;
};

/** What `makeThrough` takes: a make's fields, and a family's member by its token. */
export type HeldMakeArgs = MakeFields<unknown> & { readonly familyMember?: { readonly name: string } };

/**
 * Makes a thing of `Kind` through `workspace`'s `makeThing` as its holder; refused `forbidden` when the holder has no
 * Make there (the method is absent: the internal tick `make`, granted while `makes` offers anything).
 */
export async function makeThrough(
	workspace: Reference<typeof Workspace>,
	Kind: ThingKind,
	{ familyMember, name, input, without }: HeldMakeArgs,
	context: Context,
): Promise<{ readonly thing: string }> {
	if (workspace.makeThing === undefined) throw forbidden(`things: no Make for ${Kind.name} in this workspace`);
	return workspace.makeThing(
		{
			kind: Kind.name,
			...(familyMember === undefined ? {} : { familyMember: familyMember.name }),
			name,
			input,
			...(without === undefined ? {} : { without }),
		},
		context,
	);
}

/**
 * Makes a thing of `Kind` in the session `workspace` names (held as the session's worker) as its agent, and answers it
 * once `held` (the published held list) has it (the file's head).
 */
export async function makeAsAgent<K extends ThingKind>(
	workspace: Reference<typeof Workspace>,
	held: NativeWatchable<readonly HeldThing[]>,
	Kind: K,
	args: HeldMakeArgs,
	context: Context,
): Promise<AgentMade<K>> {
	const { thing } = await makeThrough(workspace, Kind, args, context);
	let found: HeldThing | undefined;
	await until(
		held,
		(things) => {
			found = things.find((each) => each.thing === thing);
			return found !== undefined;
		},
		context,
	);
	// The held list gives a kind's things with its contract: this one was made of `Kind`.
	return { thing, held: found as HeldThing<K> };
}
