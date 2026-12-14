// p4's API v1 for web facets (`@earendil-works/p4/v1/web`): the base's names for the page and the packages it pins, one
// instance per page. Chord's React bindings, the page's one slot (`PageRoot`, the chrome plugin fills it), the
// connection state, the components plugins offer each other as typed tokens (`plugin(...).component`, `Components`,
// `useComponent`), named contexts (`namedContext`: one context per name whichever copy of a contract asks), the page's
// address (`route.ts`: `Target`, `Route`, `useRoute`, `homePath`, `navigate`, `redirect`, `ViewRoute`, `RouteShape`,
// `OnPiece`; links to a target are the things layer's `useLinks`), the link base (`web/links.ts`), sheets, popups and the viewport, the icons p4 offers, and the things
// layer's page side (target §18-§21: `thingPage`, `appView`, the view host, the row components and hooks the things
// pages and apps use). Built-in plugins' web contracts are `@earendil-works/p4/v1/web/<plugin>`. Browser only.

/// <reference path="./web/css.d.ts" />

import { type ConnectionState, defineRegistry, type TableItem } from "@earendil-works/chord";
import { useRegistry } from "@earendil-works/chord/react";
import { type ComponentType, createElement, type FunctionComponent, type ReactNode, useEffect } from "react";
import { BACKGROUND_CONTEXT, type Plugin, reportError, plugin as sharedPlugin } from "./index.ts";
import {
	definePageSlot,
	type PageSlot,
	type PageSlotOptions,
	type SlotStorage,
	type SlotValue,
	type StoredSlotValue,
} from "./web/page-slot.ts";

// Chord's React bindings a page uses beside p4's holds: the host, member watches and events, registries, messages.
// Chord's `useHold`, `useLive`, `useRefState` and `usePageState` are not the page's: a page holds through `useHeld`
// (a `Hold`), and keeps state across a plugin reload in a page slot (`pageSlot`).
export {
	type ExternalStore,
	HostProvider,
	useEvents,
	useHost,
	useMessages,
	useRegistry,
	useWatch,
	watchStore,
} from "@earendil-works/chord/react";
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
	DataObjectIcon,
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
	LayersIcon,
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
export { appNamed } from "../../things/app-order.ts";
// The things layer on the page beyond its contract: what a plugin drawing its own things pages uses (the settings rows'
// props, the registries kinds register their pages in, the holds, a move asked of the base).
export {
	ActionRow,
	type Added,
	AddThing,
	AppCannotShow,
	type AppProps,
	Apps,
	type AppView,
	appView,
	ChoiceList,
	ChoiceRow,
	ConfirmSheet,
	type ConfirmSheetProps,
	type Destination,
	type DraggedWorkspace,
	type DragProps,
	ErrorLine,
	FromLabel,
	type GroupViewProps,
	groupView,
	HereRows,
	HostedView,
	type HostedViewProps,
	InputRow,
	type InterfaceView,
	type InterfaceViewProps,
	Invite,
	interfaceHeading,
	interfaceViews,
	type Links,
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
	messageOf,
	moveOption,
	type Names,
	NotAvailable,
	type OverriddenStart,
	type PageContent,
	PageCurrent,
	type PagedHold,
	type PageHoldEntry,
	PageHolds,
	type PageShown,
	PageView,
	type PathRows,
	PersonDetails,
	PersonName,
	type PersonViewProps,
	PickerShell,
	type PickerShellProps,
	PickRow,
	type PiSetting,
	PiSettings,
	PluginTitles,
	PrivateChoice,
	pageHold,
	personView,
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
	type SettingsManage,
	type SettingsTarget,
	Share,
	SheetFrame,
	type SheetFrameProps,
	type Shown,
	SwitchRow,
	TextRow,
	type ThingFace,
	type ThingManage,
	ThingPart,
	type ThingPartProps,
	type ThingSettingsProps,
	ThingTitle,
	type ThingViewProps,
	type TitleGear,
	TitleRow,
	type TitleRowProps,
	targetKey,
	thingPage,
	useAgentName,
	useArchived,
	useDrawnPage,
	useErrorText,
	useHostedRoute,
	useHostedView,
	useKindIcon,
	useLinks,
	useLocate,
	useMakeIn,
	useMakeState,
	useManagedThings,
	useMe,
	useMessageText,
	useMoveDrop,
	useNames,
	useOverriddenStart,
	usePageStep,
	usePageView,
	usePathRows,
	usePeople,
	useRolePlaces,
	useSelection,
	useThing,
	useThingAs,
	useThings,
	useViewChoices,
	useViewOrder,
	useWorkspace,
	useWorkspaceDrag,
	ValueRow,
	type ViewChoice,
	type ViewHost,
	ViewHostProvider,
	type ViewPick,
	type WholeHold,
	type WorkspaceConfiguration,
	type WorkspaceDrag,
	type WorkspaceDropTarget,
	type WorkspaceFace,
	type WorkspacePageParts,
	WorkspaceTitle,
	type WorkspaceView,
	type WorkspaceViewProps,
	workspacePage,
	workspaceView,
} from "../../things/contract.web.ts";
export { useDialog } from "../../things/dialog.ts";
export { InHostedView } from "../../things/hosted-view-scope.ts";
export {
	type GroupedRows,
	groupRows,
	type KindGroup,
	type KindGrouping,
	type KindGroupingInputs,
	kindGrouping,
	useKindGrouping,
} from "../../things/kind-groups.ts";
export {
	type TargetNamesAnswer,
	useAgentsPicker,
	useAllGroups,
	useAllInviteLinks,
	useAllPeople,
	useInviteLinks,
	usePicker,
	useTargetNames,
} from "../../things/lists-page.ts";
export { locatedThing } from "../../things/locate.ts";
export { usePlaceAt } from "../../things/names.ts";
export { overrideStateOf } from "../../things/override-state.ts";
export { usePerson } from "../../things/people-page.ts";
export { recommendedAt } from "../../things/recommended.ts";
export type {
	ActionRowProps,
	CheckRowProps,
	ChoiceRowProps,
	InputRowProps,
	More,
	PickRowProps,
	RowData,
	RowListProps,
	RowNoteProps,
	SearchFieldProps,
	SwitchRowProps,
	TextRowProps,
	ValueRowProps,
} from "../../things/row-tokens.ts";
export { CheckRow, type PickOption } from "../../things/row-tokens.ts";
export {
	EVERY_MANAGE,
	headingOf,
	type InterfaceHeading,
	InterfaceHeadings,
	isConfiguration,
	type ThingFaceShown,
	ThingPages,
	thingFaceOf,
	useKindHeading,
	useThingFaces,
	type WorkspaceFaceShown,
	WorkspacePages,
	workspaceFaceOf,
} from "../../things/thing-page.ts";
export { KindMake } from "../../things/thing-part.ts";
export { type Move, type MoveDestination, type MoveRead, useMove } from "../../things/use-move.ts";
export { useOpensWith } from "../../things/use-opens-with.ts";
export { useOpenThing } from "../../things/use-view-order.ts";
export { useDrawingApp } from "../../things/view-host.ts";
export type { Access, Held, Owned, PlainAccess, Read, ReadData, StateName, ValueOf } from "./web/access.ts";
export { type Action, type Result, useAction } from "./web/action.ts";
export { type CodeColors, type ShownLines, useCodeColors, useWarmCodeColors } from "./web/code-colors.ts";
export { codeLanguage } from "./web/code-language.ts";
export { CodeLines, type CodeLinesProps, CodeText } from "./web/code-lines.ts";
export { type Hold, useHeld, useHeldEach } from "./web/held.ts";
export { LinkBase, useLinkHref } from "./web/links.ts";
export { namedContext } from "./web/named.ts";
export {
	type PageSlot,
	type PageSlotOptions,
	type SlotHandle,
	type SlotStorage,
	type SlotValue,
	type StoredSlotValue,
	slotOf,
	usePageSlot,
} from "./web/page-slot.ts";
// The Pi mark, the pixel π: the chrome's way Home and the coding app's start.
export { PiMark } from "./web/pi-mark.ts";
export { type Popup, usePopup } from "./web/popup.ts";
export {
	type AppChoice,
	homePath,
	navigate,
	type OnPiece,
	type Route,
	type RouteShape,
	redirect,
	type Target,
	useRoute,
	useScreenId,
	type ViewRoute,
} from "./web/route.ts";
export { type Sheet, useSheet } from "./web/sheet.ts";
export { useNarrowViewport } from "./web/viewport.ts";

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
		pageSlot: <T extends SlotValue>(short: string, options: PageSlotOptions<T>) =>
			definePageSlot(made.id(short), options),
	};
}

