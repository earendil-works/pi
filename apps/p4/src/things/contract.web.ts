// The things layer's contract for web facets (target §5): `thingPage`, `workspacePage` and `pluginTitle`
// (`thing-page.ts`), apps (`appView`, `apps.ts`), a target's path rows (`path-rows.ts`), the view host
// (`view-host.ts`), the hooks a kind's views use (`useThing`, `useWorkspace`; `useAction`, `useErrorText`,
// `useMessageText`; `useNames`; making a thing, `useMakeIn`; a make form's start from the thing it overrides,
// `useOverriddenStart`), and the types they take (`ThingViewProps`, `MakeProps`, `MakeState`). The page components'
// tokens (`Settings`, `AppCannotShow`, `AddThing`, `Invite`, `Share`, `ManageDialog`, `FromLabel`, `SheetFrame`,
// `RowSheet`, `ConfirmSheet`, `PersonDetails`, `PersonName`, `MoveDialog`, `MovedNotice`, `ErrorLine`, `NotAvailable`,
// `PickerShell`, `ThingTitle`, `WorkspaceTitle`, `TitleRow`; the settings rows', `row-tokens.ts`), what "+ New"
// recommends (`Recommended`, `recommended.ts`), moving a workspace's drop rule, drag helper and options
// (`move-drop.ts`, `move-drag.ts`, `move-options.ts`), the list hooks (`lists-page.ts`), a kind's parts embedded
// (`thing-part.ts`), the views' order (`use-view-order.ts`), which app draws (`pickApp`, `app-order.ts`), links and
// moves to a target (`useLinks`, `Destination`, `view-host.ts`, `destination.ts`) and whether a component renders inside a hosted view
// (`hosted-view-scope.ts`). Tokens,
// data and hooks only, in the base's page code (`/v1/web`); the components behind the tokens are the things plugin's
// (`plugins/things/web.tsx`), so a live apply of that plugin changes them on every open page.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Contract,
	type KindName,
	type ManagedRow,
	type P4Principal,
	type PersonId,
	type ThingId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type OnPiece, plugin, type Target, useHost } from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactElement, type ReactNode, useCallback, useMemo, useState } from "react";
import { type MakeFields, makeThrough } from "./held-make.ts";
import type { AnyKind, ThingKind } from "./kind.ts";
import type { ListKind } from "./lists-page.ts";
import type { PageShown } from "./page-view.ts";
import { useErrorText } from "./texts.ts";
import type { SettingsManage } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** The things layer's names on the page: its component tokens. */
const thingsWeb = plugin("pi.things");

