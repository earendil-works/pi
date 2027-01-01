// Pi Roam's API, version 1, for every host kind (`@earendil-works/pi-roam/v1`): the base's own names and the package
// roots it pins, one instance per process (a plugin's build leaves this module out and each process passes its own in).
// Chord's root less its definers of names, `plugin()` (the one way a plugin makes a name: target §2, "Names"),
// pi-schema's root whole, pi-ai's types of providers, `defineFacet` typed with Pi Roam's principals, Pi Roam's host
// kinds and ids, the helpers for plugins (`withTicks`, `checkValue`, `described`, `contribute`, `until`, `reportError`,
// `reportWarning`), the page's sign-in constants and the base's own addresses (`SIGN_OUT_PATH`, `INVITE_PATH`, `HOME_SCREEN_PATH`), and the
// things layer's shared names (target §3-§11: kinds, interfaces, workspaces, roles and ticks, marks, selections, the
// lists and objects it serves). A built-in plugin's API is its contract files, `@earendil-works/pi-roam/v1/<plugin>`
// and `/v1/<facet>/<plugin>` (`package.json`'s patterns), never this module. Browser-safe: no Node module. The things
// layer's modules import this one in turn: what they use of it at their top level is Chord's (a re-export, evaluated
// first) or `plugin()`, never another name this module defines itself.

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
import type { PiRoamPrincipal } from "../../app.ts";
import { SessionId } from "./shared/ids.ts";
import { reportSink } from "./shared/report-sink.ts";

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
	uuidv7,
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
	AuthRedirect,
	AuthRedirectAccepts,
	AuthRedirectRequest,
	AuthResult,
	Credential,
	CredentialStore,
	Model,
	OAuthAuth,
	Provider,
	ProviderAuth,
} from "@earendil-works/pi-ai";
// pi-ai's schemas of a model's configuration (models.json's parts, pi's format), for a plugin's own configuration of
// models: compat, cost, input limits and modalities, prompt cache lifetimes, thinking levels, and pi-ai's builder of
// an object open to other fields, as pi's files are (pure schemas: nothing loads).
export { ProviderCompatSchema } from "@earendil-works/pi-ai/providers/compat-schema";
export {
	ModelCostSchema,
	ModelInputLimitsSchema,
	ModelInputModalitySchema,
	ModelPromptCacheSchema,
	ThinkingLevelMapSchema,
} from "@earendil-works/pi-ai/providers/model-schema";
// pi-ai's preferred provider ordering (pure data and comparator: no provider or model catalog loads).
export {
	compareProviders,
	isPreferredProvider,
	PREFERRED_PROVIDER_IDS,
} from "@earendil-works/pi-ai/providers/preferred";
export { openObject } from "@earendil-works/pi-ai/providers/schema-builders";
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
// Chord's root, less its definers of names (`local`, `remote`, `defineRegistry`, `defineTable`, `defineDocument`,
// `defineJob`, `defineMessages`, `defineColumns`, `hostKind`): a plugin names what it declares through `plugin()`
// ("Names", target §2); the base declares its own `pi.` names with Chord's definers directly. `defineFacet` is this
// module's own.
// pi-schema's root whole, tied to the version Pi Roam pins (Chord's schema language is built on it; Chord's own names,
// listed below, win where both have one). Its `obj` is the one: `obj(fields)` is Chord's closed object, and
// `obj(fields, { open: true })` the one spelling of an open one.
export * from "@earendil-works/pi-schema";
export {
	forgetSignIn,
	HOME_SCREEN_PATH,
	HOME_SCREEN_START,
	INVITE_PATH,
	LINK_PROTOCOL,
	PAGE_SIGN_IN_STORAGE,
	PiRoamPrincipal,
	SIGN_IN_STORAGE,
	SIGN_OUT_PATH,
	TOKEN_PROTOCOL,
} from "../../app.ts";
export { ArchivedPlace } from "../../things/archived-place.ts";
// Which version of a kind a holder binds (the sessions plugin's holding, the secrets plugin's vault lookup).
export {
	type Advertised,
	advertisedKinds,
	type PageBinding,
	pageBinding,
	selectBinding,
	UNINSTALLED,
} from "../../things/binding.ts";
// A registry's contributions composed: collected per facet, keyed, or by plugin.
export { collect, collectedByKey, collectedByPlugin } from "../../things/collect.ts";
// The things layer's shared names. Its modules import this one in turn, so this module is the entry: importing
// one of them (`contract.ts`, `interface.ts`, `messages.ts`) before this module throws a `ReferenceError`; plugins
// import only this module, the things layer's tests import it first (testing.md). The built-in kinds come last
// (below).
export {
	ATTENTION,
	type Attention,
	Caller,
	callerKeyOf,
	GroupView,
	groupRosterPlugin,
	KeptClaim,
	KeptFrom,
	KeptRemoval,
	ManagedBy,
	NO_KIND,
	NO_THING,
	NO_WORKSPACE,
	OpensWith,
	Party,
	PersonView,
	partyKey,
	pluginPathOf,
	Source,
	sessionOf,
	sourceKey,
} from "../../things/contract.ts";
export { covers } from "../../things/declaration.ts";
export { DefaultApp } from "../../things/default-app.ts";
export { FilePolicy, FilePolicyRow, PolicyValuesView } from "../../things/file-policy.ts";
// Names sorted and matched by words, one rule on every host.
export {
	compareNames,
	foldName,
	matches,
	matchesWords,
	type Named,
	wordsOf,
} from "../../things/fold.ts";
export { Group, GroupMember } from "../../things/group.ts";
export type { MakeFields } from "../../things/held-make.ts";
export {
	evolveInterface,
	type InterfaceIdentity,
	type ThingInterface,
} from "../../things/interface.ts";
export type { InterfaceGranted, InterfaceRef } from "../../things/interface-ref.ts";
export {
	type AnyKind,
	type IdOf,
	type IdOfEither,
	type InputOf,
	idOf,
	type KindInfo,
	type ThingKind,
} from "../../things/kind.ts";
export { KindView, ThingKindsView, type WorkspaceKindView } from "../../things/kinds-view.ts";
export {
	AgentElevation,
	AgentPickRow,
	AgentsPicker,
	AgentsThing,
	AllPeople,
	ArchivedList,
	ArchivedRow,
	ChildPresence,
	ChildRow,
	InheritedRole,
	InviteAgents,
	InviteLink,
	InviteLinks,
	InviteUses,
	LinkPerson,
	LinkRow,
	ManagedRow,
	ManagedThingsList,
	PartyInherited,
	PersonRoleRow,
	PickerList,
	PickerRow,
	PiGroupRow,
	PiLinkRow,
	PiPersonRow,
	PrivateLeaving,
	PrivatePreview,
	QUERY_MAX,
	RolePlaceRow,
	RolePlaces,
	RowAccess,
	SelectionList,
	SessionElevations,
	ShareElevation,
	ShareList,
	ShareRow,
	ShareSetter,
	ThingListRow,
	ThingsList,
} from "../../things/lists.ts";
export { Locate, LocateAnswer, NOT_ASKED, PathRow } from "../../things/locate.ts";
export { type Makes, mayMake } from "../../things/makes.ts";
export { type Mark, type MarkOptions, type MarkValue, MyMarks } from "../../things/marks.ts";
// The caller as they hold themselves (a page's `useMe`).
export { Me, type MeValue } from "../../things/me.ts";
// The things layer's texts (its refusals, its words), for its pages and for translations.
export { messages as thingsMessages, NEEDS_RUNG } from "../../things/messages.ts";
export { MovePreview, MoveReport } from "../../things/moves.ts";
export type { InviteId } from "../../things/people.ts";
export { Person, PersonGroup } from "../../things/person.ts";
// What every signed-in person sees of the plugins: one plugin's manifest by name, the names of those off.
export {
	manifestFields,
	OffPlugins,
	PluginInfo,
	PluginInfoRow,
	PluginManifestFields,
} from "../../things/plugin-info.ts";
// The plugin roles a kind's ticks name for an audience: one rule for the server's offer, a thing's Share, the agents'.
export { pluginRolesOf } from "../../things/plugin-roles.ts";
// The device policy's restrictions as owners read them (target §4, "Policy").
export { PolicyReport, PolicyReportView } from "../../things/policy-report.ts";
export { PolicyValues } from "../../things/policy-values-report.ts";
// This Pi's public base, where addresses a page hands to someone else start.
export { PublicBase } from "../../things/public-base.ts";
export {
	QuestionDelivery,
	QuestionFields,
	type RaisedRequest,
	Request,
	type RequestId,
	RequestInbox,
	RequestInboxPage,
	type RequestOutcome,
	type RequestView,
	SessionRequestDelivery,
	SessionRequestDeliveryResult,
	SessionRequestPage,
	SessionRequestReceipt,
	SessionRequestRow,
	SessionRequests,
	SessionRequestWrites,
} from "../../things/request-contract.ts";
export { Question } from "../../things/request-question.ts";
export { custom, everyone, first, majority, quorum } from "../../things/request-rules.ts";
export type { RequestDeclaration, RequestType } from "../../things/request-type.ts";
export type { Audience } from "../../things/rung-table.ts";
export {
	admin,
	editor,
	type PluginRole,
	participant,
	Role,
	RoleValue,
	RUNGS,
	Rung,
	reaches,
	viewer,
} from "../../things/rungs.ts";
// A plugin's Selections (target §14): their spec and the helpers a spec's conditions are written with.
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
	SelectionSpec,
	touchedWithin,
	unread,
} from "../../things/selection-spec.ts";
export {
	type DefinedSummary,
	defineSummary,
	type SummaryDeclaration,
	type SummaryField,
	type SummaryFieldRef,
} from "../../things/summary.ts";
export { TARGET_NAMES_CHUNK, TargetNames, TargetThing, TargetWorkspace } from "../../things/target-names.ts";
export { type AnchorRange, TextAnchor, TextQuote } from "../../things/text-anchor.ts";
// A thing named by key in a config file (`{ "thing": "<kind>:<key>" }`), read once where it is applied.
export { type NamedThing, namedThing, ThingByKey } from "../../things/thing-by-key.ts";
export { PlaceNeeds, ThingPlace } from "../../things/thing-place.ts";
export {
	type SetTextOptions,
	type TextMembers,
	TextReplacement,
	type TextWritten,
	type ThingText,
	type ThingTextAt,
	type ThingTextOptions,
} from "../../things/thing-text.ts";
export type { ThingValue, ThingValueAt, ThingValueOptions } from "../../things/thing-value.ts";
export { InviteExpires, NAME_MAX, Pi, Workspace, type WorkspaceKind } from "../../things/workspace.ts";
export { agentKind, agentTool, kindOfAgent, toolOfAgent } from "./shared/agent-names.ts";
// What's new in a plugin: its CHANGELOG's entries above a version's heading.
export { changelogSince } from "./shared/changelog.ts";
export { checkValue } from "./shared/check-value.ts";
// Config files' layers, their states' generations, where a layer's values come from and what is wrong with a source,
// and the reports `pi-roam config` and the agents' config tool carry (target §28).
export {
	CONFIG_LAYERS,
	type ConfigGeneration,
	ConfigLayer,
	ConfigProblem,
	ConfigSource,
	configSourceText,
} from "./shared/config-layer.ts";
export { ConfigFileReport, configReportLines } from "./shared/config-report.ts";
export { described } from "./shared/described.ts";
/** A size in bytes as people read it, in the current language ("1.3 MB"). */
export { formatBytes } from "./shared/format-bytes.ts";
// Full paths on a machine by its system's rules (POSIX, Windows): taken apart, joined, shortened alike everywhere.
export {
	appendedPath,
	FULL_PATH_PATTERN,
	fileUrlPath,
	fromHome,
	isFullPath,
	lastName,
	lastSeparator,
	type PathParts,
	type PathRules,
	PLACED_PATH_PATTERN,
	parentPath,
	pathBelow,
	pathOf,
	pathParts,
	pathSegments,
	resolvedPath,
	segmentsPath,
} from "./shared/full-paths.ts";
// A typed host name as a browser sends it in `Host` (the public address, the command's `--public-host`).
export { hostNameOf } from "./shared/host-name.ts";
export {
	CallerKey,
	EpochMs,
	epochNow,
	epochOf,
	epochPlus,
	FolderColumn,
	FolderPath,
	GroupId,
	ItemKey,
	KindName,
	ManagedByKey,
	type ModalRouteId,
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
	TypedPath,
	VIEW_ID_PATTERN,
	ViewId,
	WorkspaceId,
	WorkspacePath,
} from "./shared/ids.ts";
// Key names as commands' keys write them (target §21, "Commands and keys"): read, written back, a plain key.
export {
	isPlainStep,
	type KeyCap,
	type KeyModifiers,
	type KeyStep,
	type KeySteps,
	keyText,
	type ParsedKey,
	parseKey,
	stepText,
} from "./shared/key-names.ts";
export { isLoopback } from "./shared/loopback.ts";
// What `pi-roam plugin new` and the agents' tool ask for, and the repository the scaffold made (target §6).
export { dashedNameWarning, MadePlugin, NewPluginArgs } from "./shared/new-plugin.ts";
// Errors Pi's own page hit while it ran, attributed to the plugins that threw them (target §21).
export { PAGE_ERROR_PAGES, PageError, PageErrorKind } from "./shared/page-errors.ts";
// `plugin()`, the one way a plugin makes a name, and what its `preference` declares.
export { kindNameOf, type Plugin, type Preference, plugin } from "./shared/plugin.ts";
// A plugin's manifest (`plugin.json`), its bounds, where a plugin comes from, a plugin's text file as read (target §21).
export {
	MANIFEST_BOUNDS,
	PluginManifest,
	PluginManifestV2,
	PluginOrigin,
	PluginText,
	UnshownWhy,
} from "./shared/plugin-manifest.ts";
// The base's plugin state as data: its apply records, failures, discovery rows and marks, and its plugin sources' data
// (target §21).
export {
	AppliedHost,
	ApplyRecord,
	ApplyScope,
	Artifact,
	BaseComparison,
	Blocker,
	ChangeAnswer,
	FailedPlugin,
	HostFailures,
	PluginMarks,
	PluginNeed,
	PluginOnOff,
	PluginRow,
	PluginRowKey,
	PluginRowV2,
	PluginSourceKey,
	PluginSwitch,
	PluginsPolicy,
	PluginVerdict,
	ProblemRow,
	RecheckAnswer,
	RequiredWhy,
	Rollout,
	RunningHost,
	ServerBase,
	ShadowedBy,
	SOURCE_TEXT_MAX,
	SourceLayer,
	SourceOutcome,
	SourceOutcomeEntry,
	SwitchLock,
	SwitchRefusal,
	SwitchRequest,
	shadowedInStack,
	shownVersion,
	switchedOff,
	UpdateCheck,
	WrittenFor,
} from "./shared/plugin-state.ts";
// What went wrong, as plugins show it to the person.
export { Problem } from "./shared/problem.ts";
export { type WithTicks, withTicks } from "./shared/with-ticks.ts";

