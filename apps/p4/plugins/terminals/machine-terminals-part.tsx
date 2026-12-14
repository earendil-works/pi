// A machine's terminals in its Settings (the part every machine kind's Settings part ends with, `MachineSettingsParts`):
// this Pi's kept terminals on the machine as `MachineTerminals { workspace, machine }` lists them, in two groups. In
// sessions: each with its session (opening it while it is a workspace the reader sees). Not in a session: terminals that outlived
// their session (archived or removed while the machine was away, or their row lost), found here so none runs unseen.
// Each row: its number and name, then where it opened and since when, or how it ended; Kill unless read only, asking
// first (the question names the row as the list has it now, and goes once the row does). Nothing for a person the
// object doesn't admit (no Use on the machine), or while it loads; a failed hold (a failed read of the machine) says
// why. The machine's home (for the folders' words) is held once for all rows; the sessions' names, as the reader may see
// them, through `useTargetNames`.

import { Button, Link } from "@earendil-works/elanor-react";
import { type FolderPath, formatTime, type SessionId } from "@earendil-works/p4/v1";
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
	useTargetNames,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import type { MachineSettingsPartProps } from "@earendil-works/p4/v1/web/environments";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { memo, useMemo, useState } from "react";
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
	// The kept terminal whose Kill is asked about, by id: the question names it as the list has it now, and goes with it.
	const [asking, setAsking] = useState<string>();
	const rows = hold.kind === "ready" ? hold.held.data.terminals.rows : NO_ROWS;
	// One home for every row's folder, asked only while one has a folder.
	const home = useHome(workspace, rows.some((row) => row.folder !== undefined) ? machine : undefined);
	const sessions = useMemo(() => sessionsOf(rows), [rows]);
	const names = useTargetNames({ workspaces: sessions });
	if (hold.kind === "failed")
		return (
			<div data-terminals-machine="">
				<RowHeading>{t("terminals")}</RowHeading>
				<ErrorLine text={hold.error} />
			</div>
		);
	if (hold.kind !== "ready") return null;
	const { kill: killKept } = hold.held.plain;
	const kill = readOnly ? undefined : setAsking;
	// Asked about only while it is listed and the reader may kill.
	const asked = kill === undefined ? undefined : rows.find((row) => row.kept === asking);
	const nameOf = (owner: KeptOwnerRow) =>
		owner.kind === "session" ? names.workspaces.get(owner.session)?.name : undefined;
	const group = (owner: KeptOwnerRow["kind"], heading: string) => {
		const shown = rows.filter((row) => row.owner.kind === owner);
		return shown.length === 0 ? null : (
			<>
				<RowHeading>{heading}</RowHeading>
				<RowList data={{ "data-terminals-kept-group": owner }}>
					{shown.map((row) => (
						<KeptRow home={home} key={row.kept} onKill={kill} row={row} session={nameOf(row.owner)} />
					))}
				</RowList>
			</>
		);
	};
	const askedName = asked === undefined ? undefined : nameOf(asked.owner);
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
			{asked === undefined ? null : (
				<ConfirmSheet
					act={t("killAct")}
					data={{ "data-terminals-kept-confirm": asked.kept }}
					onClose={() => setAsking(undefined)}
					onConfirm={(ctx) => killKept({ kept: asked.kept }, ctx)}
					text={askedName === undefined ? t("killKeptText") : t("killKeptSession", askedName)}
					title={t("killKeptTitle")}
				/>
			)}
		</div>
	);
}

/** No kept terminals listed. */
const NO_ROWS: readonly MachineTerminalRow[] = [];

/** The sessions owning `rows`, each once. */
function sessionsOf(rows: readonly MachineTerminalRow[]): readonly SessionId[] {
	const sessions = new Set<SessionId>();
	for (const { owner } of rows) if (owner.kind === "session") sessions.add(owner.session);
	return [...sessions];
}

/**
 * One kept terminal: its label, then its session (named `session` as the reader may see it), folder (below the
 * machine's `home`) and time; Kill with `onKill` (its id).
 */
const KeptRow = memo(function KeptRow({
	home,
	row,
	session,
	onKill,
}: {
	readonly home: FolderPath | undefined;
	readonly row: MachineTerminalRow;
	readonly session: string | undefined;
	readonly onKill: ((kept: string) => void) | undefined;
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
						onClick={() => onKill(row.kept)}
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
								<SessionName name={session} owner={row.owner} />
								{" · "}
							</>
						) : null}
						{folder === undefined ? state : t("keptWhere", folder.text, state)}
					</span>
				</span>
			}
		/>
	);
});

/**
 * A kept terminal's session: while it is a workspace the reader sees (`name`, as they may see it), a link to it in the
 * app drawing the page (its arrival address, by id: the list reads nothing while it renders), else that it can't be
 * seen (no link to offer: it would be refused), or that it is archived.
 */
function SessionName({
	owner,
	name,
}: {
	readonly owner: Extract<KeptOwnerRow, { readonly kind: "session" }>;
	readonly name: string | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	if (name === undefined || !owner.live)
		return <>{owner.live ? t("keptHiddenSession") : t("keptArchived", t("keptHiddenSession"))}</>;
	return (
		<Link
			data-terminals-kept-session={owner.session}
			href={links.href({ kind: "workspace", workspace: owner.session })}
		>
			{name}
		</Link>
	);
}
