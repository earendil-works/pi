// p4's API v1 for web facets (`@earendil-works/p4/v1/web`): Chord's React bindings, the page's one slot (`PageRoot`,
// the chrome plugin's), the connection state, the components plugins offer each other as typed tokens
// (`plugin(...).component`, `Components`, `useComponent`), the page's address (`route.ts`: `Target`, `Route`,
// `useRoute`, `targetPath`, `navigate`, `redirect`, a view's piece `ViewRoute`, `RouteShape`, `OnPiece`), the link base
// (`link.ts`: `LinkBase`, `useLinkHref`), and the icons p4 offers. The built-in plugins' web contracts (target-api.md
// §2, §18): the things layer's (`thingPage`, `pluginTitle`, its hooks and props), the environments plugin's machine
// picker (`useMachines`), the sessions plugin's status mark (`markOf`, `SessionMark`) and the files plugin's `FileLink`,
// `FilePreview`, its viewers (`FileViewers`, `fileViewer`), its folder and file pickers and Browse (`FolderPicker`,
// `FilePicker`, `FolderBrowse`), the subagents plugin's bar and
// breadcrumb (`SubagentsBar`, `SubagentTitle`); later items add theirs.
// Browser only.

/// <reference path="./css.d.ts" />

import { type ConnectionState, defineRegistry, type TableItem } from "@earendil-works/chord";
import { useRegistry } from "@earendil-works/chord/react";
import { type ComponentType, createElement, type FunctionComponent, type ReactNode, useEffect } from "react";
import type { SidePartToken } from "../../../plugins/transcript/contract.web.ts";
import { BACKGROUND_CONTEXT, type Plugin, reportError, plugin as sharedPlugin } from "./index.ts";
// Evaluated before the built-in contracts below, which declare named contexts as they load.
import { namedContext, namedValue } from "./named.ts";

