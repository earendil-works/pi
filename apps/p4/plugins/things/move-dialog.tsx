// `MoveDialog` (target §8 "Moving a workspace", §18): moving a workspace, or a thing, in a sheet. A destination picked
// level by level from the levels the reader sees (`useWorkspace(x).children`, whole), opened on the destination given
// (a drop's), else where it is now; a destination enabled by the rule the drag shares (`mayGo`: Move there, not where
// it is now, holding workspaces), never the moved workspace nor below it (the levels never enter it), its `Workspace`
// held only to read Move where the rest allows it. A workspace: then what the move would take
// (`Workspace.moveReport`, read when the destination changes, refused exactly as the move would be), the lines the
// kinds' options offer (`MoveOptions`), and Move: `moveWorkspace` on the parent, then each chosen option's step in
// order; a failed step is shown and the move stands. A thing: any workspace with Move there (a session too), and Move:
// `moveThing` on the destination, which checks the rest (let in on it where it lives, one of an `override` kind per
// place). The token `MoveDialog`'s component (another plugin may replace it); the kinds' options are its extension
// point.

import { Button, Checkbox, IconButton, SelectionControlAndLabel, Stack, Text } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	type KindName,
	type P4Principal,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/p4/v1";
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
import type { MoveDialogProps, Moving } from "./contract.web.ts";
import { useDialog } from "./dialog.ts";
import { ThingKindsView, type WorkspaceKindView } from "./kinds-view.ts";
import type { ChildRow } from "./lists.ts";
import { messages } from "./messages.ts";
import own from "./move-dialog.module.css";
import { type MoveOffer, MoveOptions } from "./move-options.ts";
import { mayGo, moveFrom, moveThingTo, type ReadMove, readMove, takesNothing } from "./move-read.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { useErrorText, useMessageText } from "./texts.ts";
import { thingHoldOf, useThingHold } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** Moving a workspace or a thing, in a sheet (see the file's head; the token `MoveDialog`'s). */
export function MoveDialog(props: MoveDialogProps) {
	return props.moving === "workspace" ? <WorkspaceMove {...props} /> : <ThingMove {...props} />;
}

