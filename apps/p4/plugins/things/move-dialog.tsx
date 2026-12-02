// `MoveDialog` (target §8 "Moving a workspace", §18): moving a workspace, in a sheet. A destination picked level by
// level from the levels the reader sees (`useWorkspace(x).children`, whole), a destination enabled when the reader has
// Link there, it holds workspaces and the moved workspace's kind may go there (`madeIn`), and it is neither the moved
// workspace nor below it (the levels never enter it); then what the move would take (`Workspace.moveReport`, read when
// the destination changes, refused exactly as the move would be), the lines the kinds' options offer (`MoveOptions`),
// and Move: `moveWorkspace` on the parent, then each chosen option's step in order. A failed step is shown and the
// move stands. A plain component, not a replaceable token: the kinds' options are its extension point.

import { Button, Checkbox, IconButton, SelectionControlAndLabel, Stack, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type P4Principal, withAbortSignal, withTicks } from "@earendil-works/p4/v1";
import {
	ArrowUpwardIcon,
	ChevronRightIcon,
	compareNames,
	SheetFrame,
	useAction,
	useHeld,
	useHost,
	useMessages,
	useNarrowViewport,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { ActionError } from "./action-error.tsx";
import type { MoveDialogProps } from "./contract.web.ts";
import { useDialog } from "./dialog.ts";
import { ThingKindsView } from "./kinds-view.ts";
import type { ChildRow } from "./lists.ts";
import { messages } from "./messages.ts";
import own from "./move-dialog.module.css";
import { type MoveOffer, MoveOptions } from "./move-options.ts";
import { linkIn, type ReadMove, readMove, takesNothing } from "./move-read.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { useErrorText, useMessageText } from "./texts.ts";
import { Workspace } from "./workspace.ts";

/** Moving `workspace`, right below `parent`, in a sheet (see the file's head; the token `MoveDialog`'s). */
export function MoveDialog({ parent, workspace, kind, to: start, onMoved, onClose }: MoveDialogProps) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(workspace);
	const name = useWatch(held.kind === "ready" ? held.ref.info : undefined)?.name ?? "";
	const [to, setTo] = useState<string | undefined>(start);
	const [level, setLevel] = useState<string | undefined>(parent);
	const read = useMoveRead(parent, workspace, kind, to);
	const [chosen, setChosen] = useState<ReadonlySet<MoveOffer>>(new Set());
	// The options on at first, as each offer says, whenever a new report is read.
	useEffect(() => {
		if (read.kind === "ready") setChosen(new Set(read.offers.filter((offer) => offer.byDefault)));
	}, [read]);
	const [moved, setMoved] = useState(false);
	const host = useHost<P4Principal>();
	const action = useAction();
	const narrow = useNarrowViewport();
	if (!open) return null;
	const move = (destination: string) =>
		action.run(async (ctx) => {
			const ref = await host.get(Workspace, { workspace: parent }, ctx);
			try {
				await linkIn(ref).moveWorkspace({ workspace, to: destination }, ctx);
			} finally {
				ref.release();
			}
			setMoved(true);
			const offers = read.kind === "ready" ? read.offers.filter((offer) => chosen.has(offer)) : [];
			for (const offer of offers) await offer.run(ctx);
			onMoved?.(destination);
			sheet.close();
		});
	return (
		<SheetFrame onClose={sheet.close} title={t("moveTitle", name)}>
			<Stack
				align="stretch"
				className={own.move}
				data-narrow={narrow ? "" : undefined}
				data-things-move={workspace}
				gap="medium"
			>
				<Stack align="stretch" gap="xSmall">
					<Text>{t("moveTo")}</Text>
					<Level at={level} kind={kind} onChoose={setTo} onLevel={setLevel} to={to} workspace={workspace} />
				</Stack>
				{to === undefined ? null : <Read chosen={chosen} onChosen={setChosen} read={read} />}
				<Button
					className={own.confirm}
					data-things-move-confirm=""
					disabled={to === undefined || read.kind !== "ready" || moved || action.pending}
					hierarchy="primary"
					onClick={() => (to === undefined ? undefined : move(to))}
				>
					{t("moveConfirm")}
				</Button>
				<ActionError text={action.error} />
			</Stack>
		</SheetFrame>
	);
}

