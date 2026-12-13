// The AGENTS.md files kind's page parts: its make form (`AgentsFilesMake`: the note and the switches, starting from the
// AGENTS.md files it overrides when the sheet gives one ("Override here", or "+ New" where one applies from above),
// else all on; always ready, the frame's Make hands all three on) and its Settings part (`AgentsFilesSettings`: a short
// note and the switches, shown to a reader and turned by a caller with Edit, each turn saved at once, unless the host
// shows the part read-only). Under the switches, at every place, the files an agent there gets (`PlaceList`, shared with
// the skills): in a session, its main conversation's agent, where it works now ("This session's agent gets:"); at a
// project or Global, a new session's, where new sessions there start (the nearest Session defaults' location, else This device's home: "New sessions here
// get:"). One row lists them, one full path a line, in prompt order, each whole, as the server finds them there
// (`AgentsFilesList`, held as the person: the machine rule decides), kept by the switches shown. The switches are those
// of the thing in effect at the place as the reader sees it (the place's things of the kind, the last let in on and not
// disabled there): shown under another thing (a nearer one overrides it), the part says so in one line instead, and
// holds no list. A reader the machine isn't given to sees one line saying the files can't be shown; so do "Reading…",
// a machine that can't be reached, a session working nowhere, and none found. Read only whatever the reader may edit.
// One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type MakeProps,
	type ReadOf,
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
	useWatch,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo, useState } from "react";
import { AgentsFilesList } from "./agents-files-list.ts";
import { AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { type ListAt, type PlaceLine, PlaceList } from "./place-location.tsx";

/** What the make form hands over. */
type Props = MakeProps<AgentsFilesSwitches>;

/** What a new AGENTS.md files thing starts with when it overrides none: every switch on. */
const ALL_ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };

/** The make form: the switches starting from the AGENTS.md files it overrides when given, else all on. */
export function AgentsFilesMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switches (the AGENTS.md files it overrides), as `useOverriddenStart` keeps them:
 * the first read, also once they can't be read any more, or every switch on where they can't be read from the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(AgentsFilesKind, props.workspace, thing, useSwitches, ALL_ON);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The three switches, as Read gives them; `undefined` until all three are in. One object while the three stay. */
function useSwitches(read: ReadOf<typeof AgentsFilesKind> | undefined): AgentsFilesSwitches | undefined {
	const serverGlobal = useWatch(read?.serverGlobal);
	const machineGlobal = useWatch(read?.machineGlobal);
	const workingFolder = useWatch(read?.workingFolder);
	return useMemo(
		() =>
			serverGlobal === undefined || machineGlobal === undefined || workingFolder === undefined
				? undefined
				: { serverGlobal, machineGlobal, workingFolder },
		[serverGlobal, machineGlobal, workingFolder],
	);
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
export function AgentsFilesSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof AgentsFilesKind>) {
	const action = useAction(held);
	const { t } = useMessages(messages);
	// `undefined` without Read (Edit gives it).
	const switches = useSwitches(held.can.read);
	const edit = readOnly ? undefined : held.can.edit;
	if (switches === undefined) return null;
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
	if (hold.kind === "unavailable") return <Line line="denied" />;
	if (hold.kind === "failed") return <Line line="failed" />;
	const found = hold.kind === "ready" ? hold.held.data.files : undefined;
	if (found === undefined || found.kind === "reading") return <Line line="reading" />;
	if (found.kind === "failed") return <Line line="failed" />;
	const paths = found.files.filter((file) => switches[file.source]).map((file) => file.path);
	if (paths.length === 0) return <Line line="none" />;
	return (
		<>
			<RowNote data={{ "data-agents-files-heading": "" }}>{t(HEADINGS[heading])}</RowNote>
			<RowList>
				<TextRow data={{ "data-agents-files-files": "" }} empty="" text={paths.join("\n")} whole />
			</RowList>
		</>
	);
});

/** What `Files` reads of the list: the files found. */
const FILES = ["files"] as const;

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
function Line({ line }: { readonly line: PlaceLine | "failed" | "none" }) {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-agents-files-state": line }}>{t(LINES[line])}</RowNote>;
}

/** The switches, in the order the agent reads their files. */
const SWITCHES = ["serverGlobal", "machineGlobal", "workingFolder"] as const;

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
			{SWITCHES.map((name) => (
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