export { type AppPick, pickApp, pickHomeApp } from "./app-order.ts";
export {
	type AppProps,
	Apps,
	type AppView,
	appView,
	type RegisteredApp,
	type RegisteredApps,
} from "./apps.ts";
export type { Destination } from "./destination.ts";
export { useDialog } from "./dialog.ts";
export { compareNames, matchesWords } from "./fold.ts";
export type { MakeProps, MakeState } from "./hooks.ts";
export { PageCurrent, useHostedRoute } from "./hosted-route.ts";
export { InHostedView, useHostedView } from "./hosted-view-scope.ts";
export {
	type ListFrom,
	type ListKind,
	type ListScreen,
	type PagedHold,
	useAgentsPicker,
	useAllGroups,
	useAllInviteLinks,
	useAllPeople,
	useArchived,
	useInviteLinks,
	useLocate,
	useManagedThings,
	usePeople,
	usePicker,
	useRolePlaces,
	useSelection,
	useThings,
	type WholeHold,
} from "./lists-page.ts";
export { MakeElsewhere, type MakeElsewhereEntry } from "./make-elsewhere.ts";
export { useMakeState } from "./make-state.ts";
export {
	type DraggedWorkspace,
	type DragProps,
	useWorkspaceDrag,
	type WorkspaceDrag,
	type WorkspaceDropTarget,
} from "./move-drag.ts";
export { type MoveDrop, type MoveDropArgs, useMoveDrop } from "./move-drop.ts";
export { type MoveOffer, type MoveOfferArgs, type MoveOption, MoveOptions, moveOption } from "./move-options.ts";
export { type Names, useAgentName, useKindIcon, useNames } from "./names.ts";
export { type OnePerPlaceState, onePerPlaceStateOf } from "./one-per-place-state.ts";
export { type OverriddenStart, type ReadOf, useOverriddenStart } from "./overridden-start.ts";
export { type OverrideState, overrideStateOf } from "./override-state.ts";
export { type PageHoldEntry, PageHolds, pageHold } from "./page-holds.ts";
export {
	type PageContent,
	PageHostBinding,
	type PageShown,
	useDrawnPage,
	usePageStep,
	usePageView,
} from "./page-view.ts";
export { type PathRows, usePathRows } from "./path-rows.ts";
export { useGroup, useMe, usePerson } from "./people-page.ts";
export { type PiSetting, PiSettings } from "./pi-settings.ts";
export { Recommended, type RecommendedByPlace, type RecommendedEntry } from "./recommended.ts";
export {
	ActionRow,
	CheckRow,
	ChoiceList,
	ChoiceRow,
	InputRow,
	type PickOption,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SearchField,
	SwitchRow,
	TextRow,
	ValueRow,
} from "./row-tokens.ts";
export { messageOf, useErrorText, useMessageText } from "./texts.ts";
export { type InterfaceHold, useThingAs } from "./thing-as-page.ts";
export {
	headingOf,
	type InterfaceHeading,
	InterfaceHeadings,
	type InterfaceView,
	type InterfaceViewProps,
	type InterfaceViewSet,
	InterfaceViews,
	interfaceHeading,
	interfaceViews,
	type PluginTitle,
	PluginTitles,
	pluginTitle,
	type SettingsManage,
	type ThingFace,
	type ThingHold,
	type ThingManage,
	type ThingPage,
	type ThingPageParts,
	ThingPages,
	type ThingSettingsProps,
	type ThingTarget,
	type ThingView,
	type ThingViewProps,
	thingPage,
	useThing,
	useWorkspace,
	type WorkspaceFace,
	type WorkspaceKindView,
	type WorkspacePage,
	type WorkspacePageParts,
	WorkspacePages,
	workspacePage,
} from "./thing-page.ts";
export { KindMake, type KindMakeProps, ThingPart, type ThingPartProps } from "./thing-part.ts";
export { type Shown, useViewChoices, useViewOrder, type ViewChoice, type ViewPick } from "./use-view-order.ts";
export { type Links, useDrawingApp, useLinks, type ViewHost, ViewHostProvider } from "./view-host.ts";
export {
	type GroupViewProps,
	groupView,
	type PersonViewProps,
	personView,
	type WorkspaceView,
	type WorkspaceViewProps,
	workspaceView,
} from "./views.ts";

/** What `HostedView` takes: the target, the view (an id its host resolved), its piece, and where its changes go. */
export type HostedViewProps = {
	readonly target: Target;
	readonly view: ViewId;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
};

/**
 * Shows a registered view of `target` as a hosted part (target §18, §21): hands it its piece and receives each change.
 * A view not offered to this reader shows "Not available"; no app is applied inside it.
 */
export const HostedView = thingsWeb.component<HostedViewProps>("hosted-view");

/**
 * The page host's rendering: draws the page it's given. A frame gives it what still draws, `useDrawnPage(usePageView())`
 * (the chrome's frame calls them once and renders this), and whether that is the page decided for the address now
 * (`current`, by default: `false` for one only still drawn while the next address loads, so no correction of its piece
 * replaces the next address's entry).
 */
export const PageView = thingsWeb.component<{ readonly page: PageShown; readonly current?: boolean }>("page-view");

/** What a sheet frame shows: its title, its content, and what a dismissal asks of its owner. */
export type SheetFrameProps = {
	readonly title: string;
	/** A dismissal (Escape, the close button, the backdrop, a swipe): the owner closes its sheet, `sheet.close()`. */
	readonly onClose: () => void;
	readonly children: ReactNode;
};

