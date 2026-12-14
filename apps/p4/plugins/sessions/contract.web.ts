// The sessions plugin's page contract (`@earendil-works/p4/v1/web/sessions`, target §20, "Sessions in lists"): the
// tokens of a session row's status mark (`SessionMark`; its component is the web facet's, `session-mark.tsx`, so a live
// apply changes it on every open page), drawing a status and a failure's reason (a row's `markOf` and `reasonOf`,
// `status.ts`), of the first-login ask (`FirstLogin`,
// `first-login.tsx`), of the folder picker (`LocationPicker`, `location-picker.tsx`; the start screen's pill,
// `StartLocationPicker`, over it) and of where a session runs (`SessionLocation`, `session-location.tsx`). A list draws
// the mark's token per row: each reads the components' registry the page has, in its first render.

import type { MessageData, SessionId, WorkspaceId } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import type { SessionStatus } from "./status.ts";

/** Where a session's conversation works, on the page (`conversation-location.ts`). */
export { useConversationLocation } from "./conversation-location.ts";
/** The nearest session defaults at or above a workspace on the page (`nearest-defaults.ts`). */
export { type NearestDefaults, useNearestDefaults } from "./nearest-defaults.ts";
/** A session's agent thing and its main conversation on the page (`session-agent.ts`). */
export {
	type MainConversation,
	type NotReady,
	type SessionAgent,
	useMainConversation,
	useSessionAgent,
} from "./session-agent.ts";
export { markOf, type RowStatus, reasonOf, type SessionStatus } from "./status.ts";
/** How long ago something happened, as session lists show it (`time-ago.ts`). */
export { TimeAgo } from "./time-ago.ts";

/** The plugin's names on the page: its component tokens. */
const sessionsWeb = plugin("pi.sessions");

/**
 * What `SessionMark` takes: the status it draws (a row's `markOf`, or any status a list knows: a subagent's run) and,
 * for a failed one, its reason (a row's `reasonOf`).
 */
export type SessionMarkProps = { readonly status: SessionStatus; readonly reason?: string | undefined };

/**
 * A status mark (`session-mark.tsx`): `status` drawn, a failed one with `reason` as its name and tooltip, its
 * accessible name the status; an empty slot for an idle one.
 */
export const SessionMark = sessionsWeb.component<SessionMarkProps>("session-mark");

/**
 * The first-login ask at `workspace`: while no model provider reaches a new session's agents there, "Log in to a
 * provider" with a card per way in: signing in (the add sheet over the kinds implementing `ModelProviderV2`; a
 * subscription or an API key, chosen in the provider's form), and `importCard` when given (Home: the login import's
 * card); once one does, `importCard` alone. Wherever a session is about to be made (the coding app's start, a project's
 * view, Home).
 */
export const FirstLogin = sessionsWeb.component<{ readonly workspace: WorkspaceId; readonly importCard?: ReactNode }>(
	"first-login",
);

/** What `LocationPicker` takes. */
export type LocationPickerProps = {
	/** Where it is used: the machines the person may use there, their recent folders on each. */
	readonly workspace: WorkspaceId;
	/** The location shown (`null`: This device's home, as the Defaults' `null` means). */
	readonly value: Location | null;
	/** A pick (none: read-only, the words only). */
	readonly onChange?: (location: Location) => void;
	/** The words where `value` `null` is no location yet (a project's "Choose a folder"); none: This device's home. */
	readonly empty?: MessageData;
	/**
	 * A ghost pill ("🖥 This device · ~ ▾": the start screen), a settings row's value ("~ · This device ›"), or a
	 * session header's line ("slayer · ~/code/pi": the line under its title).
	 */
	readonly look: "pill" | "row" | "line";
};

/**
 * Where a session works, the one folder picker (`location-picker.tsx`): its words as the trigger; a press opens one
 * sheet (a popover on a desktop): the machines the person may use there (This device first, offline ones greyed), then
 * on the chosen machine its home, the person's recent folders (up to five) and Browse… (the files plugin's
 * `FolderPicker` drawn inline: a folder at a time, "Use ~/code"); a tap on a folder applies it and closes. Used by the
 * start screen, a project's make step, the session defaults and where backups go.
 */
export const LocationPicker = sessionsWeb.component<LocationPickerProps>("location-picker");

/**
 * Where one new session works, picked for its make only (the coding app's start composer): `LocationPicker` as a pill;
 * `value` `null` is This device's home.
 */
export const StartLocationPicker = sessionsWeb.component<{
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly onChange: (location: Location | null) => void;
}>("start-location-picker");

/**
 * Where session `session` runs, the line under its title in a session's header: its main conversation's machine and
 * folder (with `conversation`, that subagent's: its own, else the main conversation's) in the folder picker's words
 * ("slayer · ~/code/webshop"; on This device the folder alone), muted; with Configure the folder picker that moves it,
 * else a press opening them whole in the picker's look (a popover on a desktop, a sheet on a phone), read only;
 * nothing while it loads or when it works nowhere.
 */
export const SessionLocation = sessionsWeb.component<{
	readonly session: SessionId;
	readonly conversation?: ConversationKey | undefined;
}>("session-location");
