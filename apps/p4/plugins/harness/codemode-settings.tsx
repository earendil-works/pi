// Code mode's Settings part and make form (target §18, §20 "Override here"): its switch and a script's default output
// budget. A flip or a pick changes only its own field in the store's commit, so another person's change meanwhile
// stays. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import {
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
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { CodemodeKind, DEFAULT_MAX_OUTPUT_TOKENS } from "./codemode-kind.ts";
import { LimitRow } from "./limit-row.tsx";
import { messages } from "./messages.ts";

/** The output budgets offered, in tokens. */
const BUDGETS = [2_000, 5_000, 10_000, 20_000, 50_000] as const;

/** Code mode's switch and budget, as the form edits them. */
type Fields = { readonly enabled: boolean; readonly maxOutputTokens: number };

/** What the make form hands over. */
type Props = MakeProps<Fields>;

/** The kind's first values: on, Durable's budget. */
const FIRST: Fields = { enabled: true, maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS };

/** What the form starts from of the code mode it overrides. */
const READ = ["enabled", "maxOutputTokens"] as const;

/** The make form: starting from the code mode it overrides when given (Override here), else the first values. */
export function CodemodeMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={FIRST} /> : <FromThing {...props} thing={overrides} />;
}

/** The make form starting from `thing`'s fields, as `useOverriddenStart` keeps them. */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		CodemodeKind,
		props.workspace,
		thing,
		READ,
		(data) => ({ enabled: data.enabled, maxOutputTokens: data.maxOutputTokens }),
		FIRST,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over `start`, each change telling the frame. */
function MakeForm({ onState, start }: Props & { readonly start: Fields }) {
	const [fields, setFields] = useState(start);
	useMakeState(onState, () => ({ kind: "ready", input: fields }), [fields]);
	return (
		<CodemodeRows
			fields={fields}
			onBudget={(maxOutputTokens) => setFields({ ...fields, maxOutputTokens })}
			onSwitch={(enabled) => setFields({ ...fields, enabled })}
		/>
	);
}

/** The Settings part: shown to a reader (Read), changed by a caller with Edit unless the screen shows it from above. */
export function CodemodeSettings({ held, readOnly }: ThingSettingsProps<typeof CodemodeKind>) {
	const enabled = useWatch(held.can.read?.enabled);
	const maxOutputTokens = useWatch(held.can.read?.maxOutputTokens);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	if (enabled === undefined || maxOutputTokens === undefined) return null;
	const editing = edit === undefined || action.pending ? undefined : edit;
	return (
		<Stack aria-busy={action.pending} data-codemode-settings gap="xxSmall">
			<CodemodeRows
				fields={{ enabled, maxOutputTokens }}
				onBudget={
					editing === undefined
						? undefined
						: (budget) => action.run((ctx) => editing.configure({ maxOutputTokens: budget }, ctx))
				}
				onSwitch={
					editing === undefined ? undefined : (on) => action.run((ctx) => editing.switchCodemode({ on }, ctx))
				}
			/>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** The note, the switch and the budget; read only without the handlers. */
function CodemodeRows({
	fields,
	onSwitch,
	onBudget,
}: {
	readonly fields: Fields;
	readonly onSwitch: ((on: boolean) => void) | undefined;
	readonly onBudget: ((budget: number) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("codemodeNote")}</RowNote>
			<RowList data={{ "data-codemode-rows": "" }}>
				<SwitchRow
					checked={fields.enabled}
					data={{ "data-codemode-switch": "" }}
					description={t("codemodeSwitchLine")}
					label={t("codemodeSwitch")}
					onChange={onSwitch}
				/>
				<LimitRow
					data={{ "data-codemode-budget": "" }}
					description={t("codemodeBudgetLine")}
					format={(tokens) => t("tokens", tokens)}
					label={t("codemodeBudget")}
					onPick={onBudget}
					presets={BUDGETS}
					value={fields.maxOutputTokens}
				/>
			</RowList>
		</>
	);
}