/** One level of the destination picker: its children, the level itself as a destination too, and Up. */
function Level({
	at,
	workspace,
	kind,
	to,
	onChoose,
	onLevel,
}: {
	readonly at: string | undefined;
	readonly workspace: string;
	readonly kind: string;
	readonly to: string | undefined;
	readonly onChoose: (to: string) => void;
	readonly onLevel: (level: string | undefined) => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(at);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const children = useWatch(ref?.children);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.workspaceKinds);
	if (info === undefined || children === undefined || kinds === undefined) return null;
	const allowed = (destination: string, destinationKind: string, link: boolean) => {
		const holds = kinds[destinationKind];
		const madeIn = kinds[kind]?.madeIn;
		return (
			link &&
			destination !== workspace &&
			holds !== undefined &&
			!holds.leaf &&
			(madeIn === undefined || madeIn.includes(destinationKind))
		);
	};
	const rows = [...children.rows].sort(compareNames);
	return (
		<Stack className={own.level} gap="xSmall">
			<Stack align="center" direction="row" gap="xSmall">
				{info.parent === null ? null : (
					<IconButton
						aria-label={t("moveUp")}
						data-things-move-up=""
						onClick={() => onLevel(info.parent ?? undefined)}
					>
						<ArrowUpwardIcon />
					</IconButton>
				)}
				<Button
					data-things-move-here={info.id}
					disabled={!allowed(info.id, info.kind, withTicks(ref, "link") !== undefined)}
					hierarchy={to === info.id ? "primary" : "secondary"}
					onClick={() => onChoose(info.id)}
				>
					{t("moveInto", info.name)}
				</Button>
			</Stack>
			<ul className={styles.rows}>
				{rows.map((row) => (
					<Destination
						allowed={allowed}
						chosen={to === row.id}
						key={row.id}
						kinds={kinds}
						moved={row.id === workspace}
						onChoose={onChoose}
						onLevel={onLevel}
						row={row}
					/>
				))}
			</ul>
		</Stack>
	);
}

/** One workspace of a level: chosen as the destination when allowed, gone into when it holds workspaces. */
function Destination({
	row,
	chosen,
	moved,
	kinds,
	allowed,
	onChoose,
	onLevel,
}: {
	readonly row: ChildRow;
	readonly chosen: boolean;
	readonly moved: boolean;
	readonly kinds: Readonly<Record<string, { readonly leaf: boolean }>>;
	readonly allowed: (destination: string, kind: string, link: boolean) => boolean;
	readonly onChoose: (to: string) => void;
	readonly onLevel: (level: string) => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(row.id);
	const link = held.kind === "ready" && withTicks(held.ref, "link") !== undefined;
	const container = kinds[row.kind]?.leaf === false;
	return (
		<li className={styles.row}>
			<Button
				className={own.destination}
				data-things-move-destination={row.id}
				disabled={!allowed(row.id, row.kind, link)}
				hierarchy={chosen ? "primary" : "tertiary"}
				onClick={() => onChoose(row.id)}
			>
				{row.name}
			</Button>
			{container && !moved ? (
				<IconButton
					aria-label={t("moveInto", row.name)}
					data-things-move-into={row.id}
					onClick={() => onLevel(row.id)}
				>
					<ChevronRightIcon />
				</IconButton>
			) : null}
		</li>
	);
}

/** A move's report and its options' offers as read for one destination. */
type MoveRead =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: unknown }
	| ReadMove;

const NONE: MoveRead = { kind: "none" };
const LOADING: MoveRead = { kind: "loading" };

