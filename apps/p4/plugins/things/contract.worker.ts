// The things plugin's contract for worker facets (target §6): what a session's agent gets from the things it holds. A
// kind's harness part (`thingHarness`, `thing-harness.ts`) is called with every held thing of its kind (`HeldThing`)
// and the session (`HarnessSession`), and answers what it gives the agent (`HarnessPart`): its code-mode namespace,
// tools, prompt sections, tasks, a one-time effect, how it follows live state, an execution environment, model
// providers, and when it is complete. Types only beside the re-exports: the holding (ERNDL-1250) publishes the held
// things to the harness, which builds the session and calls the parts (ERNDL-1265); the session's `makes` and `make`
// (`AgentMake` over `makeAsAgent`, `held-make.ts`) come with the holding; approval gates come with ERNDL-1281,
// `request` with step 5. `/v1/worker` re-exports it.

import type { Context, Contract, ParamsOf, Reference } from "@earendil-works/p4/v1";
import type {
	Agent,
	ConversationId,
	ExecutionEnv,
	Extension,
	PromptSection,
	Provider,
} from "@earendil-works/p4/v1/worker";
import type { Harness, Submission, SubmissionId } from "@earendil-works/pi-durable";
import type { MakeFields, MemberOf } from "./held-make.ts";
import type { AnyKind, ThingKind } from "./kind.ts";
import type { FamilyWorkerPart } from "./thing-harness.ts";

export { memberPartOf } from "./family-parts.ts";
export { makeAsAgent } from "./held-make.ts";
export {
	type FamilyWorkerPart,
	type ThingHarness,
	ThingHarnessParts,
	thingFamilyMemberHarness,
	thingHarness,
} from "./thing-harness.ts";

/**
 * One thing the agent holds: its id, the workspace it is held in, how far above the session's workspace it is linked
 * (0 in it), its family member and that member's worker part (`undefined` for a kind declared with `defineThing`, and
 * while the server lacks the member, counts the thing as not installed (its config written under a declaration the
 * installed one can't read) or its plugin brings no worker part: the holding resolves it with `memberPartOf` from the
 * thing's answer, following the server, target §7), the agent's reference to it (a reference has no params,
 * so a part names a thing to its tools by `thing`), and the ticks it had granted when the list was published.
 */
export type HeldThing<K extends AnyKind = AnyKind> = {
	readonly thing: string;
	readonly workspace: string;
	readonly depth: number;
	readonly familyMember: string;
	readonly familyMemberPart: FamilyWorkerPart<K> | undefined;
	readonly ref: Reference<K["contract"]>;
	/**
	 * The grant as the published list has it: what decides which tools to offer reads this, never `ref.granted` (the
	 * reference's now); the reference decides at the call, so a tick taken back after the offer refuses it.
	 */
	readonly granted: ReadonlySet<string>;
};

/** What an agent's make answers (`makeAsAgent`, `AgentMake`): the new thing's id and its held thing. */
export type AgentMade<K extends ThingKind> = { readonly thing: string; readonly held: HeldThing<K> };

/**
 * An agent's make, its input typed by the kind (a family's: by the family member named, as `makeThing`): the type of
 * `HarnessSession.make`, which the holding (ERNDL-1250) adds over `makeAsAgent`.
 */
export type AgentMake = {
	<C extends Contract, I>(
		Kind: ThingKind<C, I> & { readonly familyMember?: undefined },
		args: MakeFields<NoInfer<I>> & { readonly familyMember?: undefined },
		context: Context,
	): Promise<AgentMade<ThingKind<C, I>>>;
	// `F` is the family's own type (its parts' types ride on it): the new held thing is typed as `session.things` types
	// the family's held things.
	<C extends Contract, M, F extends { readonly familyMember: unknown }>(
		Kind: ThingKind<C> & F,
		args: MakeFields<NoInfer<M>> & { readonly familyMember: MemberOf<C, M> },
		context: Context,
	): Promise<AgentMade<ThingKind<C> & F>>;
};

/** Where a conversation works: a machine (its thing's id) and a folder on it. */
export type HarnessLocation = { readonly machine: string; readonly folder: string };

/**
 * What a kind's part has of the session, built once per session outside any tool call (a tool's `ToolExecutionApi` is
 * the per-call side): the session's id and the workspace its agent holds its things in (today the same id; a part
 * never relies on it); the held things of another kind as of the last published list; a session-scoped object held
 * as the session's worker for as long as `context` lasts (a give's `ready` context ends with the give, an `effect`
 * context with the part function; a plain reference each time, Chord sharing one wire hold among a host's references
 * to one object; a tool needing an object for one call uses `chord()`'s call scope instead); where a conversation
 * works.
 */
export type HarnessSession = {
	readonly session: string;
	readonly workspace: string;
	things<K extends AnyKind>(Kind: K): readonly HeldThing<K>[];
	hold<C extends Contract>(Type: C, params: ParamsOf<C>, context: Context): Reference<C>;
	location(conversation: ConversationId, context: Context): Promise<HarnessLocation | undefined>;
};

/**
 * A tool as a part gives it: Durable's, behind code mode by default; `direct: true` also offers it to the model,
 * `scope: "main"` keeps it to the session's top-level conversations (also for nested calls).
 */
export type HarnessTool = NonNullable<Extension["tools"]>[number] & {
	readonly direct?: true;
	readonly scope?: "main";
};

/**
 * What a part's one-time `effect` may do: commit and read the session's store, find a submission (its status, and
 * `abort` of a queued one) and a conversation's agent. Nothing that asks for progress (a submit, a wait): those enable
 * Durable's scheduling, and an effect runs before work resumes.
 */
export type HarnessEffects = Pick<Harness, "commit" | "snapshot" | "inspect"> & {
	submission(id: SubmissionId, context: Context): Promise<Pick<Submission, "id" | "status" | "abort"> | undefined>;
	agent(id: ConversationId, context: Context): Promise<Agent | undefined>;
};

export type { PromptSection };

/** What the things of one kind give the agent together (target §6, every field optional). */
export type HarnessPart = {
	/** The part's code-mode namespace, listed while the part is installed, also before it has tools. */
	readonly namespace?: Extension["namespace"];
	readonly tools?: readonly HarnessTool[];
	/** Prompt sections, rendered at each request. */
	readonly prompt?: PromptSection | readonly PromptSection[];
	/** Durable task definitions, always installed (stored work survives a withhold). */
	readonly tasks?: Extension["tasks"];
	/** Runs once after install, before work resumes and before the part's new tasks are installed. */
	readonly effect?: (h: HarnessEffects, context: Context) => Promise<void>;
	/** Follows live state that isn't a grant: `refresh` calls the part again; answers the stop. */
	readonly again?: (refresh: () => void) => () => void;
	/** The execution environment at a location (`undefined`: a location on a machine it does not give). */
	readonly env?: (
		location: HarnessLocation,
		context: Context,
	) => ExecutionEnv | undefined | Promise<ExecutionEnv | undefined>;
	/**
	 * Model providers, one per thing, each registered under its thing's id (`provider.id` is the model-provider thing's
	 * id): a model choice names that thing, and its `ModelRef` is `{ provider, modelId }` whether or not the provider is
	 * there.
	 */
	readonly providers?: readonly Provider[];
	/** Resolves once what it gives is complete (the session's models); cancelled by `context`. */
	readonly ready?: (context: Context) => Promise<void>;
};
