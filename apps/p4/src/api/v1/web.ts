// p4's API v1 for web facets (`@earendil-works/p4/v1/web`): the author's index, what a plugin's pages use, and the
// packages it pins, one instance per page. Chord's React bindings, the connection state, the components plugins offer
// each other as typed tokens (`plugin(...).component`, `Components`, `useComponent`), named contexts (`namedContext`:
// one context per name whichever copy of a contract asks), the page's address (`route.ts`: `Target`, `homePath`,
// `navigate`, `redirect`, `ViewRoute`, `RouteShape`, `OnPiece`; links to a target are the things layer's `useLinks`),
// the link base (`web/links.ts`), sheets, popups and the viewport, the icons p4 offers, and the things layer's page
// side (target §18-§21: `thingPage`, `appView`, the view host, the row components and hooks a plugin's pages use).
// What only the base's component implementations and the page host use is `/v1/web/kit` (`web-kit.ts`). Built-in
// plugins' web contracts are `@earendil-works/p4/v1/web/<plugin>`. Browser only.

/// <reference path="./web/css.d.ts" />

import { type ConnectionState, defineRegistry } from "@earendil-works/chord";
import type { FunctionComponent } from "react";
import { type Plugin, plugin as sharedPlugin } from "./index.ts";
import { type ComponentToken, defineComponent } from "./web/component-tokens.ts";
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
// The things layer on the page: what a plugin drawing its own pages uses (its registrations, the components and rows it
// places, the holds and lists, links and moves).
export {
	ActionRow,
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
	type ListScreen,
	MakeElsewhere,
	type MakeProps,
	type MakeState,
	ManageDialog,
	MoveDialog,
	type MoveDialogProps,
	type MoveDrop,
	type MoveDropArgs,
	type MoveOfferArgs,
	type MoveOption,
	MoveOptions,
	type Moving,
	messageOf,
	moveOption,
	type Names,
	NotAvailable,
	type OverriddenStart,
	type PagedHold,
	type PageHoldEntry,
	PageView,
	type PathRows,
	PersonDetails,
	type PersonViewProps,
	PickerShell,
	type PickerShellProps,
	PickRow,
	type PiSetting,
	PiSettings,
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
	thingPage,
	useAgentName,
	useArchived,
	useErrorText,
	useHostedRoute,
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
	usePageView,
	usePathRows,
	usePeople,
	useRolePlaces,
	useSelection,
	useThing,
	useThingAs,
	useThings,
	useViewOrder,
	useWorkspace,
	useWorkspaceDrag,
	ValueRow,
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

export {
	type GroupedRows,
	groupRows,
	type KindGrouping,
	type KindGroupingInputs,
	kindGrouping,
	useKindGrouping,
} from "../../things/kind-groups.ts";
export {
	type TargetNamesAnswer,
	useTargetNames,
} from "../../things/lists-page.ts";
export { locatedThing } from "../../things/locate.ts";

export { overrideStateOf } from "../../things/override-state.ts";
export { usePerson } from "../../things/people-page.ts";

export type {
	ActionRowProps,
	CheckRowProps,
	ChoiceRowProps,
	InputRowProps,
	PickRowProps,
	RowListProps,
	RowNoteProps,
	SearchFieldProps,
	SwitchRowProps,
	TextRowProps,
	ValueRowProps,
} from "../../things/row-tokens.ts";
export { CheckRow } from "../../things/row-tokens.ts";
export {
	type InterfaceHeading,
	useKindHeading,
} from "../../things/thing-page.ts";

export type { MoveDestination } from "../../things/use-move.ts";

export type {
	Access,
	Held,
	Owned,
	PlainAccess,
	Read,
	ReadData,
	StateName,
	ValueOf,
} from "./web/access.ts";
export { type Action, type Result, useAction } from "./web/action.ts";
export {
	type CodeColors,
	type ShownLines,
	useCodeColors,
	useWarmCodeColors,
} from "./web/code-colors.ts";
export { codeLanguage } from "./web/code-language.ts";
export { CodeLines, type CodeLinesProps, CodeText } from "./web/code-lines.ts";
export { Components, componentOf, useComponent } from "./web/component-tokens.ts";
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
	type RouteShape,
	redirect,
	type Target,
	useScreenId,
	type ViewRoute,
} from "./web/route.ts";
export { type Sheet, useSheet } from "./web/sheet.ts";
export { useNarrowViewport } from "./web/viewport.ts";

/** The page's connection to its server, as the base follows it: connecting, connected, or waiting to retry. */
export const PageConnection = defineRegistry<ConnectionState, ConnectionState>("pi.page-connection", { version: 1 });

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
