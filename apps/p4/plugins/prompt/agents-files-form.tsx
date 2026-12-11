// The AGENTS.md files kind's page parts: its make form (`AgentsFilesMake`: the note and the switches, starting from the
// AGENTS.md files it overrides when the sheet gives one ("Override here", or "+ New" where one applies from above),
// else all on; always ready, the frame's Make hands all three on) and its Settings part (`AgentsFilesSettings`: a short
// note and the switches, shown to a reader and turned by a caller with Edit, each turn saved at once, unless the host
// shows the part read-only). Under the switches, at every place, the files an agent there gets: in a session, its main
// conversation's agent, where it works now ("This session's agent gets:"); at a project or Global, a new session's,
// where new sessions there start (the nearest Session defaults' location, else This device's home: "New sessions here
// get:"). One row lists them, one full path a line, in prompt order, each whole, as the server finds them there
// (`AgentsFilesList`, held as the person: the machine rule decides), kept by the switches shown. The switches are those
// of the thing in effect at the place as the reader sees it (the place's things of the kind, the last let in on and not
// disabled there): shown under another thing (a nearer one overrides it), the part says so in one line instead, and
// holds no list. A reader the machine isn't given to sees one line saying the files can't be shown; so do "Reading…",
// a machine that can't be reached, a session working nowhere, and none found. Read only whatever the reader may edit.
// One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import {
	type FolderPath,
	type KindName,
	type SessionId,
	sessionOf,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	type MakeProps,
	overrideStateOf,
	type ReadOf,
	RowList,
	RowNote,
	SwitchRow,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLive,
	useLocate,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useRefState,
	useThings,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useConversationLocation, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import { useState } from "react";
import { AgentsFilesList, HOME_FOLDER } from "./agents-files-list.ts";
import { type AgentsFilesId, AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";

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

/** The three switches, as Read gives them; `undefined` until all three are in. */
function useSwitches(read: ReadOf<typeof AgentsFilesKind> | undefined): AgentsFilesSwitches | undefined {
	const serverGlobal = useWatch(read?.serverGlobal);
	const machineGlobal = useWatch(read?.machineGlobal);
	const workingFolder = useWatch(read?.workingFolder);
	return serverGlobal === undefined || machineGlobal === undefined || workingFolder === undefined
		? undefined
		: { serverGlobal, machineGlobal, workingFolder };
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
export function AgentsFilesSettings({ workspace, thing, ref, readOnly }: ThingSettingsProps<typeof AgentsFilesKind>) {
	const action = useAction();
	const { t } = useMessages(messages);
	const session = useSessionHere(workspace, thing);
	// `undefined` without Read (Edit gives it).
	const switches = useSwitches(withTicks(ref, "read"));
	const edit = readOnly ? undefined : withTicks(ref, "edit");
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
			{session === undefined ? (
				<NewSessionsFiles switches={switches} thing={thing} workspace={workspace} />
			) : (
				<SessionFiles session={session} switches={switches} thing={thing} />
			)}
		</Stack>
	);
}

/**
 * The session the part is shown at, when the place is a session workspace (as its path says); `undefined` elsewhere.
 * No request of its own: every Settings part is drawn by `ThingPart`, which holds this same Locate.
 */
function useSessionHere(workspace: WorkspaceId, thing: AgentsFilesId): SessionId | undefined {
	const located = useLocate({ workspace, thing });
	return located.kind === "ready" && located.path.at(-1)?.kind === SessionWorkspace.name
		? sessionOf(workspace)
		: undefined;
}

/** What the files' rows are shown for: the thing shown, at the place shown, with its switches. */
type Shown = {
	readonly thing: AgentsFilesId;
	readonly switches: AgentsFilesSwitches;
};

/** In a session: the files its main conversation's agent gets, where it works now (its run's place while it runs). */
function SessionFiles({ session, ...shown }: Shown & { readonly session: SessionId }) {
	const location = useConversationLocation(session, undefined);
	if (location === undefined) return <Line line="reading" />;
	const at = location.running ?? location.chosen;
	if (at === null) return <Line line="nowhere" />;
	return (
		<FilesAt {...shown} heading="agentsFilesSession" machine={at.machine} folder={at.folder} workspace={session} />
	);
}

/**
 * At a project or Global: the files new sessions there get, where they start (the nearest Session defaults' location,
 * else This device's home).
 */
function NewSessionsFiles({ workspace, ...shown }: Shown & { readonly workspace: WorkspaceId }) {
	const { defaults, known } = useNearestDefaults(workspace);
	const devices = useThings(workspace, { kind: ThisDevice });
	if (!known) return <Line line="reading" />;
	const at = defaults?.location ?? null;
	if (at !== null)
		return (
			<FilesAt {...shown} folder={at.folder} heading="agentsFilesNew" machine={at.machine} workspace={workspace} />
		);
	if (devices.kind === "loading") return <Line line="reading" />;
	// This device, as the person sees it here: none listed, its files aren't theirs to see.
	// This device's thing is a machine.
	const device = devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
	if (device === undefined) return <Line line="denied" />;
	return <FilesAt {...shown} folder={HOME_FOLDER} heading="agentsFilesNew" machine={device} workspace={workspace} />;
}

/** No kinds to make and no actions: only what is in effect is asked of `overrideStateOf`. */
const NO_KINDS: readonly KindName[] = [];
const NO_ACTIONS = { move: false, hide: false };

/** Where the files are listed for, and under which heading. */
type At = Shown & {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly folder: FolderPath | typeof HOME_FOLDER;
	readonly heading: "agentsFilesSession" | "agentsFilesNew";
};

/**
 * The files at `machine`'s `folder` (`HOME_FOLDER`: its home) under `heading`, when the thing shown is the one in effect
 * at `workspace` as the reader sees it; else one line.
 */
function FilesAt(at: At) {
	const listed = useThings(at.workspace, { kind: AgentsFilesKind });
	if (listed.kind === "loading") return <Line line="reading" />;
	const inEffect =
		listed.kind === "ready"
			? overrideStateOf(listed.rows, AgentsFilesKind.name, NO_KINDS, NO_ACTIONS).inEffect
			: undefined;
	// A nearer AGENTS.md files thing applies here: its files are not this thing's to show (nor held for nothing).
	if (inEffect !== undefined && inEffect.thing !== at.thing) return <Line line="other" />;
	return <Files {...at} />;
}

/** The files the server finds at the location, kept by the switches shown. */
function Files({ workspace, machine, folder, switches, heading }: At) {
	const { t } = useMessages(messages);
	const held = useHeld(AgentsFilesList, { workspace, machine, folder });
	const live = useLive(held);
	const state = useRefState(held);
	const found = useWatch(live?.files);
	if (state?.kind === "failed" && state.cause.kind === "denied") return <Line line="denied" />;
	if (found === undefined || found.kind === "reading") return <Line line="reading" />;
	if (found.kind === "failed") return <Line line="failed" />;
	const paths = found.files.filter((file) => switches[file.source]).map((file) => file.path);
	if (paths.length === 0) return <Line line="none" />;
	return (
		<>
			<RowNote data={{ "data-agents-files-heading": "" }}>{t(heading)}</RowNote>
			<RowList>
				<TextRow data={{ "data-agents-files-files": "" }} empty="" text={paths.join("\n")} whole />
			</RowList>
		</>
	);
}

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
function Line({ line }: { readonly line: keyof typeof LINES }) {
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
