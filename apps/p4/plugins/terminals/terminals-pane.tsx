// The Terminals pane, a side entry of a session view (`SessionParts`, opening under the transcript): the shown terminal
// fills it, live (`terminal-view.tsx`), its piece naming it, else the newest running one. On a desktop the session's
// terminals are a narrow list on the pane's right edge (`terminal-list.tsx`: New at its top, each row with its status
// and ×), on a phone a switcher at its top (`terminal-switcher.tsx`); across the pane's foot a status line says where
// the shown terminal runs and how it is (`terminal-footer.tsx`), with Start again here once it ended. A new terminal opens sized to the pane, in
// the page's light or dark, and shows (a step); a switch is a step too, so Back returns to the terminal shown before.
// Kill asks first while a job runs in front of the shell (`ConfirmSheet`, its own history entry); an ended terminal
// keeps its screen until removed. No terminal: one New (`empty-pane.tsx`). The pane says when the session works nowhere,
// and shows a refused hold's or an action's refusal.

import { Text } from "@earendil-works/elanor-react";
import type { ConnectionState, Reference, SessionId } from "@earendil-works/p4/v1";
import {
	ConfirmSheet,
	ErrorLine,
	useErrorText,
	useHeldOutcome,
	useLive,
	useMessages,
	useNarrowViewport,
	useRefState,
	useWatch,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import type { SidePartProps } from "@earendil-works/p4/v1/web/transcript";
import { useRef, useState } from "react";
import type { TerminalId } from "./contract.ts";
import { EmptyPane } from "./empty-pane.tsx";
import { messages } from "./messages.ts";
import { type TerminalRow, Terminals } from "./own.ts";
import styles from "./pane.module.css";
import { usePaneControls } from "./pane-controls.ts";
import { useSessionWhere } from "./session-location.ts";
import { TerminalFooter } from "./terminal-footer.tsx";
import { TerminalList } from "./terminal-list.tsx";
import { Switcher } from "./terminal-switcher.tsx";
import { TerminalView } from "./terminal-view.tsx";
import { useUnseen } from "./unseen.ts";

/** The pane for session `session` at its route's terminal (none: the newest running). */
export function TerminalsPane({ session, route }: SidePartProps<TerminalId | undefined>) {
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return <SessionTerminals key={session} route={route} session={session} />;
}

/** What the pane's hold follows: the list and the running terminals' screens, in its first answer. */
const FOLLOW = ["terminals", "screens"] as const;

/** The pane of one session: its `Terminals`, or why it can't be held. */
function SessionTerminals({
	session,
	route,
}: {
	readonly session: SessionId;
	readonly route: ViewRoute<TerminalId | undefined>;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const held = useHeldOutcome(Terminals, { session }, { follow: FOLLOW });
	const ref = held.kind === "held" ? held.ref : undefined;
	const state = useRefState(ref);
	const terminals = useLive(ref);
	const refusal =
		held.kind === "refused"
			? held.error
			: state?.kind === "ended"
				? state.error
				: state?.kind === "failed" && (state.cause.kind === "denied" || state.cause.kind === "broken")
					? state.cause.error
					: undefined;
	if (refusal !== undefined)
		return (
			<Text className={styles.error} data-terminals-refused="" role="alert">
				{errorText(refusal)}
			</Text>
		);
	if (terminals === undefined) return <Text className={styles.faded}>{t("loading")}</Text>;
	return <Pane route={route} session={session} terminals={terminals} />;
}

/** No terminal listed (yet). */
const NO_ROWS: readonly TerminalRow[] = [];

/** The pane over the session's held `Terminals` (see the file's head). */
function Pane({
	session,
	terminals,
	route,
}: {
	readonly session: SessionId;
	readonly terminals: Reference<typeof Terminals>;
	readonly route: ViewRoute<TerminalId | undefined>;
}) {
	const { t } = useMessages(messages);
	const list = useWatch(terminals.terminals);
	const screens = useWatch(terminals.screens);
	const where = useSessionWhere(session);
	const machines = useMachines(session);
	const narrow = useNarrowViewport();
	const body = useRef<HTMLDivElement>(null);
	const rows = list?.rows ?? NO_ROWS;
	const shown = shownOf(rows, route.value);
	const unseen = useUnseen(rows, screens, shown?.terminal);
	const { controls, error, busy, answered } = usePaneControls({ session, terminals, route, body, where, machines });
	const [connection, setConnection] = useState<{ readonly terminal: TerminalId; readonly state: ConnectionState }>();
	if (list === undefined) return <Text className={styles.faded}>{t("loading")}</Text>;
	const screen = shown === undefined ? undefined : screens?.find((each) => each.terminal === shown.terminal);
	const listed = shown === undefined ? undefined : { controls, rows, screens, shown, unseen };
	return (
		<section className={styles.pane} data-narrow={narrow ? "" : undefined} data-terminals-pane="">
			{narrow && listed !== undefined ? <Switcher {...listed} /> : null}
			<div className={styles.work}>
				<div className={styles.main}>
					<ErrorLine text={error} />
					<div className={styles.body} ref={body}>
						{shown === undefined ? (
							<EmptyPane controls={controls} />
						) : (
							<TerminalView
								key={shown.terminal}
								onState={(state) => setConnection({ terminal: shown.terminal, state })}
								run={shown.run}
								terminal={shown.terminal}
								terminals={terminals}
							/>
						)}
					</div>
				</div>
				{!narrow && listed !== undefined ? <TerminalList {...listed} /> : null}
			</div>
			{shown === undefined ? null : (
				<TerminalFooter
					connection={connection?.terminal === shown.terminal ? connection.state : "connecting"}
					controls={controls}
					reachable={screen?.reachable ?? true}
					row={shown}
				/>
			)}
			{busy === undefined ? null : (
				<ConfirmSheet
					act={t("killAct")}
					data={{ "data-terminals-busy": busy.row.terminal }}
					onClose={answered}
					onConfirm={(ctx) => terminals.close({ terminal: busy.row.terminal, force: true }, ctx)}
					text={busy.program === "" ? t("killUnknown") : t("killText", busy.program)}
					title={t("killTitle", busy.row.number)}
				/>
			)}
		</section>
	);
}

/** The terminal the pane shows: the one `wanted` names while it is listed, else the newest running, else the newest. */
function shownOf(rows: readonly TerminalRow[], wanted: TerminalId | undefined): TerminalRow | undefined {
	return (
		rows.find((row) => row.terminal === wanted) ?? rows.findLast((row) => row.run.kind === "running") ?? rows.at(-1)
	);
}
