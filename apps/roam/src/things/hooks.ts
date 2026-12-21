// What a kind's and a workspace kind's server hooks get and answer (target §4, §8).
// Types only, shared by the kind declarations and the server side, so a contract file never imports server code.

import type {
	Ctx,
	JsonValue,
	KindName,
	MessageData,
	PiRoamPrincipal,
	Schema,
	Static,
	ThingId,
	ThingOrWorkspaceId,
	ViewId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { KeptFrom, OpensWith, Source } from "./contract.ts";
import type { ThingKind } from "./kind.ts";
import type { ThingRuns } from "./policy-compile.ts";
import type { Requirement } from "./requires.ts";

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
 * What a thing kind's `making` gets: `Making`, who keeps the thing from which config file (`kept`, target §8 "Kept
 * things"; `null` for every make that isn't a kept one, a workspace's made-with things included), and, for a kind
 * whose things run something, its input as prepared (`prepared`: its policy's `prepare`, or a keeper's placed value;
 * judged against device policy before `making` runs). Only server code sets `kept`, so a kind may trust it.
 */
export type ThingMaking<I, T extends ThingId = ThingId, P = undefined> = Making<I, T> & {
	readonly kept: KeptFrom | null;
	readonly prepared: P | undefined;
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
 * and after a thing went; its policy part (`P`: its things' prepared value, when it says what they run; `V`: a seeded
 * kind's settable fields, when its seed takes values from the files).
 */
export type ServerHooks<
	I,
	T extends ThingId = ThingId,
	P = undefined,
	V extends Record<string, Schema> = Record<string, never>,
> = {
	/**
	 * The kind's policy part (target §4, "Policy"): whether and how device policy may restrict it, or the values and
	 * lock its seeded thing takes from the files.
	 */
	readonly policy?: PolicyHooks<I, T, P, V>;
	/** Prepares what is in a new thing before the commit that makes it: a throw makes nothing. */
	// biome-ignore lint/suspicious/noConfusingVoidType: most hooks answer nothing (`async () => { ... }`), some a view.
	readonly making?: (made: ThingMaking<I, T, P>, ctx: Ctx<PiRoamPrincipal>) => Promise<MakingAnswer | void>;
	/**
	 * After the commit that made the thing: retried with backoff and at every start until it succeeds, so it is safe to
	 * repeat; it waits while its plugin is not installed.
	 */
	readonly made?: (made: Making<I, T>, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
	/**
	 * Clears what is in a thing that went (also one whose commit was refused after `making`); safe to repeat, retried.
	 */
	readonly deleted?: (thing: T, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
	/** Clears what the kind keeps for a workspace that is gone; safe to repeat, retried. */
	readonly workspaceGone?: (workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
};

/**
 * A kind's policy part (target §4, "Policy"): `restrict` present, device policy may restrict it (its `make`; with
 * `runs`, also what its things run, against `allow` and `deny`). A seeded kind can't be restricted; its seed may take
 * values from the files (`value`), and a lock there (`lock`).
 */
export type PolicyHooks<
	I,
	T extends ThingId = ThingId,
	P = undefined,
	F extends Record<string, Schema> = Record<string, never>,
> = {
	/** A seeded kind's settable fields: what its seed takes from the files, read and written through its own store. */
	readonly value?: {
		/** The stored form of each field. */
		readonly fields: F;
		/** The file form of fields that differ from the stored one (absent: the stored schema is the file's). */
		readonly file?: Readonly<Partial<Record<keyof F, Schema>>>;
		/** File form to stored form, server side, per field; answers each field in `inputs`. */
		readonly convert?: (
			thing: T,
			inputs: { readonly [K in keyof F]?: FieldInput },
			ctx: Ctx<PiRoamPrincipal>,
		) => Promise<{ readonly [K in keyof F]?: Converted<FieldValues<F>[K]> }>;
		/** The owner's committed values of those fields now: a lock is in force only while this equals it. */
		readonly read: (thing: T, ctx: Ctx<PiRoamPrincipal>) => Promise<Partial<FieldValues<F>>>;
		/** Writes the fields given through the kind's own store (each write passes `checkLocks`); answers per field. */
		readonly apply: (
			thing: T,
			value: Partial<FieldValues<F>>,
			ctx: Ctx<PiRoamPrincipal>,
		) => Promise<{ readonly [K in keyof F]?: Applied }>;
		/**
		 * The kind's plugin's own `messages`: the things store renders this plugin's reasons (`leftOut`, `failed`) with
		 * them in English in `pi.json`'s report (`pi-roam config`, agents); without, such a reason shows its key there.
		 */
		readonly messages?: ReasonMessages;
	};
	/**
	 * Present, the kind takes a lock (only with `value`); `withholds` the ticks taken out of every rung's set while it is
	 * in force (non-empty: a whole-switch lock, every value field locked).
	 */
	readonly lock?: { readonly withholds: readonly string[] };
	/** F3: the kind may be restricted (`make` applies; with `runs`, also what its things run). */
	readonly restrict?: { readonly runs?: RunsHooks<I, T, P> };
};

/** A plugin's messages as a value hook hands them over (`defineMessages`' answer): what renders its reasons. */
export type ReasonMessages = {
	readonly namespace: string;
	in(language: undefined): { render(message: MessageData): string };
};

/**
 * One field's push: written; overtaken (a newer owner write won); failed, value-free, with whether a retry helps. A
 * field `apply` doesn't answer counts as failed.
 */
export type Applied =
	| { readonly kind: "written" }
	| { readonly kind: "overtaken" }
	| { readonly kind: "failed"; readonly why: MessageData; readonly retry: boolean };

/**
 * One field as the files give it to `convert`: a checked value (`recorded`: already pushed), or invalid in the file
 * (a value-free reason).
 */
export type FieldInput =
	| { readonly kind: "given"; readonly value: JsonValue; readonly recorded: boolean }
	| { readonly kind: "invalid"; readonly why: MessageData };

/** One field converted: its stored form; left out (value-free reason); or waiting on a kind's seed not made yet. */
export type Converted<V> =
	| { readonly kind: "converted"; readonly value: V }
	| { readonly kind: "leftOut"; readonly why: MessageData }
	| { readonly kind: "waiting"; readonly on: KindName };

/** The typed values of a field record. */
export type FieldValues<F extends Record<string, Schema>> = { readonly [K in keyof F]: Static<F[K]> };

/** What a restrictable kind's things run (`P`: its prepared value, the one value that crosses a make and a keeper). */
export type RunsHooks<I, T extends ThingId, P> = {
	/** The prepared value's schema: a server make's `prepared` (a keeper's) is checked against it. */
	readonly prepared: Schema<P>;
	/**
	 * Resolves a make's input once, after the caller's permission (placing a folder): the value as it will be stored, what
	 * `making` gets as `prepared`.
	 */
	readonly prepare: (
		input: I,
		make: { readonly workspace: WorkspaceId; readonly by: Source },
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<P>;
	/** What a prepared value runs (pure, synchronous: called in a commit's check and for keepers' declarations). */
	readonly runsOf: (prepared: P) => ThingRuns;
	/**
	 * Settles thing `thing`'s fact (the activation pass dispatches here, so the things layer imports no plugin): under
	 * the owner's own per-thing line it reads the row again; a healthy `SET` row whose committed value matches is left
	 * alone, a changing or unjudged one is marked (replacing any leftover) and settled from the committed value
	 * (`Things.markRuns`, `Things.settleRuns`). Runs in the owner's live context.
	 */
	readonly recover: (thing: T, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
};

/** A thing's committed value as its store has it, or why it isn't known (a missing document, a null transport). */
export type Current =
	| { readonly kind: "known"; readonly runs: ThingRuns }
	| { readonly kind: "unknown"; readonly why: string };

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
	readonly making?: (made: WorkspaceMaking<I>, ctx: Ctx<PiRoamPrincipal>) => Promise<WorkspaceMakingAnswer | void>;
	/**
	 * After the commit that made the workspace: retried with backoff and at every start until it succeeds, so it is safe
	 * to repeat; it waits while its plugin is not installed. The workspace's removal ends it at its cut: its abort
	 * signal fires before the removal answers, so it heeds the signal before any side effect (no abort takes back a call
	 * already sent).
	 */
	readonly made?: (made: WorkspaceMade, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
	/**
	 * Clears what is in a workspace that went (also one whose commit was refused after `making`); safe to repeat,
	 * retried.
	 */
	readonly deleted?: (workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
	/** Clears what the kind keeps for a workspace that is gone; safe to repeat, retried. */
	readonly workspaceGone?: (workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
};

/**
 * A kind's or a workspace kind's hooks as the registry keeps them, their input untyped: a thing kind's `making` gets a
 * thing's arguments and answers its view (`makingThing`), a workspace kind's gets a workspace's with its `parent` and
 * answers what its commit writes (`makingWorkspace`); `made` gets a thing's arguments, or a workspace's with its
 * `parent` and no input.
 */
export type RegisteredHooks = {
	readonly makingThing?: (
		made: ThingMaking<unknown, ThingId, unknown>,
		ctx: Ctx<PiRoamPrincipal>,
		// biome-ignore lint/suspicious/noConfusingVoidType: a hook may answer nothing (`async () => { ... }`).
	) => Promise<MakingAnswer | void>;
	readonly makingWorkspace?: (
		made: WorkspaceMaking<unknown>,
		ctx: Ctx<PiRoamPrincipal>,
		// biome-ignore lint/suspicious/noConfusingVoidType: a hook may answer nothing (`async () => { ... }`).
	) => Promise<WorkspaceMakingAnswer | void>;
	readonly made?: (
		made: Omit<Making<unknown, ThingOrWorkspaceId>, "input"> & {
			readonly input?: unknown;
			readonly parent?: WorkspaceId;
		},
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<void>;
	readonly deleted?: ServerHooks<unknown>["deleted"];
	readonly workspaceGone?: ServerHooks<unknown>["workspaceGone"];
	/** A thing kind's policy part, its input and prepared value untyped (`thingServer` checked them at its call). */
	readonly policy?: PolicyHooks<unknown, ThingId, unknown, Record<string, Schema>>;
};

/**
 * What a kind's or a workspace kind's make form gets on the page (target §5, §18): the make step's frame (the add
 * sheet) draws the name as its title, renamed in place, and the one Make with one line saying what is missing; the
 * form draws only the kind's rows (`rows.tsx`, as its Settings part) and tells the frame, at each change, how it
 * stands (`onState`, through `useMakeState`, so a Make right after a change sends it): ready with the input (and, for
 * a workspace kind, the things the new workspace starts with) that Make sends, missing something (its line, Make
 * held), or still waiting on what it reads (Make held, no line). `blocked`: a make is out or done.
 */
export type MakeProps<Input> = {
	readonly workspace: WorkspaceId;
	/** Override here: the thing from above this one overrides; the form starts from its values. */
	readonly overrides?: ThingId;
	/** Editable suggestions from a Make request. Initialize visible fields only. The form supplies the final input. */
	readonly prefill?: Partial<Input>;
	readonly blocked: boolean;
	readonly onState: (state: MakeState<Input>) => void;
};

/**
 * How a make form stands (`MakeProps.onState`), and the name it proposes from its own fields (an SSH host's
 * `user@host`): the step's name shows it while the person hasn't edited the name; `""` or none, the kind's title.
 */
export type MakeState<Input> = (
	| { readonly kind: "ready"; readonly input: Input }
	| { readonly kind: "missing"; readonly line: string }
	| { readonly kind: "waiting" }
) & { readonly name?: string };
