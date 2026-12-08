// `WhatIsHere` (target §18): what is at a workspace, in parts, from one whole management listing
// (`useManagedThings`: the rows the reader is let in on, and a bare row for each they may Move, Hide or Share there,
// nearest last; nothing drawn until the kinds that split it are in), narrowed to a kind or interface when asked (its
// "+ New" too):
// - Here: the things living here but those of `override` and one-per-place kinds, by name; each row opens its view
//   (a bare row its Settings face, `ThingRow`), and its disclosure shows its Rename (with Rename), Move (with Move, on a
//   thing the reader is let in on and not fixed: `MoveDialog`), Remove (with Move, not on a fixed thing; a confirm:
//   removing deletes) and its kind's Settings part, held only while open; "+ New".
// - Applies here: one entry per `override` kind with a thing reaching the place or offered by `makes` here
//   (`overrideStateOf`, the rule set the coding app's sheet and "+ New" share): the one in effect, one the reader is let
//   in on (here: editable; from above: read-only; its part on demand) with Override here (the kind's make form starting
//   from it), or, for one here (also one the reader only manages, which is never the one in effect), Use the one above
//   again (a confirm naming whose apply after; it deletes the one the person confirmed, or nothing if that one went
//   meanwhile), or with none in effect "None applies here" and Make one here, the hidden ones from above each with Show
//   for a Hide holder (a shown one has no Hide: Override here instead).
// - "<Kind> here" per one-per-place kind (`onePerPlace`, they add up: every one on the path applies): the one here
//   (editable) or Add one here, then the ones from above, read-only, each with Hide (the hidden ones folded, with Show).
// - From above: the additive things coming down, each with Hide for a Hide holder, the hidden ones folded; the
//   workspace's "Show things from above" (it hides and shows every thing from above, override kinds included).
// Desktop: the parts one after another, Applies here's entries as cards in one column; phone: the same column, its
// buttons full width and 48 px tall, its rows 48 px tall, a row's disclosure and switch 48 px to hit, the confirms and
// the add sheet drawers. Back closes a confirm or sheet first.

