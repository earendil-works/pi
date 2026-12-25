// The coding tools' switches and values (target §3, §18, §20 "Override here"): the kind's Settings part and its make
// form: a switch per tool, then Agents in here can change this (`manage`). A flip switches only its switch (`switchTool`)
// and a pick changes only its value (`configure`), so another person's change meanwhile stays. One column, desktop and
// phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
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
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow, type LimitRowProps, ManageRow } from "@earendil-works/pi-roam/v1/web/harness";
import { useState } from "react";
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
			<ToolLimits
				lines={{ pending: blocked, onPick: (maxLines) => setFields({ ...fields, maxLines }) }}
				bytes={{ pending: blocked, onPick: (maxBytes) => setFields({ ...fields, maxBytes }) }}
				values={fields}
			/>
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
	// Each write touches only its own field, so saves of different limits and tool flips can proceed together.
	const action = useAction(held);
	const lines = useAction(held);
	const bytes = useAction(held);
	const { t } = useMessages(messages);
	if (off === undefined || maxLines === undefined || maxBytes === undefined) return null;
	const editing = edit === undefined || action.pending ? undefined : edit;
	return (
		<Stack aria-busy={action.pending || lines.pending || bytes.pending} data-tools-settings gap="xxSmall">
			<RowNote>{t("toolsNote")}</RowNote>
			<ToolSwitches
				off={off}
				onSwitch={
					editing === undefined
						? undefined
						: (tool, on) => action.run((ctx) => editing.switchTool({ tool, on }, ctx))
				}
			/>
			<ErrorLine text={action.error} />
			<ToolLimits
				lines={{
					pending: lines.pending,
					error: lines.error,
					onPick:
						edit === undefined ? undefined : (maxLines) => lines.run((ctx) => edit.configure({ maxLines }, ctx)),
				}}
				bytes={{
					pending: bytes.pending,
					error: bytes.error,
					onPick:
						edit === undefined ? undefined : (maxBytes) => bytes.run((ctx) => edit.configure({ maxBytes }, ctx)),
				}}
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

/** Each limit saves independently. The make form edits both in its draft. */
type LimitEdit = Pick<LimitRowProps, "pending" | "onPick"> & { readonly error?: string };

function ToolLimits({
	values,
	lines,
	bytes,
}: {
	readonly values: CodingValues;
	readonly lines: LimitEdit;
	readonly bytes: LimitEdit;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowHeading>{t("outputLimits")}</RowHeading>
			<RowList data={{ "data-tools-limits": "" }}>
				<LimitRow
					data={{ "data-tools-limit": "lines" }}
					pending={lines.pending}
					format={(lines) => t("lines", lines)}
					label={t("maxLines")}
					onPick={lines.onPick}
					presets={LINES}
					value={values.maxLines}
				/>
				{lines.error === undefined ? null : (
					<li>
						<ErrorLine text={lines.error} />
					</li>
				)}
				<LimitRow
					data={{ "data-tools-limit": "bytes" }}
					pending={bytes.pending}
					format={(bytes) => t("kilobytes", bytes / 1024)}
					label={t("maxBytes")}
					onPick={bytes.onPick}
					presets={BYTES}
					value={values.maxBytes}
				/>
			</RowList>
			<ErrorLine text={bytes.error} />
			<RowNote>{t("limitsNote")}</RowNote>
		</>
	);
}