/**
 * The frame every sheet and dialog draws in: Elanor's modal from 48rem of the viewport, a full-screen drawer below
 * (target §18). Its owner opens and closes it through `useSheet` and renders it while its sheet is open.
 */
export const SheetFrame = thingsWeb.component<SheetFrameProps>("sheet-frame");

/** What a row's sheet's rows get: its close, and the start of renaming its name in place (with `onRename`). */
export type RowSheetControls = { readonly close: () => void; readonly rename: () => void };

/** What a row's sheet shows: the row's icon, name and line; its rows; the line saying what its removal does. */
export type RowSheetProps = {
	readonly Icon: ComponentType;
	readonly title: string;
	readonly line: ReactNode;
	readonly onClose: () => void;
	/** The rows, given the sheet's controls (an action that is done closes it). */
	readonly children: (controls: RowSheetControls) => ReactNode;
	/** The muted line under the rows: what the removal does. */
	readonly note?: ReactNode;
	/** Renames the row's thing: the head's name becomes a field in place when the rows call `rename()`. */
	readonly onRename?: (name: string, ctx: Context) => Promise<unknown>;
	/**
	 * `"only"`: the sheet is the rename (a menu's Rename on a desktop): it opens with the name a field in place and
	 * closes once a name is saved or the edit cancelled.
	 */
	readonly rename?: "only";
	readonly data?: Readonly<Record<`data-${string}`, string>>;
};

/**
 * A row's sheet (target §20, one rule for every row): tapping a row opens it, every action for the row in one place,
 * its removal last in the danger colour; a bottom sheet sized to its content on a phone, a small modal on a wide
 * viewport, its own history entry (it opens when it mounts; `onClose` once it ended). The rail's ⋯ on a phone and the
 * Settings faces' rows draw it.
 */
export const RowSheet = thingsWeb.component<RowSheetProps>("row-sheet");

/** What the one confirm asks: see `ConfirmSheet`. */
export type ConfirmSheetProps = {
	readonly title: string;
	/** What happens, in words (no counts). */
	readonly text: ReactNode;
	/** The act's button: "Delete", "Revoke", "Restart". */
	readonly act: string;
	/** The act takes something away: the danger colour (the default). */
	readonly danger?: boolean;
	/** Runs the act; done, the question closes (and its owner, through `onClose`, whatever it closes with it). */
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
	/** Rows between the text and the buttons (a `CheckRow`). */
	readonly children?: ReactNode;
	/** Test and probe hooks the sheet carries. */
	readonly data?: Readonly<Record<`data-${string}`, string>>;
};

/**
 * The one confirm, a question before an act (target §18): its title, what happens, optional rows, Cancel at the start
 * and the act at the end (the danger colour when it takes something away), a refusal above them; a small sheet on a
 * phone, a small modal on a wide viewport, its own history entry (Back closes it). Rendered while it is asked: it opens
 * as it mounts and calls `onClose` once it ended.
 */
export const ConfirmSheet = thingsWeb.component<ConfirmSheetProps>("confirm-sheet");

/** A workspace, or a thing as seen from a workspace: what the generic Settings view shows. */
export type SettingsTarget =
	| { readonly kind: "workspace"; readonly workspace: WorkspaceId }
	| { readonly kind: "thing"; readonly workspace: WorkspaceId; readonly thing: ThingId };

/**
 * The generic Settings view of a workspace or a thing (target §18). `titled: "host"`: the host's own header names the
 * thing (`ThingTitle`, renamed in place there), so a thing's face draws no head of its own (no icon, name or line),
 * only the kind's status line above its rows. `manage`: the Manage rows the host wants its faces to offer (an app with
 * its own Move, Archive and Delete elsewhere leaves them out); left out, every one the kind's face allows.
 */
export const Settings = thingsWeb.component<{
	readonly target: SettingsTarget;
	readonly titled?: "host";
	readonly manage?: readonly SettingsManage[];
}>("settings");

