// What a kind's and a workspace kind's server hooks get and answer (target §4, §8): the make step's arguments, given to
// `making` before the commit that makes the thing (or workspace) and to `made` after it; a workspace kind's `making`
// may answer the things it is made with (fixed or starter things), private creation and its requirements. Types only,
// shared by the kind declarations and the server side (`thing-server.ts`), so a contract file never imports server
// code.

import type { Ctx, P4Principal, ThingId, ThingOrWorkspaceId, ViewId, WorkspaceId } from "@earendil-works/p4/v1";
import type { OpensWith, Source } from "./contract.ts";
import type { ThingKind } from "./kind.ts";
import type { Requirement } from "./requires.ts";
import type { StarterThing } from "./workspace.ts";

/**
 * What `making` gets about a thing being made: its new id, the workspace it is made in, its input as the kind's `input`
 * checked it, and who makes it.
 */
export type Making<I, T extends ThingOrWorkspaceId = ThingId> = {
	readonly thing: T;
	readonly workspace: WorkspaceId;
	readonly input: I;
	readonly by: Source;
};

/**
 * What a workspace kind's `making` gets (target §8): `workspace` is the new workspace itself (its id, the same as
 * `thing`), made under `parent`, named `name` (the make's own name: a kind may keep it, as a session keeps the stand-in
 * its first message replaces).
 */
export type WorkspaceMaking<I> = Making<I, WorkspaceId> & { readonly parent: WorkspaceId; readonly name: string };

/** What `making` may answer: the thing's own default view (its Opens with, written in the make's commit; target §4). */
export type MakingAnswer = { readonly view?: ViewId } | undefined;

/**
 * A thing a workspace kind's `making` names (target §8, "Things a workspace is made with"): made in the workspace's own
 * make commit, living there. Its kind (a thing kind), its name, its input (checked against its kind's on the server),
 * and whether it is fixed (there for good: never removed or moved) or a starter thing (an ordinary thing from then
 * on).
 */
export type WorkspaceThing = {
	readonly kind: Pick<ThingKind, "kind" | "name">;
	readonly name: string;
	readonly input: unknown;
	readonly fixed: boolean;
};

/**
 * What a workspace kind's `making` may answer (target §8), all written in the make's commit: whether it is Private
 * from its first commit (a session made unshared: no commit shows it to people from above), whether things from above
 * show at first (its declaration's when left out), what it opens with (a view or an app), the things it is made with,
 * and what must still hold at the commit. It resolves its one `input` inside itself and answers none: its `made` gets
 * no input.
 */
export type WorkspaceMakingAnswer =
	| {
			readonly private?: boolean;
			readonly showsThings?: boolean;
			readonly opensWith?: OpensWith;
			readonly things?: readonly WorkspaceThing[];
			readonly requires?: readonly Requirement[];
	  }
	| undefined;

/**
 * A kind's hooks on the server (target §4): before a make's commit and after it (`made`, retried until it succeeds),
 * and after a thing went.
 */
export type ServerHooks<I, T extends ThingId = ThingId> = {
	/** Prepares what is in a new thing before the commit that makes it: a throw makes nothing. */
	// biome-ignore lint/suspicious/noConfusingVoidType: most hooks answer nothing (`async () => { ... }`), some a view.
	readonly making?: (made: Making<I, T>, ctx: Ctx<P4Principal>) => Promise<MakingAnswer | void>;
	/**
	 * After the commit that made the thing: retried with backoff and at every start until it succeeds, so it is safe to
	 * repeat; it waits while its plugin is not installed.
	 */
	readonly made?: (made: Making<I, T>, ctx: Ctx<P4Principal>) => Promise<void>;
	/** Clears what is in a thing that went (also one whose commit was refused after `making`); safe to repeat, retried. */
	readonly deleted?: (thing: T, ctx: Ctx<P4Principal>) => Promise<void>;
	/** Clears what the kind keeps for a workspace that is gone; safe to repeat, retried. */
	readonly workspaceGone?: (workspace: WorkspaceId, ctx: Ctx<P4Principal>) => Promise<void>;
};

/**
 * What a workspace kind's `made` gets (target §8): the new workspace (its id, `thing` too), its parent and who made it;
 * no input (the make stores none: `made` reads what it needs from the kind's own store).
 */
export type WorkspaceMade = {
	readonly thing: WorkspaceId;
	readonly workspace: WorkspaceId;
	readonly parent: WorkspaceId;
	readonly by: Source;
};

