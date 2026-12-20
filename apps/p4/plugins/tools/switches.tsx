// The coding tools' switches and values (target §3, §18, §20 "Override here"): the kind's Settings part and its make
// form: a switch per tool, then Agents pick their own tools (`manage`). A flip switches only its switch (`switchTool`)
// and a pick changes only its value (`configure`), so another person's change meanwhile stays. One column, desktop and
// phone alike.

import { Dropdown, Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import { MANAGE } from "@earendil-works/p4/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	type OverriddenStart,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	usePopup,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type LimitRowProps, ManageRow } from "@earendil-works/p4/v1/web/harness";
import { useId, useState } from "react";
import {
	CODING_TOOLS,
	type CodingSwitch,
	type CodingTool,
	CodingToolsKind,
	type CodingValues,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** Each tool's label, by its name. */
const LABELS = {
	read: "toolRead",
	write: "toolWrite",
	edit: "toolEdit",
	bash: "toolBash",
} as const satisfies Record<CodingTool, string>;

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled: CodingSwitch[]; readonly maxLines: number; readonly maxBytes: number }>;

/** The switches and values, as the form edits them. */
type Fields = CodingValues & { readonly disabled: readonly CodingSwitch[] };

/** The kind's first values: every tool on, Durable's limits. */
const FIRST: Fields = { disabled: [], maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES };

/** The line limits offered. */
const LINES = [500, 1_000, 2_000, 5_000, 10_000] as const;

/** The byte limits offered, in bytes. */
const BYTES = [25 * 1024, 50 * 1024, 100 * 1024, 200 * 1024, 500 * 1024] as const;

/**
 * The make form: the switches and values starting from the thing it overrides when given (Override here: a place
 * turning one more tool off keeps the ones above off), else all on with Durable's limits.
 */
export function CodingToolsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={FIRST} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switches and values (the coding tools it overrides), as `useOverriddenStart`
 * keeps them: the first read, also once they can't be read any more, or the first values where they can't be read from
 * the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start, source } = useOverriddenStart(
		CodingToolsKind,
		props.workspace,
		thing,
		READ,
		(data): Fields => ({ disabled: data.disabled, maxLines: data.maxLines, maxBytes: data.maxBytes }),
		FIRST,
	);
	return start === undefined ? null : <MakeForm {...props} source={source} start={start} />;
}

/** What the form starts from: the tools switched off and the values. */
const READ = ["disabled", "maxLines", "maxBytes"] as const;

/**
 * The make form over `start`: the note, the switches and the values, each change telling the frame; `source` says how
 * the hold of the thing it overrides stands now (`ready`, or `unavailable`: the form keeps its first read, or starts
 * with the first values), for a page test.
 */
function MakeForm({
	blocked,
	onState,
	prefill,
	start,
	source,
}: Props & { readonly start: Fields; readonly source?: OverriddenStart<unknown>["source"] }) {
	const { t } = useMessages(messages);
	// A Make request's suggestions over where the form starts: each field it gives.
	const [fields, setFields] = useState<Fields>(prefill === undefined ? start : { ...start, ...prefill });
	useMakeState(
		onState,
		() => ({
			kind: "ready",
			input: { disabled: [...fields.disabled], maxLines: fields.maxLines, maxBytes: fields.maxBytes },
		}),
		[fields],
	);
	return (
		<div data-tools-override-source={source}>
			<RowNote>{t("toolsNote")}</RowNote>
			<ToolSwitches
				off={fields.disabled}
				onSwitch={
					blocked
						? undefined
						: (tool, on) => setFields({ ...fields, disabled: switched(fields.disabled, tool, on) })
				}
				row={CheckRow}
			/>
			<ToolLimits onChange={(change) => setFields({ ...fields, ...change })} pending={blocked} values={fields} />
		</div>
	);
}

/**
 * The Settings part: the switches and values, shown to a reader (Read) and changed by a caller with Edit, unless the
 * screen showing them writes elsewhere (`readOnly`: shown from above).
 */
