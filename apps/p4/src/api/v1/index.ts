// p4's API, version 1, for every host kind (`@earendil-works/p4/v1`): Chord's plugin surface re-exported once, less its
// definers of names, `plugin()` (the one way a plugin makes a name: target §2, "Names"), pi-ai's types of providers,
// `defineFacet` typed with p4's principals, p4's host kinds, and the helpers for plugins: `withTicks`
// (`with-ticks.ts`), `checkValue` (`check-value.ts`: a value from outside checked against a schema), `described`
// (`described.ts`: a field's description a model reads), `contribute`, `until` and `reportError`. Plugins import this
// module, never Chord: their builds leave it out and each process passes its own instance in. Browser-safe: no Node
// module. The built-in plugins' promised declarations (target-api.md §2): the things layer's shared names and kinds
// (`Workspace`, the shared types), every built-in kind and interface (`NotesKind`, the environments plugin's
// `MachineV1`, `ThisDevice` and its picker `Machines`, the secrets plugin's `VaultV1` and `FileVaultKind`, the backup
// plugin's `BackupKind`, the tools plugin's `CodingToolsKind`, the prompt plugin's `InstructionsKind`), the control
// plugin's `ControlPlugins` and the files plugin's `Files`; later items add theirs. Their files are base files. Those
// files import this module in turn: what they use of it at their top level is Chord's (a re-export, evaluated first) or
// `plugin()` (declarations only at its module's top level), never another name this module defines itself.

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

