// The coding app's default `SettingsSectionView` (target §20, "The settings sheet"): one registry section over the
// model, each thing drawn by its kind's own Settings part (`ThingPart`, held while the section shows; read only where
// it comes from above, editable here: the part checks its own tick):
// - an override kind: the one in effect with where it comes from; Change here (none here, the kind in `makes`: the
//   kind's form starting from the one in effect above) or, with none in effect, Make one here (from the kind's
//   defaults); Use the one above again (one here, not fixed, Move: a confirm naming what applies after, then it deletes
//   the one confirmed); the ones from above hidden here with Show for a Hide holder (never Hide on a shown one);
// - a one-per-place kind: the ones from above in path order, read only, Hide for a Hide holder, the hidden ones with
//   Show; then the one here with Remove, or Add one here (it adds, copying nothing);
// - an additive kind or an interface: the things here, then from above (Hide), the hidden ones folded (Show); Add (the
//   add sheet narrowed to the kind);
// - a custom section: its component with the level. Without a tick a section is read only, never hidden. On a phone its
//   buttons are full width and 48 px.

import { Button, Card, Stack, Text } from "@earendil-works/elanor-react";
import type { KindName, ManagedRow } from "@earendil-works/p4/v1";
import {
	AddThing,
	FromLabel,
	ThingPart,
	useMessages,
	useMessageText,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { messages } from "./messages.ts";
import { ConfirmDialog } from "./name-and-confirm.tsx";
import { closeOf } from "./open-dialog.ts";
import styles from "./settings.module.css";
import type { SettingsModel, SettingsSectionModel } from "./settings-model.ts";
import { HideSwitch, ThingLine } from "./settings-parts.tsx";

/** One section over `model` (see the file's head). */
export function SettingsSectionViewImpl({
	section,
	model,
}: {
	readonly section: SettingsSectionModel;
	readonly model: SettingsModel;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return (
		<Stack data-coding-section-type={section.type} gap="small">
			<span className={styles.title}>{text(section.title)}</span>
			{section.description === undefined ? null : <Text className={styles.quiet}>{text(section.description)}</Text>}
			{(() => {
				switch (section.type) {
					case "loading":
						return <Text>{t("summaryLoading")}</Text>;
					case "override":
						return <OverrideBody kind={section.kind} model={model} state={section.state} />;
					case "onePerPlace":
						return <OnePerPlaceBody kind={section.kind} model={model} state={section.state} />;
					case "additive":
						return <AdditiveBody model={model} section={section} />;
					case "custom":
						return <section.Section workspace={model.level} />;
				}
			})()}
		</Stack>
	);
}

/** A thing with its Settings part: read only from above. */
function WithPart({
	model,
	row,
	actions,
}: {
	readonly model: SettingsModel;
	readonly row: ManagedRow;
	readonly actions?: ReactNode;
}) {
	return (
		<ThingLine
			actions={actions}
			below={
				row.letIn ? (
					<div className={styles.part}>
						<ThingPart part="Settings" readOnly={row.from !== null} thing={row.thing} workspace={model.level} />
					</div>
				) : null
			}
			model={model}
			row={row}
		/>
	);
}

/** A full-width (phone) or plain button. */
function SectionButton({
	marker,
	onClick,
	children,
}: {
	readonly marker: string;
	readonly onClick: () => void;
	readonly children: ReactNode;
}) {
	const narrow = useNarrowViewport();
	return (
		<Button
			className={narrow ? styles.wide : undefined}
			data-coding-section-action={marker}
			hierarchy="secondary"
			onClick={onClick}
		>
			{children}
		</Button>
	);
}

/** An override kind's section body. */
function OverrideBody({
	model,
	kind,
	state,
}: {
	readonly model: SettingsModel;
	readonly kind: KindName;
	readonly state: Extract<SettingsSectionModel, { readonly type: "override" }>["state"];
}) {
	const { t } = useMessages(messages);
	const [dialog, setDialog] = useState<"make" | "useAbove" | undefined>(undefined);
	// The one confirmed is the one removed: a replacement made meanwhile stays.
	const [confirmed, setConfirmed] = useState(state.mine);
	const quiet = state.inEffect === undefined && state.hiddenAbove.length > 0;
	return (
		<Card padded>
			<Stack
				data-coding-override={kind}
				data-coding-override-thing={state.inEffect?.thing}
				data-coding-override-from={state.inEffect === undefined ? "none" : state.here ? "here" : "above"}
				gap="small"
			>
				{state.inEffect === undefined ? (
					<Text data-coding-none-applies="">{quiet ? t("noneHidden") : t("noneApplies")}</Text>
				) : (
					<ul className={styles.rows}>
						<WithPart model={model} row={state.inEffect} />
					</ul>
				)}
				<Stack direction="row" gap="small" wrap="wrap">
					{state.changeHere ? (
						<SectionButton marker="change-here" onClick={() => setDialog("make")}>
							{state.inEffect === undefined ? t("makeOneHere") : t("changeHere")}
						</SectionButton>
					) : null}
					{state.useAbove ? (
						<SectionButton
							marker="use-above"
							onClick={() => {
								setConfirmed(state.mine);
								setDialog("useAbove");
							}}
						>
							{t("useAbove")}
						</SectionButton>
					) : null}
				</Stack>
				{state.hiddenAbove.length === 0 ? null : (
					<>
						<Text className={styles.quiet}>{t("hiddenHere")}</Text>
						<ul className={styles.rows}>
							{state.hiddenAbove.map((row) => (
								<ThingLine
									actions={state.show ? <HideSwitch model={model} row={row} /> : null}
									key={row.thing}
									model={model}
									row={row}
								/>
							))}
						</ul>
					</>
				)}
			</Stack>
			{dialog === "make" ? (
				<AddThing
					onAdded={closeOf(setDialog, "make")}
					onClose={closeOf(setDialog, "make")}
					start={{ kind, overrides: state.overrides }}
					workspace={model.level}
				/>
			) : null}
			{dialog === "useAbove" && confirmed !== undefined ? (
				<ConfirmDialog
					confirm={t("useAbove")}
					onClose={closeOf(setDialog, "useAbove")}
					onConfirm={(ctx) => model.removeThing(confirmed.thing, ctx)}
					text={
						state.after !== undefined ? (
							<Stack gap="xSmall">
								<Text>{t("useAboveConfirm")}</Text>
								<FromLabel from={state.after.from} />
							</Stack>
						) : (
							<Text>{state.hiddenAbove.length > 0 ? t("useAboveHidden") : t("useAboveNone")}</Text>
						)
					}
					title={t("useAbove")}
				/>
			) : null}
		</Card>
	);
}

/** A one-per-place kind's section body. */
function OnePerPlaceBody({
	model,
	kind,
	state,
}: {
	readonly model: SettingsModel;
	readonly kind: KindName;
	readonly state: Extract<SettingsSectionModel, { readonly type: "onePerPlace" }>["state"];
}) {
	const { t } = useMessages(messages);
	const [dialog, setDialog] = useState<"add" | "remove" | undefined>(undefined);
	const here = state.here;
	return (
		<Card padded>
			<Stack data-coding-one-per-place={kind} gap="small">
				<ul className={styles.rows}>
					{state.above.map((row) => (
						<WithPart
							actions={state.hide ? <HideSwitch model={model} row={row} /> : null}
							key={row.thing}
							model={model}
							row={row}
						/>
					))}
					{here === undefined ? null : <WithPart model={model} row={here} />}
				</ul>
				<Stack direction="row" gap="small" wrap="wrap">
					{state.add ? (
						<SectionButton marker="add-one" onClick={() => setDialog("add")}>
							{t("addOneHere")}
						</SectionButton>
					) : null}
					{state.remove ? (
						<SectionButton marker="remove-one" onClick={() => setDialog("remove")}>
							{t("removeHere")}
						</SectionButton>
					) : null}
				</Stack>
				{state.hiddenAbove.length === 0 ? null : (
					<>
						<Text className={styles.quiet}>{t("hiddenHere")}</Text>
						<ul className={styles.rows}>
							{state.hiddenAbove.map((row) => (
								<ThingLine
									actions={state.hide ? <HideSwitch model={model} row={row} /> : null}
									key={row.thing}
									model={model}
									row={row}
								/>
							))}
						</ul>
					</>
				)}
			</Stack>
			{dialog === "add" ? (
				<AddThing
					onAdded={closeOf(setDialog, "add")}
					onClose={closeOf(setDialog, "add")}
					start={{ kind }}
					workspace={model.level}
				/>
			) : null}
			{dialog === "remove" && here !== undefined ? (
				<ConfirmDialog
					confirm={t("removeHere")}
					onClose={closeOf(setDialog, "remove")}
					onConfirm={(ctx) => model.removeThing(here.thing, ctx)}
					text={<Text>{t("removeThing", model.nameOf(here))}</Text>}
					title={t("remove")}
				/>
			) : null}
		</Card>
	);
}

/** An additive kind's or an interface's section body. */
function AdditiveBody({
	model,
	section,
}: {
	readonly model: SettingsModel;
	readonly section: Extract<SettingsSectionModel, { readonly type: "additive" }>;
}) {
	const { t } = useMessages(messages);
	const [adding, setAdding] = useState(false);
	const [unfolded, setUnfolded] = useState(false);
	const hide = (row: ManagedRow) => (section.can.hide ? <HideSwitch model={model} row={row} /> : null);
	return (
		<Stack data-coding-additive={section.kind.name} gap="small">
			{section.here.length === 0 && section.above.length === 0 ? <Text>{t("noneApplies")}</Text> : null}
			<ul className={styles.rows}>
				{section.here.map((row) => (
					<WithPart key={row.thing} model={model} row={row} />
				))}
				{section.above.map((row) => (
					<WithPart actions={hide(row)} key={row.thing} model={model} row={row} />
				))}
			</ul>
			{section.hidden.length === 0 ? null : (
				<Button
					aria-expanded={unfolded}
					data-coding-hidden-fold=""
					hierarchy="tertiary"
					onClick={() => setUnfolded(!unfolded)}
				>
					{t("hiddenCount", section.hidden.length)}
				</Button>
			)}
			{unfolded ? (
				<ul className={styles.rows}>
					{section.hidden.map((row) => (
						<ThingLine actions={hide(row)} key={row.thing} model={model} row={row} />
					))}
				</ul>
			) : null}
			{section.can.add ? (
				<div>
					<SectionButton marker="add" onClick={() => setAdding(true)}>
						{t("add")}
					</SectionButton>
				</div>
			) : null}
			{adding ? (
				<AddThing
					kind={section.kind}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={model.level}
				/>
			) : null}
		</Stack>
	);
}
