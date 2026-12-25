// The model tools' switches (target §3, §18, §20 "Override here"): the kind's Settings part and its make form, a switch
// per tool, then Agents in here can change this (`manage`). A flip switches only its switch (`switchTool`), so another
// person's flip meanwhile stays. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import {
	type Action,
	CheckRow,
	ErrorLine,
	type MakeProps,
	type OverriddenStart,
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
import { ManageRow } from "@earendil-works/pi-roam/v1/web/harness";
import { Fragment, useState } from "react";
import { MODEL_TOOLS, type ModelSwitch, type ModelTool, ModelToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** Each switch's label and line, by its name. */
const LABELS = {
	classifiers: { label: "toolClassifiers", line: "toolClassifiersLine" },
	images: { label: "toolImages", line: "toolImagesLine" },
} as const satisfies Record<ModelTool, { readonly label: string; readonly line: string }>;

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled: ModelSwitch[] }>;

/** Nothing switched off: every tool on. */
const ALL_ON: readonly ModelSwitch[] = [];

/**
 * The make form: the switches starting from the thing it overrides when given (Override here: a place turning one more
 * tool off keeps the ones above off), else all on.
 */
export function ModelToolsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switches (the model tools it overrides), as `useOverriddenStart` keeps them:
 * the first read, also once they can't be read any more, or every tool on where they can't be read from the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start, source } = useOverriddenStart(
		ModelToolsKind,
		props.workspace,
		thing,
		OFF,
		(data) => data.disabled,
		ALL_ON,
	);
	return start === undefined ? null : <MakeForm {...props} source={source} start={start} />;
}

/** What the form starts from: the tools switched off. */
const OFF = ["disabled"] as const;

/**
 * The make form over the switches `start`: the note and the switches, each turn telling the frame; `source` says how
 * the hold of the thing it overrides stands now (`ready`, or `unavailable`: the form keeps its first read, or starts
 * all on), for a page test.
 */
function MakeForm({
	blocked,
	onState,
	prefill,
	start,
	source,
}: Props & { readonly start: readonly ModelSwitch[]; readonly source?: OverriddenStart<unknown>["source"] }) {
	const { t } = useMessages(messages);
	const [off, setOff] = useState(prefill?.disabled ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { disabled: [...off] } }), [off]);
	return (
		<div data-model-tools-override-source={source}>
			<RowNote>{t("toolsNote")}</RowNote>
			<ToolSwitches
				off={off}
				onSwitch={blocked ? undefined : (tool, on) => setOff(switched(off, tool, on))}
				row={CheckRow}
			/>
		</div>
	);
}

/**
 * The Settings part: the switches, shown to a reader (Read) and switched by a caller with Edit, unless the screen
 * showing them writes elsewhere (`readOnly`: shown from above).
 */
export function ModelToolsSettings({ held, readOnly }: ThingSettingsProps<typeof ModelToolsKind>) {
	const off = useWatch(held.can.read?.disabled);
	const edit = readOnly ? undefined : held.can.edit;
	const actions = { classifiers: useAction(held), images: useAction(held), manage: useAction(held) };
	const { t } = useMessages(messages);
	if (off === undefined) return null;
	return (
		<Stack
			aria-busy={actions.classifiers.pending || actions.images.pending || actions.manage.pending}
			data-model-tools-settings
			gap="xxSmall"
		>
			<RowNote>{t("toolsNote")}</RowNote>
			<ToolSwitches
				off={off}
				actions={actions}
				onSwitch={
					edit === undefined
						? undefined
						: (tool, on) => actions[tool].run((ctx) => edit.switchTool({ tool, on }, ctx))
				}
			/>
		</Stack>
	);
}

/** `off` with switch `tool` switched on or off. */
function switched(off: readonly ModelSwitch[], tool: ModelSwitch, on: boolean): ModelSwitch[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** One switch row per tool the kind knows, then `manage`'s, each on unless in `off`; read-only without `onSwitch`. */
function ToolSwitches({
	actions,
	off,
	onSwitch,
	row: Row = SwitchRow,
}: {
	readonly actions?: Readonly<Record<ModelSwitch, Action>>;
	readonly off: readonly ModelSwitch[];
	readonly onSwitch: ((tool: ModelSwitch, on: boolean) => void) | undefined;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<RowList data={{ "data-model-tools-switches": "" }}>
			{MODEL_TOOLS.map((tool) => (
				<Fragment key={tool}>
					<Row
						checked={!off.includes(tool)}
						data={{ "data-model-tools-switch": tool }}
						description={t(LABELS[tool].line)}
						label={t(LABELS[tool].label)}
						disabled={actions?.[tool].pending}
						onChange={onSwitch === undefined ? undefined : (on) => onSwitch(tool, on)}
					/>
					{actions?.[tool].error === undefined ? null : (
						<li>
							<ErrorLine text={actions[tool].error} />
						</li>
					)}
				</Fragment>
			))}
			<ManageRow
				row={Row}
				off={off}
				onSwitch={onSwitch === undefined || actions?.manage.pending ? undefined : (on) => onSwitch(MANAGE, on)}
			/>
			{actions?.manage.error === undefined ? null : (
				<li>
					<ErrorLine text={actions.manage.error} />
				</li>
			)}
		</RowList>
	);
}
