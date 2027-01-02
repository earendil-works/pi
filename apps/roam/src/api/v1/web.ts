// Pi Roam's API v1 for web facets (`@earendil-works/pi-roam/v1/web`, target §18-§21): what a plugin's pages use, one
// instance per page. What only the base's component implementations and the page host use is `/v1/web/kit`. Browser
// only.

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

// Chord's React bindings a page uses beside Pi Roam's holds: the host, member watches and events, registries, messages.
// Chord's `useHold`, `useLive`, `useRefState` and `usePageState` are not the page's: a page holds through `useHeld`
// (a `Hold`), and keeps state across a plugin reload in a page slot (`pageSlot`).
export { useEvents, useHost, useMessages, useRegistry, useWatch } from "@earendil-works/chord/react";
// The icons Pi Roam offers web facets, by name: Elanor's whole set would weigh 695 KB gzipped in every page, so a
// plugin imports icons from here (one outside the set fails its type check) and a new one is an API addition.
export { AddIcon } from "@earendil-works/elanor-icons-react/add";
export { AddToHomeScreenIcon } from "@earendil-works/elanor-icons-react/add-to-home-screen";
export { AppsIcon } from "@earendil-works/elanor-icons-react/apps";
export { ArchiveIcon } from "@earendil-works/elanor-icons-react/archive";
export { ArrowBackIcon } from "@earendil-works/elanor-icons-react/arrow-back";
export { ArrowDownwardIcon } from "@earendil-works/elanor-icons-react/arrow-downward";
export { ArrowUpwardIcon } from "@earendil-works/elanor-icons-react/arrow-upward";
export { AutoAwesomeIcon } from "@earendil-works/elanor-icons-react/auto-awesome";
export { BoltIcon } from "@earendil-works/elanor-icons-react/bolt";
export { BuildIcon } from "@earendil-works/elanor-icons-react/build";
export { CalendarMonthIcon } from "@earendil-works/elanor-icons-react/calendar-month";
export { CallSplitIcon } from "@earendil-works/elanor-icons-react/call-split";
export { ChatBubbleIcon } from "@earendil-works/elanor-icons-react/chat-bubble";
export { CheckIcon } from "@earendil-works/elanor-icons-react/check";
export { ChevronLeftIcon } from "@earendil-works/elanor-icons-react/chevron-left";
export { ChevronRightIcon } from "@earendil-works/elanor-icons-react/chevron-right";
export { CloseIcon } from "@earendil-works/elanor-icons-react/close";
export { CloseSmallIcon } from "@earendil-works/elanor-icons-react/close-small";
export { CloudIcon } from "@earendil-works/elanor-icons-react/cloud";
export { CloudOffIcon } from "@earendil-works/elanor-icons-react/cloud-off";
export { CloudSyncIcon } from "@earendil-works/elanor-icons-react/cloud-sync";
export { CodeIcon } from "@earendil-works/elanor-icons-react/code";
export { CompressIcon } from "@earendil-works/elanor-icons-react/compress";
export { ComputerIcon } from "@earendil-works/elanor-icons-react/computer";
export { DataObjectIcon } from "@earendil-works/elanor-icons-react/data-object";
export { DeleteIcon } from "@earendil-works/elanor-icons-react/delete";
export { DescriptionIcon } from "@earendil-works/elanor-icons-react/description";
export { DockToRightIcon } from "@earendil-works/elanor-icons-react/dock-to-right";
export { DownloadIcon } from "@earendil-works/elanor-icons-react/download";
export { DraftIcon } from "@earendil-works/elanor-icons-react/draft";
export { DrawIcon } from "@earendil-works/elanor-icons-react/draw";
export { EditIcon } from "@earendil-works/elanor-icons-react/edit";
export { EditSquareIcon } from "@earendil-works/elanor-icons-react/edit-square";
export { ErrorIcon } from "@earendil-works/elanor-icons-react/error";
export { ExpandLessIcon } from "@earendil-works/elanor-icons-react/expand-less";
export { ExpandMoreIcon } from "@earendil-works/elanor-icons-react/expand-more";
export { FolderIcon } from "@earendil-works/elanor-icons-react/folder";
export { FolderOpenIcon } from "@earendil-works/elanor-icons-react/folder-open";
export { ForumIcon } from "@earendil-works/elanor-icons-react/forum";
export { GroupIcon } from "@earendil-works/elanor-icons-react/group";
export { HistoryIcon } from "@earendil-works/elanor-icons-react/history";
export { HomeIcon } from "@earendil-works/elanor-icons-react/home";
export { HowToVoteIcon } from "@earendil-works/elanor-icons-react/how-to-vote";
export { ImageIcon } from "@earendil-works/elanor-icons-react/image";
export { InboxIcon } from "@earendil-works/elanor-icons-react/inbox";
export { InfoIcon } from "@earendil-works/elanor-icons-react/info";
export { InkEraserIcon } from "@earendil-works/elanor-icons-react/ink-eraser";
export { KeepIcon } from "@earendil-works/elanor-icons-react/keep";
export { KeepOffIcon } from "@earendil-works/elanor-icons-react/keep-off";
export { KeyIcon } from "@earendil-works/elanor-icons-react/key";
export { KeyboardIcon } from "@earendil-works/elanor-icons-react/keyboard";
export { KeyboardArrowDownIcon } from "@earendil-works/elanor-icons-react/keyboard-arrow-down";
export { KeyboardCommandKeyIcon } from "@earendil-works/elanor-icons-react/keyboard-command-key";
export { LanIcon } from "@earendil-works/elanor-icons-react/lan";
export { LayersIcon } from "@earendil-works/elanor-icons-react/layers";
export { LinkIcon } from "@earendil-works/elanor-icons-react/link";
export { LockIcon } from "@earendil-works/elanor-icons-react/lock";
export { LogoutIcon } from "@earendil-works/elanor-icons-react/logout";
export { MemoryIcon } from "@earendil-works/elanor-icons-react/memory";
export { MenuIcon } from "@earendil-works/elanor-icons-react/menu";
export { MenuBookIcon } from "@earendil-works/elanor-icons-react/menu-book";
export { MonitoringIcon } from "@earendil-works/elanor-icons-react/monitoring";
export { MoreHorizIcon } from "@earendil-works/elanor-icons-react/more-horiz";
export { MoveUpIcon } from "@earendil-works/elanor-icons-react/move-up";
export { NeurologyIcon } from "@earendil-works/elanor-icons-react/neurology";
export { OpenInFullIcon } from "@earendil-works/elanor-icons-react/open-in-full";
export { OpenInNewIcon } from "@earendil-works/elanor-icons-react/open-in-new";
export { PersonIcon } from "@earendil-works/elanor-icons-react/person";
export { PersonAddIcon } from "@earendil-works/elanor-icons-react/person-add";
export { PersonRemoveIcon } from "@earendil-works/elanor-icons-react/person-remove";
export { PlugConnectIcon } from "@earendil-works/elanor-icons-react/plug-connect";
export { PolicyIcon } from "@earendil-works/elanor-icons-react/policy";
export { PublicIcon } from "@earendil-works/elanor-icons-react/public";
export { PublishedWithChangesIcon } from "@earendil-works/elanor-icons-react/published-with-changes";
export { RedoIcon } from "@earendil-works/elanor-icons-react/redo";
export { RefreshIcon } from "@earendil-works/elanor-icons-react/refresh";
export { ReplyIcon } from "@earendil-works/elanor-icons-react/reply";
export { RestartAltIcon } from "@earendil-works/elanor-icons-react/restart-alt";
export { SearchIcon } from "@earendil-works/elanor-icons-react/search";
export { SettingsIcon } from "@earendil-works/elanor-icons-react/settings";
export { SettingsEthernetIcon } from "@earendil-works/elanor-icons-react/settings-ethernet";
export { ShapesIcon } from "@earendil-works/elanor-icons-react/shapes";
export { SmartToyIcon } from "@earendil-works/elanor-icons-react/smart-toy";
export { StepsIcon } from "@earendil-works/elanor-icons-react/steps";
export { StopCircleIcon } from "@earendil-works/elanor-icons-react/stop-circle";
export { SubdirectoryArrowRightIcon } from "@earendil-works/elanor-icons-react/subdirectory-arrow-right";
export { TaskAltIcon } from "@earendil-works/elanor-icons-react/task-alt";
export { TerminalIcon } from "@earendil-works/elanor-icons-react/terminal";
export { TitleIcon } from "@earendil-works/elanor-icons-react/title";
export { UnarchiveIcon } from "@earendil-works/elanor-icons-react/unarchive";
export { UndoIcon } from "@earendil-works/elanor-icons-react/undo";
export { UploadFileIcon } from "@earendil-works/elanor-icons-react/upload-file";
export { ViewAgendaIcon } from "@earendil-works/elanor-icons-react/view-agenda";
export { ViewColumn2Icon } from "@earendil-works/elanor-icons-react/view-column-2";
export { VisibilityIcon } from "@earendil-works/elanor-icons-react/visibility";
export { VisibilityOffIcon } from "@earendil-works/elanor-icons-react/visibility-off";
export { WarningIcon } from "@earendil-works/elanor-icons-react/warning";
// The shapes of a conversation as Durable and pi-ai give them, for views of a transcript (types only: nothing loads).
// pi-ai's `ToolCall` is left out: target-api.md §18 gives that name to a tool card's call.
export type { AssistantMessage } from "@earendil-works/pi-ai";
export type { ConversationView, EntryRecord, LiveState } from "@earendil-works/pi-durable";
// Durable's client-side transcript (run time: a page facet can't import Durable): what a page holds of a conversation,
// every view merged into it and earlier pages and gaps loaded through it (the transcript plugin's rows read its items).
export { ConversationTranscript, type EntryLoader, type TranscriptItem } from "@earendil-works/pi-durable";
// React DOM's portal, for a component that renders into an element elsewhere on the page (a title bar item's container): the
// page's one React DOM, which a web facet also imports as the host package `react-dom`.
export { createPortal } from "react-dom";
// The things layer on the page: what a plugin drawing its own pages uses (its registrations, the components and rows it
// places, the holds and lists, links and moves).
export {
	ActionRow,
	AddThing,
	AppCannotShow,
	type AppProps,
	Apps,
	appView,
	ChoiceRow,
	ConfirmPopover,
	ConfirmSheet,
	type Destination,
	ErrorLine,
	type GroupViewProps,
	groupView,
	HereRows,
	HostedView,
	InputRow,
	Invite,
	interfaceHeading,
	type Links,
	MakeElsewhere,
	type MakeProps,
	type MakeState,
	ManageDialog,
	MoveDialog,
	type MoveOfferArgs,
	type MoveOption,
	messageOf,
	moveOption,
	type Names,
	NotAvailable,
	type OverriddenStart,
	type PagedHold,
	PageView,
	PersonDetails,
	type PersonViewProps,
	PickerShell,
	PickRow,
	type PiSetting,
	PiSettings,
	PrivateChoice,
	pageHold,
	personView,
	Recommended,
	type RegisteredApp,
	type RegisteredApps,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SearchField,
	Settings,
	type SettingsManage,
	type SettingsTarget,
	Share,
	SheetFrame,
	SwitchRow,
	TextRow,
	ThingPart,
	type ThingSettingsProps,
	type ThingViewProps,
	TitleRow,
	thingPage,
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
	useNames,
	useOverriddenStart,
	usePageView,
	usePeople,
	usePublicHref,
	useRolePlaces,
	useSelection,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
	type ViewHost,
	ViewHostProvider,
	type WholeHold,
	type WorkspaceViewProps,
	workspacePage,
	workspaceView,
} from "../../things/contract.web.ts";
export {
	type GroupedRows,
	groupRows,
	type KindGrouping,
	kindGrouping,
	useKindGrouping,
} from "../../things/kind-groups.ts";
export { preHoldLocate, type TargetNamesAnswer, useTargetNames } from "../../things/lists-page.ts";
export { locatedThing } from "../../things/locate.ts";
export { inEffectOf, overrideStateOf } from "../../things/override-state.ts";
export { usePerson } from "../../things/people-page.ts";
// Other languages' titles and descriptions of plugins, which a translation plugin contributes.
export { PluginTexts, type PluginTextsEntry } from "../../things/plugin-texts.ts";
export { CheckRow } from "../../things/row-tokens.ts";
export type { InterfaceHeading, InterfaceOffer, InterfaceSortKey } from "../../things/thing-page.ts";
export { type LockedFields, useFilePolicy, useLockedFields } from "../../things/use-file-policy.ts";
export type { Access, Held, Owned, PlainAccess, Read, ReadData, ValueOf } from "./web/access.ts";
export { type Action, type Result, useAction } from "./web/action.ts";
export {
	type CodeColors,
	type CodeTokenizer,
	type ShownLines,
	useCodeColors,
	useCodeTokenizer,
	useWarmCodeColors,
} from "./web/code-colors.ts";
export { codeLanguage } from "./web/code-language.ts";
export { CodeLines, CodeText } from "./web/code-lines.ts";
export { type CollabText, useCollabText } from "./web/collab-text.ts";
export { useCommandKeys, useCommandTakes, useKeyMatch } from "./web/command-hooks.ts";
export { CommandScope, useCommand, usePageCommands } from "./web/command-scope.ts";
export { type Command, type CommandResult, command, type KeyBinding, type KeyPlatform } from "./web/commands.ts";
export { Components, componentOf, useComponent } from "./web/component-tokens.ts";
export { type Hold, type PreHold, useHeld, useHeldEach, usePreHold } from "./web/held.ts";
export { LinkBase, useLinkHref } from "./web/links.ts";
export { namedContext } from "./web/named.ts";
export { ContextMenu, Menu, Popover, type PopupRootProps } from "./web/overlay-wrappers.ts";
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
// The Pi mark, the pixel π: Home in the corner button's menu and the apps sheet, and the coding app's start.
export { PiMark } from "./web/pi-mark.ts";
export { type Popup, usePopup } from "./web/popup.ts";
export { type RegistryHold, useRegistryHold } from "./web/registry-hold.ts";
export {
	currentAddress,
	homePath,
	navigate,
	type OnPiece,
	type Route,
	type RouteShape,
	redirect,
	replaceAddress,
	type Target,
	useRoute,
	useScreenId,
	type ViewRoute,
} from "./web/route.ts";
export { Sentence, type SentencePart, type SentenceProps, sentenceParts, slot } from "./web/sentence.ts";
export { type Sheet, useSheet } from "./web/sheet.ts";
export { TextEditor, type TextEditorProps } from "./web/text-editor.ts";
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

// A request type's one form in the transcript and in the answering sheet.
export {
	ChoiceForm,
	type ChoiceFormProps,
	RequestCard,
	type RequestFormProps,
	RequestSheet,
	requestForm,
} from "../../things/request-forms.ts";
export { type RequestSettlement, useRequest } from "../../things/use-request.ts";
