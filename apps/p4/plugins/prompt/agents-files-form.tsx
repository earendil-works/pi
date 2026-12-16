// The AGENTS.md files kind's make form (`AgentsFilesMake`) and Settings part (`AgentsFilesSettings`).
// The make form starts from the switches of the AGENTS.md files it overrides when the sheet gives one, else all on.
// The files listed under the switches are held as the person (the machine rule decides), and only under the thing in
// effect at the place as the reader sees it: under another thing (a nearer one overrides it), one line says so.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	SwitchRow,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/p4/v1/web";
import { memo, useState } from "react";
import { AgentsFilesList, applied } from "./agents-files-list.ts";
import { AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { type ListAt, type PlaceLine, PlaceList, useFromHome } from "./place-location.tsx";

/** What the make form hands over. */
type Props = MakeProps<AgentsFilesSwitches>;

/** What a new AGENTS.md files thing starts with when it overrides none: every switch on. */
const ALL_ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };

/** The make form: the switches starting from the AGENTS.md files it overrides when given, else all on. */
export function AgentsFilesMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switches (the AGENTS.md files it overrides), as `useOverriddenStart` keeps
 * them: the first read, also once they stop being readable, or every switch on where they can't be read from the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		AgentsFilesKind,
		props.workspace,
		thing,
		FILE_SWITCHES,
		({ serverGlobal, machineGlobal, workingFolder }) => ({ serverGlobal, machineGlobal, workingFolder }),
		ALL_ON,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start`: the note and the switches, each turn telling the frame. */
function MakeForm({ onState, start }: Props & { readonly start: AgentsFilesSwitches }) {
	const { t } = useMessages(messages);
	// The person's turns, starting from `start`.
	const [shown, setShown] = useState(start);
	useMakeState(onState, () => ({ kind: "ready", input: shown }), [shown]);
	return (
		<div data-agents-files-make="">
			<RowNote>{t("agentsFilesNote")}</RowNote>
			<Switches onTurn={(switch_, on) => setShown({ ...shown, [switch_]: on })} values={shown} />
		</div>
	);
}

/**
 * The Settings part: the note and the switches, turned with Edit where the part isn't read-only, then the files they
 * give at the place shown; nothing without Read.
 */
export function AgentsFilesSettings({
	workspace,
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof AgentsFilesKind, typeof FILE_SWITCHES>) {
	const action = useAction(held);
	const { t } = useMessages(messages);
	const switches = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const set = edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-agents-files-note": "" }}>{t("agentsFilesNote")}</RowNote>
			<Switches
				disabled={action.pending}
				onTurn={set === undefined ? undefined : (name, on) => action.run((ctx) => set({ [name]: on }, ctx))}
				values={switches}
			/>
			<ErrorLine text={action.error} />
			<PlaceList
				kind={AgentsFilesKind}
				Line={Line}
				list={(at) => <Files {...at} switches={switches} />}
				thing={thing}
				workspace={workspace}
			/>
		</Stack>
	);
}

/**
 * The files the server finds at the location, kept by the switches shown. Memoized: the Settings part's own changes (a
 * call pending, its refusal) don't draw it again.
 */
const Files = memo(function Files({
	workspace,
	machine,
	folder,
	switches,
	heading,
}: ListAt & { readonly switches: AgentsFilesSwitches }) {
	const { t } = useMessages(messages);
	const hold = useHeld(AgentsFilesList, { workspace, machine, folder }, FILES);
	const shown = useFromHome(workspace, machine);
	if (hold.kind === "unavailable") return <Line line="denied" />;
	if (hold.kind === "failed") return <Line line="failed" />;
	if (hold.kind === "loading") return <Line line="reading" />;
	const { status, files } = hold.held.data;
	if (status === "reading") return <Line line="reading" />;
	if (status === "failed") return <Line line="failed" />;
	const paths = applied(files.rows, switches);
	if (paths.length === 0) return <Line line="none" />;
	return (
		<>
			<RowNote data={{ "data-agents-files-heading": "" }}>{t(HEADINGS[heading])}</RowNote>
			<RowList>
				<TextRow data={{ "data-agents-files-files": "" }} empty="" text={paths.map(shown).join("\n")} whole />
			</RowList>
		</>
	);
});

/** What `Files` reads of the list: how the look stands, and the files found. */
const FILES = ["status", "files"] as const;

/** Each heading's text. */
const HEADINGS = { session: "agentsFilesSession", new: "agentsFilesNew" } as const;

/** Each one-line state's text. */
const LINES = {
	reading: "agentsFilesReading",
	failed: "agentsFilesFailed",
	other: "agentsFilesOther",
	none: "agentsFilesNone",
	denied: "agentsFilesDenied",
	nowhere: "agentsFilesNowhere",
} as const;

/** One line under the switches instead of the files. */
function Line({ line }: { readonly line: PlaceLine }) {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-agents-files-state": line }}>{t(LINES[line])}</RowNote>;
}

/** The switches, in the order the agent reads their files: what the part's and the form's holds read. */
export const FILE_SWITCHES = ["serverGlobal", "machineGlobal", "workingFolder"] as const;

/** The three switch rows showing `values`; without `onTurn` they can't be turned. */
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
	return (
		<RowList>
			{FILE_SWITCHES.map((name) => (
				<SwitchRow
					checked={values[name]}
					data={{ "data-agents-files-switch": name }}
					disabled={disabled}
					key={name}
					label={t(name)}
					onChange={onTurn === undefined ? undefined : (on) => onTurn(name, on)}
				/>
			))}
		</RowList>
	);
}