/**
 * A side entry's token, declared once in its plugin's `contract.web.ts` (`filesWeb.sidePart<FilesSpot | undefined>
 * ("pane")`): its `part`, `<plugin>.<short>` (the address carries it), and by type the value its piece holds, which
 * the transcript plugin's `sidePart` registers the entry with and its `useSessionSide().open` opens it at.
 */
export type SidePartToken<V> = { readonly part: string; readonly "~value"?: (value: V) => V };

/** What `/v1/web`'s `plugin(name)` answers: `/v1`'s `Plugin`, `component` and `sidePart`. */
export type WebPlugin<P extends string> = Plugin<P> & {
	/** A component token named `<plugin>.<short>` (see `defineComponent`). */
	component<Props extends object>(short: string): ComponentToken<Props> & FunctionComponent<Props>;
	/** A side entry's token named `<plugin>.<short>`, its piece holding a `V` (target §18, `SessionParts`). */
	sidePart<V>(short: string): SidePartToken<V>;
	/**
	 * A page slot named `<plugin>.<short>` whose value is JSON (`StoredSlotValue`: `null` says absence, as a record
	 * can't hold `undefined`): data kept for the page's life across plugin reloads, at its first `initial` per part,
	 * and with `stored` in browser storage per person and device too (`usePageSlot`, `slotOf`).
	 */
	pageSlot<T extends StoredSlotValue>(
		short: string,
		options: { readonly initial: T; readonly stored?: SlotStorage<T> },
	): PageSlot<T>;
	/**
	 * A page slot named `<plugin>.<short>` of any data (`undefined` too): kept for the page's life across plugin
	 * reloads, at its first `initial` per part, never stored (`usePageSlot`, `slotOf`).
	 */
	pageSlot<T extends SlotValue>(short: string, options: { readonly initial: T; readonly stored?: never }): PageSlot<T>;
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
