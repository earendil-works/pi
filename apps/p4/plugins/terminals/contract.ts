// The terminals plugin's contract (`@earendil-works/p4/v1/terminals`): a terminal's id, which its side pane's token
// takes (`TerminalsPane`, `/v1/web/terminals`), and its message catalog. Terminals are a session's shells on the
// machines its conversations work on, kept by the machine, so a program outlives the page, an apply, a restart and a
// dropped connection; the objects people and agents reach them through are the plugin's own (`own.ts`).

import { type Brand, str } from "@earendil-works/p4/v1";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A terminal's id, the plugin's own (one per opened terminal, never reused). */
export type TerminalId = Brand<string, "pi.terminals.terminal">;

/** A terminal's id, checked at the wire. */
export const TerminalId = str<TerminalId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });
