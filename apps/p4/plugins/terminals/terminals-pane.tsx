// The Terminals pane, a side entry of a session view (`SessionParts`, opening under the transcript): the shown terminal
// fills it, live (`terminal-view.tsx`), its piece naming it, else the newest running one (a piece naming a terminal no
// longer listed says so above it). On a desktop the session's
// terminals are a narrow list on the pane's right edge (`terminal-list.tsx`: New at its top, each row with its status
// and ×), on a phone a switcher at its top (`terminal-switcher.tsx`); across the pane's foot a status line says where
// the shown terminal runs and how it is (`terminal-footer.tsx`), with Start again here once it ended. A new terminal opens sized to the pane, in
// the page's light or dark, and shows (a step); a switch is a step too, so Back returns to the terminal shown before.
// Kill asks first while a job runs in front of the shell (`ConfirmSheet`, its own history entry); an ended terminal
// keeps its screen until removed. No terminal: one New (`empty-pane.tsx`). The pane says when the session works nowhere,
// and shows why the session's terminals or where it works can't be held, or an action's refusal. A screen update renders only the parts
// whose answer it changed (`pane-screens.ts`): the pane takes only what stays while screens change (the list, the
// calls), and its parts are memo components with stable props.

import { Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import {
	type Action,
	ConfirmSheet,
	ErrorLine,
	NotAvailable,
	useAction,
	useHeld,
	useMessages,
	useNarrowViewport,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import type { SidePartProps } from "@earendil-works/p4/v1/web/transcript";
import { memo, useRef } from "react";
import type { TerminalId } from "./contract.ts";
import { EmptyPane } from "./empty-pane.tsx";
import { messages } from "./messages.ts";
import { type TerminalRow, Terminals } from "./own.ts";
import styles from "./pane.module.css";
import { PANE_READ, type PaneTerminals, usePaneControls } from "./pane-controls.ts";
import { PaneScreensProvider } from "./pane-screens.ts";
import { useSessionWhere } from "./session-location.ts";
import { TerminalFooter } from "./terminal-footer.tsx";
import { TerminalList } from "./terminal-list.tsx";
import { Switcher } from "./terminal-switcher.tsx";
import { TerminalView } from "./terminal-view.tsx";
import { useViewConnection } from "./view-connection.ts";

/** The pane for session `session` at its route's terminal (none: the newest running). */
export function TerminalsPane({ session, route }: SidePartProps<TerminalId | undefined>) {
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return <SessionTerminals key={session} route={route} session={session} />;
}

/** The pane of one session: its `Terminals`, or why it can't be held. */
function SessionTerminals({
	session,
	route,
}: {
	readonly session: SessionId;
	readonly route: ViewRoute<TerminalId | undefined>;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(Terminals, { session }, PANE_READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	switch (hold.kind) {
		case "loading":
			return <Text className={styles.faded}>{t("loading")}</Text>;
		case "unavailable":
			return hold.why === undefined ? (
				<div data-terminals-refused="">
					<NotAvailable />
				</div>
			) : (
				<Text className={styles.error} data-terminals-refused="" role="alert">
					{hold.why}
				</Text>
			);
		case "failed":
			return (
				<Text className={styles.error} data-terminals-refused="" role="alert">
					{hold.error}
				</Text>
			);
		case "ready":
			// The screens go to the parts that show them, past the pane: a screen update renders this holder (a switch)
			// and those parts' readers, in one commit.
			return (
				<PaneScreensProvider screens={hold.held.data.screens.rows}>
					<Pane
						action={action}
						route={route}
						rows={hold.held.data.terminals.rows}
						session={session}
						terminals={hold.held.plain}
					/>
				</PaneScreensProvider>
			);
	}
}

/** The pane over the session's held `Terminals` (see the file's head). */
const Pane = memo(function Pane({
	session,
	terminals,
	rows,
	action,
	route,
}: {
	readonly session: SessionId;
	readonly terminals: PaneTerminals;
	readonly rows: readonly TerminalRow[];
	readonly action: Action;
	readonly route: ViewRoute<TerminalId | undefined>;
}) {
	const { t } = useMessages(messages);
	const where = useSessionWhere(session);
	const machinesHold = useMachines(session);
	const machines = machinesHold.kind === "ready" ? machinesHold.rows : undefined;
	const narrow = useNarrowViewport();
	const body = useRef<HTMLDivElement>(null);
	const named = route.value === undefined ? undefined : rows.find((row) => row.terminal === route.value);
	const shown = named ?? shownOf(rows);
	const { controls, error, busy, answered } = usePaneControls({
		session,
		terminals,
		action,
		route,
		body,
		where,
		machines,
	});
	const connection = useViewConnection();
	const listed = shown === undefined ? undefined : { controls, rows, shown };
	// The terminal a Kill found busy, as the list has it now: the question goes with it.
	const asked = busy === undefined ? undefined : rows.find((row) => row.terminal === busy.terminal);
	return (
		<section className={styles.pane} data-narrow={narrow ? "" : undefined} data-terminals-pane="">
			{narrow && listed !== undefined ? <Switcher {...listed} /> : null}
			<div className={styles.work}>
				<div className={styles.main}>
					<ErrorLine text={error} />
					{/* An address (an earlier tool card's link) naming a terminal no longer listed: said, not stood in for. */}
					<ErrorLine text={route.value !== undefined && named === undefined ? t("noTerminal") : undefined} />
					{/* Where the session works can't be looked up: no New, and why. */}
					<ErrorLine failure={where.kind === "failed" ? where.failure : undefined} />
					<div className={styles.body} ref={body}>
						{shown === undefined ? (
							<EmptyPane controls={controls} />
						) : (
							<TerminalView
								key={shown.terminal}
								onState={connection.tell}
								run={shown.run}
								terminal={shown.terminal}
								terminals={terminals}
							/>
						)}
					</div>
				</div>
				{!narrow && listed !== undefined ? <TerminalList {...listed} /> : null}
			</div>
			{shown === undefined ? null : <TerminalFooter connection={connection} controls={controls} row={shown} />}
			{busy === undefined || asked === undefined ? null : (
				<ConfirmSheet
					act={t("killAct")}
					data={{ "data-terminals-busy": asked.terminal }}
					onClose={answered}
					onConfirm={(ctx) => terminals.close({ terminal: asked.terminal, force: true }, ctx)}
					text={busy.program === "" ? t("killUnknown") : t("killText", busy.program)}
					title={t("killTitle", asked.number)}
				/>
			)}
		</section>
	);
});

/** The terminal the pane shows when the route names none listed: the newest running, else the newest. */
function shownOf(rows: readonly TerminalRow[]): TerminalRow | undefined {
	return rows.findLast((row) => row.run.kind === "running") ?? rows.at(-1);
}