import {
	Button,
	Card,
	Heading,
	IconButton,
	SelectionControlAndLabel,
	Stack,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
import {
	type Context,
	type KindName,
	type ManagedRow,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	AddThing,
	ChevronRightIcon,
	compareNames,
	DescriptionIcon,
	ExpandMoreIcon,
	FromLabel,
	type ListKind,
	MoveDialog,
	NewButton,
	SheetFrame,
	ThingPart,
	useAction,
	useHeld,
	useManagedThings,
	useMessages,
	useNames,
	useNarrowViewport,
	useRegistry,
	useWatch,
	useWorkspace,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { FoldedRows } from "./folded-rows.tsx";
import { type KindView, ThingKindsView } from "./kinds-view.ts";
import { onePerPlaceStateOf } from "./one-per-place-state.ts";
import { type OverrideState, overrideStateOf } from "./override-state.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { RenameField } from "./rename-field.tsx";
import { ThingPages } from "./thing-page.ts";
import { ThingRow } from "./thing-row.tsx";
import { useOpenThing } from "./use-view-order.ts";

/** How a kind's things show at a place: additive (Here, From above), override (Applies here), or one per place. */
type Shape = "additive" | "override" | "one-per-place";

/** What the parts share: the place, the reader's actions there, and how a row is drawn. */
type Place = {
	readonly workspace: WorkspaceId;
	readonly narrow: boolean;
	readonly makes: readonly KindName[];
	readonly may: { readonly move: boolean; readonly hide: boolean; readonly rename: boolean };
	readonly hide: (row: ManagedRow, shown: boolean, ctx: Context) => Promise<unknown>;
	readonly remove: (row: ManagedRow, ctx: Context) => Promise<unknown>;
	readonly rename: (row: ManagedRow, name: string, ctx: Context) => Promise<unknown>;
	readonly row: (row: ManagedRow, actions: ReactNode) => ReactNode;
	/** A row's name as the reader sees it (read once for the section: each names read is a subscription). */
	readonly nameOf: (row: ManagedRow) => string;
};

/** What is here in `workspace`, narrowed to `kind` when given (see the file's head). */
export function WhatIsHere({ workspace, kind }: { readonly workspace: WorkspaceId; readonly kind?: ListKind }) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const hide = ws && withTicks(ws, "hide");
	const move = ws && withTicks(ws, "move");
	const rename = ws && withTicks(ws, "rename");
	const listed = useManagedThings(workspace, { kind });
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const action = useAction();
	// Once for the section, not per row: each registry read is a subscription of its own.
	const openThing = useOpenThing();
	const pages = useRegistry(ThingPages);
	const names = useNames();
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const parts = useMemo(() => {
		if (rows === undefined || kinds === undefined) return undefined;
		const additive = rows.filter((row) => shapeOf(kinds, row.kind) === "additive");
		return {
			here: additive.filter((row) => row.from === null),
			above: additive.filter((row) => row.from !== null),
		};
	}, [rows, kinds]);
	const place: Place = {
		workspace,
		narrow,
		makes: makes ?? [],
		may: { move: move !== undefined, hide: hide !== undefined, rename: rename !== undefined },
		hide: (row, shown, ctx) => hide!.hideThing({ thing: row.thing, shown }, ctx),
		remove: (row, ctx) => move!.removeThing({ thing: row.thing }, ctx),
		rename: (row, name, ctx) => rename!.renameThing({ thing: row.thing, name }, ctx),
		nameOf: (row) => names.thing(row.kind, row.name),
		row: (row, actions) => (
			<ThingRow
				Icon={pages?.get(row.kind)?.value.Icon ?? DescriptionIcon}
				actions={actions}
				key={row.thing}
				name={names.thing(row.kind, row.name)}
				narrow={narrow}
				onOpen={() => openThing(workspace, row.thing, row)}
				row={row}
			/>
		),
	};
	// The override and one-per-place kinds shown: those with a thing reaching the place, then those `makes` offers.
	const shapedAs = (shape: Shape) =>
		rows === undefined || kinds === undefined || makes === undefined
			? []
			: unique([
					...rows.map((row) => row.kind),
					...makes.filter(
						(name) => kind === undefined || name === kind.name || kinds[name]?.implements === kind.name,
					),
				]).filter((name) => shapeOf(kinds, name) === shape);
	const overrides = shapedAs("override");
	return (
		<section
			className={styles.part}
			data-narrow={narrow ? "" : undefined}
			// Set once the workspace's reference, its `makes` and the kinds are in: what the parts are drawn from.
			data-things-held={info === undefined || makes === undefined || kinds === undefined ? undefined : ""}
			data-things-what-is-here={workspace}
		>
			<div className={styles.head}>
				<Heading level={4}>{t("hereTitle")}</Heading>
				<NewButton kind={kind} workspace={workspace} />
			</div>
			<FoldedRows
				empty={t("nothingHere")}
				hidden={isHidden}
				hold={readyOr(listed, parts?.here)}
				marker="here"
				order={compareNames}
				render={(row) => <HereRow key={row.thing} place={place} row={row} />}
			/>
			{overrides.length === 0 ? null : <Heading level={4}>{t("appliesHereTitle")}</Heading>}
			{overrides.map((name) => (
				<OverrideEntry key={name} kind={name} place={place} rows={rows ?? []} />
			))}
			{/* Each one-per-place kind its own part (they add up: not Applies here). */}
			{shapedAs("one-per-place").map((name) => (
				<OnePerPlaceEntry key={name} kind={name} place={place} rows={rows ?? []} />
			))}
			<div className={styles.head}>
				<Heading level={4}>{t("fromAboveTitle")}</Heading>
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
			</div>
			<ActionError text={action.error} />
			<FoldedRows
				empty={undefined}
				hidden={isHidden}
				hold={readyOr(listed, parts?.above)}
				marker="above"
				order={compareNames}
				render={(row) => <AboveRow key={row.thing} place={place} row={row} />}
			/>
		</section>
	);
}

/** How the things of kind `name` show at a place, as the kinds view says. */
function shapeOf(kinds: Readonly<Record<string, KindView>>, name: KindName): Shape {
	const kind = kinds[name];
	return kind?.override === true ? "override" : kind?.onePerPlace === true ? "one-per-place" : "additive";
}

/** Whether a row is hidden here (folded under "Hidden"). */
const isHidden = (row: ManagedRow) => row.hidden;

/**
 * `listed` with `rows` in place of its own once both are in; loading while the kinds that split it aren't (never the
 * whole listing in one part); else as it is (loading, failed).
 */
function readyOr(listed: WholeHold<ManagedRow>, rows: readonly ManagedRow[] | undefined): WholeHold<ManagedRow> {
	if (listed.kind !== "ready") return listed;
	return rows === undefined ? LOADING : { kind: "ready", rows };
}

const LOADING = { kind: "loading" } as const;

/** `names` each once, in their first order. */
function unique(names: readonly KindName[]): readonly KindName[] {
	return [...new Set(names)];
}

/** A thing living here: its row, and its disclosure (Rename, Remove, its Settings part, held only while open). */
function HereRow({ place, row }: { readonly place: Place; readonly row: ManagedRow }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			{place.row(
				row,
				<DiscloseButton
					name={place.nameOf(row)}
					narrow={place.narrow}
					onToggle={setOpen}
					open={open}
					thing={row.thing}
				/>,
			)}
			{open ? (
				<li className={styles.disclosed} data-things-disclosed={row.thing}>
					<ThingDetails place={place} row={row} />
				</li>
			) : null}
		</>
	);
}

