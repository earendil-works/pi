// The coding tools' switches (target §3, §18, §20 "Override here"): one switch per tool the kind knows
// (`CODING_TOOLS`), on unless switched off. The kind's Settings part (`CodingToolsSettings`: shown to a Read holder; a
// switch flipped by an Edit holder switches the tool at once, as every switch in Settings does, unless shown
// read-only, as a thing from above is; the kind has no view, so opening one shows its Settings face with it) and its
// make form (`CodingToolsMake`: the sheet's name, then the switches starting from the thing it overrides, Override
// here, else all on; its submit hands them on). One column, desktop and phone alike.

import { Button, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import { type ThingId, withTicks } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLive,
	useMessages,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { CODING_TOOLS, type CodingTool, CodingToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** Each tool's label, by its name. */
const LABELS = {
	read: "toolRead",
	write: "toolWrite",
	edit: "toolEdit",
	bash: "toolBash",
} as const satisfies Record<CodingTool, string>;

/** What the make form hands over. */
type Props = MakeProps<{ readonly disabled: CodingTool[] }>;

/** Nothing switched off: every tool on. */
const ALL_ON: readonly CodingTool[] = [];

/**
 * The make form: the switches starting from the thing it overrides when given (Override here: a place turning one more
 * tool off keeps the ones above off), else all on; the sheet's name first, its submit hands the switches on.
 */
export function CodingToolsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/** The make form starting from `thing`'s switches (the coding tools it overrides, shown or hidden here). */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const ref = useLive(useHeld(CodingToolsKind.contract, { workspace: props.workspace, thing }));
	const off = useWatch(ref === undefined ? undefined : withTicks(ref, "read")?.disabled);
	return off === undefined ? null : <MakeForm {...props} start={off} />;
}

/** The make form over the switches `start`: the name first, the switches, the submit. */
function MakeForm({ name, submit, blocked, onReady, start }: Props & { readonly start: readonly CodingTool[] }) {
	const [off, setOff] = useState(start);
	return (
		<Stack gap="small">
			{name}
			<ToolSwitches off={off} onSwitch={(tool, on) => setOff(switched(off, tool, on))} />
			<div>
				<Button
					data-tools-make-next
					disabled={blocked}
					onClick={() => onReady({ disabled: [...off] })}
					type="button"
				>
					{submit}
				</Button>
			</div>
		</Stack>
	);
}

/**
 * The Settings part: the switches, shown to a reader (Read) and switched by a caller with Edit, unless the screen
 * showing them writes elsewhere (`readOnly`: shown from above).
 */
export function CodingToolsSettings({ ref, readOnly }: ThingSettingsProps<typeof CodingToolsKind>) {
	const off = useWatch(withTicks(ref, "read")?.disabled);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const action = useAction();
	if (off === undefined) return null;
	return (
		// Busy while a flip is out.
		<Stack aria-busy={action.pending} data-tools-settings gap="xSmall">
			<ToolSwitches
				off={off}
				// One switch at a time: the next flip waits for this one's answer, so it starts from the stored value.
				onSwitch={
					edit === undefined || action.pending
						? undefined
						: (tool, on) => action.run((ctx) => edit.setDisabled(switched(off, tool, on), ctx))
				}
			/>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly CodingTool[], tool: CodingTool, on: boolean): CodingTool[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** One switch per tool the kind knows, on unless in `off`; read-only without `onSwitch`. */
function ToolSwitches({
	off,
	onSwitch,
}: {
	readonly off: readonly CodingTool[];
	readonly onSwitch: ((tool: CodingTool, on: boolean) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<Stack data-tools-switches gap="small">
			{CODING_TOOLS.map((tool) => (
				<SelectionControlAndLabel
					control={
						<Switch.Root
							checked={!off.includes(tool)}
							data-tools-switch={tool}
							disabled={onSwitch === undefined}
							onCheckedChange={(on) => onSwitch?.(tool, on)}
						>
							<Switch.Thumb />
						</Switch.Root>
					}
					key={tool}
				>
					{t(LABELS[tool])}
				</SelectionControlAndLabel>
			))}
		</Stack>
	);
}
