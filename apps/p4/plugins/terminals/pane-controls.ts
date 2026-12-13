// What the Terminals pane's parts (its list or switcher, its empty state, its footer) act through: the pane's actions
// over the session's `Terminals` (`usePaneControls`), and what the parts need to say where a new terminal opens. A new
// terminal opens sized to the pane and in the page's light or dark, where the pane says it opens (New: the session's
// location as the pane shows it, never the server's own choice, which may differ while a run goes on in the place moved
// from), and shows (a step) unless the person showed another terminal (or left the pane) while it opened; Kill answers
// `busy` while a job runs in front of the shell, which the pane then asks about.

import type { Context, SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import type { Action, PlainAccess, ViewRoute } from "@earendil-works/p4/v1/web";
import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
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

/**
 * What the pane's hold reads of the session's `Terminals`: the list and the running terminals' screens, both in its
 * first answer. The holder gives the screens to the parts that show them (`PaneScreensProvider`); the pane itself
 * reads none of them.
 */
export const PANE_READ = ["terminals", "screens"] as const;

/** The session's `Terminals` as the pane calls them: every member plain. */
export type PaneTerminals = PlainAccess<typeof Terminals>;

/**
 * What the pane's actions act on: the session's `Terminals` and their calls' state (`useAction` of the pane's hold), the
 * pane's route and body, where the session works.
 */
export type PaneSetup = {
	readonly session: SessionId;
	readonly terminals: PaneTerminals;
	readonly action: Action;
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
 * The pane's actions over `setup` (one object while what they act on and whether one is under way stay, so the parts
 * given them keep their props), the last one's refusal in words, and the terminal Kill found busy until the pane's
 * question about it is `answered`.
 */
export function usePaneControls(setup: PaneSetup): {
	readonly controls: PaneControls;
	readonly error: string | undefined;
	readonly busy: Busy | undefined;
	readonly answered: () => void;
} {
	const { session, terminals, action, route, body, where, machines } = setup;
	const { pending, run } = action;
	const [busy, setBusy] = useState<Busy>();
	// The terminal shown now, as a visit: a new one at each switch, none once the pane is gone. A terminal opened shows
	// only while the visit it was asked from is still the current one.
	const visit = useRef<{ readonly shown: TerminalId | undefined }>(undefined);
	useLayoutEffect(() => {
		const now = { shown: route.value };
		visit.current = now;
		return () => {
			if (visit.current === now) visit.current = undefined;
		};
	}, [route.value]);
	const controls = useMemo((): PaneControls => {
		// A new terminal at `at`, sized to the pane and in the page's light or dark: its id.
		const openNew = async (at: OpenAt, ctx: Context) => {
			const box = body.current;
			const size = box === null ? DEFAULT_SIZE : cellsFor(box);
			const scheme = box === null ? {} : { scheme: schemeOf(box) };
			return (await terminals.open({ size, ...scheme, ...openedAt(at, where) }, ctx)).terminal;
		};
		return {
			session,
			where,
			machines,
			pending,
			open: async (at) => {
				const from = visit.current;
				const opened = await run((ctx) => openNew(at, ctx));
				if (opened.kind === "done" && from !== undefined && visit.current === from) route.go(opened.value);
			},
			show: (terminal) => route.go(terminal),
			kill: async (row) => {
				const closed = await run((ctx) => terminals.close({ terminal: row.terminal }, ctx));
				if (closed.kind === "done" && closed.value.kind === "busy") setBusy({ row, program: closed.value.program });
			},
			again: async (row) => {
				const from = visit.current;
				const again = await run(async (ctx) => {
					const terminal = await openNew({ kind: "location", location: row.location }, ctx);
					// The ended one gives way to the new one in place: the person moved past its screen.
					await terminals.close({ terminal: row.terminal }, ctx);
					return terminal;
				});
				if (again.kind === "done" && from !== undefined && visit.current === from) route.replace(again.value);
			},
		};
	}, [session, where, machines, pending, run, terminals, route, body]);
	const answered = useCallback(() => setBusy(undefined), []);
	return { controls, error: action.error, busy, answered };
}

/**
 * `Terminals.open`'s `at` for `at`: where the session works as the pane shows it (`where`; none while it shows none, the
 * server's choice), else the machine and folder.
 */
function openedAt(at: OpenAt, where: SessionWhere): { readonly at?: TerminalPlace } {
	switch (at.kind) {
		case "session":
			return where.kind === "somewhere" ? { at: where.location } : {};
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
