// The harness's API for the things a session's agent gets (target §6): the types a part and a tool are made of.
// The contract (`contract.worker.ts`) exports them with the rest.

import type {
	Harness,
	Submission,
	SubmissionId,
	ToolExecutionApi,
	ToolExecutionResult,
	ToolPark,
	ToolRegistration,
} from "@earendil-works/pi-durable";
import type {
	AnyKind,
	Context,
	IdOf,
	IdOfEither,
	InterfaceRef,
	JsonValue,
	KindName,
	Provider,
	Reference,
	Static,
	ThingId,
	ThingInterface,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import type { Agent, ConversationId, ExecutionEnv, Extension, PromptSection } from "@earendil-works/pi-roam/v1/worker";

/**
 * Where a thing is in the list its kind's part was given, once that give is installed: the nearest (`"last"`: in
 * effect), before a nearer one (`"not-last"`), or not given in time (`"not-given"`).
 */
export type GivenAnswer = "last" | "not-last" | "not-given";

/**
 * What every harness part and every tool builder on a session's worker gets: the session's own objects, held as its
 * worker (its agents) and given only while both are live.
 */
export type SessionObjects = {
	/** The session's workspace, held as its worker: info, makes, makeThing, makeWorkspace, ... */
	readonly here: Reference<typeof Workspace>;
	/** The session's agent thing: model, location, settings, conversations (its own agents configure it: Editor). */
	readonly agent: Reference<typeof AgentKind.contract>;
	/**
	 * Resolves once the harness has given `Kind`'s part a list holding `thing` and that give's extension is the one
	 * installed for the kind (the agent's next request has it), saying where `thing` is in that list: `"last"` (the
	 * nearest: in effect) or `"not-last"` (a nearer one comes after it); `"not-given"` when the harness's bound
	 * (`READY_MS`) passes, the holding is withdrawn, the harness closes, or `context` ends first (also before the call).
	 * A give whose extension Durable refused (it waits out of the registry), or whose part threw, is no give. A reload
	 * of the kind's plugin meanwhile changes nothing for the waiter: it takes the successor part's give the same way.
	 */
	given(Kind: AnyKind, thing: ThingId, context: Context): Promise<GivenAnswer>;
};

/**
 * One thing the agent holds: its id, the workspace it is held in, how far above the session's workspace it lives (0 in
 * it), its kind and the interface it implements (`""`: none; from the thing's answer, target §7), the agent's reference
 * to it (a reference has no params, so a part names a thing to its tools by `thing`), and the ticks it had granted when
 * the list was published.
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

/** Where a conversation works, as the env asked for it names it: a machine (its thing's id) and a full path on it. */
export type HarnessLocation = { readonly machine: ThingId; readonly folder: string };

/**
 * A tool behind code mode (Durable's, its `deferred` and `callers` the harness's: never offered to the model, callable
 * from scripts). It declares what scripts get back (`structuredOutputSchema`; `str()` for a tool whose answer is text),
 * and `execute` answers it on every success (`CodeModeReply`: `answered(value)` gives it), so a script always gets a
 * value, never JSON text to parse. `scope: "main"` keeps it to the session's top-level conversations (also for nested
 * calls).
 */
export type CodeModeTool<
	P extends object = object,
	D extends JsonValue = JsonValue,
	C extends JsonValue = JsonValue,
	S extends object = object,
> = Omit<ToolRegistration<P, D, C>, "deferred" | "callers" | "execute"> & {
	readonly scope?: "main";
	readonly direct?: undefined;
	readonly structuredOutputSchema: S;
	/**
	 * With a namespace of its own (`namespace`, an MCP server's): the thing whose tools it holds, so that thing's row
	 * names it as where its tools are (`toolsIn` of `pi__things__workspace__things`).
	 */
	readonly thing?: ThingId;
	/** Durable's `execute`, its answer typed by the output schema (`CodeModeReply`). */
	execute(
		// Durable's `ToolArgs<P>` (`args` typed by `parameters`), which its root does not export.
		args: Parameters<ToolRegistration<P, D, C>["execute"]>[0],
		api: ToolExecutionApi<D, C>,
		context: Context,
	): Promise<CodeModeReply<SchemaValue<S>, D, C>>;
};

/**
 * What a code-mode tool's `execute` answers, its value `T`: an error result (`isError: true`, its value optional:
 * Durable checks one it carries against the schema, and the script's call resolves with it), a success with
 * `structuredOutput` (required: without it the script's call rejects, for a write, after its effect has happened), or a
 * park (Durable's `ToolPark`). `T` is not checked to be JSON here: a tool given as a `HarnessTool` is.
 */
export type CodeModeReply<T, D extends JsonValue = JsonValue, C extends JsonValue = JsonValue> =
	| (Omit<ToolExecutionResult<D>, "structuredOutput" | "isError"> & {
			readonly isError: true;
			readonly structuredOutput?: T;
	  })
	// The success after the error result: TypeScript explains a failed match against the last result it tried, so an
	// answer without its value reads "Property 'structuredOutput' is missing", never a hint to add `isError: true`.
	| (Omit<ToolExecutionResult<D>, "structuredOutput" | "isError"> & {
			readonly isError?: false;
			readonly structuredOutput: T;
	  })
	| ToolPark<C>;

/**
 * The value schema `S` accepts, as JSON: its static type (`AsJson`), or any JSON for a schema without one (an
 * MCP server's).
 */
type SchemaValue<S> = unknown extends Static<S> ? JsonValue : AsJson<Static<S>>;

/**
 * `T` as JSON, member by member of a union: a scalar (branded ones too: `ThingId`) as it is, an array also a JSON
 * array, an object type also a JSON object. TypeScript lets a scalar or an array through to an object type whose
 * fields they have (`{}`, every field optional, `{ length: number }`), and a JSON object is none of them; an array of
 * `unknown()` is `unknown[]` until it is a JSON array. Only the value's own members: an object type nested in it
 * stays TypeScript's (`{}` there takes anything but null and undefined).
 */
type AsJson<T> = T extends null | boolean | number | string
	? T
	: T extends readonly unknown[]
		? T & JsonValue[]
		: T & { [key: string]: JsonValue };

/**
 * A tool also offered to the model (Durable's coding tools, a subagent tool); scripts may call it too, unless its
 * `callers` (Durable's, kept as given) say otherwise: `["model"]` for the model alone (`handoff`).
 */
export type DirectTool<
	P extends object = object,
	D extends JsonValue = JsonValue,
	C extends JsonValue = JsonValue,
> = Omit<ToolRegistration<P, D, C>, "deferred"> & { readonly scope?: "main"; readonly direct: true };

/** What a part or an always-installed extension gives: a tool behind code mode, or one also offered to the model. */
export type HarnessTool<P extends object = object, D extends JsonValue = JsonValue, C extends JsonValue = JsonValue> =
	| CodeModeTool<P, D, C>
	| DirectTool<P, D, C>;

/**
 * Durable's `defineTool`, typed: a declaration with `direct: true` is a `DirectTool` (`args` inferred from
 * `parameters`).
 */
export function defineTool<P extends object, D extends JsonValue = JsonValue, C extends JsonValue = JsonValue>(
	tool: DirectTool<P, D, C>,
): DirectTool<P, D, C>;
/**
 * Durable's `defineTool`, typed: a declaration without `direct` is a `CodeModeTool`, its output schema required and its
 * value (the type `structuredOutputSchema` gives) required on every successful result.
 */
export function defineTool<
	P extends object,
	S extends object,
	D extends JsonValue = JsonValue,
	C extends JsonValue = JsonValue,
>(tool: CodeModeTool<P, D, C, S>): CodeModeTool<P, D, C, S>;
export function defineTool(tool: HarnessTool): HarnessTool {
	return tool;
}

/**
 * A tool's answer of `value`: its text (the JSON, what the model reads) and its structured output (what scripts get).
 * `const`, so a literal in it (a tag) keeps its literal type for the output schema's check.
 */
export function answered<const T extends JsonValue>(
	value: T,
): { output: { type: "text"; text: string }[]; structuredOutput: T } {
	return { output: [{ type: "text", text: JSON.stringify(value) }], structuredOutput: value };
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

/** What the things of one kind give the agent together (target §6, every field optional). */
export type HarnessPart = {
	/**
	 * The one line of the kind's (or interface's) code-mode namespace, a sentence that stands alone; the harness names
	 * the namespace after the kind's agent form. No description, no namespace (a part giving only direct tools, prompt
	 * or `env`). An interface's namespace takes its owner plugin's part's: another plugin's part over it gives none.
	 * Beside a kind's own tools (`thingTools`) it stands before their description: a tool set with every tool off says
	 * that only its settings are left.
	 */
	readonly description?: string;
	/** What `describeNamespace` answers beside the namespace's tools (rules a script must know); none: nothing. */
	readonly instructions?: string;
	/**
	 * Its tools. One behind code mode is named under its kind's (or interface's) agent form, a kebab-case verb after it
	 * (`agentTool(Kind.name, "models")`); a direct one keeps its name (Durable's `read`, `bash`).
	 */
	readonly tools?: readonly HarnessTool[];
	/**
	 * Namespaces it declares besides its tools' (each an MCP server's, `mcp__<server>`), such as those of servers whose
	 * tools are still coming: marked `pending`, a script may call their tools already, and the call waits for them.
	 */
	readonly namespaces?: Extension["namespaces"];
	/**
	 * The one namespace of its own the part's tools may have besides an MCP server's: the name they kept from before a
	 * kind gave them (`pi__things__workspace`, `pi__control__plugins`; `switchedTools`). No other part may name a tool in
	 * it, also while these are switched off.
	 */
	readonly ownNamespace?: string;
	/**
	 * `withheld`: the kind's own tools (`thingTools`) are left out while the part answers this (a settings kind's thing
	 * in effect with `manage` off, or none in effect: `managedPart`), and its namespace too while the part gives no tool in it; left out: given.
	 */
	readonly kindTools?: "withheld";
	/** Prompt sections, rendered at each request, in order. */
	readonly prompt?: readonly PromptSection[];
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
