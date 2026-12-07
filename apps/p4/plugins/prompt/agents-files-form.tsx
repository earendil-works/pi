// The AGENTS.md files kind's page parts: its make form (`AgentsFilesMake`: the sheet's name first, then the switches,
// starting from the AGENTS.md files it overrides when the sheet gives one ("Override here", or "+ New" where one
// applies from above), else all on; its submit hands all three on) and its Settings part (`AgentsFilesSettings`: a
// short note and the switches, shown to a reader and turned by a caller with Edit, each turn saved at once, unless the
// host shows the part read-only). One column, desktop and phone alike.

import { Button, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import { type ThingId, withTicks } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useThing,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { type AgentsFilesId, AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the make form hands over. */
type Props = MakeProps<AgentsFilesSwitches>;

/** What a new AGENTS.md files thing starts with when it overrides none: every switch on. */
const ALL_ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };

/**
 * The make form: the switches starting from the AGENTS.md files it overrides when given, else all on; the sheet's name
 * first, its submit hands the three switches on.
 */
export function AgentsFilesMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switches (the AGENTS.md files it overrides): their first value read is the
 * form's start and stays, also once the person can't read them any more (the place went quiet while the sheet is
 * open), so Make stores exactly the switches shown. Never blank: a hold of `thing` refused before anything was read
 * starts with every switch on, as a form with nothing to override does.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	// `overrides` comes from the sheet's offer of this kind: an AGENTS.md files thing.
	const held = useThing(AgentsFilesKind, props.workspace, thing as AgentsFilesId);
	const read = held.kind === "ready" ? withTicks(held.ref, "read") : undefined;
	const serverGlobal = useWatch(read?.serverGlobal);
	const machineGlobal = useWatch(read?.machineGlobal);
	const workingFolder = useWatch(read?.workingFolder);
	const [start, setStart] = useState<AgentsFilesSwitches>();
	if (start === undefined && serverGlobal !== undefined && machineGlobal !== undefined && workingFolder !== undefined)
		setStart({ serverGlobal, machineGlobal, workingFolder });
	else if (start === undefined && held.kind === "denied") setStart(ALL_ON);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start`: the name first, the switches, the submit. */
function MakeForm({ name, submit, blocked, onReady, start }: Props & { readonly start: AgentsFilesSwitches }) {
	// The person's turns, starting from `start`.
	const [shown, setShown] = useState(start);
	return (
		<Stack gap="small">
			{name}
			<Switches onTurn={(switch_, on) => setShown({ ...shown, [switch_]: on })} values={shown} />
			<div>
				<Button data-agents-files-make disabled={blocked} onClick={() => onReady(shown)} type="button">
					{submit}
				</Button>
			</div>
		</Stack>
	);
}

/** The Settings part: the note and the switches, turned with Edit where the part isn't read-only; nothing without Read. */
export function AgentsFilesSettings({ ref, readOnly }: ThingSettingsProps<typeof AgentsFilesKind>) {
	const { t } = useMessages(messages);
	const action = useAction();
	// `undefined` without Read (Edit gives it).
	const read = withTicks(ref, "read");
	const serverGlobal = useWatch(read?.serverGlobal);
	const machineGlobal = useWatch(read?.machineGlobal);
	const workingFolder = useWatch(read?.workingFolder);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	if (serverGlobal === undefined || machineGlobal === undefined || workingFolder === undefined) return null;
	const set = edit?.set;
	return (
		<Stack gap="xSmall">
			<Text data-agents-files-note>{t("agentsFilesNote")}</Text>
			<Switches
				disabled={action.pending}
				onTurn={set === undefined ? undefined : (name, on) => action.run((ctx) => set({ [name]: on }, ctx))}
				values={{ serverGlobal, machineGlobal, workingFolder }}
			/>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** The switches, in the order the agent reads their files. */
const SWITCHES = ["serverGlobal", "machineGlobal", "workingFolder"] as const;

/** The three switches showing `values`; without `onTurn` they can't be turned. */
function Switches({
	values,
	onTurn,
	disabled = false,
}: {
	readonly values: AgentsFilesSwitches;
	readonly onTurn: ((name: keyof AgentsFilesSwitches, on: boolean) => void) | undefined;
	readonly disabled?: boolean;
}) {
	const { t } = useMessages(messages);
	return SWITCHES.map((name) => (
		<SelectionControlAndLabel
			control={
				<Switch.Root
					checked={values[name]}
					data-agents-files-switch={name}
					disabled={onTurn === undefined || disabled}
					onCheckedChange={(on) => onTurn?.(name, on)}
				>
					<Switch.Thumb />
				</Switch.Root>
			}
			key={name}
		>
			{t(name)}
		</SelectionControlAndLabel>
	));
}
