// The things plugin's contract for worker facets (target §6): what a session's agent gets from the things it holds. A
// kind's harness part (`thingHarness`, `thing-harness.ts`) is called with every held thing of its kind (`HeldThing`)
// and the session (`HarnessSession`), and answers what it gives the agent (`HarnessPart`): its code-mode namespace,
// tools (`HarnessTool`, made with `defineTool`), prompt sections, Durable hooks, tasks, a one-time effect, how it
// follows live state, an execution environment, model providers, and when it is complete. Types and `defineTool` only
// beside the re-exports: the holding (ERNDL-1250) publishes the held things to the harness, which builds the session
// and calls the parts (ERNDL-1265) and installs their tools (code mode: ERNDL-1252); the session's `makes` and `make`
// (`AgentMake` over `makeAsAgent`, `held-make.ts`) come with the holding, `request` with step 5.
// `/v1/worker` re-exports it.

import type {
	Context,
	Contract,
	FolderPath,
	JsonValue,
	KindName,
	ParamsOf,
	Reference,
	SessionId,
	ThingId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type {
	Agent,
	ConversationId,
	ExecutionEnv,
	Extension,
	PromptSection,
	Provider,
} from "@earendil-works/p4/v1/worker";
import type { Harness, Submission, SubmissionId, ToolRegistration } from "@earendil-works/pi-durable";
import type { MakeFields } from "./held-make.ts";
import type { ThingInterface } from "./interface.ts";
import type { InterfaceRef } from "./interface-ref.ts";
import type { AnyKind, IdOf, IdOfEither, ThingKind } from "./kind.ts";

export { makeAsAgent } from "./held-make.ts";
export {
	type HeldKind,
	HeldKinds,
	holdKind,
	type InterfaceHarness,
	InterfaceHarnessParts,
	interfaceSlot,
	type KindPart,
	type ThingHarness,
	ThingHarnessParts,
	thingHarness,
} from "./thing-harness.ts";

/**
 * One thing the agent holds: its id, the workspace it is held in, how far above the session's workspace it is linked
 * (0 in it), its kind and the interface it implements (`""`: none; from the thing's answer, target §7), the agent's
 * reference to it (a reference has no params, so a part names a thing to its tools by `thing`), and the ticks it had
 * granted when the list was published.
 */
export type HeldThing<K extends AnyKind = AnyKind> = {
	readonly thing: IdOfEither<K>;
	readonly workspace: WorkspaceId;
	readonly depth: number;
	readonly kind: KindName;
	readonly implements: KindName;
	readonly ref: Reference<K["contract"]>;
	/**
	 * The grant as the published list has it: what decides which tools to offer reads this, never `ref.granted` (the
	 * reference's now); the reference decides at the call, so a tick taken back after the offer refuses it.
	 */
	readonly granted: ReadonlySet<string>;
};

/**
 * One thing the agent holds as interface `I` (an interface-wide part's, `thingHarness(self, I, part)`): as `HeldThing`,
 * its reference typed by the interface.
 */
export type InterfaceHeld<I extends ThingInterface = ThingInterface> = Omit<HeldThing, "thing" | "ref"> & {
	readonly thing: IdOf<I>;
	readonly ref: InterfaceRef<I>;
};

/** What an agent's make answers (`makeAsAgent`, `AgentMake`): the new thing's id and its held thing. */
export type AgentMade<K extends AnyKind> = { readonly thing: IdOfEither<K>; readonly held: HeldThing<K> };

/**
 * An agent's make, its input typed by the kind: the type of `HarnessSession.make`, which the holding (ERNDL-1250) adds
 * over `makeAsAgent`.
 */
export type AgentMake = <C extends Contract, I, F>(
	Kind: ThingKind<C, I, F>,
	args: MakeFields<NoInfer<I>>,
	context: Context,
) => Promise<AgentMade<ThingKind<C, I, F>>>;

/** Where a conversation works: a machine (its thing's id) and a folder on it. */
export type HarnessLocation = { readonly machine: ThingId; readonly folder: FolderPath };

/**
 * What a kind's part has of the session, built once per session outside any tool call (a tool's `ToolExecutionApi` is
 * the per-call side): the session's id and the workspace its agent holds its things in (today the same id; a part
 * never relies on it); the held things of another kind as of the last published list; a session-scoped object held
 * as the session's worker for as long as `context` lasts (a give's `ready` context ends with the give, an `effect`
 * context with the part function; a plain reference each time, Chord sharing one wire hold among a host's references
 * to one object; a tool needing an object for one call uses `chord()`'s call scope instead); where a conversation
 * works; the environment the installed parts give at a location (the one Durable's tools get there: for a machine the
 * agent holds with Work), `undefined` where none does.
 */
export type HarnessSession = {
	readonly session: SessionId;
	readonly workspace: WorkspaceId;
	things<K extends AnyKind>(Kind: K): readonly HeldThing<K>[];
	hold<C extends Contract>(Type: C, params: ParamsOf<C>, context: Context): Reference<C>;
	location(conversation: ConversationId, context: Context): Promise<HarnessLocation | undefined>;
	env(location: HarnessLocation, context: Context): Promise<ExecutionEnv | undefined>;
};

/**
 * A tool as a part or an always-installed extension gives it: Durable's, behind code mode by default; `direct: true`
 * also offers it to the model, `scope: "main"` keeps it to the session's top-level conversations (also for nested
 * calls). The harness owns Durable's `deferred` and `callers` (`direct` decides them), so a tool gives neither. A tool
 * behind code mode declares what scripts get back (`structuredOutputSchema`; `str()` for a tool whose answer is text,
 * returned as `structuredOutput` on success only: an error result leaves it out, so the script's call rejects with the
 * result's text), so a script always gets a value, never JSON text to parse; a direct tool may leave it out.
 */
export type HarnessTool<
	P extends object = object,
	D extends JsonValue = JsonValue,
	C extends JsonValue = JsonValue,
> = Omit<ToolRegistration<P, D, C>, "deferred" | "callers"> & {
	readonly scope?: "main";
} & ({ readonly direct: true } | { readonly direct?: undefined; readonly structuredOutputSchema: object });

/** A tool a part gives (Durable's `defineTool`, typed with `direct?` and `scope?`): it infers `args` from `parameters`. */
export function defineTool<P extends object, D extends JsonValue = JsonValue, C extends JsonValue = JsonValue>(
	tool: HarnessTool<P, D, C>,
): HarnessTool<P, D, C> {
	return tool;
}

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
	/**
	 * Durable hooks (`hook(ToolTask, { beforeTool })`, ...), in the kind's extension only while a thing of the kind is
	 * held: a part called with none installs none (target §12).
	 */
	readonly hooks?: Extension["hooks"];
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
