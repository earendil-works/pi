// The status line across the foot of the Terminals pane: where the shown terminal runs, its state, Start again here and
// Fit to window (while the terminal's size isn't the view's box) for a person who may use its machine, or that they
// may only watch it; with no terminal shown, where New opens (`OpensFooter`, only where it may). Only `TerminalFooter`
// renders at each screen update; the line itself (`FooterLine`) is a memo component, so an update of another's screen,
// or of this one's output, draws nothing.

import { Button, Text } from "@earendil-works/elanor-react";
import { useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { memo } from "react";
import { useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import { useHereWords } from "./new-terminal.tsx";
import type { TerminalRow } from "./own.ts";
import styles from "./pane.module.css";
import { accessTo, opensHere, type PaneControls } from "./pane-controls.ts";
import { useReachable } from "./pane-screens.ts";
import { useConnectionOf, useFitOf, type ViewConnection } from "./view-connection.ts";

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
	const fit = useFitOf(connection, row.terminal);
	const narrow = useNarrowViewport();
	const where = useLocationWords(controls.session, row.location, controls.machines);
	const { run } = row;
	const access = accessTo(controls, row.location.machine);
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
		<div className={styles.footer} data-narrow={narrow ? "" : undefined} data-terminals-footer={row.terminal}>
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
			{access === "read" ? (
				<>
					<Separator />
					<Text className={styles.state} data-terminals-watching="" title={t("watchingWhy")}>
						{t("watching")}
					</Text>
				</>
			) : null}
			{run.kind === "ended" && access === "use" ? (
				<>
					<Separator />
					<Button
						className={styles.action}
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
			{run.kind === "running" && fit !== undefined ? (
				<>
					<Separator />
					<Button
						className={styles.action}
						data-narrow={narrow ? "" : undefined}
						data-terminals-fit=""
						density="compact"
						hierarchy="tertiary"
						onClick={fit}
						title={t("fitTitle")}
					>
						{t("fit")}
					</Button>
				</>
			) : null}
		</div>
	);
});

/** The footer while no terminal shows: where New opens (none while unknown, or where the session works nowhere). */
export function OpensFooter({ controls }: { readonly controls: PaneControls }) {
	const { t } = useMessages(messages);
	const here = useHereWords(controls);
	return here === undefined || !opensHere(controls) ? null : (
		<div className={styles.footer} data-terminals-opens-footer="">
			<Text className={styles.where} data-terminals-opens-at="" title={here.full}>
				{t("opensAt", here.text)}
			</Text>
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