// Chord's root, less its definers of names (`local`, `remote`, `defineRegistry`, `defineTable`, `defineDocument`,
// `defineJob`, `defineMessages`, `defineColumns`, `hostKind`): a plugin names what it declares through `plugin()`
// ("Names", target §2); the base declares its own `pi.` names with Chord's definers directly. `defineFacet` is this
// module's own, `RunState` the sessions plugin's.
export {
	type AcceptsTable,
	type ActivityCounts,
	type AddedColumn,
	type Address,
	type Admission,
	type Admit,
	type AdmitSelf,
	type AdmittedOf,
	type AllowedOf,
	type ArchiveManifest,
	type ArchivePart,
	activeTheme,
	add,
	allow,
	and,
	applyBatch,
	arr,
	BASE_ROLES,
	type Backend,
	type BaseRole,
	type BlockedReason,
	type BooleanSchema,
	type Bounds,
	type Brand,
	type BuiltQuery,
	ByEq,
	ByPrefix,
	binaryCodec,
	bool,
	broken,
	byEq,
	byPrefix,
	bytes,
	type CachedChange,
	type CachedFact,
	CachedFacts,
	type CachedFactsOf,
	type CachedIndex,
	CachedMember,
	type CachedOrdered,
	type CachedRead,
	type CachedRow,
	type CachedRowOf,
	type CachedRowsOf,
	type CachedTable,
	type CachedTableOf,
	type CacheSpec,
	type CacheValue,
	type Catalog,
	type CatalogShape,
	CHORD_TELEMETRY_SCHEMA,
	type CheckRead,
	type CheckResult,
	ChordError,
	type ChordErrorCode,
	type ChordErrorReason,
	type ChordSpanName,
	type ChordStore,
	type Claimant,
	type Client,
	type ClientError,
	type ClientModules,
	type ClientOptions,
	type ClientStyles,
	type Codec,
	type ColorDepth,
	type ColumnRef,
	type ColumnRefs,
	type ColumnSet,
	type ColumnSetOptions,
	type Columns,
	type CommitChanges,
	type CommitPersistence,
	type CommittedReload,
	type ComposeContext,
	type Compression,
	type Condition,
	type ConnectionState,
	type Contract,
	type Contribution,
	type Ctx,
	type CurrentTicks,
	cached,
	cachedFacts,
	coalesce,
	compareText,
	compile,
	concat,
	constant,
	createHost,
	createLanguage,
	type DataKeys,
	type DecodedRow,
	type Defaulted,
	type DocumentAddress,
	type DocumentContent,
	type DocumentDefinition,
	type DocumentEntry,
	type DocumentHistory,
	type DocumentPoint,
	type DocumentRecord,
	type DocumentScope,
	decodeJsonl,
	deny,
	describeMessage,
	type EncodedRow,
	type EventDeclaration,
	type EventMember,
	type EventSource,
	type EventSubscription,
	type EvolveOptions,
	type ExactlyTheSchema,
	type Expression,
	encodeJsonl,
	eq,
	evaluateRegistered,
	event,
	evolve,
	evolveTable,
	exists,
	existsNode,
	exportHostData,
	FALLBACK_THEMES,
	type Facet,
	type FacetFunction,
	type FacetHost,
	type FacetSelf,
	type FactDeclaration,
	type Factory,
	type FactRead,
	type FactsShape,
	type FailureCause,
	type FitsExactly,
	type FollowAttach,
	type FollowAttachment,
	Followed,
	type FollowedName,
	type FollowObserver,
	type FollowOverAttach,
	findDocument,
	findDocumentEntry,
	followActiveLanguage,
	followActiveTheme,
	followMembers,
	forbidden,
	formatNumber,
	formatTime,
	type GetOptions,
	type GrantedName,
	gt,
	gte,
	type HandleOf,
	type HoldOptions,
	type Host,
	type HostArchive,
	type HostColumnSchema,
	type HostDataCounts,
	type HostDeleteOptions,
	type HostError,
	type HostImportOptions,
	type HostKeyed,
	type HostKind,
	type HostOptions,
	host,
	hostLanguage,
	type Implementation,
	type IndexForm,
	type IndexOptions,
	type IndexValues,
	type IndexWhere,
	type Inflated,
	type IntegerSchema,
	type IpcPort,
	importStore,
	inArray,
	insertDocument,
	int,
	invalid,
	ipcLink,
	isChordError,
	isNull,
	type JobAccepts,
	type JobCtx,
	type JobDefinition,
	type JobError,
	type JobHandle,
	type JobImplementation,
	type JobOptions,
	type JsonColumnOptions,
	type JsonColumnSchema,
	type JsonObject,
	json,
	type KeyedBy,
	type KeyedHandle,
	type KeyedMember,
	type KeyedWatchable,
	type KeyOf,
	type KindShape,
	keepConnected,
	keyed,
	keyedEntries,
	type Language,
	type LanguageFollower,
	type Link,
	type LinkOptions,
	type ListHandle,
	type ListOf,
	type ListOptions,
	type LiteralsSchema,
	LoadedFacets,
	type LoadedScript,
	type LoadReport,
	LocaleChoice,
	type LoopEnvironment,
	type LoopLink,
	type LoopOptions,
	listDocumentEntries,
	listDocuments,
	listOf,
	lit,
	loadContent,
	loadDocument,
	localeChoiceFacet,
	lt,
	lte,
	type MappedSpec,
	type MappedTableOf,
	type Match,
	type MemberNames,
	type Message,
	type MessageArgs,
	type MessageData,
	type MessageParam,
	MessageSchema,
	type Messages,
	type MessagesOf,
	type MessagesReport,
	type MessagesSource,
	type MessageValue,
	type Method,
	map,
	mapShared,
	max,
	memberNames,
	memoryLinkPair,
	method,
	min,
	type NamedQuery,
	type Native,
	type NativeCloseReason,
	type NativeObservation,
	type NativeObserver,
	type NativeOptions,
	type NullSchema,
	type NumberSchema,
	ne,
	not,
	nul,
	num,
	type OnHandler,
	type OnLiveHandler,
	type OnNativeHandler,
	type Optional,
	type Order,
	type OrderedForm,
	OrderedMember,
	type OrderedOptions,
	type OrderedOverAttach,
	type OrderedRows,
	type OrderedSourceOptions,
	type OrderedValueAttach,
	type OrderedValueCall,
	type OrderedValueObserver,
	type OrderedValueOp,
	type OrderedValueOverAttach,
	type Outbox,
	type OutboxCommit,
	type Outcome,
	type OwnedDocumentEntry,
	OwnerTable,
	obj,
	oneOf,
	openStore,
	opt,
	or,
	ordered,
	orderedEntries,
	type Page,
	type PageOptions,
	type ParamsOf,
	type ParamsOfKind,
	type PartLimits,
	type PartnerRow,
	type PatchOf,
	PluginError,
	type PluginFacet,
	type PluginFailure,
	type Position,
	type PrefixOptions,
	type Prepared,
	type Presence,
	type Principal,
	type PrincipalAttributes,
	type PrincipalKeyFunction,
	type PutRowOf,
	prefix,
	type QueriesMember,
	type QueriesOptions,
	type Query,
	type QueryBuilder,
	type QueryBuilders,
	type QueryPage,
	queries,
	query,
	REGISTER,
	type Reference,
	type RefState,
	type RegisteredScript,
	type Registry,
	type RegistryAccepts,
	type RegistryConflict,
	type RegistryEntry,
	type RegistryProvider,
	type RegistryTable,
	type RegistryValue,
	type ReloadedObject,
	type ReloadOptions,
	type ReloadReport,
	type RevokedBy,
	type RootOptions,
	type RouteHandle,
	type RouteOptions,
	type RoutineDeclarations,
	type RowKey,
	type RowOf,
	type Run,
	type RunningEntry,
	readDocument,
	readDocumentEntry,
	readHostArchive,
	registeredSource,
	renderMessage,
	replacePrefix,
	retireRecord,
	type Schema,
	type ScriptEntry,
	ScriptSet,
	type ScriptsContract,
	ScriptsState,
	type Self,
	type SeriesCommit,
	type SeriesResult,
	type ServeOptions,
	type SetEntry,
	type SetOf,
	type SingletonHandle,
	type SocketEvents,
	type StagedWrite,
	type StartOptions,
	type Static,
	type Step,
	type Store,
	type StoredDocument,
	type StoreOptions,
	StoreOwnerTables,
	type StoreSelf,
	type StoreWrite,
	type StringSchema,
	schemaFingerprint,
	sleep,
	sortedSplices,
	sqliteBackend,
	startClient,
	str,
	sub,
	type Table,
	type TableDefinition,
	type TableEditor,
	type TableItem,
	type TableOf,
	type TableOptions,
	type TableTailEditor,
	TellingLink,
	type TellingLinkEvents,
	type Theme,
	ThemeChoice,
	type ThemeFollower,
	type ThemePick,
	Themes,
	type TickDeclaration,
	type TickImages,
	type TickInfo,
	type TickName,
	type TicksOf,
	type Translation,
	type TranslationIndex,
	Translations,
	type Translator,
	TuiScripts,
	type Tx,
	terminalColor,
	textCodec,
	themeChoiceFacet,
	themesFacet,
	themeVariables,
	tickMapping,
	ticksOf,
	translationsFacet,
	union,
	unknown,
	untilAborted,
	type Watchable,
	WebScripts,
	type WebSocketLike,
	type WhereNode,
	type WholeList,
	type Writable,
	webSocketLink,
	when,
	whileFollowed,
	writeContent,
} from "@earendil-works/chord";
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
// Durable's typed entry kinds, for every host: a plugin declares its own in its contract (`plugin(...).entry<D>(name)`,
// the transcript draws it with `entryRenderer`), and the built-in kinds are the transcript's own rows.
export {
	AssistantEntry,
	CompactionEntry,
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
	ExpandedMention,
	INPUT_ENTRY,
	InputAuthor,
	type InputData,
	inputAuthor,
	inputDraft,
	inputMentions,
	Location,
	MAIN_CONVERSATION,
	ModelChoice,
	PlacedMention,
	SentMention,
	saidParts,
	senderText,
	THINKING_LEVELS,
	ThinkingLevel,
} from "../../../plugins/harness/contract.ts";
// The mentions plugin's shared names (target §6, §18): a mention type's declaration, where mentions are looked for and
// shown, a mention as the composer holds it and as a send carries it, the session worker's `Mentions` (its `check`),
// and people and agents, the plugin's own type. After the harness's names: its contract takes `ConversationKey`.
export {
	defineMentionType,
	MENTIONS_MAX,
	MentionAvailability,
	MentionPart,
	Mentions,
	type MentionType,
	MentionTypeName,
	type MentionWhere,
	PartyMention,
} from "../../../plugins/mentions/contract.ts";
// How a source ranks a label against a query, one scale on every host (a server's search too, target §18).
export { rankLabel } from "../../../plugins/mentions/rank.ts";
// A plugin's versioned personal setting.
export type { Preference } from "../../../plugins/preferences/contract.ts";
export { MySignIn, MySignIns, PeopleSignIns, PersonSignIns } from "../../../plugins/sign-in/contract.ts";
// The things layer's shared names. Its modules import this one in turn, so this module is the entry: importing
// one of them (`contract.ts`, `interface.ts`, `messages.ts`) before this module throws a `ReferenceError`; plugins
// import only this module, the things plugin's tests import it first (testing.md). The built-in kinds come last
// (below).
export {
	ATTENTION,
	type Attention,
	Caller,
	GroupView,
	OpensWith,
	Party,
	PersonView,
	partyKey,
	Source,
	sessionOf,
	sourceKey,
} from "../../../plugins/things/contract.ts";
export { DefaultApp } from "../../../plugins/things/default-app.ts";
export { Group } from "../../../plugins/things/group.ts";
export {
	evolveInterface,
	type InterfaceIdentity,
	type ThingInterface,
} from "../../../plugins/things/interface.ts";
export type { InterfaceGranted, InterfaceRef } from "../../../plugins/things/interface-ref.ts";
export { type IdOf, type IdOfEither, idOf, type ThingKind } from "../../../plugins/things/kind.ts";
export { KindView, ThingKindsView } from "../../../plugins/things/kinds-view.ts";
export {
	AgentsPage,
	AgentsPicker,
	AllGroups,
	AllInviteLinks,
	AllPeople,
	ArchivedList,
	ArchivedRow,
	ArchivedRowOrder,
	ChildPresence,
	ChildRow,
	ChildRowOrder,
	InviteLinks,
	InviteUses,
	LinkRow,
	LinkRowOrder,
	ManagedRow,
	ManagedRowOrder,
	ManagedThingsList,
	PickerList,
	PickerRow,
	PickerRowOrder,
	PiGroupRow,
	PiGroupRowOrder,
	PiLinkRow,
	PiLinkRowOrder,
	PiPersonRow,
	PiPersonRowOrder,
	QUERY_MAX,
	RolePlaceRow,
	RolePlaceRowOrder,
	RolePlaces,
	SelectionList,
	ShareBy,
	ShareList,
	ShareRow,
	ShareRowOrder,
	ShareSetter,
	ThingListRow,
	ThingRowOrder,
	ThingsList,
} from "../../../plugins/things/lists.ts";
export { Locate, LocateAnswer, NOT_ASKED, PathRow } from "../../../plugins/things/locate.ts";
export { type Makes, mayMake } from "../../../plugins/things/makes.ts";
export { type Mark, type MarkOptions, type MarkValue, MyMarks } from "../../../plugins/things/marks.ts";
export { ChoiceCount, LostThing, MovedUses, MoveReport } from "../../../plugins/things/moves.ts";
export { Person, PersonGroup, PersonInfo } from "../../../plugins/things/person.ts";
export {
	admin,
	editor,
	type PluginRole,
	participant,
	Role,
	RoleValue,
	Rung,
	reaches,
	viewer,
} from "../../../plugins/things/rungs.ts";
export {
	allOf,
	anyOf,
	attention,
	type ConditionField,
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
export { ThingPlace } from "../../../plugins/things/thing-place.ts";
export { Pi, Workspace, type WorkspaceKind } from "../../../plugins/things/workspace.ts";
export {
	LINK_PROTOCOL,
	P4Principal,
	SIGN_IN_STORAGE,
	SIGN_OUT_PATH,
	TOKEN_PROTOCOL,
} from "../../app.ts";
export { agentKind, agentTool, kindOfAgent, toolOfAgent } from "./agent-names.ts";
export { checkValue } from "./check-value.ts";
export { described } from "./described.ts";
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
	ManagedByKey,
	NO_TIME,
	PartyKey,
	PersonId,
	PI_WORKSPACE,
	PluginName,
	PluginPath,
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
// `plugin()`, the one way a plugin makes a name; for the things layer only (base-internal), Chord's `remote` as types,
// which its kinds and interfaces are typed by.
export {
	type Plugin,
	plugin,
	type Remote,
	type ThingRemoteContract,
	type ThingRemoteInput,
} from "./plugin.ts";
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
	console.error(`${new Date().toISOString()} ${what}: ${errorLine(error)}`);
}

