// `MoveDialog` (target §8 "Moving a workspace", §18): moving a workspace, or a thing, in a sheet. A destination picked
// level by level from the levels the reader sees (`useWorkspace(x).children`, whole), on the rows' grid as the folder
// picker's (Up, "Move to <level>" first, a workspace holding others gone into, any other chosen; ✓ on the chosen one),
// opened on the destination given (a drop's), else where it is now; a destination enabled by the rule the drag shares
// (`mayGo`: Move there, not where it is now, holding workspaces), never the moved workspace nor below it (the levels
// never enter it), its `Workspace` held only to read Move where the rest allows it. A workspace: then what the move
// would take (`Workspace.moveReport`, read when the destination changes, refused exactly as the move would be) as
// muted lines, the kinds' options (`MoveOptions`) as check rows, and Move: `moveWorkspace` on the parent, then each
// chosen option's step in order; a failed step is shown and the move stands. A thing: any workspace with Move there (a
// session too), and Move: `moveThing` on the destination, which checks the rest (let in on it where it lives, one of
// an `override` kind per place). The token `MoveDialog`'s component (another plugin may replace it); the kinds'
// options are its extension point.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	type KindName,
	type P4Principal,
	PI_WORKSPACE,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ArrowUpwardIcon,
	CheckIcon,
	CheckRow,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	compareNames,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useHeld,
	useHost,
	useKindIcon,
	useMessages,
	useNames,
	useNarrowViewport,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import type { MoveDialogProps, Moving } from "./contract.web.ts";
import { useDialog } from "./dialog.ts";
import { ErrorLine } from "./error-line.tsx";
import { ThingKindsView, type WorkspaceKindView } from "./kinds-view.ts";
import type { ChildRow } from "./lists.ts";
import { messages } from "./messages.ts";
import own from "./move-dialog.module.css";
import { type MoveOffer, MoveOptions } from "./move-options.ts";
import { mayGo, moveFrom, moveThingTo, type ReadMove, readMove, takesNothing } from "./move-read.ts";
import { page } from "./page-messages.ts";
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
				<div>
					<RowHeading>{t("moveTo")}</RowHeading>
					<Level
						at={level}
						moved={{ moving: "workspace", workspace, kind, parent }}
						onChoose={setTo}
						onLevel={setLevel}
						to={to}
					/>
				</div>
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
				<ErrorLine text={action.error} />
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
				<div>
					<RowHeading>{t("moveTo")}</RowHeading>
					<Level
						at={level}
						moved={{ moving: "thing", from, thing, name }}
						onChoose={setTo}
						onLevel={setLevel}
						to={to}
					/>
				</div>
				<Button
					className={own.confirm}
					data-things-move-confirm=""
					disabled={to === undefined || action.pending}
					hierarchy="primary"
					onClick={() => (to === undefined ? undefined : move(to))}
				>
					{t("moveConfirm")}
				</Button>
				<ErrorLine text={action.error} />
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

/** A hold that lists its workspace's level: `children` comes with its first answer. */
const LEVEL = { follow: ["children"] } as const;

/**
 * One level of the destination picker, as rows (the folder picker's look): Up while the level has a parent, the level
 * itself as the first destination ("Move to Pi", ✓ while chosen), then its workspaces by name: one holding workspaces
 * is gone into (›), any other chosen (✓).
 */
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
	const icon = useKindIcon();
	const names = useNames();
	// No level yet: Pi's.
	const held = useWorkspace(at ?? PI_WORKSPACE, LEVEL);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const children = useWatch(ref?.children);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.workspaceKinds);
	if (info === undefined || children === undefined || kinds === undefined) return null;
	const rows = [...children.rows].sort(compareNames);
	const here = { workspace: info.workspace, kind: info.kind, move: withTicks(ref, "move") !== undefined };
	return (
		<ChoiceList>
			{info.parent === null ? null : (
				<ChoiceRow
					data={{ "data-things-move-up": "" }}
					Icon={ArrowUpwardIcon}
					name={t("moveUp")}
					onChoose={() => onLevel(info.parent ?? undefined)}
				/>
			)}
			<ChoiceRow
				current={to === info.workspace}
				data={{ "data-things-move-here": info.workspace }}
				disabled={!allows(kinds, moved, here)}
				end={to === info.workspace ? <CheckIcon /> : undefined}
				Icon={icon(info.kind)}
				name={t("moveHere", names.place(info.kind, info.name))}
				onChoose={() => onChoose(info.workspace)}
			/>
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
		</ChoiceList>
	);
}

