// The settings sheet's own parts and the line every listed thing is drawn with (target §20, "The settings sheet"):
// - `ThingLine`: a thing's icon and name (opening it: its view, or for a row the reader only manages its Settings
//   face), a lock on a fixed one, where it comes from, then the actions given;
// - Other things here: the things living at the level no section claims, by name, each with what the model offers
//   behind a disclosure: its kind's Settings part (held only while open), Rename, Move and Remove; "+ New" (the add
//   sheet; the row appears here);
// - From above: the unclaimed things coming down, each with the Hide the model offers, the hidden ones folded with
//   Show; the level's "Show things from above" (it hides every thing from above, override kinds included). What each
//   row offers is the model's (`OtherRow`, `AboveRow`); the views draw it. On a phone every control is 48 px.

import { Button, IconButton, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import type { ManagedRow } from "@earendil-works/p4/v1";
import {
	ExpandLessIcon,
	ExpandMoreIcon,
	FromLabel,
	LockIcon,
	MoveDialog,
	NewButton,
	ThingPart,
	useAction,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { messages } from "./messages.ts";
import { ConfirmDialog, NameDialog } from "./name-and-confirm.tsx";
import { closeOf } from "./open-dialog.ts";
import styles from "./settings.module.css";
import type { OtherRow, SettingsModel } from "./settings-model.ts";

/** A listed thing's line: icon and name (opening it), lock, where it comes from, `actions`; `below` under it. */
export function ThingLine({
	model,
	row,
	actions,
	below,
}: {
	readonly model: SettingsModel;
	readonly row: ManagedRow;
	readonly actions?: ReactNode;
	readonly below?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const Icon = model.iconOf(row.kind);
	return (
		<li className={styles.thing} data-coding-settings-thing={row.thing}>
			<div className={styles.thingLine}>
				<Button
					className={narrow ? `${styles.thingName} ${styles.touch}` : styles.thingName}
					data-coding-open-thing={row.thing}
					hierarchy="tertiary"
					iconStart={<Icon />}
					onClick={() => model.openThing(row)}
				>
					{model.nameOf(row)}
				</Button>
				{row.fixed ? (
					<span aria-label={t("fixed")} className={styles.mark} data-coding-fixed="" role="img" title={t("fixed")}>
						<LockIcon />
					</span>
				) : null}
				{row.from === null ? null : (
					<span className={styles.from}>
						<FromLabel from={row.from} />
					</span>
				)}
				{actions}
			</div>
			{below}
		</li>
	);
}

/** Other things here (see the file's head). */
export function OtherHereView({ model }: { readonly model: SettingsModel }) {
	const { t } = useMessages(messages);
	const other = model.other;
	if (other.kind === "loading") return <Text>{t("summaryLoading")}</Text>;
	return (
		<Stack gap="small">
			<div className={styles.head}>
				<span className={styles.title}>{t("otherHere")}</span>
				{other.add ? <NewButton workspace={model.level} /> : null}
			</div>
			{other.rows.length === 0 ? <Text>{t("nothingOther")}</Text> : null}
			<ul className={styles.rows}>
				{other.rows.map((one) => (
					<OtherRowView key={one.row.thing} model={model} one={one} />
				))}
			</ul>
		</Stack>
	);
}

/** A thing living here: its line, a disclosure with what the model offers on it (see `OtherRow`). */
function OtherRowView({ model, one }: { readonly model: SettingsModel; readonly one: OtherRow }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [open, setOpen] = useState(false);
	const [dialog, setDialog] = useState<"rename" | "move" | "remove" | undefined>(undefined);
	const { row } = one;
	const touch = narrow ? styles.touch : undefined;
	const name = model.nameOf(row);
	return (
		<ThingLine
			actions={
				one.part || one.rename || one.move || one.remove ? (
					<IconButton
						aria-expanded={open}
						aria-label={t("disclose", name)}
						className={touch}
						data-coding-disclose={row.thing}
						density="compact"
						hierarchy="tertiary"
						onClick={() => setOpen(!open)}
					>
						{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					</IconButton>
				) : null
			}
			below={
				<>
					{open ? (
						<div className={styles.disclosed} data-coding-disclosed={row.thing}>
							<Stack direction="row" gap="small" wrap="wrap">
								{one.rename ? (
									<Button
										className={touch}
										data-coding-rename-thing=""
										hierarchy="secondary"
										onClick={() => setDialog("rename")}
									>
										{t("rename")}
									</Button>
								) : null}
								{one.move ? (
									<Button
										className={touch}
										data-coding-move-thing=""
										hierarchy="secondary"
										onClick={() => setDialog("move")}
									>
										{t("move")}
									</Button>
								) : null}
								{one.remove ? (
									<Button
										className={touch}
										data-coding-remove-thing=""
										hierarchy="secondary"
										onClick={() => setDialog("remove")}
									>
										{t("remove")}
									</Button>
								) : null}
							</Stack>
							{one.part ? <ThingPart part="Settings" thing={row.thing} workspace={model.level} /> : null}
						</div>
					) : null}
					{dialog === "rename" ? (
						<NameDialog
							initial={name}
							onClose={closeOf(setDialog, "rename")}
							onSave={(next, ctx) => model.renameThing(row.thing, next, ctx)}
						/>
					) : dialog === "move" ? (
						<MoveDialog
							from={model.level}
							moving="thing"
							name={name}
							onClose={closeOf(setDialog, "move")}
							thing={row.thing}
						/>
					) : dialog === "remove" ? (
						<ConfirmDialog
							confirm={t("removeHere")}
							onClose={closeOf(setDialog, "remove")}
							onConfirm={(ctx) => model.removeThing(row.thing, ctx)}
							text={t("removeThing", name)}
							title={t("remove")}
						/>
					) : null}
				</>
			}
			model={model}
			row={row}
		/>
	);
}

/** From above (see the file's head). */
export function FromAboveView({ model }: { readonly model: SettingsModel }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const action = useAction();
	const [unfolded, setUnfolded] = useState(false);
	const above = model.fromAbove;
	if (above.kind === "loading") return <Text>{t("summaryLoading")}</Text>;
	const { showsThings } = above;
	return (
		<Stack gap="small">
			<div className={styles.head}>
				<span className={styles.title}>{t("fromAbove")}</span>
				{showsThings === undefined || !above.switchable ? null : (
					<SelectionControlAndLabel
						control={
							<Switch.Root
								checked={showsThings}
								className={narrow ? styles.touchSwitch : undefined}
								data-coding-shows-things=""
								onCheckedChange={(shown) => action.run((ctx) => above.setShowsThings(shown, ctx))}
							>
								<Switch.Thumb />
							</Switch.Root>
						}
					>
						{t("showsThings")}
					</SelectionControlAndLabel>
				)}
			</div>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
			{above.rows.length === 0 && above.hidden.length === 0 ? <Text>{t("nothingAbove")}</Text> : null}
			<ul className={styles.rows}>
				{above.rows.map(({ row, hide }) => (
					<ThingLine
						actions={hide ? <HideSwitch model={model} row={row} /> : null}
						key={row.thing}
						model={model}
						row={row}
					/>
				))}
			</ul>
			{above.hidden.length === 0 ? null : (
				<Button
					aria-expanded={unfolded}
					className={narrow ? styles.touch : undefined}
					data-coding-hidden-fold=""
					hierarchy="tertiary"
					onClick={() => setUnfolded(!unfolded)}
				>
					{t("hiddenCount", above.hidden.length)}
				</Button>
			)}
			{unfolded ? (
				<ul className={styles.rows}>
					{above.hidden.map(({ row, hide }) => (
						<ThingLine
							actions={hide ? <HideSwitch model={model} row={row} /> : null}
							key={row.thing}
							model={model}
							row={row}
						/>
					))}
				</ul>
			) : null}
		</Stack>
	);
}

/** A thing from above's switch, on while it shows here: Hide (off) or Show (on). */
export function HideSwitch({ model, row }: { readonly model: SettingsModel; readonly row: ManagedRow }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const action = useAction();
	return (
		<>
			<Switch.Root
				aria-label={row.hidden ? t("show") : t("hide")}
				checked={!row.hidden}
				className={narrow ? styles.touchSwitch : undefined}
				data-coding-hide={row.thing}
				disabled={action.pending}
				onCheckedChange={(shown) => action.run((ctx) => model.hideThing(row.thing, shown, ctx))}
			>
				<Switch.Thumb />
			</Switch.Root>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</>
	);
}
