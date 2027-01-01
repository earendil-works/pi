// Pi Roam's page kit (`@earendil-works/pi-roam/v1/web/kit`): what only the base's component implementations and the
// page host use, apart from the author's index (`/v1/web`). The things and chrome plugins implement the base's tokens
// and the page host with it (the registries of kinds' pages, faces and headings and the face rule a replaced Settings
// face decides by, `thingFaceOf`; the page host's parts; the view choices; the pickers' and the owners' lists; the
// things plugin's own dialogs and moves; the tokens' props types; the scopes the base's parts draw and what the
// commands plugin builds the command menu and the key log on), and a third party replacing a token imports what that
// token's implementation needs. A plugin drawing its own pages never needs it. One instance per page, beside `/v1/web`
// (a host package of the web kind). Browser only.

import { defineRegistry } from "@earendil-works/chord";
import type { ComponentType } from "react";

export {
	type Added,
	type ConfirmPopoverProps,
	type ConfirmSheetProps,
	FromLabel,
	type HostedViewProps,
	type ListKind,
	type MakeElsewhereEntry,
	type ModalRouteProps,
	type ModalRouteShown,
	ModalRoutes,
	type ModalRouteView,
	type MoveDialogProps,
	type MoveOffer,
	modalRouteView,
	type PageContent,
	PageCurrent,
	PageHolds,
	type PageShown,
	PersonName,
	type PickerShellProps,
	type RegisteredModalRoute,
	type RegisteredModalRouteProps,
	type RowSheetProps,
	type SheetFrameProps,
	type Shown,
	type TitleRowProps,
	targetKey,
	useDrawnPage,
	useHostedView,
	useModalRouteView,
	usePageStep,
	useViewChoices,
	useViewOrder,
	type ViewChoice,
	type ViewPick,
} from "../../things/contract.web.ts";
export { useDialog } from "../../things/dialog.ts";
// Share's and a person's sheet's rules, one with the server's: the plugin roles a kind offers, a person's roles' order.
export { comparePersonRoles } from "../../things/fold.ts";
export { InHostedView } from "../../things/hosted-view-scope.ts";
export type { KindGroup } from "../../things/kind-groups.ts";
export {
	useAgentsPicker,
	useAllGroups,
	useAllInviteLinks,
	useAllPeople,
	useInviteLink,
	useInviteLinks,
	usePersonRoles,
	usePicker,
	usePrivatePreview,
} from "../../things/lists-page.ts";
export { usePlaceAt } from "../../things/names.ts";
export type { PluginTextsIndex } from "../../things/plugin-texts.ts";
export { recommendedAt } from "../../things/recommended.ts";
export {
	AskElevation,
	AskRole,
	ElevationAnswer,
	ThingRequestAnswer,
	ThingRequestForm,
} from "../../things/request-builtins.ts";
export type {
	ActionRowProps,
	CheckRowProps,
	ChoiceRowProps,
	InputRowProps,
	More,
	PickOption,
	PickRowProps,
	RowData,
	RowListProps,
	RowNoteProps,
	SearchFieldProps,
	SwitchRowProps,
	TextRowProps,
	ValueRowProps,
} from "../../things/row-tokens.ts";
// A plugin as the page shows it, by its manifest: held once per plugin a list shows, translated, with its icon.
export {
	type ManifestWords,
	pluginIcon,
	type ShownPlugin,
	usePluginInfo,
	usePluginWords,
} from "../../things/shown-plugins.ts";
export {
	EVERY_MANAGE,
	headingOf,
	InterfaceHeadings,
	isConfiguration,
	type ThingFaceShown,
	ThingPages,
	thingFaceOf,
	useThingFaces,
	type WorkspaceFaceShown,
	WorkspacePages,
	workspaceFaceOf,
} from "../../things/thing-page.ts";
export { KindMake } from "../../things/thing-part.ts";
export { type Move, type MoveRead, useMove, useMoveRead } from "../../things/use-move.ts";
export { useOpensWith } from "../../things/use-opens-with.ts";
export { useOpenThing } from "../../things/use-view-order.ts";
export { useDrawingApp } from "../../things/view-host.ts";
// The QR code of a link: the things plugin draws it on the page, the base in a terminal (`src/terminal-qr.ts`).
export { qrCode } from "./shared/qr-code.ts";
export {
	CommandScopeMark,
	CommandScopeProvider,
	type ElementCommandScope,
	NamedCommandScope,
	useCommandScopeMark,
	useCommandsVersion,
	useDefaultCommandScope,
	useKeyedCommandScopes,
	useMainCommandScope,
	useOverlayCommandScope,
} from "./web/command-scope.ts";
export {
	type AddedKey,
	CommandMenu,
	type CommandMenuValue,
	Commands,
	type DeclaredCommands,
	type KeyChange,
	KeyLog,
	type KeyLogValue,
	KeyRules,
	type KeyRulesValue,
} from "./web/commands.ts";
export type { ComponentEntry, ComponentToken } from "./web/component-tokens.ts";
export {
	type Bindings,
	type BoundKey,
	bindingsOf,
	type IndexedKey,
	type KeyLayer,
	type KeyProblem,
} from "./web/key-bindings.ts";
export {
	isTextField,
	type KeyDecision,
	type KeyPress,
	type Refusal,
	runCommand,
	takeResult,
} from "./web/key-dispatch.ts";
export {
	appleDevice,
	isModifierKey,
	keyLabel,
	type Pressed,
	pressedOf,
	pressedStep,
	type StepParts,
	stepIndexKey,
	stepParts,
} from "./web/key-events.ts";
export { useModalRouteHref } from "./web/links.ts";
export type { Pending } from "./web/pending-key.ts";
export {
	type AppChoice,
	closeModalRoute,
	mayTakeFocus,
	openModalRoute,
	pageOf,
	type Route,
	useRoute,
} from "./web/route.ts";
export {
	commandsAt,
	type HandledCommand,
	type Handler,
	type Scope,
	type ScopeKind,
} from "./web/scope-walk.ts";

/**
 * The page's root: the one component the base renders inside the page's host (the chrome plugin's: the top bar, the
 * navigator and the route's view). The first by plugin name is used; a second is reported.
 */
export const PageRoot = defineRegistry<ComponentType, ComponentType | undefined>("pi.page-root", { version: 1 });
