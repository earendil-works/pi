// Code mode's Settings part and make form (target §18, §20 "Override here"): its switch, Agents in here can change this
// (`manage`) and a script's default output budget. A flip or a pick changes only its own field in its value's
// transaction, so another person's change meanwhile stays. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { CodemodeKind, FIRST_CODEMODE } from "./codemode-kind.ts";
import { LimitRow } from "./limit-row.tsx";
import { ManageRow } from "./manage-row.tsx";
import { messages } from "./messages.ts";
import { MANAGE } from "./tool-switches.ts";

/** The output budgets offered, in tokens. */
const BUDGETS = [2_000, 5_000, 10_000, 20_000, 50_000] as const;

/** Code mode's switch, budget and switches off, as the form edits them. */
type Fields = {
	readonly enabled: boolean;
	readonly maxOutputTokens: number;
	readonly disabled: (typeof MANAGE)[];
};

/** What the make form hands over. */
type Props = MakeProps<Fields>;

/** What the form starts from of the code mode it overrides. */
const READ = ["enabled", "maxOutputTokens", "disabled"] as const;

/** The make form: starting from the code mode it overrides when given (Override here), else the first values. */
export function CodemodeMake({ overrides, ...props }: Props) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_CODEMODE} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

/** The make form starting from `thing`'s fields, as `useOverriddenStart` keeps them. */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		CodemodeKind,
		props.workspace,
		thing,
		READ,
		(data) => ({ enabled: data.enabled, maxOutputTokens: data.maxOutputTokens, disabled: data.disabled }),
		FIRST_CODEMODE,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over `start`, each change telling the frame. */
function MakeForm({ blocked, onState, prefill, start }: Props & { readonly start: Fields }) {
	const [fields, setFields] = useState<Fields>({ ...start, ...prefill });
	useMakeState(onState, () => ({ kind: "ready", input: fields }), [fields]);
	return (
		<CodemodeRows
			fields={fields}
			pending={blocked}
			onBudget={(maxOutputTokens) => setFields({ ...fields, maxOutputTokens })}
			onManage={blocked ? undefined : (on) => setFields({ ...fields, disabled: on ? [] : [MANAGE] })}
			onSwitch={blocked ? undefined : (enabled) => setFields({ ...fields, enabled })}
			row={CheckRow}
		/>
	);
}

/** The Settings part: shown to a reader (Read), changed by a caller with Edit unless the screen shows it from above. */
export function CodemodeSettings({ held, readOnly }: ThingSettingsProps<typeof CodemodeKind>) {
	const enabled = useWatch(held.can.read?.enabled);
	const maxOutputTokens = useWatch(held.can.read?.maxOutputTokens);
	const disabled = useWatch(held.can.read?.disabled);
	const edit = readOnly ? undefined : held.can.edit;
	const scripts = useAction(held);
	const manage = useAction(held);
	const budget = useAction(held);
	if (enabled === undefined || maxOutputTokens === undefined || disabled === undefined) return null;
	return (
		<Stack aria-busy={scripts.pending || manage.pending || budget.pending} data-codemode-settings gap="xxSmall">
			<CodemodeRows
				fields={{ enabled, maxOutputTokens, disabled }}
				pending={budget.pending}
				switchError={scripts.error}
				manageError={manage.error}
				budgetError={budget.error}
				onBudget={
					edit === undefined
						? undefined
						: (maxOutputTokens) => budget.run((ctx) => edit.configure({ maxOutputTokens }, ctx))
				}
				onManage={
					edit === undefined || manage.pending
						? undefined
						: (on) => manage.run((ctx) => edit.switchTool({ tool: MANAGE, on }, ctx))
				}
				onSwitch={
					edit === undefined || scripts.pending
						? undefined
						: (on) => scripts.run((ctx) => edit.switchCodemode({ on }, ctx))
				}
			/>
		</Stack>
	);
}

/** The note, the two switches and the budget; read only without the handlers. */
function CodemodeRows({
	fields,
	switchError,
	manageError,
	budgetError,
	onSwitch,
	onBudget,
	pending,
	onManage,
	row: Row = SwitchRow,
}: {
	readonly fields: Fields;
	readonly switchError?: string;
	readonly manageError?: string;
	readonly budgetError?: string;
	readonly onSwitch: ((on: boolean) => void) | undefined;
	readonly pending: boolean;
	readonly onBudget: ((budget: number) => void) | undefined;
	readonly onManage: ((on: boolean) => void) | undefined;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("codemodeNote")}</RowNote>
			<RowList data={{ "data-codemode-rows": "" }}>
				<Row
					checked={fields.enabled}
					data={{ "data-codemode-switch": "" }}
					description={t("codemodeSwitchLine")}
					label={t("codemodeSwitch")}
					onChange={onSwitch}
				/>
				{switchError === undefined ? null : (
					<li>
						<ErrorLine text={switchError} />
					</li>
				)}
				<ManageRow row={Row} off={fields.disabled} onSwitch={onManage} />
				{manageError === undefined ? null : (
					<li>
						<ErrorLine text={manageError} />
					</li>
				)}
				<LimitRow
					data={{ "data-codemode-budget": "" }}
					format={(tokens) => t("tokens", tokens)}
					label={t("codemodeBudget")}
					onPick={onBudget}
					pending={pending}
					presets={BUDGETS}
					value={fields.maxOutputTokens}
				/>
			</RowList>
			<ErrorLine text={budgetError} />
			<RowNote>{t("codemodeBudgetLine")}</RowNote>
		</>
	);
}
