// The agents' port forward tools' switches on the page (target §18, §20 "Override here"): the kind's make form and the
// switches in its Settings part, worded as every agent tools kind's are: the note, one row per tool in plain words (a
// line under it where there is something to know), then Agents in here can change this (`manage`). A flip switches only
// its tool (`switchTool`), so another person's flip meanwhile stays. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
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
import { ManageRow } from "@earendil-works/pi-roam/v1/web/harness";
import { useState } from "react";
import { PORTS_SWITCHES, PortsKind, type PortsSwitch } from "./contract.ts";
import { messages } from "./messages.ts";

/** A tool's row: its label, and the line under it where there is something to know. */
type Row = { readonly label: "toolList" | "toolOpen" | "toolClose"; readonly line?: "toolOpenLine" };

/** Each tool's row, by its switch. */
const ROWS: Readonly<Record<(typeof PORTS_SWITCHES)[number], Row>> = {
	list: { label: "toolList" },
	open: { label: "toolOpen", line: "toolOpenLine" },
	close: { label: "toolClose" },
};

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled?: PortsSwitch[] }>;

/** Nothing switched off: every tool on. */
const ALL_ON: readonly PortsSwitch[] = [];

/**
 * The make form: the switches starting from the thing it overrides when given (Override here: a place turning one more
 * tool off keeps the ones above off), else all on.
 */
export function PortsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/** What the form reads of the thing it overrides. */
const OFF = ["disabled"] as const;

/** The make form starting from `thing`'s switches, as `useOverriddenStart` keeps them. */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(PortsKind, props.workspace, thing, OFF, (data) => data.disabled, ALL_ON);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start` (a Make request's suggestion first): each flip telling the frame. */
function MakeForm({ onState, prefill, start }: Props & { readonly start: readonly PortsSwitch[] }) {
	const { t } = useMessages(messages);
	const [off, setOff] = useState(prefill?.disabled ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { disabled: [...off] } }), [off]);
	return (
		<div data-ports-make>
			<RowNote>{t("toolsNote")}</RowNote>
			<Switches off={off} onSwitch={(name, on) => setOff(switched(off, name, on))} row={CheckRow} />
		</div>
	);
}

/**
 * The switches in the Settings part, under their heading: shown to a reader (Read) and switched by a caller with Edit,
 * unless the screen showing them writes elsewhere (`readOnly`: shown from above).
 */
export function ToolSwitches({ held, readOnly }: Pick<ThingSettingsProps<typeof PortsKind>, "held" | "readOnly">) {
	const off = useWatch(held.can.read?.disabled);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	if (off === undefined) return null;
	return (
		<Stack aria-busy={action.pending} data-ports-tools gap="xxSmall">
			<RowHeading>{t("toolsHeading")}</RowHeading>
			<RowNote>{t("toolsNote")}</RowNote>
			<Switches
				off={off}
				// One flip at a time on this page; each flips only its own switch in the value's transaction
				// (`switchTool`), so two people flipping different switches at once both hold.
				onSwitch={
					edit === undefined || action.pending
						? undefined
						: (tool, on) => action.run((ctx) => edit.switchTool({ tool, on }, ctx))
				}
			/>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly PortsSwitch[], tool: PortsSwitch, on: boolean): PortsSwitch[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** One switch row per tool, on unless its switch is in `off`, then `manage`'s; read-only without `onSwitch`. */
function Switches({
	off,
	onSwitch,
	row: Row = SwitchRow,
}: {
	readonly off: readonly PortsSwitch[];
	readonly onSwitch: ((tool: PortsSwitch, on: boolean) => void) | undefined;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<RowList data={{ "data-switches": "" }}>
			{PORTS_SWITCHES.map((tool) => {
				const { label, line } = ROWS[tool];
				return (
					<Row
						checked={!off.includes(tool)}
						data={{ "data-switch": tool }}
						description={line === undefined ? undefined : t(line)}
						key={tool}
						label={t(label)}
						onChange={onSwitch === undefined ? undefined : (on) => onSwitch(tool, on)}
					/>
				);
			})}
			<ManageRow row={Row} off={off} onSwitch={onSwitch === undefined ? undefined : (on) => onSwitch(MANAGE, on)} />
		</RowList>
	);
}
