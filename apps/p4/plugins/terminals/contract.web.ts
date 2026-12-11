// The terminals plugin's web contract (`@earendil-works/p4/v1/web/terminals`): its side entry's token, which the
// address carries (`~side/pi.terminals.pane/<terminal>`) and through which another page part (a tool card's "Open
// window N") opens a terminal beside the conversation: `useSessionSide()?.open(TerminalsPane, terminal)`.

import { plugin } from "@earendil-works/p4/v1/web";
import type { TerminalId } from "./contract.ts";

/** The plugin's names on the page: its side entry's token. */
const terminalsWeb = plugin("pi.terminals");

/** The Terminals pane, a side entry of `SessionParts` showing one terminal (none: the session's newest running one). */
export const TerminalsPane = terminalsWeb.sidePart<TerminalId | undefined>("pane");
