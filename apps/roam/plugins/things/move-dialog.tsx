// `MoveDialog` (target §8 "Moving a workspace", §18): moving a workspace, or a thing, in a sheet. A destination picked
// level by level from the levels the reader sees (the level shown held with its `info` and `children`, its rows the
// ready `held.data.children`, whole), on the rows' grid as the folder picker's (Up, "Move to <level>" first, a
// workspace holding others gone into, any other chosen; ✓ on the chosen one), opened on the level where it is now; a
// destination enabled by the move's rule (`mayGo`: Move there, not where it is now, holding workspaces), a leaf (the
// row's `leaf`, from the server's catalog: a session) not listed at all, since a workspace never goes into one, never
// the moved workspace nor below it (the levels never enter it), Move there read once a destination is chosen (nothing
// held per row). A workspace: then what the move would take (`MovePreview`, held per destination and live, refused
// exactly as the move would be: `useMoveRead`) as muted lines, the kinds' options (`MoveOptions`) as check rows, and
// Move: `moveWorkspace` on the parent, then each chosen option's step in order; a failed step is shown and the move
// stands. A thing: any workspace with Move there (a session too) and the rung its kind asks there (`PlaceNeeds`, read
// once a destination is chosen: lacking it, Move is disabled and says which), and Move: `moveThing` on the destination,
// which checks the rest (let in on it where it lives, one of an `override` kind per place). The token `MoveDialog`'s
// component (another plugin may replace it); the kinds' options are its extension point.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	type ChildRow,
	compareNames,
	thingsMessages as messages,
	NEEDS_RUNG,
	PI_WORKSPACE,
	PlaceNeeds,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ArrowUpwardIcon,
	CheckIcon,
	CheckRow,
	ChevronRightIcon,
	ChoiceRow,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useHeld,
	useKindIcon,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
	type Move,
	type MoveDialogProps,
	type MoveOffer,
	type MoveRead,
	useDialog,
	useMove,
	useMoveRead,
} from "@earendil-works/pi-roam/v1/web/kit";
import { memo, useCallback, useMemo, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import own from "./move-dialog.module.css";
import { page } from "./page-messages.ts";
import { FramedSheet } from "./sheet-frame.tsx";
import { INFO } from "./workspace-info.ts";

/** Moving a workspace or a thing, in a sheet (see the file's head; the token `MoveDialog`'s). */
export function MoveDialog(props: MoveDialogProps) {
	return props.moving === "workspace" ? <WorkspaceMove {...props} /> : <ThingMove {...props} />;
}

/** Moving `workspace`, right below `parent`. */
function WorkspaceMove({
	parent,
	workspace,
	kind,
	onMoved,
	onClose,
}: MoveDialogProps & { readonly moving: "workspace" }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	// The moving workspace's own hold, the page's one reference to it: its name once ready.
	const moving = useWorkspace(workspace, INFO);
	const name = moving.kind === "ready" ? moving.held.data.info.name : "";
	const [to, setTo] = useState<WorkspaceId>();
	const [level, setLevel] = useState<WorkspaceId | undefined>(parent);
	// Another level drops the choice: Move never goes to a destination no row shows.
	const enter = useCallback((next: WorkspaceId | undefined) => {
		setLevel(next);
		setTo(undefined);
	}, []);
	const target = useMemo(() => ({ moving: "workspace", parent, workspace, kind }) as const, [parent, workspace, kind]);
	const mover = useMove(target);
	const read = useMoveRead(target, to);
	const [chosen, choose] = useChosen(read);
	const [moved, setMoved] = useState(false);
	// The move goes through the parent's `Workspace`: held while the move is out.
	const action = useAction(mover.owner);
	const narrow = useNarrowViewport();
	if (!open) return null;
	const move = (destination: WorkspaceId) =>
		action.run(async (ctx) => {
			await mover.move(destination, ctx);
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
						check={mover.check}
						frozen={action.pending}
						moving={workspace}
						onChoose={setTo}
						onLevel={enter}
						to={to}
					/>
				</div>
				{to === undefined ? null : <Read chosen={chosen} frozen={action.pending} onChosen={choose} read={read} />}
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
function ThingMove({ from, thing, kind, name, onMoved, onClose }: MoveDialogProps & { readonly moving: "thing" }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const { sheet, open } = useDialog(onClose);
	const [to, setTo] = useState<WorkspaceId>();
	const [level, setLevel] = useState<WorkspaceId | undefined>(from);
	// Another level drops the choice: Move never goes to a destination no row shows.
	const enter = useCallback((next: WorkspaceId | undefined) => {
		setLevel(next);
		setTo(undefined);
	}, []);
	const mover = useMove(
		useMemo(() => ({ moving: "thing", from, thing, kind, name }) as const, [from, thing, kind, name]),
	);
	// Move at the chosen destination, from its hold (one, the chosen one's), and what placing the thing there asks of
	// the reader (`PlaceNeeds`: its kind's `placeAtLeast`): without either the row and Move are disabled.
	const there = useWorkspace(to, NO_READ);
	const needs = useHeld(PlaceNeeds, to === undefined ? undefined : { workspace: to, kind }, NEEDS);
	const lacking = needs.kind === "ready" ? needs.held.data.needs : null;
	const allowed =
		there.kind === "ready" && there.held.can.move !== undefined && needs.kind === "ready" && lacking === null;
	const refused =
		to !== undefined && there.kind !== "loading" && needs.kind !== "loading" && !allowed ? to : undefined;
	const action = useAction();
	const narrow = useNarrowViewport();
	if (!open) return null;
	const move = (destination: WorkspaceId) =>
		action.run(async (ctx) => {
			await mover.move(destination, ctx);
			onMoved?.(destination);
			sheet.close();
		});
	const frame = {
		onClose: sheet.close,
		title: t("moveTitle", name),
		children: (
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
						check={mover.check}
						frozen={action.pending}
						onChoose={setTo}
						onLevel={enter}
						refused={refused}
						to={to}
					/>
				</div>
				<Button
					className={own.confirm}
					data-things-move-confirm=""
					disabled={to === undefined || !allowed || action.pending}
					hierarchy="primary"
					onClick={() => (to === undefined ? undefined : move(to))}
				>
					{t("moveConfirm")}
				</Button>
				{/* The chosen destination's hold broke, or it asks a rung the reader lacks: why, under the disabled Move. */}
				<ErrorLine
					text={
						there.kind === "failed"
							? there.error
							: needs.kind === "failed"
								? needs.error
								: lacking !== null
									? text(messages.message(NEEDS_RUNG[lacking]))
									: action.error
					}
				/>
			</Stack>
		),
	};
	return narrow ? <FramedSheet {...frame} bottomDrawer /> : <SheetFrame {...frame} />;
}

/** A hold that lists its workspace's level: `children` comes with its first answer. */
const LEVEL = ["info", "children"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;

/** What the move reads of what placing the thing asks. */
const NEEDS = ["needs"] as const;

/**
 * One level of the destination picker, as rows (the folder picker's look): Up while the level has a parent, the level
 * itself as the first destination ("Move to Pi", ✓ while chosen), then its workspaces by name (a workspace's move:
 * no leaf): one holding workspaces is gone into (›), any other chosen (✓).
 */
function Level({
	at,
	check,
	moving,
	to,
	refused,
	frozen,
	onChoose,
	onLevel,
}: {
	readonly at: WorkspaceId | undefined;
	/** A move is out: no row takes a pick, so the destination it went to stays the one shown. */
	readonly frozen: boolean;
	/** Whether a destination may take what is moved (`useMove`'s). */
	readonly check: Move["check"];
	/** The workspace moved, if one is: a level never enters it, nor lists its leaves. */
	readonly moving?: WorkspaceId;
	readonly to: WorkspaceId | undefined;
	/** The chosen destination found without Move there (a thing's move reads it at the choice): drawn disabled. */
	readonly refused?: WorkspaceId;
	readonly onChoose: (to: WorkspaceId) => void;
	readonly onLevel: (level: WorkspaceId | undefined) => void;
}) {
	const { t } = useMessages(page);
	const icon = useKindIcon();
	const names = useNames();
	// No level yet: Pi's.
	const held = useWorkspace(at ?? PI_WORKSPACE, LEVEL);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const children = ready?.data.children;
	// Sorted once per answer of the level. A workspace's move lists no leaf: it can never go into one, so a session
	// drawn there disabled would only be noise; a thing's move may go into a session, so it lists them all.
	const rows = useMemo(() => {
		if (children === undefined) return undefined;
		const listed = moving === undefined ? [...children.rows] : children.rows.filter((row) => !row.leaf);
		return listed.sort(compareNames);
	}, [children, moving]);
	// A level that can't be read says why, never a blank picker.
	if (held.kind === "failed") return <ErrorLine text={held.error} />;
	if (held.kind === "unavailable") return <ErrorLine text={held.why ?? t("inviteTargetGone")} />;
	if (info === undefined || rows === undefined) return null;
	// A level is a workspace holding workspaces: the dialog enters only those (and opens on the moved one's parent).
	const here = { workspace: info.workspace, leaf: false, move: ready?.can.move !== undefined };
	return (
		<RowList>
			{info.parent === null ? null : (
				<ChoiceRow
					data={{ "data-things-move-up": "" }}
					disabled={frozen}
					Icon={ArrowUpwardIcon}
					name={t("moveUp")}
					onChoose={() => onLevel(info.parent ?? undefined)}
				/>
			)}
			<ChoiceRow
				current={to === info.workspace}
				data={{ "data-things-move-here": info.workspace }}
				disabled={frozen || !check(here)}
				end={to === info.workspace ? <CheckIcon /> : undefined}
				Icon={icon(info.kind)}
				name={t("moveHere", names.place(info.kind, info.name))}
				onChoose={() => onChoose(info.workspace)}
			/>
			{rows.map((row) => (
				<Destination
					chosen={to === row.workspace}
					key={row.workspace}
					check={check}
					frozen={frozen}
					moving={moving}
					onChoose={onChoose}
					onLevel={onLevel}
					refused={refused === row.workspace}
					row={row}
				/>
			))}
		</RowList>
	);
}

/**
 * One workspace of a level, a step in: one holding workspaces is gone into (never the moved workspace itself: a level
 * never enters it), any other chosen as the destination when the move's rules allow it there. Nothing is held per
 * row: Move at the destination is read once it is chosen (a workspace's move report, refused as the move would be; a
 * thing's move holds the chosen destination: `refused` without Move there), so the move is never confirmed where it
 * would be refused.
 */
const Destination = memo(function Destination({
	row,
	chosen,
	check,
	moving,
	onChoose,
	onLevel,
	refused,
	frozen,
}: {
	readonly row: ChildRow;
	readonly chosen: boolean;
	readonly refused: boolean;
	readonly frozen: boolean;
	readonly check: Move["check"];
	readonly moving: WorkspaceId | undefined;
	readonly onChoose: (to: WorkspaceId) => void;
	readonly onLevel: (level: WorkspaceId) => void;
}) {
	const icon = useKindIcon();
	const container = !row.leaf && moving !== row.workspace;
	// Inert: not present there, so no Move there. Else Move there is read once it is chosen (taken as given until then).
	const candidate =
		!container &&
		!refused &&
		row.presence.kind === "present" &&
		check({ workspace: row.workspace, leaf: row.leaf, move: true });
	return (
		<ChoiceRow
			current={chosen}
			data={
				container ? { "data-things-move-into": row.workspace } : { "data-things-move-destination": row.workspace }
			}
			depth={1}
			disabled={frozen || (!container && !candidate)}
			end={chosen ? <CheckIcon /> : container ? <ChevronRightIcon /> : undefined}
			Icon={icon(row.kind)}
			name={row.name}
			onChoose={() => (container ? onLevel(row.workspace) : onChoose(row.workspace))}
		/>
	);
});

/**
 * The options chosen for `read`'s offers: at first those each offer turns on, again for every new reading of them (A,
 * B, A reads them again: the choices made for an earlier reading never carry over), never reset by a new report alone
 * (the report is live; the offers are read once per choice); and the way to change them.
 */
function useChosen(read: MoveRead): readonly [ReadonlySet<MoveOffer>, (chosen: ReadonlySet<MoveOffer>) => void] {
	const offers = read.kind === "ready" ? read.offers : NO_OFFERS;
	const [picked, setPicked] = useState<{
		readonly offers: readonly MoveOffer[];
		readonly chosen: ReadonlySet<MoveOffer>;
	}>();
	const chosen = useMemo(
		() => (picked?.offers === offers ? picked.chosen : new Set(offers.filter((offer) => offer.byDefault))),
		[picked, offers],
	);
	const choose = useCallback((next: ReadonlySet<MoveOffer>) => setPicked({ offers, chosen: next }), [offers]);
	return [chosen, choose];
}

const NO_OFFERS: readonly MoveOffer[] = [];

/** A read report as lines, and its offers as checkboxes. */
function Read({
	read,
	chosen,
	frozen,
	onChosen,
}: {
	readonly read: MoveRead;
	readonly chosen: ReadonlySet<MoveOffer>;
	/** A move is out: its options stay as they were sent. */
	readonly frozen: boolean;
	readonly onChosen: (chosen: ReadonlySet<MoveOffer>) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	if (read.kind === "failed") return <ErrorLine text={read.error} />;
	if (read.kind === "unavailable")
		return <ErrorLine text={read.why ?? text(messages.message("mayNotMoveWorkspace"))} />;
	if (read.kind !== "ready") return null;
	const { report, offers } = read;
	const names = new Map(report.things.map(({ thing, name }) => [thing, name]));
	const uses = report.groupUses.roles + report.groupUses.invites;
	const people = report.parties.map((row) => (row.unnamed ? text(messages.message("anAgent")) : row.name));
	return (
		<div data-things-move-report="">
			{read.takesNothing ? <RowNote>{t("moveNothingLost")}</RowNote> : null}
			{report.things.length > 0 ? (
				<RowNote data={{ "data-things-move-lost": "" }}>
					{t(
						"moveLostThings",
						report.things.map((thing) => thing.name),
					)}
				</RowNote>
			) : null}
			{report.unseenThings > 0 ? <RowNote>{t("moveUnseenThings", report.unseenThings)}</RowNote> : null}
			{people.length > 0 ? (
				<RowNote data={{ "data-things-move-people": "" }}>{t("moveLostPeople", people)}</RowNote>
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
								if (frozen) return;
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
