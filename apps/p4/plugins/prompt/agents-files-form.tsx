// The AGENTS.md files kind's page parts: its make form (`AgentsFilesMake`: the note and the switches, starting from the
// AGENTS.md files it overrides when the sheet gives one ("Override here", or "+ New" where one applies from above),
// else all on; always ready, the frame's Make hands all three on) and its Settings part (`AgentsFilesSettings`: a short
// note and the switches, shown to a reader and turned by a caller with Edit, each turn saved at once, unless the host
// shows the part read-only). Seen from a session (the place the part is shown at is a session workspace, as its path
// says), one row under the switches lists the files the session's main conversation's agent gets now, one path a line,
// in prompt order, each whole (never cut, the home of the machine it was read on shown as `~`). Read only whatever the
// reader may edit. That row says instead "Reading…" before the worker's first read, that a read failed, that none
// apply (no file found, or this thing disabled for the session), or that another AGENTS.md files thing applies there (a
// nearer one overrides this one: its files are not this thing's); Not available when the session's worker object
// can't be held.
// It holds `PromptContext` for that, which wakes the session's worker, as the transcript does. Elsewhere (Global, a
// project) only the note and the switches. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import {
	type SessionId,
	SessionWorkspace,
	sessionOf,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type MakeProps,
	NotAvailable,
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
	useMainConversation,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useRefState,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { type AgentsFilesId, AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import { messages } from "./messages.ts";
import { PromptContext } from "./prompt-context.ts";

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

/** The Settings part: the note and the switches, turned with Edit where the part isn't read-only; nothing without Read. */
export function AgentsFilesSettings({ workspace, thing, ref, readOnly }: ThingSettingsProps<typeof AgentsFilesKind>) {
	const { t } = useMessages(messages);
	const action = useAction();
	const session = useSessionHere(workspace, thing);
	// `undefined` without Read (Edit gives it).
	const read = withTicks(ref, "read");
	const serverGlobal = useWatch(read?.serverGlobal);
	const machineGlobal = useWatch(read?.machineGlobal);
	const workingFolder = useWatch(read?.workingFolder);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	if (serverGlobal === undefined || machineGlobal === undefined || workingFolder === undefined) return null;
	const set = edit?.set;
	return (
		<Stack gap="xxSmall">
			<RowNote data={{ "data-agents-files-note": "" }}>{t("agentsFilesNote")}</RowNote>
			<Switches
				disabled={action.pending}
				onTurn={set === undefined ? undefined : (name, on) => action.run((ctx) => set({ [name]: on }, ctx))}
				values={{ serverGlobal, machineGlobal, workingFolder }}
			/>
			<ErrorLine text={action.error} />
			{session === undefined ? null : <SessionFilesRow session={session} thing={thing} />}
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

/** Under the switches in a session: Not available, one line, or the row of the files' paths, in prompt order. */
function SessionFilesRow({ session, thing }: { readonly session: SessionId; readonly thing: AgentsFilesId }) {
	const { t } = useMessages(messages);
	const files = useSessionFiles(session, thing);
	if (files.kind === "denied") return <NotAvailable />;
	if (files.kind === "line")
		return <RowNote data={{ "data-agents-files-state": files.line }}>{t(LINES[files.line])}</RowNote>;
	return (
		<RowList>
			<TextRow data={{ "data-agents-files-files": "" }} empty="" text={files.paths.join("\n")} whole />
		</RowList>
	);
}

/** What the part shows of the files a session's agent gets: Not available, one line, or the files' paths. */
type SessionFiles =
	| { readonly kind: "denied" }
	| { readonly kind: "line"; readonly line: keyof typeof LINES }
	| { readonly kind: "files"; readonly paths: readonly string[] };

/** Each one-line state's text. */
const LINES = {
	reading: "agentsFilesReading",
	failed: "agentsFilesFailed",
	other: "agentsFilesOther",
	none: "agentsFilesNone",
} as const;

/** The files session `session`'s main conversation's agent gets now, shown under `thing` (see the file's head). */
function useSessionFiles(session: SessionId, thing: AgentsFilesId): SessionFiles {
	// The session's main conversation: its agent thing's `main`, known once that answers.
	const main = useMainConversation(session);
	const held = useHeld(PromptContext, main === undefined ? undefined : { session, conversation: main });
	const live = useLive(held);
	const state = useRefState(held);
	const read = withTicks(live, "read");
	const files = useWatch(read?.agentsFiles);
	if (state?.kind === "failed" || (live !== undefined && read === undefined)) return DENIED;
	if (files === undefined || files.kind === "reading") return { kind: "line", line: "reading" };
	if (files.kind === "failed") return { kind: "line", line: "failed" };
	// A nearer AGENTS.md files thing applies to the agent: its files are not this thing's to show.
	if (files.thing !== null && files.thing !== thing) return { kind: "line", line: "other" };
	if (files.thing === null || files.files.length === 0) return { kind: "line", line: "none" };
	return { kind: "files", paths: files.files };
}

/** The session's worker object refused. */
const DENIED: SessionFiles = { kind: "denied" };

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
