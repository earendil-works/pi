// The AGENTS.md files kind's page parts: its make step (`AgentsFilesMake`: the switches prefilled from the nearest
// AGENTS.md files the person reads at or above the workspace, so a thing made there ("Override here") starts from the
// values above; Next hands all three on) and its Settings part (`AgentsFilesSettings`: a short note and the switches,
// shown to a reader and turned by a caller with Edit, each turn saved at once, unless the host shows the part
// read-only). One column, desktop and phone alike.

import { Button, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import { type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLive,
	useMessages,
	useThings,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";

/** What a new AGENTS.md files thing starts with where the person reads none above: every switch on. */
const ALL_ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };

/**
 * The make step: the switches, starting from the nearest AGENTS.md files the person reads at or above `workspace` (else
 * all on); Next hands all three on as the make's input.
 */
export function AgentsFilesMake({ workspace, onReady }: MakeProps<AgentsFilesSwitches>) {
	const { t } = useMessages(messages);
	const above = useNearestSwitches(workspace);
	// The person's turns; `undefined` while untouched (the values above show).
	const [chosen, setChosen] = useState<AgentsFilesSwitches | undefined>(undefined);
	if (above.kind === "loading") return null;
	const shown = chosen ?? above.switches ?? ALL_ON;
	return (
		<Stack gap="xSmall">
			<Switches onTurn={(name, on) => setChosen({ ...shown, [name]: on })} values={shown} />
			<div>
				<Button data-agents-files-next onClick={() => onReady(shown)}>
					{t("next")}
				</Button>
			</div>
		</Stack>
	);
}

/** The nearest AGENTS.md files' switches the person reads at or above `workspace`: none when there is none to read. */
function useNearestSwitches(
	workspace: WorkspaceId,
): { readonly kind: "loading" } | { readonly kind: "known"; readonly switches: AgentsFilesSwitches | undefined } {
	const listed = useThings(workspace, { kind: AgentsFilesKind });
	// Rows come nearest last; the nearest is the last not hidden here.
	const row = listed.kind === "ready" ? listed.rows.findLast((each) => !each.hidden) : undefined;
	const ref = useLive(
		useHeld(AgentsFilesKind.contract, row === undefined ? undefined : { workspace, thing: row.thing }),
	);
	const read = ref === undefined ? undefined : withTicks(ref, "read");
	const serverGlobal = useWatch(read?.serverGlobal);
	const machineGlobal = useWatch(read?.machineGlobal);
	const workingFolder = useWatch(read?.workingFolder);
	if (listed.kind === "loading") return { kind: "loading" };
	if (row === undefined) return { kind: "known", switches: undefined };
	if (serverGlobal === undefined || machineGlobal === undefined || workingFolder === undefined)
		return { kind: "loading" };
	return { kind: "known", switches: { serverGlobal, machineGlobal, workingFolder } };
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