/**
 * One workspace of a level, a step in: one holding workspaces is gone into (never the moved workspace itself: a level
 * never enters it), any other chosen as the destination when allowed. Its `Workspace` is held (to read Move there)
 * only for a destination everything else allows: one the moved can't go into (a leaf, for a workspace) is disabled
 * without a hold.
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
	const icon = useKindIcon();
	const self = moved.moving === "workspace" && moved.workspace === row.workspace;
	const container = kinds[row.kind]?.leaf === false && !self;
	const candidate = !container && allows(kinds, moved, { workspace: row.workspace, kind: row.kind, move: true });
	const held = thingHoldOf(useThingHold(Workspace, candidate ? { workspace: row.workspace } : undefined));
	const move = held.kind === "ready" && withTicks(held.ref, "move") !== undefined;
	return (
		<ChoiceRow
			current={chosen}
			data={
				container ? { "data-things-move-into": row.workspace } : { "data-things-move-destination": row.workspace }
			}
			depth={1}
			disabled={!container && !(candidate && move)}
			end={chosen ? <CheckIcon /> : container ? <ChevronRightIcon /> : undefined}
			Icon={icon(row.kind)}
			name={row.name}
			onChoose={() => (container ? onLevel(row.workspace) : onChoose(row.workspace))}
		/>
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
	if (read.kind === "failed") return <ErrorLine text={errorText(read.error)} />;
	if (read.kind !== "ready") return null;
	const { report, offers } = read;
	const names = new Map(report.things.map(({ thing, name }) => [thing, name]));
	const uses = report.groupUses.roles + report.groupUses.invites;
	const people = report.parties.map((row) => (row.unnamed ? text(messages.message("anAgent")) : row.name));
	return (
		<div data-things-move-report="">
			{takesNothing(report) ? <RowNote>{t("moveNothingLost")}</RowNote> : null}
			{report.things.length > 0 ? (
				<RowNote data={{ "data-things-move-lost": "" }}>
					{t("moveLostThings", report.things.map((thing) => thing.name).join(", "))}
				</RowNote>
			) : null}
			{report.unseenThings > 0 ? <RowNote>{t("moveUnseenThings", report.unseenThings)}</RowNote> : null}
			{people.length > 0 ? (
				<RowNote data={{ "data-things-move-people": "" }}>{t("moveLostPeople", people.join(", "))}</RowNote>
			) : null}
			{report.unseenParties > 0 ? <RowNote>{t("moveUnseenPeople", report.unseenParties)}</RowNote> : null}
			{uses > 0 ? <RowNote data={{ "data-things-move-uses": "" }}>{t("moveGroupUses", uses)}</RowNote> : null}
			{report.choices.map((choice) => (
				<RowNote data={{ "data-things-move-choice": choice.thing }} key={`${choice.thing} ${choice.what.key}`}>
					{t("moveChoices", choice.count, text(choice.what), names.get(choice.thing) ?? t("moveUnseenThing"))}
				</RowNote>
			))}
			{report.archivedLeftOut ? <RowNote>{t("moveArchivedLeftOut")}</RowNote> : null}
			{offers.length === 0 ? null : (
				<RowList>
					{offers.map((offer, i) => (
						<CheckRow
							checked={chosen.has(offer)}
							data={{ "data-things-move-option": offer.label.key }}
							key={`${i} ${offer.label.key}`}
							label={text(offer.label)}
							onChange={(on) => {
								const next = new Set(chosen);
								if (on) next.add(offer);
								else next.delete(offer);
								onChosen(next);
							}}
						/>
					))}
				</RowList>
			)}
		</div>
	);
}