/** Defines a facet of Pi Roam: its factories get Pi Roam's principals. */
export function defineFacet(setup: (host: FacetHost<PiRoamPrincipal>, self: FacetSelf) => void) {
	return chordFacet<PiRoamPrincipal>(setup);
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
	host: FacetHost<PiRoamPrincipal>,
	name: string,
	register: (self: StoreSelf<PiRoamPrincipal>) => void,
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
 * Reports `error` of `what` (who failed doing what: "pi-roam runner: s1: worker"), a failure nobody awaits (a worker
 * that crashed, a start the sessions plugin could not make), in `context`'s work; page code, which has no context of
 * its own outside an action's call, leaves it out. For now one line on stderr, which reaches `logs/server.log` for a
 * background server (a worker's stderr is the server's); with the telemetry package (ERNDL-715) it records the failure
 * on `context`'s telemetry instead, and call sites stay as they are. On Pi's page it also goes to the server, which
 * shows it to the owner and the agents under the plugin whose code threw it (`pi.page-errors`). It never throws: any
 * value is a valid `error`, a cyclic object or a BigInt included.
 */
export function reportError(what: string, error: unknown, _context?: Context): void {
	console.error(`${new Date().toISOString()} ${what}: ${errorLine(error)}`);
	reportSink()?.(what, error);
}

/**
 * Reports `what`, a warning about code that works but costs or misleads ("pi-roam: NotesScreen reads \"order\" but
 * never uses it: …"), in `context`'s work: for now one `console.warn` line, `<time> warning: <what>` (the page's test
 * helpers fail a test on it); with the telemetry package (ERNDL-715) a warning event on `context`'s telemetry, call
 * sites as they are. It never throws.
 */
export function reportWarning(what: string, _context: Context): void {
	console.warn(`${new Date().toISOString()} warning: ${what}`);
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