/** The toggle of a thing's disclosure, named for the thing it opens. */
function DiscloseButton({
	name,
	thing,
	narrow,
	open,
	onToggle,
}: {
	readonly name: string;
	readonly thing: ThingId;
	/** A phone's: 48 px to hit. */
	readonly narrow: boolean;
	readonly open: boolean;
	readonly onToggle: (open: boolean) => void;
}) {
	const { t } = useMessages(page);
	return (
		<IconButton
			aria-expanded={open}
			aria-label={t("thingSettings", name)}
			className={styles.hit}
			data-narrow={narrow ? "" : undefined}
			data-things-disclose={thing}
			hierarchy="tertiary"
			onClick={() => onToggle(!open)}
		>
			{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
		</IconButton>
	);
}

/**
 * A thing here's details: Rename (with Rename), its kind's Settings part, Move (with Move, let in, not fixed:
 * `MoveDialog`; a bare row is never moved) and Remove (with Move, not fixed: a confirm).
 */
function ThingDetails({ place, row }: { readonly place: Place; readonly row: ManagedRow }) {
	const { t } = useMessages(page);
	const [removing, setRemoving] = useState(false);
	const [moving, setMoving] = useState(false);
	const name = place.nameOf(row);
	return (
		<Stack gap="small">
			{place.may.rename && row.letIn ? (
				<RenameField name={row.name} onRename={(next, ctx) => place.rename(row, next, ctx)} />
			) : null}
			{row.letIn ? <ThingPart part="Settings" thing={row.thing} workspace={place.workspace} /> : null}
			{place.may.move && !row.fixed && row.letIn ? (
				<div>
					<Button
						className={styles.wide}
						data-narrow={place.narrow ? "" : undefined}
						data-things-move-open={row.thing}
						hierarchy="secondary"
						onClick={() => setMoving(true)}
					>
						{t("move")}
					</Button>
				</div>
			) : null}
			{moving ? (
				<MoveDialog
					from={place.workspace}
					moving="thing"
					name={name}
					onClose={() => setMoving(false)}
					thing={row.thing}
				/>
			) : null}
			{place.may.move && !row.fixed ? (
				<div>
					<Button
						className={styles.wide}
						data-narrow={place.narrow ? "" : undefined}
						data-things-remove={row.thing}
						hierarchy="secondary"
						onClick={() => setRemoving(true)}
						semantic="negative"
					>
						{t("removeThing")}
					</Button>
				</div>
			) : null}
			{removing ? (
				<Confirm
					label={t("removeThing")}
					onClose={() => setRemoving(false)}
					onConfirm={(ctx) => place.remove(row, ctx)}
					text={t("confirmRemove", name)}
				/>
			) : null}
		</Stack>
	);
}

/** A thing coming down from above: its row with Hide (or Show on a hidden one) for a Hide holder. */
function AboveRow({ place, row }: { readonly place: Place; readonly row: ManagedRow }) {
	return place.row(row, place.may.hide ? <HideSwitch place={place} row={row} /> : null);
}

/** Whether `row` shows here, switched by a Hide holder. */
function HideSwitch({ place, row }: { readonly place: Place; readonly row: ManagedRow }) {
	const { t } = useMessages(page);
	const action = useAction();
	return (
		<>
			{/* 48 px to hit on a phone, the switch drawn as it is (its own area around it). */}
			<Switch.Root
				aria-label={t("shownHere")}
				checked={!row.hidden}
				className={styles.reach}
				data-narrow={place.narrow ? "" : undefined}
				data-things-hide={row.thing}
				onCheckedChange={(shown) => action.run((ctx) => place.hide(row, shown, ctx))}
			>
				<Switch.Thumb />
			</Switch.Root>
			<ActionError text={action.error} />
		</>
	);
}

/** One override kind's entry in Applies here (see the file's head). */
function OverrideEntry({
	place,
	kind,
	rows,
}: {
	readonly place: Place;
	readonly kind: KindName;
	readonly rows: readonly ManagedRow[];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const state = overrideStateOf(rows, kind, place.makes, place.may);
	const [overriding, setOverriding] = useState(false);
	// The one here the person asked to remove: the confirm removes that one, or nothing (gone meanwhile: refused).
	const [using, setUsing] = useState<ManagedRow | undefined>(undefined);
	const [shown, setShown] = useState(false);
	const { inEffect } = state;
	return (
		<Card data-things-applies={kind} data-things-applies-from={fromOf(state)} padded>
			<Stack gap="small">
				<Heading level={5}>{names.kind(kind)}</Heading>
				{inEffect === undefined ? (
					<Text data-things-none-applies="">
						{state.hiddenAbove.length > 0 ? t("noneAppliesHidden") : t("noneApplies")}
					</Text>
				) : (
					<>
						<Stack align="center" direction="row" gap="small" wrap="wrap">
							<Text data-things-applies-thing={inEffect.thing}>{place.nameOf(inEffect)}</Text>
							<FromLabel from={inEffect.from} />
							<DiscloseButton
								name={place.nameOf(inEffect)}
								narrow={place.narrow}
								onToggle={setShown}
								open={shown}
								thing={inEffect.thing}
							/>
						</Stack>
						{shown ? (
							// Held only while open: a workspace's Settings opens without the things' parts.
							<div data-things-disclosed={inEffect.thing}>
								<ThingPart
									part="Settings"
									readOnly={!state.here}
									thing={inEffect.thing}
									workspace={place.workspace}
								/>
							</div>
						) : null}
					</>
				)}
				<Stack direction="row" gap="small" wrap="wrap">
					{state.changeHere ? (
						<Button
							className={styles.wide}
							data-narrow={place.narrow ? "" : undefined}
							data-things-override={kind}
							hierarchy="secondary"
							onClick={() => setOverriding(true)}
						>
							{inEffect === undefined ? t("makeOneHere") : t("overrideHere")}
						</Button>
					) : null}
					{state.useAbove ? (
						<Button
							className={styles.wide}
							data-narrow={place.narrow ? "" : undefined}
							data-things-use-above={kind}
							hierarchy="secondary"
							onClick={() => setUsing(state.mine)}
						>
							{t("useAboveAgain")}
						</Button>
					) : null}
				</Stack>
				{state.hiddenAbove.length === 0 ? null : (
					<ul className={styles.rows} data-things-hidden-above={kind}>
						{state.hiddenAbove.map((row) =>
							place.row(row, state.show ? <HideSwitch place={place} row={row} /> : null),
						)}
					</ul>
				)}
			</Stack>
			{overriding ? (
				<AddThing
					onAdded={() => setOverriding(false)}
					onClose={() => setOverriding(false)}
					start={state.overrides === undefined ? { kind } : { kind, overrides: state.overrides }}
					workspace={place.workspace}
				/>
			) : null}
			{using === undefined ? null : (
				<Confirm
					label={t("useAboveAgain")}
					onClose={() => setUsing(undefined)}
					onConfirm={(ctx) => place.remove(using, ctx)}
					text={
						state.after !== undefined && state.after.from !== null ? (
							<UseAboveText from={state.after.from} kind={names.kind(kind)} />
						) : state.hiddenAbove.length > 0 ? (
							t("confirmUseAboveHidden", names.kind(kind))
						) : (
							t("confirmUseAboveNone", names.kind(kind))
						)
					}
				/>
			)}
		</Card>
	);
}

/** Use the one above again's confirm where one from above applies after: whose (the place it lives in) by name. */
function UseAboveText({ kind, from }: { readonly kind: string; readonly from: WorkspaceId }) {
	const { t } = useMessages(page);
	const held = useWorkspace(from);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	return t("confirmUseAbove", kind, info?.name ?? t("fromAbove"));
}

/** Where the override in effect comes from, for the tests: here, above, or none. */
function fromOf(state: OverrideState): "here" | "above" | "none" {
	return state.inEffect === undefined ? "none" : state.here ? "here" : "above";
}

/** One one-per-place kind's section, "<Kind> here" (see the file's head). */
function OnePerPlaceEntry({
	place,
	kind,
	rows,
}: {
	readonly place: Place;
	readonly kind: KindName;
	readonly rows: readonly ManagedRow[];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const state = onePerPlaceStateOf(rows, kind, place.makes, place.may);
	const [adding, setAdding] = useState(false);
	// The hidden ones from above fold apart (`FoldedRows`), in path order with the shown ones.
	const above: WholeHold<ManagedRow> = { kind: "ready", rows: [...state.above, ...state.hiddenAbove] };
	return (
		// Its own part, under its own heading as Here and From above are: the kind adds up, it applies with the rest.
		<Stack data-things-one-per-place={kind} gap="small">
			<Heading level={4}>{t("kindHere", names.kind(kind))}</Heading>
			<Card padded>
				<Stack gap="small">
					{state.here === undefined ? (
						state.add ? (
							<div>
								<Button
									className={styles.wide}
									data-narrow={place.narrow ? "" : undefined}
									data-things-add-one={kind}
									hierarchy="secondary"
									onClick={() => setAdding(true)}
								>
									{t("addOneHere")}
								</Button>
							</div>
						) : (
							<Text data-things-none-here={kind}>{t("noneHere")}</Text>
						)
					) : (
						<ul className={styles.rows} data-things-one-here={state.here.thing}>
							<HereRow place={place} row={state.here} />
						</ul>
					)}
					<FoldedRows
						empty={undefined}
						hidden={isHidden}
						hold={above}
						marker={`above-${kind}`}
						render={(row) => <AboveOne key={row.thing} place={place} row={row} />}
					/>
				</Stack>
				{adding ? (
					<AddThing
						onAdded={() => setAdding(false)}
						onClose={() => setAdding(false)}
						start={{ kind }}
						workspace={place.workspace}
					/>
				) : null}
			</Card>
		</Stack>
	);
}

/** One of a one-per-place kind from above: its row, Hide for a Hide holder, and its Settings part read-only. */
function AboveOne({ place, row }: { readonly place: Place; readonly row: ManagedRow }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			{place.row(
				row,
				<>
					{place.may.hide ? <HideSwitch place={place} row={row} /> : null}
					{row.letIn ? (
						<DiscloseButton
							name={place.nameOf(row)}
							narrow={place.narrow}
							onToggle={setOpen}
							open={open}
							thing={row.thing}
						/>
					) : null}
				</>,
			)}
			{open ? (
				<li className={styles.disclosed} data-things-disclosed={row.thing}>
					<ThingPart part="Settings" readOnly thing={row.thing} workspace={place.workspace} />
				</li>
			) : null}
		</>
	);
}

/** A confirm in a sheet: `text`, then `label` (doing `onConfirm`, closing on success) and Cancel. */
function Confirm({
	text,
	label,
	onConfirm,
	onClose,
}: {
	readonly text: ReactNode;
	readonly label: string;
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={label}>
			<Stack data-things-confirm="" gap="medium">
				<Text>{text}</Text>
				<ActionError text={action.error} />
				<Stack direction="row" gap="small">
					<Button
						data-things-confirm-yes=""
						disabled={action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await onConfirm(ctx);
								sheet.close();
							})
						}
						semantic="negative"
					>
						{label}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}
