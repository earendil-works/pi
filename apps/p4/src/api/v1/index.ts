// p4's API, version 1, for every host kind (`@earendil-works/p4/v1`): Chord's plugin surface re-exported once (so a
// plugin that needs one more of Chord's exports never forces an API change), pi-ai's types of providers, `defineFacet`
// typed with p4's principals, p4's host kinds, and the helpers for plugins: `withTicks` (`with-ticks.ts`),
// `checkValue` (`check-value.ts`: a value from outside checked against a schema), `contribute`, `until` and
// `reportError`. Plugins import this module, never Chord: their builds leave it out and each process passes its own
// instance in. Browser-safe: no Node module. The built-in plugins' promised declarations
// (target-api.md §2): the things layer's shared names and kinds (`defineThing`, `defineInterface`, `defineWorkspace`,
// `Workspace`, the shared types), every built-in kind and interface (`NotesKind`, the environments plugin's `MachineV1`,
// `ThisDevice` and its picker `Machines`, the secrets plugin's `VaultV1` and `FileVaultKind`, the backup plugin's
// `BackupKind`, the tools plugin's `CodingToolsKind`) and the control plugin's `ControlPlugins`; later items add theirs.
// Their files are base files.
// Those files import this module in turn: what they use of it at their top level is Chord's (a re-export, evaluated
// first), never a name this module defines itself.

