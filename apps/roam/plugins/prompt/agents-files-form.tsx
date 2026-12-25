// The AGENTS.md files kind's make form (`AgentsFilesMake`) and Settings part (`AgentsFilesSettings`).
// The make form starts from the switches of the AGENTS.md files it overrides when the sheet gives one, else all on.
// The files listed under the switches are held as the person (the machine rule decides), and only under the thing in
// effect at the place as the reader sees it: under another thing (a nearer one overrides it), one line says so.

import { Stack } from "@earendil-works/elanor-react";
import type { InputOf, ThingId } from "@earendil-works/pi-roam/v1";
import type { ManageOff } from "@earendil-works/pi-roam/v1/harness";
import {
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	TextRow,
	type ThingSettingsProps,
	useHeld,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { ManageDraft, ManageSetting } from "@earendil-works/pi-roam/v1/web/harness";
import { memo, useState } from "react";
import { AgentsFilesList, applied } from "./agents-files-list.ts";
import { AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { type ListAt, type PlaceLine, PlaceList } from "./place-location.tsx";
import { SourceRows } from "./switches-form.tsx";

/** What the make form hands over. */
type Props = MakeProps<InputOf<typeof AgentsFilesKind>>;

/** What a new AGENTS.md files thing starts with when it overrides none: every switch on. */
const ALL_ON = { serverGlobal: true, machineGlobal: true, workingFolder: true, disabled: [] as ManageOff };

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
		MAKE_READ,
		({ serverGlobal, machineGlobal, workingFolder, disabled }) => ({
			serverGlobal,
			machineGlobal,
			workingFolder,
			disabled,
		}),
		ALL_ON,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start`: the note and the switches, each turn telling the frame. */
function MakeForm({ blocked, onState, start, prefill }: Props & { readonly start: typeof ALL_ON }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(() => ({ ...start, ...prefill }));
	useMakeState(onState, () => ({ kind: "ready", input: shown }), [shown]);
	return (
		<div data-agents-files-make="">
			<RowNote>{t("agentsFilesNote")}</RowNote>
			<SourceRows
				names={FILE_SWITCHES}
				prefix="agents-files"
				label={(name) => t(name)}
				values={shown}
				kind="draft"
				blocked={blocked}
				onTurn={(name, on) => setShown({ ...shown, [name]: on })}
			/>
			<ManageDraft
				blocked={blocked}
				off={shown.disabled ?? []}
				onChange={(disabled) => setShown({ ...shown, disabled })}
			/>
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
	const { t } = useMessages(messages);
	const switches = held.data;
	const set = readOnly ? undefined : held.can.edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-agents-files-note": "" }}>{t("agentsFilesNote")}</RowNote>
			<SourceRows
				names={FILE_SWITCHES}
				prefix="agents-files"
				label={(name) => t(name)}
				values={switches}
				kind="saved"
				held={held}
				save={set === undefined ? undefined : (name, on, ctx) => set({ [name]: on }, ctx)}
			/>
			<ManageSetting held={held} readOnly={readOnly} />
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
	const hold = useHeld(AgentsFilesList, { workspace, machine, folder }, LOOKED);
	if (hold.kind === "unavailable") return <Line line="denied" />;
	if (hold.kind === "failed") return <Line line="failed" />;
	if (hold.kind === "loading") return <Line line="reading" />;
	const { looked } = hold.held.data;
	if (looked.kind !== "found") return <Line line={looked.kind} />;
	const paths = applied(looked.files, switches);
	if (paths.length === 0) return <Line line="none" />;
	return (
		<>
			<RowHeading>
				<span data-agents-files-heading="">{t(HEADINGS[heading])}</span>
			</RowHeading>
			<RowList>
				<TextRow data={{ "data-agents-files-files": "" }} empty="" text={paths.join("\n")} whole />
			</RowList>
		</>
	);
});

/** What `Files` reads of the list: its look. */
const LOOKED = ["looked"] as const;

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

/** What the make form reads of the thing it overrides. */
const MAKE_READ = [...FILE_SWITCHES, "disabled"] as const;
