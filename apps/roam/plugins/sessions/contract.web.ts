// The sessions plugin's page contract (`@earendil-works/pi-roam/v1/web/sessions`, target §20): its components' tokens.
// The status mark's component is the web facet's, so a live apply changes it on every open page. A list draws the
// mark's token per row: each reads the components' registry the page has, in its first render.

import type { EpochMs, KindName, MessageData, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { type CommandResult, plugin } from "@earendil-works/pi-roam/v1/web";
import type { HTMLAttributes } from "react";
import type { LocationChoice, LocationChoiceOrNull } from "./contract.ts";
import type { SessionStatus } from "./status.ts";

/** Where a session's conversation works, on the page (`conversation-location.ts`). */
export { useConversationLocation } from "./conversation-location.ts";
/** What a person reads of a run that failed, never its reason's code (`failure-words.ts`). */
export { type RunFailed, useFailureWords } from "./failure-words.ts";
/** A session's default folder, offered as a preset when choosing its current location. */
export { useSessionPreset } from "./location-preset.ts";
/** The nearest session defaults at or above a workspace on the page (`nearest-defaults.ts`). */
export { type NearestDefaults, useNearestDefaults } from "./nearest-defaults.ts";
/** The conversations a session's side pane can show: main first, then the subagents not archived. */
export { type PaneConversation, type PaneConversations, usePaneConversations } from "./pane-conversations.ts";
/** What the reader may do to a place from the command menu (`place-acts.ts`). */
export { type PlaceActs, usePlaceActs } from "./place-acts.ts";
/** A session's agent thing and its main conversation on the page (`session-agent.ts`). */
export {
	type MainConversation,
	MainConversationOf,
	type MainConversationTold,
	NOT_TOLD,
	type NotReady,
	type SessionAgent,
	useMainConversation,
	useSessionAgent,
} from "./session-agent.ts";
export { markOf, type RowStatus, reasonOf, type SessionStatus } from "./status.ts";

/** The plugin's names on the page: its component tokens. */
const sessionsWeb = plugin("pi.sessions");

/** What `TimeAgo` takes: a time, and its span's own attributes. */
export type TimeAgoProps = { readonly at: EpochMs } & HTMLAttributes<HTMLSpanElement>;

/**
 * How long ago `at` was, as session lists show it: "now" under a minute, else its largest whole unit, kept current.
 * Nothing for `NO_TIME`.
 */
export const TimeAgo = sessionsWeb.component<TimeAgoProps>("time-ago");

/**
 * What `SessionMark` takes: the status it draws (a row's `markOf`, or any status a list knows: a subagent's run) and,
 * for a failed one, its reason (a row's `reasonOf`; a run's is said in words, any other text as given).
 */
export type SessionMarkProps = { readonly status: SessionStatus; readonly reason?: string | undefined };

/**
 * A status mark (`session-mark.tsx`): `status` drawn, a failed one with why (`reason`'s words) as its name and tooltip,
 * its accessible name the status; an empty slot for an idle one.
 */
export const SessionMark = sessionsWeb.component<SessionMarkProps>("session-mark");

/**
 * What `ConversationPicker` takes: the session, the conversation shown, and the pick of another (`usePaneConversations`
 * lists them).
 */
export type ConversationPickerProps = {
	readonly session: SessionId;
	readonly value: ConversationKey;
	readonly onPick: (conversation: ConversationKey) => void;
};

/**
 * A side pane's choice of the conversation whose files or changes it shows (`conversation-picker.tsx`): the main
 * conversation, then each subagent not archived by its name; nothing while the session has no subagent to choose.
 */
export const ConversationPicker = sessionsWeb.component<ConversationPickerProps>("conversation-picker");

/**
 * The first-login ask at `workspace`: while no model provider reaches a new session's agents there, a notice with Sign
 * in (the add sheet over the kinds implementing `ModelProvider`; a subscription or an API key, chosen in the
 * provider's form), gone once one does. Wherever a session is about to be made:
 * Home, a project's view, and the coding app's start, which shows it once a Send finds no model.
 */
export const FirstLogin = sessionsWeb.component<{ readonly workspace: WorkspaceId }>("first-login");

/**
 * A place's own location, offered first on the location page as the way back to it (the start screen's project
 * folder; a session's place's default folder, for its moves): its group's title, the location (`null`: a scratch folder
 * on This device; a folder only for a picker of folders), and its pick (the holder going back to the place's own).
 */
export type LocationPreset = {
	readonly title: MessageData;
	readonly value: LocationChoiceOrNull;
	readonly onPick: () => CommandResult;
};

/**
 * What a `LocationPicker` chooses, and its pick (none: read-only, the words only): a folder (`takes` left out: a
 * project's folder, where backups go, a session's move; `value` `null`: This device's home, or `empty`'s words), or
 * where new sessions work (`takes: "choice"`: the start screen, the session defaults; a `LocationChoice`, a new scratch
 * folder offered first on each machine; `value` `null`: a scratch folder on This device, as the Defaults' `null`).
 */
export type LocationPickerValue =
	| {
			readonly takes?: "folder";
			readonly value: Location | null;
			readonly onChange?: ((location: Location) => void) | undefined;
			/** The place's own folder, offered first (see `LocationPreset`). */
			readonly preset?: LocationPreset | undefined;
	  }
	| {
			readonly takes: "choice";
			readonly value: LocationChoiceOrNull;
			readonly onChange?: ((choice: LocationChoice) => void) | undefined;
			/** The place's own location, offered first (see `LocationPreset`). */
			readonly preset?: LocationPreset | undefined;
	  };

/** What `LocationPicker` takes: what it chooses (`LocationPickerValue`), where, and how it looks. */
export type LocationPickerProps = LocationPickerValue & {
	/** Where it is used: the machines the person may use there, their recent folders on each. */
	readonly workspace: WorkspaceId;
	/** The words where a folder `null` is no location yet (a project's "Choose a folder"); none: This device's home. */
	readonly empty?: MessageData;
	/**
	 * A ghost pill ("🖥 This device · ~ ▾": a restore's target); a ghost pill in a sentence at the sentence's type, the
	 * folder's path below the home, placed with the machine off This device as the language says it ("~/code/webshop ▾",
	 * "~/code/webshop at build-box ▾": the start composer's "Work on webshop in …"; a scratch folder "a scratch folder", "a
	 * scratch folder at build-box" off This device), the folder's full path its tooltip and its description, the joining
	 * words ("at") marked `data-sessions-location-joiner` for the placing view's own rules (the start composer's quiet words), read-only the
	 * same words with the same path; a settings row's value ("~ · This device ›"); a session header's line ("slayer · ~/code/pi": the line under its
	 * title); or a toolbar's ghost computer icon whose tooltip says where ("slayer · ~/code/pi": a session composer's
	 * footer).
	 */
	readonly look: "pill" | "phrase" | "row" | "line" | "icon";
};

/**
 * Where a session works, the one folder picker (`location-picker.tsx`): its words as the trigger; a press opens the
 * command menu on the location page (`location-page.tsx`, "Change location" its chip): the machine a chip in the field
 * (Backspace takes it away: the machines the person may use there, This device first, offline ones shown and not
 * picked), then on that machine its home, the person's recent folders (up to five), Browse… (the current folder's
 * subfolders) and the other machines; typing searches the machine's folders, a path typed (`~/code/`) lists that
 * folder's subfolders with "Use ~/code" first, Tab on a folder goes into it; a pick of a folder applies it and closes
 * the menu. Read-only while the commands plugin is off. Used by the start screen, a project's make step, the session
 * defaults and where backups go; the start screen and the session defaults (`takes: "choice"`) also offer a new scratch
 * folder on the machine first.
 */
export const LocationPicker = sessionsWeb.component<LocationPickerProps>("location-picker");

/**
 * Where session `session` runs: its main conversation's machine and folder (with `conversation`, that subagent's: its
 * own, else the main conversation's) in the folder picker's words ("slayer · ~/code/webshop"; on a header's line on
 * This device the folder alone); with Configure the folder picker that moves it, else a press opening them whole in
 * the picker's look (a popover on a desktop, a sheet on a phone), read only; nothing while it loads or when it works
 * nowhere. `look`: the line under a session header's title (the default), or a composer footer's computer icon whose
 * tooltip has the words.
 */
export const SessionLocation = sessionsWeb.component<{
	readonly session: SessionId;
	readonly conversation?: ConversationKey | undefined;
	readonly look?: "line" | "icon" | undefined;
}>("session-location");

/**
 * The session's commands in the view showing session `session` (`session-commands.tsx`): Rename session, Archive
 * session, Move to project… and Switch session…, each handled in the view's scope only where the reader may do it.
 * Draws nothing.
 */
export const SessionPlaceCommands = sessionsWeb.component<{ readonly session: SessionId }>("session-commands");

/**
 * What a page over a place does: rename, archive or delete `place` (a handler answers it only where the reader may:
 * `usePlaceActs`), or list the archived workspaces of `kind` below Global for a restore, `shown` first.
 */
export type PlacePageProps =
	| { readonly action: "rename" | "archive" | "delete"; readonly place: WorkspaceId }
	| { readonly action: "restore"; readonly kind: KindName; readonly shown?: WorkspaceId | undefined };

/**
 * A command menu's page over a place (`place-pages.tsx`), for a handler to answer (`{ page: <PlacePage … /> }`):
 * Rename (the query the new name), Archive, Delete (its confirm once the menu closed) and Restore (a pick restoring and
 * opening one), each through the calls the coding rail's menu makes.
 */
export const PlacePage = sessionsWeb.component<PlacePageProps>("place-page");

/**
 * What `MakeDefaultCommand` takes: where new sessions' defaults are read (a session: those above it; the start screen:
 * its Where), the model choice its holder shows (none yet: `null` or `undefined`), and the models (naming it).
 */
export type MakeDefaultCommandProps = {
	readonly workspace: WorkspaceId;
	readonly value: ModelChoice | null | undefined;
	readonly models: readonly ProviderRows[] | undefined;
};

/**
 * The command menu's Set current model as default for a holder of a model choice (a session's composer, the start
 * screen), handled in its command scope while it shows one and the reader may write the nearest session defaults there:
 * a page with that choice, whose pick writes it into them (`setFields`, Edit's). Draws nothing.
 */
export const MakeDefaultCommand = sessionsWeb.component<MakeDefaultCommandProps>("make-default-command");

/**
 * What `LocationCommand` takes: a conversation of a session, whose location it reads and moves itself (the main one's
 * moves the session's default with it, as the header's picker; Configure on the session's agent thing), or the start
 * screen's location choice for the session about to start (`value`, `null` for a scratch folder on This device; how a
 * pick changes it: `onChange`).
 */
export type LocationCommandProps =
	| { readonly kind: "conversation"; readonly session: SessionId; readonly conversation: ConversationKey }
	| {
			readonly kind: "start";
			readonly workspace: WorkspaceId;
			readonly value: LocationChoiceOrNull;
			readonly onChange: (choice: LocationChoice) => void;
			/** The place's own location, offered first (see `LocationPreset`). */
			readonly preset?: LocationPreset | undefined;
	  };

/**
 * The command menu's Change location… for a location its holder can change (a session's composer with Configure, the
 * start screen), handled in its command scope: two pages, the machines the person may use there, then a picked one's
 * folders (its home, the person's recent folders there, a typed path); a pick changes the location. Draws nothing.
 */
export const LocationCommand = sessionsWeb.component<LocationCommandProps>("location-command");

/**
 * What `LocationPage` takes: the start screen's location choice (`value`, `null` for a scratch folder on This device),
 * and the place's own location to offer first (`preset`).
 */
export type LocationPageProps = {
	readonly workspace: WorkspaceId;
	readonly value: LocationChoiceOrNull;
	readonly onChange: (choice: LocationChoice) => void;
	readonly preset?: LocationPreset | undefined;
};

/**
 * The command menu's location page over the start screen's location choice (`location-page.tsx`), for a control that
 * opens the menu on it itself (`useOpenCommandMenu`): the start screen's Where list, which goes on to it for no
 * project. The same page `LocationPicker`'s press and Change location… open; a pick hands the choice
 * to `onChange` and closes the menu.
 */
export const LocationPage = sessionsWeb.component<LocationPageProps>("location-page");

/**
 * The command menu's Set default model… and Change default location… at `place` (its nearest session defaults: at a
 * session, those above it), handled in the command scope it is rendered in while the reader may write them: a view
 * showing a place renders it (the session's commands; the coding app's project screen). Draws nothing.
 */
export const PlaceDefaultsCommands = sessionsWeb.component<{ readonly place: WorkspaceId }>("place-defaults-commands");
