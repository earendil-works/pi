// The Terminals pane's side entry's commands (target §21, "Commands and keys"; `sidePart`'s `commands`), mounted by a
// session view with a side area (`SessionCommands`) in its command scope, so they act on the view around the focus.
// Open terminal shows the Terminals pane in that view's area (where it was, else its newest running terminal). New
// terminal opens one where the session works, as the pane's New does (`Terminals.open`, at the pane's default size
// until the page driving it sizes it, in the page's light or dark), then shows it in the pane; it has a handler only
// once the session's terminals are held, where it works is known and the person may use its machine there (a session
// working nowhere, or a person who may only watch, gets no New terminal). Both open the pane as a person's open: the
// address and the DOM's focus.

import { useAction, useCommand, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import type { SideCommandsProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { NewTerminal, OpenTerminal } from "./commands.ts";
import type { TerminalId } from "./contract.ts";
import { Terminals } from "./own.ts";
import { DEFAULT_SIZE } from "./pane-controls.ts";
import { useSessionWhere } from "./session-location.ts";
import { schemeOf } from "./terminal-theme.ts";

/** A hold reading no member: the session's terminals for their `open`. */
const NO_READ = [] as const;

/** The Terminals pane's side entry's commands (see the file's head). */
export function TerminalsCommands({ session, open }: SideCommandsProps<TerminalId | undefined>) {
	const hold = useHeld(Terminals, { session }, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const where = useSessionWhere(session);
	const machines = useMachines(session);
	const terminals = held?.plain;
	const usable =
		where.kind === "somewhere" &&
		machines.kind === "ready" &&
		machines.rows.some((row) => row.machine === where.location.machine && row.access === "use");
	useCommand(OpenTerminal, () => open());
	useCommand(
		NewTerminal,
		terminals === undefined || where.kind !== "somewhere" || !usable
			? undefined
			: () =>
					action.run(async (ctx) => {
						const scheme = schemeOf(document.documentElement);
						const { terminal } = await terminals.open({ at: where.location, size: DEFAULT_SIZE, scheme }, ctx);
						open(terminal);
					}),
	);
	return null;
}