/**
 * In place of an app's main area, for a place the app can't show (target §21): "<App> can't show <place>.", Open with
 * its default (the target's own view, a replace) and the other apps as tiles.
 */
export const AppCannotShow = thingsWeb.component<{ readonly target: Target; readonly app: ViewId }>("app-cannot-show");

/**
 * The things living at `workspace` as its Settings face's Here lists them (`rows`, the place's management rows living
 * there, as the caller chose them): by kind, a kind with one thing its row, one with more a row "<Kind> N" whose sheet
 * lists them with a search. A thing's row opens its one sheet (`tap: "sheet"`, the default: Settings' rule); with
 * `tap: "open"` (a list for opening things: the coding app's Things · N) its tap opens the thing through the view host
 * (`useLinks().open`, so a host providing its own opens it where it shows things) and its ⋯ the sheet. Rows only: placed
 * in a `RowList`.
 */
export const HereRows = thingsWeb.component<{
	readonly workspace: WorkspaceId;
	readonly rows: readonly ManagedRow[];
	readonly tap?: "sheet" | "open";
}>("here-rows");

/** What an add made: a thing, or a workspace right below. */
export type Added =
	| { readonly kind: "thing"; readonly thing: ThingId }
	| { readonly kind: "workspace"; readonly workspace: WorkspaceId };

/**
 * The add sheet (target §18): what `makes` offers here, then the chosen kind's make form; `kind` narrows it to a kind
 * or an interface; `start` opens on one kind's make form (Override here passes the thing it overrides). Done, what was
 * made opens while the sheet is open when `opens` (the page takes the sheet's entry), then `onAdded` gets it; else the
 * sheet closes and `onAdded` gets it.
 */
export const AddThing = thingsWeb.component<{
	readonly workspace: WorkspaceId;
	readonly kind?: ListKind;
	readonly start?: { readonly kind: KindName; readonly overrides?: ThingId };
	/** Kinds a pick of which does what is given at the sheet's place, no make step (a session: its start screen). */
	readonly instead?: ReadonlyMap<KindName, (workspace: WorkspaceId) => void>;
	readonly opens?: boolean;
	readonly onAdded: (added: Added) => void;
	readonly onClose: () => void;
}>("add-thing");

/**
 * A make form's Private choice: one switch row (`SwitchRow`, inside the form's `RowList`) with what it means under it
 * (a private make is one commit: no row from above ever sees what it made); the session's, a project's and a plain
 * workspace's make forms draw it.
 */
export const PrivateChoice = thingsWeb.component<{
	readonly checked: boolean;
	readonly onChange: (checked: boolean) => void;
}>("private-choice");

/**
 * What `MoveDialog` moves: a workspace right below `parent` (where `moveWorkspace` is called; `kind` its workspace
 * kind, what the destinations and the options are read by), or a thing living in `from` (named `name`; `moveThing` on
 * the destination).
 */
export type Moving =
	| {
			readonly moving: "workspace";
			readonly parent: WorkspaceId;
			readonly workspace: WorkspaceId;
			readonly kind: KindName;
	  }
	| { readonly moving: "thing"; readonly from: WorkspaceId; readonly thing: ThingId; readonly name: string };

/** What `MoveDialog` moves and where it starts. */
export type MoveDialogProps = Moving & {
	/** The destination chosen already (a drop's), else none. */
	readonly to?: WorkspaceId;
	/** After the move committed (and its options' steps ran), with where it went. */
	readonly onMoved?: (to: WorkspaceId) => void;
	readonly onClose: () => void;
};

/**
 * Moving a workspace or a thing, in a sheet (target §8): a destination picked level by level; for a workspace what the
 * move would take and the kinds' options; then Move.
 */
export const MoveDialog = thingsWeb.component<MoveDialogProps>("move-dialog");

/**
 * What a drop that moved a workspace at once says, with its Undo, for a few seconds or until the page navigates (a
 * stand-in until Elanor has a toast). The app places it.
 */
export const MovedNotice = thingsWeb.component<{
	/** The moved workspace's name and its destination's, as the app shows them. */
	readonly name: string;
	readonly toName: string;
	readonly onUndo: () => void;
	readonly onDone: () => void;
}>("moved-notice");

/**
 * The invite sheet (target §10, §18): the role, the target (this place or one thing, `thing` to begin with), uses,
 * expiry, an optional group and note, a preview of what the newcomer would see; the link to copy.
 */
export const Invite = thingsWeb.component<{
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly onClose: () => void;
}>("invite");

/**
 * The people with a role at `workspace`, or on `thing` there (target §18): each party's role, where it is set and why;
 * for a Share holder the role menus, Add people, Invite link, the open links and (a workspace's) Private. With `here`
 * (who has the place open now: a session's people), those first and marked "here now", the reader's row "(you)".
 */
export const Share = thingsWeb.component<{
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly here?: ReadonlySet<PersonId>;
}>("share");

/** Share of the workspace or of `thing` there, in a sheet (a modal on a desktop, a phone's drawer). */
export const ManageDialog = thingsWeb.component<{
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly onClose: () => void;
}>("manage-dialog");

/**
 * Where something comes from: "set here" (`from` null), else "from Coding", the workspace above (on the reader's own
 * path: its name is theirs to see).
 */
export const FromLabel = thingsWeb.component<{ readonly from: WorkspaceId | null }>("from-label");

/**
 * A person's details as they and the owners see them (target §10, §18): their name (with Rename for themself), the
 * owner flag and their groups; nothing for anyone else. The person page and `/me` show it.
 */
export const PersonDetails = thingsWeb.component<{ readonly person: PersonId }>("person-details");

/** A person's name with Rename for themself (`PersonDetails`' name part); nothing for anyone else. */
export const PersonName = thingsWeb.component<{ readonly person: PersonId }>("person-name");

/**
 * The one failure line of the page, under the control whose act failed: what a refused call says (`text`, as
 * `useAction` gives it, the server's words in the reader's language) or what a refused list's failure says
 * (`failure`, rendered with `useErrorText`); its words whole, wrapping where its place is narrow, in the negative
 * colour, announced as an alert, marked for the tests (`data-error-line`); nothing while there is neither.
 */
export const ErrorLine = thingsWeb.component<{ readonly text?: string; readonly failure?: unknown }>("error-line");

/**
 * "Not available": what a host shows for a target or view this reader may not open, or that is gone (target §21,
 * "Fewer ticks"): a lock and one neutral line, naming nothing (no name, kind or icon of the target reaches the page).
 */
export const NotAvailable = thingsWeb.component<Record<never, never>>("not-available");

/** What a `PickerShell` takes. */
export type PickerShellProps = {
	/** The button that opens the choices. */
	readonly trigger: ReactElement<{ readonly onClick?: () => void }>;
	readonly title: string;
	/** The popover's side of the trigger. */
	readonly align?: "start" | "end";
	/** Test and probe hooks the popover and the sheet's body carry. */
	readonly data?: Readonly<Record<`data-${string}`, string>>;
	/** The choices, given the close, which a pick calls. */
	readonly children: (close: () => void) => ReactNode;
};

/**
 * The one frame of a picker a trigger opens (Where, the folder picker, where a session runs): on a wide viewport a
 * popover from the trigger (closed when the page traverses), on a phone a sheet titled `title` (its own history
 * entry: Back closes it first), the same choices in both. The sheet stays a sheet while open when the viewport widens,
 * so the person never loses their place. Each opening starts the choices afresh.
 */
export const PickerShell = thingsWeb.component<PickerShellProps>("picker-shell");

/**
 * Thing `thing`'s name as seen from `workspace`, for a host's header that titles its Settings face (the coding app's
 * headers): plain text in the header's type, pressed (where the workspace gives Rename) a text field in place, as the
 * face's own title (Enter or leaving it saves a changed name, Escape cancels, a refusal shows under it).
 */
export const ThingTitle = thingsWeb.component<{ readonly workspace: WorkspaceId; readonly thing: ThingId }>(
	"thing-title",
);

