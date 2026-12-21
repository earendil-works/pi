// The terminals plugin's contract (`@earendil-works/pi-roam/v1/terminals`): a terminal's id and its message catalog.
// Terminals are kept by the machine, so a program outlives the page, an apply, a restart and a dropped connection; the
// objects people and agents reach them through are the plugin's own (`own.ts`).

import { type Brand, int, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { terminalsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** A terminal's id, the plugin's own (one per opened terminal, never reused). */
export type TerminalId = Brand<string, "pi.terminals.terminal">;

/** A terminal's id, checked at the wire. */
export const TerminalId = str<TerminalId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });

/**
 * The terminal a call used, by its id and window number: what the open, send, read and capture tools keep as a script's
 * call's subject (and a call's details), so its card links to the terminal also after the script settled.
 */
export const TerminalSubject = obj({ terminal: TerminalId, window: int() });

/** The terminal a call used (see `TerminalSubject`). */
export type TerminalSubject = Static<typeof TerminalSubject>;

/** The terminal tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const TERMINAL_SWITCHES = ["open", "send", "read", "capture", "list", "close"] as const;

/**
 * The terminal tools (`pi.terminals.tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents
 * those switched on (`toolSwitches`).
 */
export const TerminalToolsKind = terminalsPlugin.thing("tools", toolSwitches(TERMINAL_SWITCHES, "Terminal tools"));