export * from "@earendil-works/chord/react";
export { namedContext, namedValue };
// The icons p4 offers web facets, by name: Elanor's whole set would weigh 695 KB gzipped in every page, so a plugin
// imports icons from here (one outside the set fails its type check) and a new one is an API addition.
export {
	AddIcon,
	AppsIcon,
	ArchiveIcon,
	ArrowBackIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	AutoAwesomeIcon,
	AutorenewIcon,
	BuildIcon,
	CancelIcon,
	ChatBubbleIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseIcon,
	CloseSmallIcon,
	CloudIcon,
	CodeIcon,
	CompressIcon,
	ComputerIcon,
	ContentCopyIcon,
	DarkModeIcon,
	DeleteIcon,
	DescriptionIcon,
	DockToRightIcon,
	DownloadIcon,
	DraftIcon,
	EditIcon,
	EditSquareIcon,
	ErrorIcon,
	ExpandLessIcon,
	ExpandMoreIcon,
	FolderIcon,
	FolderOpenIcon,
	ForumIcon,
	GroupIcon,
	HistoryIcon,
	HomeIcon,
	HowToVoteIcon,
	InfoIcon,
	KeyboardArrowDownIcon,
	KeyboardArrowUpIcon,
	KeyIcon,
	LanIcon,
	LightModeIcon,
	LinkIcon,
	LockIcon,
	LogoutIcon,
	MenuIcon,
	MoreHorizIcon,
	MoreVertIcon,
	MoveUpIcon,
	PersonAddIcon,
	PersonIcon,
	PersonRemoveIcon,
	RefreshIcon,
	ReplyIcon,
	RestartAltIcon,
	SearchIcon,
	SendIcon,
	SettingsIcon,
	ShapesIcon,
	SmartToyIcon,
	StepsIcon,
	StopCircleIcon,
	StopIcon,
	TerminalIcon,
	UnarchiveIcon,
	UploadFileIcon,
	VisibilityIcon,
	VisibilityOffIcon,
	WarningIcon,
} from "@earendil-works/elanor-icons-react";
// The shapes of a conversation as Durable and pi-ai give them, for views of a transcript (types only: nothing loads).
// pi-ai's `ToolCall` is left out: target-api.md §18 gives that name to a tool card's call.
export type { AssistantMessage, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";
export type { ConversationView, EntryRecord, LiveState } from "@earendil-works/pi-durable";
// Durable's client-side transcript (run time: a page facet can't import Durable): what a page holds of a conversation,
// every view merged into it and earlier pages and gaps loaded through it (the transcript plugin's rows read its items).
export {
	ConversationTranscript,
	type ConversationTranscriptOptions,
	type EntryLoader,
	type TranscriptItem,
	type TranscriptView,
} from "@earendil-works/pi-durable";
// React DOM's portal, for a component that renders into an element elsewhere on the page (the top bar's slot): the
// page's one React DOM, which a web facet also imports as the host package `react-dom`.
export { createPortal } from "react-dom";
// The backup's restore card, for a first-use screen (the home app shows it first).
export { RestoreBackup } from "../../../plugins/backup/contract.web.ts";
export {
	Account,
	AppSwitcher,
	AppTiles,
	ChromeMenu,
	PersonInitial,
	PluginsPage,
	TopBarSlot,
} from "../../../plugins/chrome/contract.web.ts";
export {
	CodingRailActions,
	type CodingRailRow,
	CodingRailRows,
	type CodingRailSection,
	CodingRailSections,
	type RailAction,
	type RailRow,
	RailRowView,
	RailView,
} from "../../../plugins/coding/contract.web.ts";
// The models' types only: a replaced view gets its model as a prop; the models and their fixtures are the coding
// plugin's (a coding rule or text edit reloads with it).
export type {
	LevelModel,
	LevelThings,
	MenuItem,
	OpensInApp,
	RailDialog,
	RailModel,
	RowLook,
	RowMenu,
} from "../../../plugins/coding/rail-model.ts";
export { useMachines } from "../../../plugins/environments/contract.web.ts";
// What other plugins add to every machine's Settings part, and what a machine kind's Settings part ends with.
export {
	MachineSettingsExtras,
	type MachineSettingsPart,
	type MachineSettingsPartProps,
	MachineSettingsParts,
} from "../../../plugins/environments/machine-settings-parts.ts";
// The files plugin's link to a path, opening in the File pane (tool cards), a file's preview in place, the viewers any
// plugin adds, and its pickers and Browse (ERNDL-1438).
export {
	type BrowseProps,
	FileLink,
	FilePane,
	FilePicker,
	type FilePlace,
	FilePreview,
	type FileViewer,
	type FileViewerProps,
	FileViewers,
	FolderBrowse,
	FolderPicker,
	fileViewer,
	type PickerProps,
	type ViewedFile,
	type ViewerStatus,
} from "../../../plugins/files/contract.web.ts";
export {
	activatePane,
	closePanes,
	groupOf,
	groupsOf,
	keepPanes,
	movePane,
	openPane,
	type Pane,
	type PaneDrop,
	type PaneDropAt,
	type PaneEdge,
	type PaneGroup,
	type PaneGroupId,
	type PaneId,
	PaneLayout,
	type PaneLayoutProps,
	type PaneNode,
	type PaneSplit,
	panesOf,
	paneTree,
	parsePaneTree,
	type StoredGrid,
	sameTree,
	splitPane,
	startPaneDrag,
	useStoredGrid,
} from "../../../plugins/layout/contract.web.ts";
// The login import's card, for a first-use screen (the home app shows it).
export { ImportLogins } from "../../../plugins/login-import/contract.web.ts";
// The mentions plugin's page side (target §18): mention types' page registry and its registration, the composer's
// completions' ranking and late searches, a sent input back as a composer value, and thing kinds opting in.
export {
	type ChipProps,
	type ChipTooltipProps,
	type Found,
	MentionChip,
	type MentionOutcome,
	type MentionTypeEntry,
	type MentionTypePage,
	MentionTypes,
	mentionType,
	type OpenAt,
	type PathRead,
	type PathReaderProps,
	type SourceItem,
	type SourceProps,
} from "../../../plugins/mentions/contract.web.ts";
export { useMentionSearch } from "../../../plugins/mentions/mention-search.ts";
export { byRank, rankLabel } from "../../../plugins/mentions/rank.ts";
export { sentValue } from "../../../plugins/mentions/sent-value.ts";
export { type ThingMentionPage, thingMention } from "../../../plugins/mentions/things-web.ts";
export {
	type PreferenceView,
	PreferenceViews,
	preferenceView,
	usePreference,
} from "../../../plugins/preferences/contract.web.ts";
export {
	ModelPicker,
	type ModelPickerHandle,
	type ModelPickerProps,
	SignInForm,
	type SignInFormProps,
	type SignInForThing,
	useModelNotice,
	useSessionModels,
} from "../../../plugins/providers/contract.web.ts";
export {
	FirstLogin,
	LocationPicker,
	type LocationPickerProps,
	SessionLocation,
	SessionMark,
	type SessionMarkProps,
	StartLocationPicker,
	TimeAgo,
	useConversationLocation,
	useMainConversation,
	useNearestDefaults,
	useSessionAgent,
} from "../../../plugins/sessions/contract.web.ts";
export { markOf, type RowStatus, type SessionStatus } from "../../../plugins/sessions/status.ts";
export { SubagentsBar, SubagentTitle } from "../../../plugins/subagents/contract.web.ts";
export {
	type Action,
	ActionRow,
	AddThing,
	AppCannotShow,
	type AppPick,
	type AppProps,
	Apps,
	type AppView,
	appOfMove,
	appView,
	CheckRow,
	ChoiceList,
	ChoiceRow,
	ChromeChoice,
	ConfirmSheet,
	type ConfirmSheetProps,
	compareNames,
	type DraggedWorkspace,
	type DragProps,
	ErrorLine,
	FromLabel,
	type GroupViewProps,
	groupView,
	HereRows,
	HostedView,
	type HostedViewProps,
	headingOf,
	InHostedView,
	InputRow,
	type InterfaceHold,
	type InterfaceView,
	type InterfaceViewProps,
	Invite,
	interfaceHeading,
	interfaceViews,
	KindMake,
	type KindMakeProps,
	type ListFrom,
	type ListKind,
	type ListScreen,
	MakeElsewhere,
	type MakeElsewhereEntry,
	type MakeProps,
	type MakeState,
	ManageDialog,
	MoveDialog,
	type MoveDialogProps,
	type MoveDrop,
	type MoveDropArgs,
	MovedNotice,
	type MoveOffer,
	type MoveOfferArgs,
	type MoveOption,
	MoveOptions,
	type Moving,
	matchesWords,
	messageOf,
	moveOption,
	type Names,
	NotAvailable,
	type OnePerPlaceState,
	type OpensWithRow,
	type OverriddenStart,
	type OverrideState,
	onePerPlaceStateOf,
	overrideStateOf,
	type PageContent,
	type PagedHold,
	type PageHoldEntry,
	PageHolds,
	PageHostBinding,
	type PageShown,
	PageView,
	type PathRows,
	PersonDetails,
	PersonName,
	type PersonViewProps,
	PickerShell,
	type PickerShellProps,
	type PickOption,
	PickRow,
	type PiSetting,
	PiSettings,
	PluginTitles,
	PrivateChoice,
	pageHold,
	personView,
	pickApp,
	pickHomeApp,
	pluginTitle,
	type ReadOf,
	Recommended,
	type RecommendedByPlace,
	type RecommendedEntry,
	type RegisteredApp,
	type RegisteredApps,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	type RowSheetControls,
	type RowSheetProps,
	SearchField,
	Settings,
	type SettingsTarget,
	Share,
	SheetFrame,
	type SheetFrameProps,
	type Shown,
	SwitchRow,
	shareOrder,
	TextRow,
	type ThingHold,
	ThingPart,
	type ThingPartProps,
	type ThingSettingsProps,
	ThingTitle,
	type ThingViewProps,
	type TitleGear,
	TitleRow,
	type TitleRowProps,
	thingPage,
	useAction,
	useAgentName,
	useAgentsPicker,
	useAllGroups,
	useAllInviteLinks,
	useAllPeople,
	useArchived,
	useChrome,
	useDialog,
	useDrawingApp,
	useErrorText,
	useGroup,
	useHostedRoute,
	useHostedView,
	useInviteLinks,
	useKindIcon,
	useLocate,
	useMakeIn,
	useMakeState,
	useManagedThings,
	useMe,
	useMessageText,
	useMoveDrop,
	useNames,
	useOpenWorkspace,
	useOverriddenStart,
	usePageView,
	usePathRows,
	usePeople,
	usePerson,
	usePicker,
	useRolePlaces,
	useSelection,
	useThing,
	useThingAs,
	useThings,
	useViewChoices,
	useViewHost,
	useViewOrder,
	useWorkspace,
	useWorkspaceDrag,
	ValueRow,
	type ViewChoice,
	type ViewHost,
	ViewHostProvider,
	type ViewPick,
	type WholeHold,
	type WorkspaceDrag,
	type WorkspaceDropTarget,
	type WorkspaceKindView,
	type WorkspacePageParts,
	WorkspaceTitle,
	type WorkspaceView,
	type WorkspaceViewProps,
	workspacePage,
	workspaceView,
} from "../../../plugins/things/contract.web.ts";
export {
	type ArrivedCall,
	type Attach,
	AttachDrop,
	type AttachDropProps,
	type AttacherProps,
	type AttachResult,
	type CallStatus,
	type CardArgs,
	type CardCall,
	Composer,
	type ComposerButtonProps,
	type ComposerHandle,
	type ComposerPart,
	ComposerParts,
	type ComposerProps,
	type ComposerSegment,
	composerPart,
	type EntryRendererEntry,
	type EntryRendererProps,
	EntryRenderers,
	entryRenderer,
	type Label,
	type MessageSender,
	type NestedCall,
	type OpenConversation,
	OpenConversationProvider,
	type Quote,
	SenderLine,
	type SenderLineProps,
	SessionComposer,
	type SessionComposerHandle,
	type SessionComposerProps,
	type SessionPart,
	type SessionPartProps,
	SessionParts,
	type SessionSide,
	SessionSideProvider,
	type ShownImage,
	type SideOpenOptions,
	type SideOpens,
	type SidePartProps,
	type SidePartToken,
	type SidePlacement,
	sidePart,
	type TextItem,
	type TextSourceProps,
	type ToolCall,
	type ToolCard,
	type ToolCardEntry,
	ToolCards,
	type ToolDiagnostic,
	Transcript,
	type TranscriptProps,
	toolCard,
	useOpenConversation,
	useSessionSide,
} from "../../../plugins/transcript/contract.web.ts";
export { followLinks } from "./follow-links.ts";
export {
	type Follow,
	type FollowOptions,
	HELD_LINGER_CAP,
	HELD_LINGER_MS,
	type HeldOutcome,
	useHeld,
	useHeldAll,
	useHeldOutcome,
} from "./held.ts";
export { LinkBase, useLinkHref } from "./link.ts";
// The Pi mark, the pixel π: the chrome's way Home and the coding app's start.
export { PiMark } from "./pi-mark.ts";
export { type Popup, usePopup } from "./popup.ts";
export {
	type AppChoice,
	type Face,
	homePath,
	navigate,
	type OnPiece,
	type Route,
	type RouteShape,
	redirect,
	startPageHistory,
	type Target,
	targetPath,
	useRoute,
	useScreenId,
	type ViewRoute,
} from "./route.ts";
export { type Sheet, useSheet } from "./sheet.ts";
export { pageSignIn, signOut } from "./sign-out.ts";
export { useNarrowViewport } from "./viewport.ts";

/**
 * The page's root: the one component the base renders inside the page's host (the chrome plugin's: the top bar, the
 * navigator and the route's view). The first by plugin name is used; a second is reported.
 */
export const PageRoot = defineRegistry<ComponentType, ComponentType | undefined>("pi.page-root", { version: 1 });

/** The page's connection to its server, as the base follows it: connecting, connected, or waiting to retry. */
export const PageConnection = defineRegistry<ConnectionState, ConnectionState>("pi.page-connection", { version: 1 });

/** A component a plugin offers others to place, named once, with the props it takes (`defineComponent`). */
export type ComponentToken<Props> = { readonly name: string; readonly "~props"?: (props: Props) => Props };

/**
 * `/v1`'s `plugin(name)` with `component(short)`, a component token named `<plugin>.<short>` (target §18; a token is a
 * React component, and `/v1` holds no React): what a plugin's `contract.web.ts` declares its components with.
 */
export function plugin<const P extends string>(name: P): WebPlugin<P> {
	const made = sharedPlugin(name);
	return {
		...made,
		component: <Props extends object>(short: string) => defineComponent<Props>(made.id(short)),
		sidePart: <V>(short: string): SidePartToken<V> => ({ part: made.id(short) }),
	};
}

/** What `/v1/web`'s `plugin(name)` answers: `/v1`'s `Plugin`, `component` and `sidePart`. */
export type WebPlugin<P extends string> = Plugin<P> & {
	/** A component token named `<plugin>.<short>` (see `defineComponent`). */
	component<Props extends object>(short: string): ComponentToken<Props> & FunctionComponent<Props>;
	/** A side entry's token named `<plugin>.<short>`, its piece holding a `V` (target §18, `SessionParts`). */
	sidePart<V>(short: string): SidePartToken<V>;
};

/**
 * Defines a component named `name`: its name and, by type, its props. The token is a component too: `<Settings
 * target={target} />` renders the implementation `Components` has for it, nothing while none does;
 * `useComponent(Settings)` gives that implementation itself. Plugins declare theirs through `plugin(...).component`.
 */
function defineComponent<Props extends object>(name: string): ComponentToken<Props> & FunctionComponent<Props> {
	const Placed = (props: Props): ReactNode => {
		const Component = useComponent(token);
		return Component === undefined ? null : createElement(Component, props);
	};
	// A function's own `name` is the component's; the token's is the registry's key.
	Object.defineProperty(Placed, "name", { value: name });
	Placed.displayName = name;
	const token: ComponentToken<Props> & FunctionComponent<Props> = Placed;
	return token;
}

/**
 * One component and its implementation, as `Components` takes it (`componentOf` makes one with the types checked);
 * `replaces`: it replaces the token's other implementations, whatever their place in plugin order.
 */
export type ComponentEntry = {
	readonly token: ComponentToken<never>;
	readonly component: ComponentType<never>;
	readonly replaces?: true;
};

/**
 * `component` as the component `token`: the props are the token's. With `{ replaces: true }` it is used in place of the
 * token's other implementations, whatever their place in plugin order (a second plugin replacing it is reported).
 */
export function componentOf<Props>(
	token: ComponentToken<Props>,
	component: ComponentType<Props>,
	options: { readonly replaces?: true } = {},
): ComponentEntry {
	// A component's props are its token's by construction; the registry keeps them erased.
	const entry = options.replaces === true ? { token, component, replaces: true } : { token, component };
	return entry as unknown as ComponentEntry;
}

/**
 * The components every plugin offers: a plugin contributes its list. Per token, the first implementation contributed
 * with `replaces` by plugin name wins, else the first plain one; a second of either kind is reported.
 */
export const Components = defineRegistry<readonly ComponentEntry[], ReadonlyMap<string, TableItem<ComponentEntry>>>(
	"pi.components",
	{ version: 1 },
);

/**
 * The implementation of `token`, or `undefined` while no plugin offers it, and for a token the running page does not
 * have (reported once per mount): a plugin built against a newer API than this page's base, whose token is undefined
 * here.
 */
export function useComponent<Props>(token: ComponentToken<Props>): ComponentType<Props> | undefined {
	const components = useRegistry(Components);
	// Trust boundary: version skew between a plugin and the page's base, which the types cannot see.
	const missing = (token as ComponentToken<Props> | undefined) === undefined;
	useEffect(() => {
		if (missing)
			reportError(
				"p4 web: a component this page's base does not have (restart the server)",
				undefined,
				BACKGROUND_CONTEXT,
			);
	}, [missing]);
	if (missing) return undefined;
	// The entry was registered for this token's name with its props (`componentOf`).
	return components?.get(token.name)?.value.component as ComponentType<Props> | undefined;
}
