// A machine's terminals in its Settings (the part every machine kind's Settings part ends with, `MachineSettingsParts`):
// this Pi's kept terminals on the machine as `MachineTerminals { workspace, machine }` lists them, in two groups. In
// sessions: each with its session (opening it while it is a workspace the reader sees). Not in a session: terminals that outlived
// their session (archived or removed while the machine was away, or their row lost), found here so none runs unseen.
// Each row: its number and name, then where it opened and since when, or how it ended; Kill unless read only, asking
// first. Nothing for a person the object doesn't admit (no Use on the machine), or while it loads; a failed hold says
// why. The machine's home (for the folders' words) is held once for all rows.

import { Button, Link } from "@earendil-works/elanor-react";
import { type FolderPath, formatTime } from "@earendil-works/p4/v1";
import {
	ConfirmSheet,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	useHeld,
	useLinks,
	useMessages,
	useNarrowViewport,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import type { MachineSettingsPartProps } from "@earendil-works/p4/v1/web/environments";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { useState } from "react";
import { folderWords, useHome } from "./location-words.ts";
import styles from "./machine-terminals.module.css";
import { messages } from "./messages.ts";
import { type KeptOwnerRow, type MachineTerminalRow, MachineTerminals } from "./own.ts";

/** What the part reads: the machine's list, in its hold's first answer. */
const READ = ["terminals"] as const;

/** The part (see the file's head). */
export function MachineTerminalsPart({ workspace, machine, readOnly }: MachineSettingsPartProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(MachineTerminals, { workspace, machine }, READ);
	const [asking, setAsking] = useState<MachineTerminalRow>();
	const rows = hold.kind === "ready" ? hold.held.data.terminals : undefined;
	// One home for every row's folder, asked only while one has a folder.
	const home = useHome(workspace, rows?.some((row) => row.folder !== undefined) === true ? machine : undefined);
	if (hold.kind === "failed")
		return (
			<div data-terminals-machine="">
				<RowHeading>{t("terminals")}</RowHeading>
				<ErrorLine text={hold.error} />
			</div>
		);
	if (hold.kind !== "ready" || rows === undefined) return null;
	const { kill: killKept } = hold.held.plain;
	const kill = readOnly ? undefined : setAsking;
	const group = (owner: KeptOwnerRow["kind"], heading: string) => {
		const shown = rows.filter((row) => row.owner.kind === owner);
		return shown.length === 0 ? null : (
			<>
				<RowHeading>{heading}</RowHeading>
				<RowList data={{ "data-terminals-kept-group": owner }}>
					{shown.map((row) => (
						<KeptRow home={home} key={row.kept} onKill={kill} row={row} />
					))}
				</RowList>
			</>
		);
	};
	return (
		<div data-terminals-machine="">
			{rows.length === 0 ? (
				<>
					<RowHeading>{t("terminals")}</RowHeading>
					<RowNote data={{ "data-terminals-kept-none": "" }}>{t("noKept")}</RowNote>
				</>
			) : null}
			{group("session", t("keptInSessions"))}
			{group("lost", t("keptLost"))}
			{asking === undefined ? null : (
				<ConfirmSheet
					act={t("killAct")}
					data={{ "data-terminals-kept-confirm": asking.kept }}
					onClose={() => setAsking(undefined)}
					onConfirm={(ctx) => killKept({ kept: asking.kept }, ctx)}
					text={
						asking.owner.kind === "session" && asking.owner.name !== ""
							? t("killKeptSession", asking.owner.name)
							: t("killKeptText")
					}
					title={t("killKeptTitle")}
				/>
			)}
		</div>
	);
}

/** One kept terminal: its label, then its session, folder (below the machine's `home`) and time; Kill with `onKill`. */
function KeptRow({
	home,
	row,
	onKill,
}: {
	readonly home: FolderPath | undefined;
	readonly row: MachineTerminalRow;
	readonly onKill: ((row: MachineTerminalRow) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const folder = row.folder === undefined ? undefined : folderWords(row.folder, home);
	const name =
		row.number === undefined
			? row.name === ""
				? t("keptUnnamed")
				: row.name
			: row.name === ""
				? t("untitled", row.number)
				: t("numbered", row.name, row.number);
	const state = row.exitCode === null ? t("keptSince", formatTime(row.startedAt)) : t("exitedShort", row.exitCode);
	return (
		<ValueRow
			control={
				onKill === undefined ? undefined : (
					<Button
						{...PANE_OPENS}
						className={styles.kill}
						data-narrow={narrow ? "" : undefined}
						data-terminals-kept-kill={row.kept}
						hierarchy="secondary"
						onClick={() => onKill(row)}
						semantic="negative"
					>
						{t("killAct")}
					</Button>
				)
			}
			data={{ "data-terminals-kept": row.kept }}
			label={
				<span className={styles.lines}>
					<span>{name}</span>
					<span className={styles.line} title={folder?.full}>
						{row.owner.kind === "session" ? (
							<>
								<SessionName owner={row.owner} />
								{" · "}
							</>
						) : null}
						{folder === undefined ? state : t("keptWhere", folder.text, state)}
					</span>
				</span>
			}
		/>
	);
}

/**
 * A kept terminal's session: while it is a workspace the reader sees, a link to it in the app drawing the page (its
 * arrival address, by id: the list reads nothing while it renders), else its name: that it can't be seen (no link to
 * offer: it would be refused), or that it is archived.
 */
function SessionName({ owner }: { readonly owner: Extract<KeptOwnerRow, { readonly kind: "session" }> }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	if (owner.name === "") return <>{owner.live ? t("keptHiddenSession") : t("keptArchived", t("keptHiddenSession"))}</>;
	if (!owner.live) return <>{t("keptArchived", owner.name)}</>;
	return (
		<Link
			data-terminals-kept-session={owner.session}
			href={links.href({ kind: "workspace", workspace: owner.session })}
		>
			{owner.name}
		</Link>
	);
}