/**
 * A workspace kind's hooks on the server (target §8): before its make's commit and after it (`made`, retried until it
 * succeeds), and after a workspace of it went. What a workspace starts with is answered by `making` and written in its
 * own commit; `made` is for work that must come after it.
 */
export type WorkspaceHooks<I> = {
	/**
	 * Prepares the new workspace before the commit that makes it, and answers what that commit writes: a throw makes
	 * nothing.
	 */
	// biome-ignore lint/suspicious/noConfusingVoidType: a hook may answer nothing (`async () => { ... }`).
	readonly making?: (made: WorkspaceMaking<I>, ctx: Ctx<P4Principal>) => Promise<WorkspaceMakingAnswer | void>;
	/**
	 * After the commit that made the workspace: retried with backoff and at every start until it succeeds, so it is safe
	 * to repeat; it waits while its plugin is not installed. The workspace's removal ends it at its cut: its abort
	 * signal fires before the removal answers, so it heeds the signal before any side effect (no abort takes back a call
	 * already sent).
	 */
	readonly made?: (made: WorkspaceMade, ctx: Ctx<P4Principal>) => Promise<void>;
	/**
	 * Clears what is in a workspace that went (also one whose commit was refused after `making`); safe to repeat,
	 * retried.
	 */
	readonly deleted?: (workspace: WorkspaceId, ctx: Ctx<P4Principal>) => Promise<void>;
	/** Clears what the kind keeps for a workspace that is gone; safe to repeat, retried. */
	readonly workspaceGone?: (workspace: WorkspaceId, ctx: Ctx<P4Principal>) => Promise<void>;
};

/**
 * A kind's or a workspace kind's hooks as the registry keeps them, their input untyped: a thing kind's `making` gets a
 * thing's arguments and answers its view (`makingThing`), a workspace kind's gets a workspace's with its `parent` and
 * answers what its commit writes (`makingWorkspace`); `made` gets a thing's arguments, or a workspace's with its
 * `parent` and no input.
 */
export type RegisteredHooks = {
	// biome-ignore lint/suspicious/noConfusingVoidType: a hook may answer nothing (`async () => { ... }`).
	readonly makingThing?: (made: Making<unknown>, ctx: Ctx<P4Principal>) => Promise<MakingAnswer | void>;
	readonly makingWorkspace?: (
		made: WorkspaceMaking<unknown>,
		ctx: Ctx<P4Principal>,
		// biome-ignore lint/suspicious/noConfusingVoidType: a hook may answer nothing (`async () => { ... }`).
	) => Promise<WorkspaceMakingAnswer | void>;
	readonly made?: (
		made: Omit<Making<unknown, ThingOrWorkspaceId>, "input"> & {
			readonly input?: unknown;
			readonly parent?: WorkspaceId;
		},
		ctx: Ctx<P4Principal>,
	) => Promise<void>;
	readonly deleted?: ServerHooks<unknown>["deleted"];
	readonly workspaceGone?: ServerHooks<unknown>["workspaceGone"];
};

/**
 * What a kind's or a workspace kind's make form gets on the page (target §5, §18): the make step's frame (the add
 * sheet) draws the name as its title, renamed in place, and the one Make with one line saying what is missing; the
 * form draws only the kind's rows (`rows.tsx`, as its Settings part) and tells the frame, at each change, how it
 * stands (`onState`, through `useMakeState`, so a Make right after a change sends it): ready with the input (and, for
 * a workspace kind, the things the new workspace starts with) that Make sends, missing something (its line, Make
 * held), or still waiting on what it reads (Make held, no line). `blocked`: a make is out or done. A workspace kind
 * whose make names it later (`namedLater` on its page: a session) gets a frame that asks no name, the kind's title
 * sent as a stand-in.
 */
export type MakeProps<Input> = {
	readonly workspace: WorkspaceId;
	/** Override here: the thing from above this one overrides; the form starts from its values. */
	readonly overrides?: ThingId;
	readonly blocked: boolean;
	readonly onState: (state: MakeState<Input>) => void;
	/**
	 * Proposes a name from the form's own fields (an SSH host's `user@host`): the step's name shows it while the person
	 * hasn't edited the name; `""` goes back to the kind's title.
	 */
	readonly suggestName: (name: string) => void;
};

/** How a make form stands (`MakeProps.onState`). */
export type MakeState<Input> =
	| { readonly kind: "ready"; readonly input: Input; readonly things?: readonly StarterThing[] }
	| { readonly kind: "missing"; readonly line: string }
	| { readonly kind: "waiting" };
