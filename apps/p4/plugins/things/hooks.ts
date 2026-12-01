// What a kind's (and a family member's) server hooks get (target §4): the make step's arguments, given to `making`
// before the commit that makes the thing and to `made` after it. Types only, shared by the kind declarations
// (`family.ts`) and the server side (`thing-server.ts`), so a contract file never imports server code.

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
 * as `thing`), made under `parent`. `R` (type only) is what its `making` resolves the input to: its `resolved` schema's
 * type, else the input's.
 */
export type WorkspaceMaking<I, R = I> = Making<I> & { readonly parent: string; readonly "~resolved"?: R };

/** What `making` may answer: the thing's own default view (its Opens with, written in the make's commit; target §4). */
export type MakingAnswer = { readonly view?: string } | undefined;

/**
 * What a workspace family member's `making` may answer (target §8), written in the make's commit: the resolved input
 * (stored with the pending make, what `made` gets; the input as checked when left out), whether things from above show
 * at first (its declaration's `showsThings` when left out), and its own default view.
 */
export type WorkspaceMakingAnswer<R> =
	| { readonly input?: R; readonly showsThings?: boolean; readonly view?: string }
	| undefined;

/** What `making` of a part getting `M` may answer: a workspace member's `WorkspaceMakingAnswer`, else `MakingAnswer`. */
export type AnswerOf<M> = M extends { readonly parent: string; readonly "~resolved"?: infer R }
	? WorkspaceMakingAnswer<R>
	: MakingAnswer;

/** What `made` of a part whose `making` gets `M` gets: the same, its input the resolved one (target §4, §8). */
export type MadeOf<M> = M extends { readonly parent: string; readonly "~resolved"?: infer R }
	? Omit<M, "input" | "~resolved"> & { readonly input: R }
	: M;

/**
 * A kind's or a family member's hooks on the server (target §4): before a make's commit and after it (`made`, retried
 * until it succeeds), and after a thing or workspace went. `M` is what `making` gets (a workspace family member's:
 * `WorkspaceMaking`).
 */
export type ServerHooks<I, M = Making<I>> = {
	/** Prepares what is in a new thing before the commit that makes it: a throw makes nothing. */
	// biome-ignore lint/suspicious/noConfusingVoidType: most hooks answer nothing (`async () => { ... }`), some a view.
	readonly making?: (made: M, ctx: Ctx<P4Principal>) => Promise<AnswerOf<M> | void>;
	/**
	 * After the commit that made the thing (its seed things, say): retried with backoff and at every start until it
	 * succeeds, so it is safe to repeat; it waits while its plugin is not installed.
	 */
	readonly made?: (made: MadeOf<M>, ctx: Ctx<P4Principal>) => Promise<void>;
	/** Clears what is in a thing that went (also one whose commit was refused after `making`); safe to repeat, retried. */
	readonly deleted?: (thing: string, ctx: Ctx<P4Principal>) => Promise<void>;
	/** Clears what the kind keeps for a workspace that is gone; safe to repeat, retried. */
	readonly workspaceGone?: (workspace: string, ctx: Ctx<P4Principal>) => Promise<void>;
};

/**
 * What a kind's or a family member's make step gets on the page (target §5): the workspace it makes in, the
 * family member's name, and how to hand over the input it built.
 */
export type MakeProps<Input> = {
	readonly workspace: string;
	readonly familyMember: string;
	readonly onReady: (input: Input) => void;
};
