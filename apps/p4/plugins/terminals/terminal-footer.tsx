// The status line across the foot of the Terminals pane, small and muted, its items apart by middle dots: where the
// shown terminal runs (machine and short folder, the whole path as its tooltip), its state (running, connecting, the
// machine out of reach, or how its program ended), and once it ended Start again here (a small link-style button: a new
// terminal where it ran, in its place). `TerminalFooter` reads its terminal's reachability of the screens
// (`useReachable`), rendering at each screen update; the line itself (`FooterLine`) is a memo component reading whether
// the view is connected (`useConnectionOf`): an update of another's screen, or of this one's output, draws nothing.

import { Button, Text } from "@earendil-works/elanor-react";
import { useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { memo } from "react";
import { useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import type { TerminalRow } from "./own.ts";
import styles from "./pane.module.css";
import type { PaneControls } from "./pane-controls.ts";
import { useReachable } from "./pane-screens.ts";
import { useConnectionOf, type ViewConnection } from "./view-connection.ts";

/** What the footer says: the pane's actions, the shown terminal and its view's connection. */
export type TerminalFooterProps = {
	readonly controls: PaneControls;
	readonly row: TerminalRow;
	readonly connection: ViewConnection;
};

/** The footer (see the file's head): its terminal's reachability read from the screens, drawn by `FooterLine`. */
export function TerminalFooter(props: TerminalFooterProps) {
	return <FooterLine {...props} reachable={useReachable(props.row.terminal)} />;
}

/** The footer's line (see the file's head). */
const FooterLine = memo(function FooterLine({
	controls,
	row,
	connection,
	reachable,
}: TerminalFooterProps & { readonly reachable: boolean }) {
	const { t } = useMessages(messages);
	const told = useConnectionOf(connection, row.terminal);
	const narrow = useNarrowViewport();
	const where = useLocationWords(controls.session, row.location, controls.machines);
	const { run } = row;
	const state =
		run.kind === "ended"
			? run.exitCode === null
				? t("exitedUnknown")
				: t("exited", run.exitCode)
			: !reachable
				? t("unreachable")
				: told === "failed"
					? t("cantShow")
					: told === "connected"
						? t("running")
						: t("connecting");
	return (
		<div className={styles.footer} data-terminals-footer={row.terminal}>
			{where === undefined ? null : (
				<>
					<Text className={styles.where} data-terminals-where="" title={where.full}>
						{where.text}
					</Text>
					<Separator />
				</>
			)}
			<Text
				className={styles.state}
				data-terminals-exit={run.kind === "ended" ? "" : undefined}
				data-terminals-state=""
				role="status"
			>
				{state}
			</Text>
			{run.kind === "ended" ? (
				<>
					<Separator />
					<Button
						className={styles.again}
						data-narrow={narrow ? "" : undefined}
						data-terminals-again=""
						density="compact"
						disabled={controls.pending}
						hierarchy="tertiary"
						onClick={() => controls.again(row)}
					>
						{t("startAgain")}
					</Button>
				</>
			) : null}
		</div>
	);
});

/** The status line's middle dot between two of its items. */
function Separator() {
	return (
		<span aria-hidden className={styles.separator}>
			·
		</span>
	);
}
