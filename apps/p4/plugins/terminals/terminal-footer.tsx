// The status line across the foot of the Terminals pane, small and muted, its items apart by middle dots: where the
// shown terminal runs (machine and short folder, the whole path as its tooltip), its state (running, connecting, the
// machine out of reach, or how its program ended), and once it ended Start again here (a small link-style button: a new
// terminal where it ran, in its place).

import { Button, Text } from "@earendil-works/elanor-react";
import type { ConnectionState } from "@earendil-works/p4/v1";
import { useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import type { TerminalRow } from "./contract.ts";
import { useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import styles from "./pane.module.css";
import type { PaneControls } from "./pane-controls.ts";

/** What the footer says: the pane's actions, the shown terminal, its view's connection, whether its machine answers. */
export type TerminalFooterProps = {
	readonly controls: PaneControls;
	readonly row: TerminalRow;
	readonly connection: ConnectionState;
	readonly reachable: boolean;
};

/** The footer (see the file's head). */
export function TerminalFooter({ controls, row, connection, reachable }: TerminalFooterProps) {
	const { t } = useMessages(messages);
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
				: connection === "connected"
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
}

/** The status line's middle dot between two of its items. */
function Separator() {
	return (
		<span aria-hidden className={styles.separator}>
			·
		</span>
	);
}
