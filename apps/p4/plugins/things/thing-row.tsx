// `ThingRow` (target §14, §18): one thing as a things list shows it, a managed row too: its kind's icon, its name
// opening it (its view, or for a row the reader isn't let in on but manages, its Settings face with exactly their
// actions: never a "no access" mark), a lock on a fixed thing, "Not available" for a kind whose plugin is gone, where it
// comes from, then what the list adds (`actions`: switches, Rename, Move, Remove). What is here and the coding app's
// lists draw their rows with it; their sections are theirs.

import { Button } from "@earendil-works/elanor-react";
import type { ManagedRow } from "@earendil-works/p4/v1";
import { FromLabel, LockIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/**
 * One thing's row: its kind's icon, its name (opening it, `onOpen`: its view, or a bare row's Settings), a lock on a
 * fixed thing (part of its workspace for good: no Remove or Move), where it comes from, then the list's `actions`.
 */
export function ThingRow({
	row,
	Icon,
	name,
	narrow,
	onOpen,
	actions,
}: {
	readonly row: ManagedRow;
	readonly Icon: ComponentType;
	/** Its name as the reader sees it. */
	readonly name: string;
	readonly narrow: boolean;
	readonly onOpen: () => void;
	/** What the list puts after the row's facts: its switches and actions (a Hide switch, Rename, Move, Remove). */
	readonly actions?: ReactNode;
}) {
	const { t } = useMessages(page);
	const open = row.available ? onOpen : undefined;
	return (
		<li
			className={styles.row}
			data-narrow={narrow ? "" : undefined}
			data-things-row={row.thing}
			data-things-bare={row.letIn ? undefined : ""}
			data-things-hidden={row.hidden ? "" : undefined}
		>
			<Icon />
			<span className={styles.name}>
				{open === undefined ? (
					<span className={row.available ? undefined : styles.faded}>{name}</span>
				) : (
					<Button data-things-open={row.thing} density="compact" hierarchy="tertiary" onClick={open}>
						{name}
					</Button>
				)}
			</span>
			{row.fixed ? (
				<LockIcon
					aria-label={t("fixed")}
					className={styles.lock}
					data-things-fixed={row.thing}
					role="img"
					size={16}
				/>
			) : null}
			{row.available ? null : <span className={styles.from}>{t("notAvailable")}</span>}
			{row.from === null ? null : <FromLabel from={row.from} />}
			{actions}
		</li>
	);
}