import type { TableDefinition } from "@earendil-works/chord";
import {
	defineFacet as chordFacet,
	type FacetHost,
	type FacetSelf,
	hostKind,
	isChordError,
	local,
	PluginError,
	type StoreSelf,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { NativeWatchable } from "@earendil-works/chord/watch";
import type { P4Principal } from "../../app.ts";
import { SessionId } from "./ids.ts";

// Everything of Chord's root; the names this module defines itself (`defineFacet`) win over a same-named export of
// Chord's.
export * from "@earendil-works/chord";
export {
	/** Waits for `promise` until it settles or `context` aborts (the abort rejects this wait only; the work goes on). */
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	/** A child of a context that also aborts with `signal` (a deadline: `AbortSignal.timeout(ms)`). */
	withAbortSignal,
	/** A child of a context with its own `cancel(reason)`. */
	withCancel,
} from "@earendil-works/chord/context";
export type { JsonValue } from "@earendil-works/chord/json";
/** What `until` follows: a reference's state, a member, any watchable. */
export type { NativeWatchable } from "@earendil-works/chord/watch";
// pi-ai's types of providers and their auth, for every kind's facets (types only: nothing loads).
export type {
	Api,
	AuthContext,
	AuthEvent,
	AuthPrompt,
	AuthResult,
	Credential,
	CredentialStore,
	Model,
	OAuthAuth,
	Provider,
	ProviderAuth,
} from "@earendil-works/pi-ai";
// Durable's typed entry kinds, for every host: a plugin declares its own in its contract (`defineEntry<D>(kind)`, the
// transcript draws it with `entryRenderer`), and the built-in kinds are the transcript's own rows.
export {
	AssistantEntry,
	CompactionEntry,
	defineEntry,
	type Entry,
	ResetEntry,
	SystemEntry,
	ToolResultEntry,
	UserEntry,
} from "@earendil-works/pi-durable";
// The harness's shared names: how a conversation is named outside Durable, where one works and which model it runs;
// who sent an input (its entry, its author and the sender block the model reads first).
export {
	ConversationKey,
	conversationId,
	conversationKey,
	INPUT_ENTRY,
	InputAuthor,
	type InputData,
	inputAuthor,
	inputDraft,
	Location,
	MAIN_CONVERSATION,
	ModelChoice,
	saidParts,
	senderText,
	THINKING_LEVELS,
	ThinkingLevel,
} from "../../../plugins/harness/contract.ts";
export { MySignIn, MySignIns } from "../../../plugins/sign-in/contract.ts";
// The things layer's shared names. Its modules import this one in turn, so this module is the entry: importing
// one of them (`contract.ts`, `interface.ts`, `messages.ts`) before this module throws a `ReferenceError`; plugins
// import only this module, the things plugin's tests import it first (testing.md). The built-in kinds come last (below).
export {
	ATTENTION,
	type Attention,
	Caller,
	Party,
	partyKey,
	Source,
	sessionOf,
	sourceKey,
} from "../../../plugins/things/contract.ts";
export { DefaultApp } from "../../../plugins/things/default-app.ts";
export { Group } from "../../../plugins/things/group.ts";
export {
	defineInterface,
	evolveInterface,
	type InterfaceIdentity,
	type ThingInterface,
} from "../../../plugins/things/interface.ts";
export type { InterfaceGranted, InterfaceRef } from "../../../plugins/things/interface-ref.ts";
export { defineThing, type IdOf, type IdOfEither, idOf, type ThingKind } from "../../../plugins/things/kind.ts";
export { KindView, ThingKindsView } from "../../../plugins/things/kinds-view.ts";
export {
	AgentsPage,
	AgentsPicker,
	ArchivedList,
	ArchivedRow,
	ArchivedRowOrder,
	ChildPresence,
	ChildRow,
	ChildRowOrder,
	DescendantRow,
	DescendantRowOrder,
	DescendantsList,
	LinkableList,
	ManagedRow,
	ManagedRowOrder,
	ManagedThingsList,
	PartyRow,
	PartyRowOrder,
	PeopleList,
	PickerList,
	PickerRow,
	PickerRowOrder,
	QUERY_MAX,
	SelectionList,
	ThingListRow,
	ThingRowOrder,
	ThingsList,
} from "../../../plugins/things/lists.ts";
export { Locate, LocateAnswer, PathRow } from "../../../plugins/things/locate.ts";
export { MAKE_ANY, type Makes, makeTick, mayMake } from "../../../plugins/things/makes.ts";
export { defineMark, type Mark, type MarkOptions, type MarkValue, MyMarks } from "../../../plugins/things/marks.ts";
export { ChoiceCount, LostThing, MovedUses, MoveReport } from "../../../plugins/things/moves.ts";
export { Person, PersonGroup, PersonInfo } from "../../../plugins/things/person.ts";
export {
	allOf,
	anyOf,
	attention,
	type ConditionField,
	defineSelection,
	marked,
	type Selection,
	type SelectionDefinition,
	type SelectionKinds,
	SelectionRow,
	SelectionRowOrder,
	SelectionSpec,
	touchedWithin,
	unread,
} from "../../../plugins/things/selection-spec.ts";
export {
	type DefinedSummary,
	defineSummary,
	type SummaryDeclaration,
	type SummaryField,
	type SummaryFieldRef,
} from "../../../plugins/things/summary.ts";
export { Cell, CellValue, Column, Line, LineOrder, WhoMay } from "../../../plugins/things/who-may.ts";
export { defineWorkspace, Pi, Plain, Workspace, type WorkspaceKind } from "../../../plugins/things/workspace.ts";
export {
	LINK_PROTOCOL,
	P4Principal,
	SIGN_IN_STORAGE,
	SIGN_OUT_PATH,
	TOKEN_PROTOCOL,
} from "../../app.ts";
export { checkValue } from "./check-value.ts";
export {
	CallerKey,
	EpochMs,
	epochNow,
	epochOf,
	epochPlus,
	FolderPath,
	GroupId,
	ItemKey,
	KindName,
	LinkKey,
	ManagedByKey,
	NO_TIME,
	PartyKey,
	PersonId,
	PI_WORKSPACE,
	PluginName,
	SelectionRowKey,
	SessionId,
	SignInId,
	SourceKey,
	ThingId,
	ThingOrWorkspaceId,
	VIEW_ID_PATTERN,
	ViewId,
	WorkspaceId,
	WorkspacePath,
} from "./ids.ts";
export { type WithTicks, withTicks } from "./with-ticks.ts";

/** Defines a facet of p4: its factories get p4's principals. */
export function defineFacet(setup: (host: FacetHost<P4Principal>, self: FacetSelf) => void) {
	return chordFacet<P4Principal>(setup);
}

/** The server: one per Pi. */
export const Server = hostKind("server");

/** A session: a worker process of its own, with its own store. */
export const Session = hostKind("session", { session: SessionId });

/** A table definition's columns, what Chord's `RowOf` takes: `RowOf<ColumnsOf<typeof Rows>>` is a row of `Rows`. */
export type ColumnsOf<D> = D extends TableDefinition<infer C, readonly string[]> ? C : never;

/**
 * Serves a host-lifetime local object named `name` with no members, whose factory only calls `register(self)`: what it
 * contributes (routes, tools, renderers) is in its registries from the moment the object is live until it ends, fails
 * or restarts. A facet's own `self.contribute` takes plain values; a contribution that needs a reference, a registry, a
 * derive, a writable or a native needs an object to declare them in, and this is that object.
 */
export function contribute(
	host: FacetHost<P4Principal>,
	name: string,
	register: (self: StoreSelf<P4Principal>) => void,
): void {
	host.serve(local(name, { version: 1, params: {}, members: {} }), (_params, self) => {
		register(self);
		return {};
	});
}

/**
 * The first value of `source` (a registry, a reference's state member, its `state`), now or later, for which `done`
 * holds; rejects with `context`'s reason when it aborts (also before the call, or while the watch is made: no value
 * then, not even one that passes), or when the watch ends first. A JSON watchable is a native one too: only each call's
 * value is read.
 */
export async function until<T>(source: NativeWatchable<T>, done: (value: T) => boolean, context: Context): Promise<T> {
	const watch = await source.watch(context);
	try {
		// A watch made in an aborted context may still hold the source's value.
		context.abortSignal?.throwIfAborted();
		if (done(watch.value)) return watch.value;
		return await new Promise<T>((resolve, reject) => {
			void watch.closed.then((end) =>
				reject(context.abortSignal?.reason ?? new Error(`until: the watch ${end.kind}`)),
			);
			try {
				watch.start(async (call) => {
					if (call.kind === "value" && done(call.value)) resolve(call.value);
				});
			} catch {
				// The watch ended already (`context` aborted while it was made): `closed` says why.
			}
		});
	} finally {
		await watch.stop();
	}
}

/**
 * Reports `error` of `what` (who failed doing what: "p4 runner: s1: worker"), a failure nobody awaits (a worker that
 * crashed, a start the sessions plugin could not make), in `context`'s work. For now one line on stderr, which reaches
 * `logs/server.log` for a background server (a worker's stderr is the server's); with the telemetry package
 * (ERNDL-715) it records the failure on `context`'s telemetry instead, and call sites stay as they are. It never
 * throws: any value is a valid `error`, a cyclic object or a BigInt included.
 */
export function reportError(what: string, error: unknown, _context: Context): void {
	console.error(`${new Date().toISOString()} ${what}: ${described(error)}`);
}

/**
 * `error` in one line: a Chord error by its code and message, a plugin's error (`PluginError`) by its code, message
 * and details, a report object (a host's, a plugin's) as JSON with its errors described, and any other error, a bug
 * nobody expected, with its stack. A value nothing of this can show (a throwing getter or `toJSON`) is shown by its
 * type alone: describing it again could run its code again.
 */
function described(error: unknown): string {
	try {
		if (isChordError(error)) return `${error.code}: ${error.message}${causeOf(error)}`;
		if (error instanceof PluginError) return `${error.code}: ${error.message}${detailsOf(error)}${causeOf(error)}`;
		if (error instanceof Error) return error.stack ?? error.message;
		if (typeof error !== "object" || error === null) return String(error);
		// The objects from the root to the value being written: one met again among them is a cycle, elsewhere a share.
		const ancestors: unknown[] = [];
		// `this[key]` is the value before its `toJSON` (Chord's errors have one): errors are described, not serialized.
		return JSON.stringify(error, function (this: Record<string, unknown>, key, value: unknown) {
			const raw = this[key];
			if (isChordError(raw) || raw instanceof Error) return described(raw);
			if (typeof value === "bigint") return `${value}n`;
			if (typeof value !== "object" || value === null) return value;
			while (ancestors.length > 0 && ancestors.at(-1) !== this) ancestors.pop();
			if (ancestors.includes(value)) return "[cycle]";
			ancestors.push(value);
			return value;
		});
	} catch {
		return `[an unprintable ${typeof error}]`;
	}
}

/** A plugin error's details, when it has some, as " <JSON>" (JSON by its type, its own data). */
function detailsOf(error: PluginError): string {
	return error.details === undefined ? "" : ` ${JSON.stringify(error.details)}`;
}

/** `error`'s cause, when it has one, as " (cause: ...)". */
function causeOf(error: Error): string {
	if (error.cause === undefined) return "";
	return ` (cause: ${error.cause instanceof Error ? error.cause.message : described(error.cause)})`;
}

// The built-in kinds, last: their contracts call `defineThing` as they load, so the things layer's modules (re-exported
// above) are evaluated first. A module's imports evaluate in the order they are written, wherever they stand.
// The backup plugin's kind: the one backup thing in Pi, whose Settings part any app's settings screen embeds.
export { BackupKind } from "../../../plugins/backup/contract.ts";
// The control plugin's contract: the owner's live view of plugins and Apply (target §21).
export {
	AppliedHost,
	ApplyRecord,
	BaseComparison,
	ControlPlugins,
	FailedPlugin,
	failingPlugins,
	HostFailures,
	PluginMarks,
	PluginRow,
	type PluginState,
	ProblemRow,
	pluginState,
	RunningHost,
	ServerBase,
} from "../../../plugins/control/contract.ts";
export {
	type MachineId,
	MachineRow,
	MachineStatus,
	Machines,
	MachineV1,
	ThisDevice,
} from "../../../plugins/environments/contract.ts";
export { type NotebookId, NotesKind } from "../../../plugins/notes/contract.ts";
// The providers plugin's contract (target §7, §14): the model provider interface, its built-in kinds, a model's summary
// and the model lists.
export {
	BUILT_IN_MODEL_PROVIDERS,
	type BuiltInModelProvider,
	ModelId,
	ModelInfo,
	ModelProviderInfo,
	ModelProviderModels,
	ModelProviderV1,
	NewSessionModels,
	type ProviderId,
	ProviderRows,
	type ProviderTypeId,
	SessionModels,
} from "../../../plugins/providers/contract.ts";
export { FileVaultKind, VaultV1 } from "../../../plugins/secrets/contract.ts";
// The sessions plugin's shared names (target §9, §20): the agent thing, the session workspace kind, its summary and
// its readers' read mark, the session defaults, a conversation's run, where a session starts, the nullable choices,
// and an agent conversation on the session's worker (`AgentConversation`, "Reaching the worker") with what its members
// take and answer.
export {
	AgentConversation,
	AgentKind,
	AgentThingId,
	EntriesPage,
	EntriesQuery,
	ImageRef,
	type ImageReference,
	LocationOrNull,
	ModelChoiceOrNull,
	ReadAt,
	RunState,
	Send,
	SessionDefaultsKind,
	SessionSummary,
	SessionWorkspace,
	StartLocation,
} from "../../../plugins/sessions/contract.ts";
export { type CodingToolsId, CodingToolsKind } from "../../../plugins/tools/contract.ts";