/**
 * Place `workspace`'s name, for a host's header that titles its Settings face (a place's, a session's): plain text in
 * the header's type, pressed (with the place's Rename) a text field in place.
 */
export const WorkspaceTitle = thingsWeb.component<{ readonly workspace: WorkspaceId }>("workspace-title");

/** A `TitleRow`'s gear: its label, whether Settings show, whether they are all there is (pressed, inert), its press. */
export type TitleGear = {
	readonly label: string;
	readonly shown: boolean;
	readonly only: boolean;
	readonly onToggle: () => void;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
};

/** What a `TitleRow` takes; `level` its heading's level (the page's own, 1; in an app, 2). */
export type TitleRowProps = {
	/** First in the row (a phone's ☰). */
	readonly lead?: ReactNode;
	/** Before the title (a kind's icon). */
	readonly mark?: ReactNode;
	readonly name: string;
	/** In the name's place (a name renamed in place). */
	readonly title?: ReactNode;
	/** Beside the title on a desktop, giving way before it (the row stays one line); under it on a phone. */
	readonly line?: ReactNode;
	/** The screen's own buttons, before the gear. */
	readonly actions?: ReactNode;
	readonly gear?: TitleGear;
	/** Last in the row. */
	readonly end?: ReactNode;
	readonly level: 1 | 2;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
};

/**
 * The one title row of a screen (target §18: a placed session frame's header, the chrome's row over a page no app
 * draws): `lead`, the title block (`mark`, the name, "· Settings" muted after it while its Settings show, `line` beside
 * it on a desktop, under it on a phone), `actions`, the gear, `end`. The title gives way first (truncated), every
 * button keeps its size. The gear opens and closes the shown thing's Settings, pressed while they show; one whose
 * screen is Settings alone is pressed and inert.
 */
export const TitleRow = thingsWeb.component<TitleRowProps>("title-row");

/** A view's calls: whether any of them runs, and the text of the last failure as the person reads it. */
export type Action = {
	/** Whether a call `run` started is still out: true until the last of overlapping calls ends. */
	readonly pending: boolean;
	readonly error: string | undefined;
	/** Runs `call` (from an event handler, never during a render); its failure is kept as `error`, never thrown. */
	run(call: (context: Context) => Promise<unknown>): void;
};

/** A view's call state and its `run`. */
export function useAction(): Action {
	const errorText = useErrorText();
	// The calls still out: the first of two overlapping calls to end leaves the other pending.
	const [running, setRunning] = useState(0);
	const [error, setError] = useState<string | undefined>(undefined);
	const run = useCallback(
		(call: (context: Context) => Promise<unknown>) => {
			setRunning((count) => count + 1);
			setError(undefined);
			call(BACKGROUND_CONTEXT)
				.catch((failure: unknown) => setError(errorText(failure)))
				.finally(() => setRunning((count) => count - 1));
		},
		[errorText],
	);
	const pending = running > 0;
	return useMemo(() => ({ pending, error, run }), [pending, error, run]);
}

/**
 * Makes a thing of `Kind` in `workspace` as the signed-in person, through `Workspace.makeThing` (target §8): only a
 * kind their `makes` there offers at the make's commit, the input checked on the server. The input is typed by the
 * kind. Answers its id; refused for an ordinary reason (no Make there, the input refused) with the refusal.
 */
export type MakeIn = <C extends Contract, I, F>(
	workspace: WorkspaceId,
	Kind: ThingKind<C, I, F>,
	args: MakeFields<NoInfer<I>>,
	context: Context,
) => Promise<{ readonly thing: ThingId }>;

/** `makeIn` (see `MakeIn`): holds the workspace for the call and releases it after. */
export function useMakeIn(): MakeIn {
	const host = useHost<P4Principal>();
	return useCallback(
		async (workspace: WorkspaceId, Kind: AnyKind, args: MakeFields<unknown>, context: Context) => {
			const ref = await host.get(Workspace, { workspace }, context);
			try {
				return await makeThrough(ref, Kind, args, context);
			} finally {
				ref.release();
			}
		},
		[host],
	);
}
