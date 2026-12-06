// `WhatIsHere` (target §18): the things linked in a workspace, then the things coming down from above (each with its
// Hide switch for a Hide holder, the hidden ones folded under "Hidden"), the workspace's default "Show things from
// above" for a Hide holder, and Add (the add dialog) where Make or Link is held. One list per part, the management
// listing (`useManagedThings`: bare rows for Hide, Link and Manage ticks holders, a non-holder gets the plain rows),
// whole, sorted by name on the page (`compareNames`), no counts. A row's name opens it through the view host; a bare
// row opens its Share dialog for a Manage ticks holder and nothing for anyone else; a fixed thing's row shows a lock.

import { Button, SelectionControlAndLabel, Switch } from "@earendil-works/elanor-react";
import { type ManagedRow, type ThingId, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	AddIcon,
	AddThing,
	compareNames,
	DescriptionIcon,
	FromLabel,
	type ListKind,
	LockIcon,
	ManageDialog,
	useAction,
	useManagedThings,
	useMessages,
	useNames,
	useNarrowViewport,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { FoldedRows } from "./folded-rows.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { ThingPages } from "./thing-page.ts";
import { useOpenThing } from "./use-view-order.ts";

/** What is here in `workspace`, narrowed to `of` when given. */
export function WhatIsHere({ workspace, kind }: { readonly workspace: WorkspaceId; readonly kind?: ListKind }) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const hide = ws && withTicks(ws, "hide");
	const manages = ws !== undefined && withTicks(ws, "manageTicks") !== undefined;
	const mayAdd =
		(makes !== undefined && makes.length > 0) || (ws !== undefined && withTicks(ws, "link") !== undefined);
	const here = useManagedThings(workspace, { kind, from: "here" });
	const above = useManagedThings(workspace, { kind, from: "above" });
	const action = useAction();
	const [adding, setAdding] = useState(false);
	const [sharing, setSharing] = useState<ThingId | undefined>(undefined);
	// Once for the section, not per row: each registry read is a subscription of its own.
	const openThing = useOpenThing();
	const pages = useRegistry(ThingPages);
	const names = useNames();
	const rowOf = (row: ManagedRow) => (
		<ThingRow
			key={row.thing}
			Icon={pages?.get(row.kind)?.value.Icon ?? DescriptionIcon}
			name={names.thing(row.kind, row.name)}
			narrow={narrow}
			onHide={
				hide === undefined || row.from === null
					? undefined
					: (shown) => action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))
			}
			onOpen={() => openThing(workspace, row.thing, row)}
			onShare={manages ? () => setSharing(row.thing) : undefined}
			row={row}
		/>
	);
	return (
		<section
			className={styles.part}
			data-narrow={narrow ? "" : undefined}
			// Set once the workspace's reference and its `makes` are in: what the switches and Add are offered from.
			data-things-held={info === undefined || makes === undefined ? undefined : ""}
			data-things-what-is-here={workspace}
		>
			<div className={styles.head}>
				{hide !== undefined && info?.present === true ? (
					<SelectionControlAndLabel
						control={
							<Switch.Root
								checked={info.showsThings}
								data-things-shows-things=""
								onCheckedChange={(shown) => action.run((ctx) => hide.setShowsThings({ shown }, ctx))}
							>
								<Switch.Thumb />
							</Switch.Root>
						}
					>
						{t("showsThings")}
					</SelectionControlAndLabel>
				) : null}
				{mayAdd ? (
					<Button data-things-add="" hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
						{t("add")}
					</Button>
				) : null}
			</div>
			<ActionError text={action.error} />
			<FoldedRows
				empty={t("nothingHere")}
				hidden={isHidden}
				hold={here}
				marker="here"
				order={compareNames}
				render={rowOf}
			/>
			<FoldedRows
				empty={undefined}
				hidden={isHidden}
				hold={above}
				marker="above"
				order={compareNames}
				render={rowOf}
			/>
			{adding ? (
				<AddThing
					kind={kind}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={workspace}
				/>
			) : null}
			{sharing === undefined ? null : (
				<ManageDialog onClose={() => setSharing(undefined)} part="share" thing={sharing} workspace={workspace} />
			)}
		</section>
	);
}

/**
 * One thing's row: its kind's icon, its name (opening it, `onOpen`; or a bare row's Share dialog for a Manage
 * ticks holder), a lock on a fixed thing (part of its workspace for good: no Remove, Delete or Move), where it comes
 * from, and its Hide switch where it comes from above and the reader holds Hide.
 */
function ThingRow({
	row,
	Icon,
	name,
	narrow,
	onOpen,
	onHide,
	onShare,
}: {
	readonly row: ManagedRow;
	readonly Icon: ComponentType;
	/** Its name as the reader sees it. */
	readonly name: string;
	readonly narrow: boolean;
	readonly onOpen: () => void;
	readonly onHide: ((shown: boolean) => void) | undefined;
	readonly onShare: (() => void) | undefined;
}) {
	const { t } = useMessages(page);
	const open = !row.available ? undefined : row.letIn ? onOpen : onShare;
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
			{row.letIn ? null : <span className={styles.from}>{t("notLetIn")}</span>}
			{row.available ? null : <span className={styles.from}>{t("notAvailable")}</span>}
			{row.from === null ? null : <FromLabel from={row.from} />}
			{onHide === undefined ? null : (
				<Switch.Root
					aria-label={t("shownHere")}
					checked={!row.hidden}
					data-things-hide={row.thing}
					onCheckedChange={onHide}
				>
					<Switch.Thumb />
				</Switch.Root>
			)}
		</li>
	);
}

/** Whether a row is hidden here (folded under "Hidden"). */
const isHidden = (row: ManagedRow) => row.hidden;
