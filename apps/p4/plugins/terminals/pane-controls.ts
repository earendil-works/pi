// What the Terminals pane's parts (its list or switcher, its empty state, its footer) act through: the pane's actions
// over the session's `Terminals` (`usePaneControls`), and what the parts need to say where a new terminal opens. A new
// terminal opens sized to the pane and in the page's light or dark, and shows (a step); Kill answers `busy` while a job
// runs in front of the shell, which the pane then asks about.

import type { Context, SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import { type Held, useAction, type ViewRoute } from "@earendil-works/p4/v1/web";
import { type RefObject, useState } from "react";
import type { TerminalId } from "./contract.ts";
import type { MachineRows } from "./location-words.ts";
import type { TerminalPlace, TerminalRow, Terminals } from "./own.ts";
import { cellsFor } from "./screen.ts";
import type { SessionWhere } from "./session-location.ts";
import { schemeOf } from "./terminal-theme.ts";

/** Where a new terminal opens: where the session works, a machine's home, or a location (an ended terminal's). */
export type OpenAt =
	| { readonly kind: "session" }
	| { readonly kind: "machine"; readonly machine: MachineId }
	| { readonly kind: "location"; readonly location: Location };

/** The pane's actions and what its parts show of where terminals open. */
export type PaneControls = {
	readonly session: SessionId;
	/** Where the session works: where New opens. */
	readonly where: SessionWhere;
	/** The machines the person is let in on in the session (`undefined` while they load). */
	readonly machines: MachineRows | undefined;
	/** Whether an action is under way: New and the lines' buttons wait. */
	readonly pending: boolean;
	/** Opens a new terminal at `at` and shows it (a step). */
	readonly open: (at: OpenAt) => void;
	/** Shows `terminal` (a step). */
	readonly show: (terminal: TerminalId) => void;
	/** Kills `row`'s terminal (removes it once ended); answers busy first while a job runs in it. */
	readonly kill: (row: TerminalRow) => void;
	/** Opens a new terminal where ended `row` ran, in its place. */
	readonly again: (row: TerminalRow) => void;
};

/** What the pane reads of the session's `Terminals`: the list and the running terminals' screens. */
export const PANE_READ = ["terminals", "screens"] as const;

/** The session's `Terminals` as the pane holds them. */
export type PaneHeld = Held<typeof Terminals, typeof PANE_READ>;

/** What the pane's actions act on: the session's `Terminals` held, the pane's route and body, where the session works. */
export type PaneSetup = {
	readonly session: SessionId;
	readonly held: PaneHeld;
	readonly route: ViewRoute<TerminalId | undefined>;
	/** The pane's body: a new terminal's size is the cells it holds. */
	readonly body: RefObject<HTMLElement | null>;
	readonly where: SessionWhere;
	readonly machines: MachineRows | undefined;
};

/** A terminal Kill found busy: the job in front of its shell (`""`: not known). */
export type Busy = { readonly row: TerminalRow; readonly program: string };

/** The size a terminal opens at when the pane can't be measured (a viewer's resize follows at once). */
const DEFAULT_SIZE = { cols: 80, rows: 24 };

/**
 * The pane's actions over `setup`, the last one's refusal in words, and the terminal Kill found busy until the pane's
 * question about it is `answered`.
 */
export function usePaneControls(setup: PaneSetup): {
	readonly controls: PaneControls;
	readonly error: string | undefined;
	readonly busy: Busy | undefined;
	readonly answered: () => void;
} {
	const { session, held, route, body, where, machines } = setup;
	const terminals = held.plain;
	const action = useAction(held);
	const [busy, setBusy] = useState<Busy>();
	// A new terminal at `at`, sized to the pane and in the page's light or dark: its id.
	const openNew = async (at: OpenAt, ctx: Context) => {
		const box = body.current;
		const size = box === null ? DEFAULT_SIZE : cellsFor(box);
		const scheme = box === null ? {} : { scheme: schemeOf(box) };
		return (await terminals.open({ size, ...scheme, ...openedAt(at) }, ctx)).terminal;
	};
	const controls: PaneControls = {
		session,
		where,
		machines,
		pending: action.pending,
		open: (at) => action.run(async (ctx) => route.go(await openNew(at, ctx))),
		show: (terminal) => route.go(terminal),
		kill: (row) =>
			action.run(async (ctx) => {
				const closed = await terminals.close({ terminal: row.terminal }, ctx);
				if (closed.kind === "busy") setBusy({ row, program: closed.program });
			}),
		again: (row) =>
			action.run(async (ctx) => {
				const terminal = await openNew({ kind: "location", location: row.location }, ctx);
				// The ended one gives way to the new one in place: the person moved past its screen.
				await terminals.close({ terminal: row.terminal }, ctx);
				route.replace(terminal);
			}),
	};
	return { controls, error: action.error, busy, answered: () => setBusy(undefined) };
}

/** `Terminals.open`'s `at` for `at`: none where the session works (the server's choice), else the machine and folder. */
function openedAt(at: OpenAt): { readonly at?: TerminalPlace } {
	switch (at.kind) {
		case "session":
			return {};
		case "machine":
			return { at: { machine: at.machine } };
		case "location":
			return { at: at.location };
	}
}

/**
 * The machines a new terminal may open on beside the session's own (`undefined` while they load): the ones the person
 * may use there, but the session's.
 */
export function otherMachines(controls: PaneControls): MachineRows | undefined {
	const own = controls.where.kind === "somewhere" ? controls.where.location.machine : undefined;
	return controls.machines?.filter((row) => row.usable && row.machine !== own);
}
