// A machine's terminals in its Settings (the part every machine kind's Settings part ends with, `MachineSettingsParts`):
// this Pi's kept terminals on the machine as `MachineTerminals { workspace, machine }` lists them, in two groups. In
// sessions: each with its session (a link to it while it is a workspace). Not in a session: terminals that outlived
// their session (archived or removed while the machine was away, or their row lost), found here so none runs unseen.
// Each row: its number and name, then where it opened and since when, or how it ended; Kill unless read only, asking
// first. Nothing for a person the object doesn't admit (no Use on the machine), or while it loads.

import { Button, Link } from "@earendil-works/elanor-react";
import { formatTime, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import {
	ConfirmSheet,
	RowHeading,
	RowList,
	RowNote,
	targetPath,
	useHeldOutcome,
	useLinkHref,
	useLive,
	useMessages,
	useNarrowViewport,
	usePathRows,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import type { MachineSettingsPartProps } from "@earendil-works/p4/v1/web/environments";
import { useState } from "react";
import { type KeptOwnerRow, type MachineTerminalRow, MachineTerminals } from "./contract.ts";
import { useFolderWords } from "./location-words.ts";
import styles from "./machine-terminals.module.css";
import { messages } from "./messages.ts";

/** What the part's hold follows: the machine's list, in its first answer. */
const FOLLOW = ["terminals"] as const;

/** The part (see the file's head). */
export function MachineTerminalsPart({ workspace, machine, readOnly }: MachineSettingsPartProps) {
	const { t } = useMessages(messages);
	const held = useHeldOutcome(MachineTerminals, { workspace, machine }, { follow: FOLLOW });
	const terminals = useLive(held.kind === "held" ? held.ref : undefined);
	const rows = useWatch(terminals?.terminals);
	const [asking, setAsking] = useState<MachineTerminalRow>();
	if (terminals === undefined || rows === undefined) return null;
	const kill = readOnly ? undefined : setAsking;
	const group = (owner: KeptOwnerRow["kind"], heading: string) => {
		const shown = rows.filter((row) => row.owner.kind === owner);
		return shown.length === 0 ? null : (
			<>
				<RowHeading>{heading}</RowHeading>
				<RowList data={{ "data-terminals-kept-group": owner }}>
					{shown.map((row) => (
						<KeptRow key={row.kept} machine={machine} onKill={kill} row={row} workspace={workspace} />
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
					onConfirm={(ctx) => terminals.kill({ kept: asking.kept }, ctx)}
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

/** One kept terminal: its label, then its session, folder and time; Kill with `onKill`. */
function KeptRow({
	workspace,
	machine,
	row,
	onKill,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly row: MachineTerminalRow;
	readonly onKill: ((row: MachineTerminalRow) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const folder = useFolderWords(workspace, row.folder === undefined ? undefined : { machine, folder: row.folder });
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

/** A kept terminal's session: a link to it while it is a workspace, else its name (or that it can't be seen). */
function SessionName({ owner }: { readonly owner: Extract<KeptOwnerRow, { readonly kind: "session" }> }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const target = { kind: "workspace", workspace: owner.session } as const;
	const path = usePathRows(owner.live ? target : undefined);
	const name = owner.name === "" ? t("keptHiddenSession") : owner.name;
	if (!owner.live) return <>{t("keptArchived", name)}</>;
	if (path.kind !== "ready") return <>{name}</>;
	const workspaces = path.rows.map((row) => row.workspace);
	return (
		<Link data-terminals-kept-session={owner.session} href={href(targetPath(workspaces, target))} variant="inherit">
			{name}
		</Link>
	);
}
