// The sessions plugin's page contract (target §20, "Sessions in lists"; `/v1/web` re-exports it): the tokens of a
// session row's status mark (`SessionMark`; its component is the web facet's, `session-mark.tsx`, so a live apply
// changes it on every open page), drawing `markOf`'s answer (`status.ts`), of the first-login ask (`FirstLogin`,
// `first-login.tsx`), of a new session's location picker (`StartLocationPicker`) and of where a session runs
// (`SessionLocation`, `session-location.tsx`). A list takes the mark's component once (`useComponent(SessionMark)`)
// and draws it per row, so its rows share one read of the components' registry.

import type { Location, SessionId, WorkspaceId } from "@earendil-works/p4/v1";
import { plugin } from "@earendil-works/p4/v1/web";
import type { RowStatus } from "./status.ts";

/** The nearest session defaults at or above a workspace on the page (`nearest-defaults.ts`). */
export { useNearestDefaults } from "./nearest-defaults.ts";

/** The plugin's names on the page: its component tokens. */
const sessionsWeb = plugin("p4.sessions");

/** What `SessionMark` takes: the row (see `RowStatus`). */
export type SessionMarkProps = { readonly row: RowStatus };

/**
 * A session row's status mark (`session-mark.tsx`): `markOf`'s answer drawn, a failed one with the summary's reason as
 * its name and tooltip, its accessible name the status; an empty slot for an idle one.
 */
export const SessionMark = sessionsWeb.component<SessionMarkProps>("session-mark");

/**
 * The first-login ask at `workspace`: while no model provider reaches a new session's agents there, a notice with
 * Sign in (the add sheet over the kinds implementing `ModelProviderV1`); nothing otherwise. Wherever a session is
 * about to be made (the session's make form, the coding app's start, a project's view).
 */
export const FirstLogin = sessionsWeb.component<{ readonly workspace: WorkspaceId }>("first-login");

/**
 * Where one new session works, picked for its make only (the coding app's start composer): its words as a button,
 * opening the session defaults' own location field (a popover on a desktop, a sheet on a phone); `value` `null` is a
 * new folder for each session on this device.
 */
export const StartLocationPicker = sessionsWeb.component<{
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly onChange: (location: Location | null) => void;
}>("start-location-picker");

/**
 * Where session `session` runs, the line under its title in a session's header: its main conversation's machine and
 * folder ("slayer · /home/me/code/webshop"; on This device the folder alone), muted, a press opening them whole (a
 * popover on a desktop, a sheet on a phone), read only; nothing while it loads or when it works nowhere.
 */
export const SessionLocation = sessionsWeb.component<{ readonly session: SessionId }>("session-location");
