// The sessions plugin's page contract (target §20, "Sessions in lists"; `/v1/web` re-exports it): the token of a
// session row's status mark (`SessionMark`; its component is the web facet's, `session-mark.tsx`, so a live apply
// changes it on every open page), drawing `markOf`'s answer (`status.ts`). A list takes the component once
// (`useComponent(SessionMark)`) and draws it per row, so its rows share one read of the components' registry.

import { plugin } from "@earendil-works/p4/v1/web";
import type { RowStatus } from "./status.ts";

/** The plugin's names on the page: its component tokens. */
const sessionsWeb = plugin("@earendil-works/p4-sessions");

/** What `SessionMark` takes: the row (see `RowStatus`). */
export type SessionMarkProps = { readonly row: RowStatus };

/**
 * A session row's status mark (`session-mark.tsx`): `markOf`'s answer drawn, a failed one with the summary's reason as
 * its name and tooltip, its accessible name the status; an empty slot for an idle one.
 */
export const SessionMark = sessionsWeb.component<SessionMarkProps>("session-mark");
