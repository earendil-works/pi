// `WhatIsHere` (target §18): the things linked in a workspace, then the things coming down from above (each with its
// Hide switch for a Hide holder, the hidden ones folded under "Hidden"), the workspace's default "Show things from
// above" for a Hide holder, and Add (the add dialog) where Make or Link is held. One list per part, the management
// listing (`useManagedThings`: bare rows for Hide, Link and Manage ticks holders, a non-holder gets the plain rows),
// paged with "More", no counts. A row's name opens it through the view host; a bare row opens its Share dialog for a
// Manage ticks holder and nothing for anyone else (U71).

import { Button, Collapsible, SelectionControlAndLabel, Stack, Switch } from "@earendil-works/elanor-react";
import { type ManagedRow, withTicks } from "@earendil-works/p4/v1";
import {
	AddIcon,
	AddThing,
	ChevronRightIcon,
	DescriptionIcon,
	FromLabel,
	type ListHold,
	type ListOf,
	ManageDialog,
	useAction,
	useManagedThings,
	useMessages,
	useNames,
	useRegistry,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useRef, useState } from "react";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { ThingPages } from "./thing-page.ts";
import { useNarrow } from "./use-narrow.ts";

/** What is here in `workspace`, narrowed to `of` when given. */
export function WhatIsHere({ workspace, of }: { readonly workspace: string; readonly of?: ListOf }) {
	const { t } = useMessages(page);
	const box = useRef<HTMLElement>(null);
	const narrow = useNarrow(box);
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const hide = ws && withTicks(ws, "hide");
	const manages = ws !== undefined && withTicks(ws, "manageTicks") !== undefined;
	const mayAdd =
		(makes !== undefined && makes.length > 0) || (ws !== undefined && withTicks(ws, "link") !== undefined);
	const here = useManagedThings(workspace, { of, from: "here" });
	const above = useManagedThings(workspace, { of, from: "above" });
	const action = useAction();
	const [adding, setAdding] = useState(false);
	const [sharing, setSharing] = useState<string | undefined>(undefined);
	const rowOf = (row: ManagedRow) => (
		<ThingRow
			key={row.thing}
			narrow={narrow}
			onHide={
				hide === undefined || row.from.kind === "here"
					? undefined
					: (shown) => action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))
			}
			onShare={manages ? () => setSharing(row.thing) : undefined}
			row={row}
			workspace={workspace}
		/>
	);
	return (
		<section
			className={styles.part}
			data-narrow={narrow ? "" : undefined}
			data-things-what-is-here={workspace}
			ref={box}
		>
			<div className={styles.head}>
				{hide !== undefined && info !== undefined ? (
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
				) : (
					<span />
				)}
				{mayAdd ? (
					<Button data-things-add="" hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
						{t("add")}
					</Button>
				) : null}
			</div>
			{action.error === undefined ? null : (
				<p className={styles.error} data-things-error="">
					{t("failed", action.error)}
				</p>
			)}
			<Rows hold={here} empty={t("nothingHere")} marker="here" render={rowOf} />
			<Rows hold={above} empty={undefined} marker="above" render={rowOf} />
			{adding ? (
				<AddThing of={of} onAdded={() => setAdding(false)} onClose={() => setAdding(false)} workspace={workspace} />
			) : null}
			{sharing === undefined ? null : (
				<ManageDialog onClose={() => setSharing(undefined)} part="share" thing={sharing} workspace={workspace} />
			)}
		</section>
	);
}

/**
 * One list's rows: the shown ones, then the hidden ones folded under "Hidden" (only a Hide holder gets those), and
 * "More" while rows follow; `empty` when it has none.
 */
function Rows({
	hold,
	empty,
	marker,
	render,
}: {
	readonly hold: ListHold<ManagedRow>;
	readonly empty: string | undefined;
	readonly marker: string;
	readonly render: (row: ManagedRow) => ReactNode;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	if (hold.kind !== "ready") return null;
	const shown = hold.rows.filter((row) => !row.hidden);
	const hidden = hold.rows.filter((row) => row.hidden);
	if (hold.rows.length === 0) return empty === undefined ? null : <p className={styles.faded}>{empty}</p>;
	return (
		<Stack align="stretch" data-things-rows={marker} gap="xSmall">
			<ul className={styles.rows}>{shown.map(render)}</ul>
			{hidden.length === 0 ? null : (
				<Collapsible.Root>
					<Collapsible.Trigger className={styles.fold} data-things-hidden-fold={marker}>
						<ChevronRightIcon />
						{t("hidden")}
					</Collapsible.Trigger>
					<Collapsible.Panel>
						<ul className={styles.rows}>{hidden.map(render)}</ul>
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
			{hold.moreAfter ? (
				<Button
					data-things-more={marker}
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => hold.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
		</Stack>
	);
}

/**
 * One thing's row: its kind's icon, its name (opening it, or a bare row's Share dialog for a Manage ticks holder), where
 * it comes from, and its Hide switch where it comes from above and the reader holds Hide.
 */
function ThingRow({
	row,
	workspace,
	narrow,
	onHide,
	onShare,
}: {
	readonly row: ManagedRow;
	readonly workspace: string;
	readonly narrow: boolean;
	readonly onHide: ((shown: boolean) => void) | undefined;
	readonly onShare: (() => void) | undefined;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const host = useViewHost();
	const pages = useRegistry(ThingPages);
	const Icon = pages?.get(row.kind)?.value.Icon ?? DescriptionIcon;
	const name = names.thing(row.kind, row.name);
	const open = !row.available
		? undefined
		: row.letIn
			? () => host.openTarget({ kind: "thing", workspace, thing: row.thing })
			: onShare;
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
			{row.letIn ? null : <span className={styles.from}>{t("notLetIn")}</span>}
			{row.available ? null : <span className={styles.from}>{t("notAvailable")}</span>}
			{row.from.kind === "here" ? null : <FromLabel origin={row.from} />}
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