export function CodingToolsSettings({ held, readOnly }: ThingSettingsProps<typeof CodingToolsKind>) {
	const off = useWatch(held.can.read?.disabled);
	const maxLines = useWatch(held.can.read?.maxLines);
	const maxBytes = useWatch(held.can.read?.maxBytes);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const [changed, setChanged] = useState<"switch" | "limit">();
	const { t } = useMessages(messages);
	if (off === undefined || maxLines === undefined || maxBytes === undefined) return null;
	const editing = edit === undefined || action.pending ? undefined : edit;
	return (
		<Stack aria-busy={action.pending} data-tools-settings gap="xxSmall">
			<RowNote>{t("toolsNote")}</RowNote>
			<ToolSwitches
				off={off}
				// One flip at a time on this page; each flips only its own tool in the store's commit (`switchTool`), so
				// two people flipping different switches at once both hold.
				onSwitch={
					editing === undefined
						? undefined
						: (tool, on) => {
								setChanged("switch");
								void action.run((ctx) => editing.switchTool({ tool, on }, ctx));
							}
				}
			/>
			{changed === "switch" ? <ErrorLine text={action.error} /> : null}
			<ToolLimits
				error={changed === "limit" ? action.error : undefined}
				onChange={
					edit === undefined
						? undefined
						: (change) => {
								setChanged("limit");
								void action.run((ctx) => edit.configure(change, ctx));
							}
				}
				pending={action.pending}
				values={{ maxLines, maxBytes }}
			/>
		</Stack>
	);
}

/** `off` with switch `tool` switched on or off. */
function switched(off: readonly CodingSwitch[], tool: CodingSwitch, on: boolean): CodingSwitch[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** One row per tool, then `manage`'s. A make form stages checkboxes and Settings switches tools immediately. */
function ToolSwitches({
	off,
	onSwitch,
	row: Row = SwitchRow,
}: {
	readonly off: readonly CodingSwitch[];
	readonly onSwitch: ((tool: CodingSwitch, on: boolean) => void) | undefined;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<RowList data={{ "data-tools-switches": "" }}>
			{CODING_TOOLS.map((tool) => (
				<Row
					checked={!off.includes(tool)}
					data={{ "data-tools-switch": tool }}
					description={tool === "bash" ? t("toolBashLine") : undefined}
					key={tool}
					label={t(LABELS[tool])}
					onChange={onSwitch === undefined ? undefined : (on) => onSwitch(tool, on)}
				/>
			))}
			<ManageRow off={off} onSwitch={onSwitch === undefined ? undefined : (on) => onSwitch(MANAGE, on)} row={Row} />
		</RowList>
	);
}

/** The two values read and bash return at most; read only without `onChange`. */
function ToolLimits({
	values,
	onChange,
	pending,
	error,
}: {
	readonly pending?: boolean;
	readonly error?: string;
	readonly values: CodingValues;
	readonly onChange: ((change: Partial<CodingValues>) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowHeading>{t("outputLimits")}</RowHeading>
			<RowList data={{ "data-tools-limits": "" }}>
				<LimitRow
					data={{ "data-tools-limit": "lines" }}
					pending={pending}
					format={(lines) => t("lines", lines)}
					label={t("maxLines")}
					onPick={onChange === undefined ? undefined : (maxLines) => onChange({ maxLines })}
					presets={LINES}
					value={values.maxLines}
				/>
				<LimitRow
					data={{ "data-tools-limit": "bytes" }}
					pending={pending}
					format={(bytes) => t("kilobytes", bytes / 1024)}
					label={t("maxBytes")}
					onPick={onChange === undefined ? undefined : (maxBytes) => onChange({ maxBytes })}
					presets={BYTES}
					value={values.maxBytes}
				/>
			</RowList>
			<ErrorLine text={error} />
			<RowNote>{t("limitsNote")}</RowNote>
		</>
	);
}

type LimitProps = LimitRowProps & { readonly pending?: boolean };

/** Keep the picker through a pending write, but unmount its popup when Edit goes away. */
function LimitRow(props: LimitProps) {
	const { label, data, value, format, onPick } = props;
	if (onPick === undefined) return <ValueRow data={data} label={label} value={format(value)} />;
	return <EditableLimit {...props} onPick={onPick} />;
}

function EditableLimit({
	label,
	presets,
	value,
	format,
	onPick,
	pending,
	data,
}: LimitProps & { readonly onPick: (value: number) => void }) {
	const popup = usePopup();
	const id = useId();
	// An agent can set a limit between presets. Keep it in order and checked until another value is picked.
	const values = presets.includes(value) ? presets : [...presets, value].sort((a, b) => a - b);
	const items = values.map((limit) => ({ value: limit, label: format(limit) }));
	const picker = (
		<Dropdown.Root<number>
			items={items}
			onOpenChange={popup.onOpenChange}
			onValueChange={(next) => {
				if (next !== null && next !== value) onPick(next);
			}}
			open={popup.open}
			readOnly={pending}
			value={value}
		>
			<Dropdown.Trigger aria-labelledby={`${id}-label ${id}-value`} id={id} variant="ghost">
				<Dropdown.Value id={`${id}-value`} />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner align="end">
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item data-pick-option={item.value} key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
	return (
		<ValueRow
			control={picker}
			data={data}
			label={
				<label htmlFor={id} id={`${id}-label`}>
					{label}
				</label>
			}
		/>
	);
}
