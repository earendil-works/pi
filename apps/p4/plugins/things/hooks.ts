// What a kind's (and a family member's) server hooks get (target §4): the make step's arguments, given to `making`
// before the commit that makes the thing. Types only, shared by the kind declarations (`family.ts`) and the server
// side (`thing-server.ts`), so a contract file never imports server code.

import type { Ctx, P4Principal } from "@earendil-works/p4/v1";
import type { Source } from "./contract.ts";

/**
 * What `making` gets about a thing being made: its new id, the workspace it is made in, its input as the kind's `input`
 * checked it, who makes it, and its family member's name.
 */
export type Making<I> = {
	readonly thing: string;
	readonly workspace: string;
	readonly input: I;
	readonly by: Source;
	readonly familyMember: string;
};

/**
 * What a workspace family member's `making` gets (target §8): `workspace` is the new workspace itself (its id, the same
 * as `thing`), made under `parent`.
 */
export type WorkspaceMaking<I> = Making<I> & { readonly parent: string };

/** What `making` may answer: the thing's own default view (its Opens with, written in the make's commit; target §4). */
export type MakingAnswer = { readonly view?: string } | undefined;

/**
 * A kind's or a family member's hooks on the server (target §4): before a make's commit, and after a thing or workspace
 * went. `M` is what `making` gets (a workspace family member's: `WorkspaceMaking`).
 */
export type ServerHooks<I, M = Making<I>> = {
	/** Prepares what is in a new thing before the commit that makes it: a throw makes nothing. */
	// biome-ignore lint/suspicious/noConfusingVoidType: most hooks answer nothing (`async () => { ... }`), some a view.
	readonly making?: (made: M, ctx: Ctx<P4Principal>) => Promise<MakingAnswer | void>;
	/** Clears what is in a thing that went (also one whose commit was refused after `making`); safe to repeat, retried. */
	readonly deleted?: (thing: string, ctx: Ctx<P4Principal>) => Promise<void>;
	/** Clears what the kind keeps for a workspace that is gone; safe to repeat, retried. */
	readonly workspaceGone?: (workspace: string, ctx: Ctx<P4Principal>) => Promise<void>;
};

/**
 * What a kind's or a family member's make step gets on the page (target §5, D161 Q1): the workspace it makes in, the
 * family member's name, and how to hand over the input it built.
 */
export type MakeProps<Input> = {
	readonly workspace: string;
	readonly familyMember: string;
	readonly onReady: (input: Input) => void;
};
