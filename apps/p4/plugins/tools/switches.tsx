// The coding tools' switches (target §3, §18, §20 "Override here"): one switch per tool the kind knows
// (`CODING_TOOLS`), on unless switched off. The kind's Settings part (`CodingToolsSettings`: shown to a Read holder; a
// switch flipped by an Edit holder switches its tool at once, as every switch in Settings does, and only its tool
// (`switchTool`: another person's flip meanwhile stays), unless shown read-only, as a thing from above is; the kind has
// no view, so opening one shows its Settings face with it) and its make form (`CodingToolsMake`: the sheet's name, then
// the switches starting from the thing it overrides, Override here, else all on; its submit hands them on). One column,
// desktop and phone alike.

import { Button, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import { type CodingToolsId, type ThingId, withTicks } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useThing,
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

/**
 * The make form starting from `thing`'s switches (the coding tools it overrides): their first value read is the form's
 * start and stays, also once the person can't read them any more (the place went quiet while the sheet is open), so
 * Make stores exactly the switches shown. Never blank: a hold of `thing` refused before anything was read starts with
 * every tool on, as a form with nothing to override does.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	// `overrides` comes from the sheet's offer of this kind: a coding tools thing.
	const held = useThing(CodingToolsKind, props.workspace, thing as CodingToolsId);
	const off = useWatch(held.kind === "ready" ? withTicks(held.ref, "read")?.disabled : undefined);
	const [start, setStart] = useState<readonly CodingTool[]>();
	if (start === undefined && off !== undefined) setStart(off);
	else if (start === undefined && held.kind === "denied") setStart(ALL_ON);
	// Until there is a start, an empty element saying how the hold stands (a page test waits on it).
	return start === undefined ? (
		<div data-tools-override-source={held.kind} />
	) : (
		<MakeForm {...props} source={held.kind} start={start} />
	);
}

/**
 * The make form over the switches `start`: the name first, the switches, the submit; `source` says how the hold of the
 * thing it overrides stands now (`ready`, or `denied`: the form keeps its first read, or starts all on), for a page
 * test.
 */
function MakeForm({
	name,
	submit,
	blocked,
	onReady,
	start,
	source,
}: Props & { readonly start: readonly CodingTool[]; readonly source?: "loading" | "denied" | "ready" }) {
	const [off, setOff] = useState(start);
	return (
		<Stack data-tools-override-source={source} gap="small">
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
		<Stack aria-busy={action.pending} data-tools-settings gap="xSmall">
			<ToolSwitches
				off={off}
				// One flip at a time on this page; each flips only its own tool in the store's commit (`switchTool`), so
				// two people flipping different switches at once both hold.
				onSwitch={
					edit === undefined || action.pending
						? undefined
						: (tool, on) => action.run((ctx) => edit.switchTool({ tool, on }, ctx))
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