/** Moving `workspace`, right below `parent`. */
function WorkspaceMove({
	parent,
	workspace,
	kind,
	to: start,
	onMoved,
	onClose,
}: MoveDialogProps & { readonly moving: "workspace" }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(workspace);
	const name = useWatch(held.kind === "ready" ? held.ref.info : undefined)?.name ?? "";
	const [to, setTo] = useState<WorkspaceId | undefined>(start);
	const [level, setLevel] = useState<WorkspaceId | undefined>(start ?? parent);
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
	const move = (destination: WorkspaceId) =>
		action.run(async (ctx) => {
			await moveFrom(host, { parent, workspace, to: destination }, ctx);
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
					<Level
						at={level}
						moved={{ moving: "workspace", workspace, kind, parent }}
						onChoose={setTo}
						onLevel={setLevel}
						to={to}
					/>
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

/** Moving `thing`, living in `from`: a destination, then Move (no report: a thing takes nothing with it). */
function ThingMove({ from, thing, name, to: start, onMoved, onClose }: MoveDialogProps & { readonly moving: "thing" }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const [to, setTo] = useState<WorkspaceId | undefined>(start);
	const [level, setLevel] = useState<WorkspaceId | undefined>(start ?? from);
	const host = useHost<P4Principal>();
	const action = useAction();
	const narrow = useNarrowViewport();
	if (!open) return null;
	const move = (destination: WorkspaceId) =>
		action.run(async (ctx) => {
			await moveThingTo(host, { thing, from, to: destination }, ctx);
			onMoved?.(destination);
			sheet.close();
		});
	return (
		<SheetFrame onClose={sheet.close} title={t("moveTitle", name)}>
			<Stack
				align="stretch"
				className={own.move}
				data-narrow={narrow ? "" : undefined}
				data-things-move={thing}
				gap="medium"
			>
				<Stack align="stretch" gap="xSmall">
					<Text>{t("moveTo")}</Text>
					<Level
						at={level}
						moved={{ moving: "thing", from, thing, name }}
						onChoose={setTo}
						onLevel={setLevel}
						to={to}
					/>
				</Stack>
				<Button
					className={own.confirm}
					data-things-move-confirm=""
					disabled={to === undefined || action.pending}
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

/**
 * Whether `destination` may take what is moved, by the rule the drag shares: a workspace by `mayGo` and never itself;
 * a thing anywhere with Move there but where it lives now.
 */
function allows(
	kinds: Readonly<Record<string, Pick<WorkspaceKindView, "leaf">>>,
	moved: Moving,
	destination: { readonly workspace: WorkspaceId; readonly kind: KindName; readonly move: boolean },
): boolean {
	if (moved.moving === "thing") return destination.move && destination.workspace !== moved.from;
	return destination.workspace !== moved.workspace && mayGo(kinds, moved, destination);
}

/** Whether `workspace` is the moved workspace itself (a level never enters it). */
function isMoved(moved: Moving, workspace: WorkspaceId): boolean {
	return moved.moving === "workspace" && moved.workspace === workspace;
}

/** A hold that lists its workspace's level: `children` comes with its first answer. */
const LEVEL = { follow: ["children"] } as const;

/** One level of the destination picker: its children, the level itself as a destination too, and Up. */
function Level({
	at,
	moved,
	to,
	onChoose,
	onLevel,
}: {
	readonly at: WorkspaceId | undefined;
	readonly moved: Moving;
	readonly to: WorkspaceId | undefined;
	readonly onChoose: (to: WorkspaceId) => void;
	readonly onLevel: (level: WorkspaceId | undefined) => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(at, LEVEL);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const children = useWatch(ref?.children);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.workspaceKinds);
	if (info === undefined || children === undefined || kinds === undefined) return null;
	const rows = [...children.rows].sort(compareNames);
	const here = { workspace: info.workspace, kind: info.kind, move: withTicks(ref, "move") !== undefined };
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
					data-things-move-here={info.workspace}
					disabled={!allows(kinds, moved, here)}
					hierarchy={to === info.workspace ? "primary" : "secondary"}
					onClick={() => onChoose(info.workspace)}
				>
					{t("moveHere")}
				</Button>
			</Stack>
			<ul className={styles.rows}>
				{rows.map((row) => (
					<Destination
						chosen={to === row.workspace}
						key={row.workspace}
						kinds={kinds}
						moved={moved}
						onChoose={onChoose}
						onLevel={onLevel}
						row={row}
					/>
				))}
			</ul>
		</Stack>
	);
}

/**
 * One workspace of a level: chosen as the destination when allowed, gone into when it holds workspaces. Its
 * `Workspace` is held (to read Move there) only where everything else allows it: a destination the moved one can't go
 * into (a leaf, for a workspace) is disabled without a hold.
 */
function Destination({
	row,
	chosen,
	moved,
	kinds,
	onChoose,
	onLevel,
}: {
	readonly row: ChildRow;
	readonly chosen: boolean;
	readonly moved: Moving;
	readonly kinds: Readonly<Record<string, WorkspaceKindView>>;
	readonly onChoose: (to: WorkspaceId) => void;
	readonly onLevel: (level: WorkspaceId) => void;
}) {
	const { t } = useMessages(page);
	const self = isMoved(moved, row.workspace);
	const candidate = allows(kinds, moved, { workspace: row.workspace, kind: row.kind, move: true });
	const held = thingHoldOf(useThingHold(Workspace, candidate ? { workspace: row.workspace } : undefined));
	const move = held.kind === "ready" && withTicks(held.ref, "move") !== undefined;
	const container = kinds[row.kind]?.leaf === false;
	return (
		<li className={styles.row}>
			<Button
				className={own.destination}
				data-things-move-destination={row.workspace}
				disabled={!candidate || !move}
				hierarchy={chosen ? "primary" : "tertiary"}
				onClick={() => onChoose(row.workspace)}
			>
				{row.name}
			</Button>
			{container && !self ? (
				<IconButton
					aria-label={t("moveInto", row.name)}
					data-things-move-into={row.workspace}
					onClick={() => onLevel(row.workspace)}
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
function useMoveRead(
	parent: WorkspaceId,
	workspace: WorkspaceId,
	kind: KindName,
	to: WorkspaceId | undefined,
): MoveRead {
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
	const names = new Map(report.things.map(({ thing, name }) => [thing, name]));
	const uses = report.groupUses.roles + report.groupUses.invites;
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