/** What moving `workspace` to `to` would take, and what the options offer: read again when `to` changes. */
function useMoveRead(parent: string, workspace: string, kind: string, to: string | undefined): MoveRead {
	const host = useHost<P4Principal>();
	const options = useRegistry(MoveOptions);
	const [read, setRead] = useState<MoveRead>(NONE);
	useEffect(() => {
		if (to === undefined || options === undefined) return;
		setRead(LOADING);
		const abort = new AbortController();
		const context = withAbortSignal(abort.signal, BACKGROUND_CONTEXT);
		readMove(host, options, { parent, workspace, kind, to }, context).then(
			(ready) => {
				if (!abort.signal.aborted) setRead(ready);
			},
			(error: unknown) => {
				if (!abort.signal.aborted) setRead({ kind: "failed", error });
			},
		);
		return () => abort.abort();
	}, [host, options, parent, workspace, kind, to]);
	return to === undefined ? NONE : read;
}

/** A read report as lines, and its offers as checkboxes. */
function Read({
	read,
	chosen,
	onChosen,
}: {
	readonly read: MoveRead;
	readonly chosen: ReadonlySet<MoveOffer>;
	readonly onChosen: (chosen: ReadonlySet<MoveOffer>) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const errorText = useErrorText();
	if (read.kind === "failed") return <ActionError text={errorText(read.error)} />;
	if (read.kind !== "ready") return null;
	const { report, offers } = read;
	const names = new Map(report.things.map((thing) => [thing.id, thing.name]));
	const uses = report.groupUses.members + report.groupUses.ticks + report.groupUses.invites;
	const people = report.parties.map((row) => (row.unnamed ? text(messages.message("anAgent")) : row.name));
	return (
		<Stack data-things-move-report="" gap="xSmall">
			{takesNothing(report) ? <Text>{t("moveNothingLost")}</Text> : null}
			{report.things.length > 0 ? (
				<Text data-things-move-lost="">
					{t("moveLostThings", report.things.map((thing) => thing.name).join(", "))}
				</Text>
			) : null}
			{report.unseenThings > 0 ? <Text>{t("moveUnseenThings", report.unseenThings)}</Text> : null}
			{people.length > 0 ? <Text data-things-move-people="">{t("moveLostPeople", people.join(", "))}</Text> : null}
			{report.unseenParties > 0 ? <Text>{t("moveUnseenPeople", report.unseenParties)}</Text> : null}
			{uses > 0 ? <Text data-things-move-uses="">{t("moveGroupUses", uses)}</Text> : null}
			{report.choices.map((choice) => (
				<Text data-things-move-choice={choice.thing} key={`${choice.thing} ${choice.what.key}`}>
					{t("moveChoices", choice.count, text(choice.what), names.get(choice.thing) ?? t("moveUnseenThing"))}
				</Text>
			))}
			{report.archivedLeftOut ? <Text>{t("moveArchivedLeftOut")}</Text> : null}
			{offers.map((offer, i) => (
				<OfferLine
					checked={chosen.has(offer)}
					key={`${i} ${offer.label.key}`}
					offer={offer}
					onChange={(on) => {
						const next = new Set(chosen);
						if (on) next.add(offer);
						else next.delete(offer);
						onChosen(next);
					}}
				/>
			))}
		</Stack>
	);
}

/** An option's offer as a line with a checkbox. */
function OfferLine({
	offer,
	checked,
	onChange,
}: {
	readonly offer: MoveOffer;
	readonly checked: boolean;
	readonly onChange: (on: boolean) => void;
}) {
	const text = useMessageText();
	return (
		<SelectionControlAndLabel
			control={
				<Checkbox.Root
					checked={checked}
					data-things-move-option={offer.label.key}
					onCheckedChange={(on: boolean) => onChange(on)}
				>
					<Checkbox.Indicator />
				</Checkbox.Root>
			}
		>
			{text(offer.label)}
		</SelectionControlAndLabel>
	);
}
