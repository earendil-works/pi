// The Terminals pane's piece of the address (`~side/pi.terminals.pane/<terminal>`): the terminal shown, so a reload
// lands on it and Back returns to the one shown before. No piece: the session's newest running terminal.

import { checkValue } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { TerminalId } from "./contract.ts";

/** The pane's route shape: a terminal's id, or none. */
export const terminalRoute: RouteShape<TerminalId | undefined> = {
	parse: (segments) => {
		const [terminal, ...rest] = segments;
		if (terminal === undefined) return { value: undefined, inner: [] };
		// A segment of the address: checked against the brand's schema before it is taken as one.
		if (rest.length > 0 || checkValue(TerminalId, terminal) !== undefined) return undefined;
		return { value: terminal as TerminalId, inner: [] };
	},
	format: (terminal) => (terminal === undefined ? [] : [terminal]),
};