/**
 * `error` in one line: a Chord error by its code and message, a plugin's error (`PluginError`) by its code, message
 * and details, a report object (a host's, a plugin's) as JSON with its errors described, and any other error, a bug
 * nobody expected, with its stack. A value nothing of this can show (a throwing getter or `toJSON`) is shown by its
 * type alone: describing it again could run its code again.
 */
function errorLine(error: unknown): string {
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
			if (isChordError(raw) || raw instanceof Error) return errorLine(raw);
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
	return ` (cause: ${error.cause instanceof Error ? error.cause.message : errorLine(error.cause)})`;
}

// The built-in kinds, last: their contracts call `defineThing` as they load, so the things layer's modules (re-exported
// above) are evaluated first. A module's imports evaluate in the order they are written, wherever they stand.
// The backup plugin's kind: the one backup thing in Pi, whose Settings part any app's settings screen embeds.
export { BackupKind } from "../../../plugins/backup/contract.ts";
// The coding app's token (from a module of its own: the coding plugin's contract reads the built-in kinds as it loads).
export { CodingApp, ProjectView } from "../../../plugins/coding/plugin.ts";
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
// The files plugin's object (target §4, "Calls naming another thing"): a machine's files as a person reaches them and
// what it answers.
export { FileContent, FileEntry, Files, FilesCursor, FilesPage } from "../../../plugins/files/contract.ts";
// The home app's token.
export { HomeApp } from "../../../plugins/home/contract.ts";
// The mcp plugin's MCP server kind (with its things' ids): what the Radius plugin makes Radius's MCP server of. After
// the providers plugin's names, which its contract reads (`AttemptId`, `flowOf`).
export { McpServerId, McpServerKind } from "../../../plugins/mcp/contract.ts";
export { type NotebookId, NotesKind, NotesView } from "../../../plugins/notes/contract.ts";
export { type InstructionsId, InstructionsKind } from "../../../plugins/prompt/contract.ts";
// The providers plugin's contract (target §7, §14): the model provider interface, its built-in kinds, a model's summary
// and the model lists.
export {
	AttemptId,
	BUILT_IN_MODEL_PROVIDERS,
	type BuiltInModelProvider,
	flowOf,
	ModelId,
	ModelInfo,
	ModelProviderInfo,
	ModelProviderModels,
	ModelProviderV1,
	NewSessionModels,
	type ProviderId,
	ProviderRows,
	ProviderTypeId,
	SessionModels,
} from "../../../plugins/providers/contract.ts";
// The built-in providers' pi-ai ids and names, in `BUILT_IN_MODEL_PROVIDERS`' order, and the one maker of their
// `ProviderTypeId` (the login import maps a found key's provider to its kind).
export { BUILT_IN_PROVIDERS, providerTypeOf } from "../../../plugins/providers/kinds.ts";
export { FileVaultKind, VaultV1 } from "../../../plugins/secrets/contract.ts";
// The sessions plugin's shared names (target §9, §20): the agent thing, the session workspace kind, its summary and its
// readers' read mark, the session defaults, a conversation's run, where a session starts, the nullable choices, who has
// a session open now (`SessionPresence`: how many and the first few; `SessionHere`: everyone, a page at a time; with
// `PresentPerson`), and an agent conversation on the session's worker (`AgentConversation`, "Reaching the worker") with
// what its members take and answer.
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
	PresentPerson,
	ReadAt,
	RunState,
	SAID_MAX,
	Send,
	SendPart,
	SessionDefaultsKind,
	SessionHere,
	SessionPresence,
	SessionSummary,
	SessionWorkspace,
	StartLocation,
} from "../../../plugins/sessions/contract.ts";
export { type CodingToolsId, CodingToolsKind } from "../../../plugins/tools/contract.ts";
// The transcript plugin's session view token.
export { SessionView } from "../../../plugins/transcript/contract.ts";
