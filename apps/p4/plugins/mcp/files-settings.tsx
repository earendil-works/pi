// The MCP files kind's page parts (`McpFilesMake`, `McpFilesSettings`); seen from a session, its file servers' status.
// The status is `McpFileStatus` on the server, as the session's worker reports it: the part never starts a worker nor
// keeps one up. Each sheet is its row's own, so a server that stops or an entry fixed while its sheet is open takes the
// sheet with it. A server by URL's sheet offers a caller with Edit its sign-in (`FileSignIn`), also where the part is
// read only: signing in changes no setting, and only a session shows the servers.

import { Stack, Text } from "@earendil-works/elanor-react";
import { type Context, type SessionId, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	type Access,
	ActionRow,
	CheckRow,
	ErrorLine,
	LogoutIcon,
	type MakeProps,
	NotAvailable,
	RowList,
	RowNote,
	type Sheet,
	SheetFrame,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLocate,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { memo, useCallback, useMemo, useState } from "react";
import type { McpServerKey, McpStatus } from "./contract.ts";
import { McpFileStatus, type PlaceStatus } from "./file-status.ts";
import { FIRST_SWITCHES, type McpFilesId, McpFilesKind, type McpFilesSwitches } from "./files-kind.ts";
import styles from "./files-settings.module.css";
import { messages } from "./messages.ts";
import { MCP_FILES_FLOW, statusProblem } from "./own.ts";
import { ProblemLines, StatusDot, StatusLine, ToolList } from "./server-settings.tsx";
import { SignInRow } from "./sign-in-row.tsx";

/** What the make form hands over. */
type Props = MakeProps<McpFilesSwitches>;

/** The make form: the switches starting from the MCP files it overrides when given, else `FIRST_SWITCHES`. */
export function McpFilesMake({ overrides, ...props }: Props) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_SWITCHES} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

/**
 * The make form starting from `thing`'s switches (the MCP files it overrides), as `useOverriddenStart` keeps them: the
 * first read, also once they can't be read any more, or `FIRST_SWITCHES` where they can't be read from the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		McpFilesKind,
		props.workspace,
		thing,
		SWITCHES,
		({ machineFile, projectFile }) => ({ machineFile, projectFile }),
		FIRST_SWITCHES,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start`: the note and the switches, each turn telling the frame. */
function MakeForm({ onState, start, prefill }: Props & { readonly start: McpFilesSwitches }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(() => ({ ...start, ...prefill }));
	useMakeState(onState, () => ({ kind: "ready", input: shown }), [shown]);
	return (
		<div data-mcp-files-make="">
			<RowNote>{t("filesNote")}</RowNote>
			<Switches onTurn={(name, on) => setShown({ ...shown, [name]: on })} values={shown} row={CheckRow} />
		</div>
	);
}

/** The Settings part: see the file's head. */
export function McpFilesSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof McpFilesKind>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const session = useSessionHere(workspace, thing);
	// `undefined` without Read (Edit gives it).
	const read = held.can.read;
	const machineFile = useWatch(read?.machineFile);
	const projectFile = useWatch(read?.projectFile);
	const signIns = useWatch(read?.signIns);
	const editing = held.can.edit;
	const edit = readOnly ? undefined : editing;
	// Signing in is no change of the thing's settings, and only a session shows the servers to sign in to: it is
	// offered to a caller with Edit also where the part is shown read only (from above, the session's own place).
	const signing = useMemo(
		() => (editing === undefined || signIns === undefined ? undefined : { thing, edit: editing, signIns }),
		[editing, signIns, thing],
	);
	if (machineFile === undefined || projectFile === undefined) return null;
	const set = edit?.set;
	return (
		<Stack align="stretch" gap="xxSmall">
			<RowNote data={{ "data-mcp-files-note": "" }}>{t("filesNote")}</RowNote>
			<Switches
				disabled={action.pending}
				onTurn={set === undefined ? undefined : (name, on) => action.run((ctx) => set({ [name]: on }, ctx))}
				values={{ machineFile, projectFile }}
			/>
			<ErrorLine text={action.error} />
			{session === undefined ? null : <SessionServers session={session} signing={signing} thing={thing} />}
		</Stack>
	);
}

/**
 * The session the part is shown at, when the place is a session workspace (as its path says); `undefined` elsewhere.
 * No request of its own: every Settings part is drawn by `ThingPart`, which holds this same Locate.
 */
function useSessionHere(workspace: WorkspaceId, thing: McpFilesId): SessionId | undefined {
	const located = useLocate({ kind: "thing", workspace, thing });
	return located.kind === "ready" && located.path.at(-1)?.kind === SessionWorkspace.name
		? sessionOf(workspace)
		: undefined;
}

/**
 * Under the switches in a session: Not available, one line, or each location's servers (see the file's head), read on
 * the server, so showing the part never starts a worker.
 */
function SessionServers({
	session,
	thing,
	signing,
}: {
	readonly session: SessionId;
	readonly thing: McpFilesId;
	readonly signing: Signing | undefined;
}) {
	const hold = useHeld(McpFileStatus, { session }, STATUS);
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return <Line line="filesReading" />;
	const { status } = hold.held.data;
	if (status === null) return <Line line="filesStopped" />;
	if (status.kind === "reading") return <Line line="filesReading" />;
	// A nearer MCP files thing applies to the agents: its servers are not this thing's to show.
	if (status.thing !== null && status.thing !== thing) return <Line line="filesOther" />;
	if (status.thing === null || status.places.length === 0) return <Line line="filesNone" />;
	return (
		<Stack align="stretch" data-mcp-files-places="" gap="xxSmall">
			{status.places.map((place) => (
				<Place key={`${place.machine}\n${place.folder}`} place={place} signing={signing} />
			))}
		</Stack>
	);
}

/** What `SessionServers` reads of the session's report: its status. */
const STATUS = ["status"] as const;

/** A one-line state. */
type LineKey = "filesReading" | "filesStopped" | "filesOther" | "filesNone" | "filesNoMachine";

/** One line saying what the part shows instead of servers. */
function Line({ line }: { readonly line: LineKey }) {
	const { t } = useMessages(messages);
	return <RowNote data={{ "data-mcp-files-state": line }}>{t(line)}</RowNote>;
}

/**
 * The MCP files thing the part shows as a caller with Edit has it, with its sign-ins: what signs a person in to a server
 * by URL; `undefined` without Edit, or read-only.
 */
type Signing = {
	readonly thing: McpFilesId;
	readonly edit: Access<typeof McpFilesKind.contract, "edit">;
	readonly signIns: Readonly<Record<string, string>>;
};

/**
 * One location's servers: its folder, each server's row, each server by URL a Settings server replaces, each entry left
 * out; or why none run there.
 */
function Place({ place, signing }: { readonly place: PlaceStatus; readonly signing: Signing | undefined }) {
	const { t } = useMessages(messages);
	const { state, servers } = place;
	const files = state.kind === "read" ? state.files : [];
	const replaced = state.kind === "read" ? state.replaced : [];
	const problems = files.flatMap((file) => file.problems.map((problem) => ({ path: file.path, ...problem })));
	// An entry left out is a row of its own, beside the servers that run: its reason a press away.
	const refused = problems.flatMap(({ server, path, reason }) => (server === null ? [] : [{ server, path, reason }]));
	const unreadable = problems.filter(({ server }) => server === null);
	const off = files.filter((file) => file.off);
	const line: LineKey | undefined =
		state.kind === "noMachine"
			? "filesNoMachine"
			: state.kind === "reading"
				? "filesReading"
				: servers.length === 0 && problems.length === 0 && off.length === 0 && replaced.length === 0
					? "filesNone"
					: undefined;
	return (
		<Stack align="stretch" data-mcp-files-place={place.folder} gap="xxSmall">
			<h3 className={styles.folder} data-mcp-files-folder="">
				{place.folder}
			</h3>
			{line === undefined ? null : <Line line={line} />}
			{servers.length === 0 && refused.length === 0 && replaced.length === 0 ? null : (
				<RowList>
					{servers.map((server) => (
						<FileServer key={server.name} machine={place.machine} server={server} signing={signing} />
					))}
					{replaced.map(({ name, url }) => (
						<ValueRow
							data={{ "data-mcp-file-replaced": name }}
							key={name}
							label={name}
							value={t("usesSettingsServer", url)}
						/>
					))}
					{refused.map(({ server, path, reason }) => (
						<Refused key={`${path}\n${server}`} path={path} reason={reason} server={server} />
					))}
				</RowList>
			)}
			{unreadable.map(({ path, reason }) => (
				<RowNote data={{ "data-mcp-file-problem": path }} key={path}>
					{`${path}: ${reason}`}
				</RowNote>
			))}
			{off.map(({ source, path }) => (
				<RowNote data={{ "data-mcp-file-off": source }} key={path}>
					{source === "project" ? t("projectFileOff", path) : t("fileOff", path)}
				</RowNote>
			))}
		</Stack>
	);
}

/**
 * A server a file gives: its row and, while open, its sheet (its address for a server by URL, its status, its problem,
 * its tools, and for a caller with Edit its sign-in: Sign in while it asks for one, Sign in again and Sign out while
 * one is kept). The sheet is this component's own: a server that stops (its entry removed or turned off) takes its
 * sheet and its history entry with it.
 */
function FileServer({
	server,
	machine,
	signing,
}: {
	readonly server: PlaceStatus["servers"][number];
	readonly machine: MachineId;
	readonly signing: Signing | undefined;
}) {
	const sheet = useSheet();
	const problem = statusProblem(server.status);
	const { http } = server;
	return (
		<>
			<ServerRow count={server.tools.length} name={server.name} open={sheet.open} status={server.status.kind} />
			{sheet.isOpen(SERVER) ? (
				<SheetFrame onClose={sheet.close} title={server.name}>
					<Stack align="stretch" gap="small">
						{http === null ? null : (
							<Text className={styles.muted} data-mcp-file-url="">
								{http.url}
							</Text>
						)}
						<StatusLine count={server.tools.length} status={server.status.kind} />
						{problem === null ? null : (
							<ProblemLines problem={problem} retrying={server.status.kind === "failed"} />
						)}
						{http === null || signing === undefined ? null : (
							<FileSignIn
								alias={server.name}
								asks={server.status.kind === "signIn"}
								http={http}
								machine={machine}
								signing={signing}
							/>
						)}
						<ToolList tools={server.tools} />
					</Stack>
				</SheetFrame>
			) : null}
		</>
	);
}

/**
 * A server by URL's sign-in rows, through the MCP files thing's Edit: Sign in while it asks for one (`asks`), Sign in
 * again and Sign out while one is kept for its key; none otherwise. The sign-in is for the server named `alias` at its
 * address, reached from `machine` (the place's), whose fetch its requests go through.
 */
function FileSignIn({
	alias,
	http,
	machine,
	asks,
	signing,
}: {
	readonly alias: string;
	readonly http: { readonly url: string; readonly key: McpServerKey };
	readonly machine: MachineId;
	readonly asks: boolean;
	readonly signing: Signing;
}) {
	const { t } = useMessages(messages);
	const { thing, edit, signIns } = signing;
	const action = useAction(edit);
	const { url, key } = http;
	const kept = Object.hasOwn(signIns, key);
	const start = useCallback(
		(method: string, context: Context) => edit.startSignIn({ method, alias, url, machine }, context),
		[alias, edit, machine, url],
	);
	const finish = useCallback((attempt: AttemptId, context: Context) => edit.signIn({ attempt }, context), [edit]);
	if (!kept && !asks) return null;
	return (
		<>
			<SignInRow
				finish={finish}
				flow={MCP_FILES_FLOW}
				name={alias}
				of={edit}
				signIn={kept ? "again" : "ask"}
				start={start}
				target={key}
				thing={thing}
			/>
			{kept ? (
				<RowList>
					<ActionRow
						data={{ "data-mcp-sign-out": "" }}
						disabled={action.pending}
						Icon={LogoutIcon}
						label={t("signOut")}
						onChoose={() => action.run((ctx) => edit.signOut({ key }, ctx))}
					/>
				</RowList>
			) : null}
			<ErrorLine text={action.error} />
		</>
	);
}

/** A server's sheet, its component's own. */
const SERVER = "server";

/**
 * An entry a file left out (`server` in the file at `path`): its row and, while open, its sheet saying why (`reason`).
 * The sheet is this component's own: an entry fixed takes its sheet and its history entry with it, and two entries of
 * one name in two files open one sheet each.
 */
function Refused({
	server,
	path,
	reason,
}: {
	readonly server: string;
	readonly path: string;
	readonly reason: string;
}) {
	const sheet = useSheet();
	return (
		<>
			<ValueRow
				control={<NotLoaded />}
				data={{ "data-mcp-file-refused": server }}
				label={server}
				onChoose={() => sheet.open(REFUSED)}
			/>
			{sheet.isOpen(REFUSED) ? (
				<SheetFrame onClose={sheet.close} title={server}>
					<Stack align="stretch" gap="small">
						<NotLoaded />
						<Text className={styles.reason} data-mcp-file-reason="">
							{reason}
						</Text>
						<Text className={styles.muted}>{path}</Text>
					</Stack>
				</SheetFrame>
			) : null}
		</>
	);
}

/** An entry left out's sheet, its component's own. */
const REFUSED = "refused";

/**
 * One server's row: its name and its status line, a press opening its sheet (`open`, the place's sheet's: one function
 * for its life). It takes only what it draws: the status arrives as new objects with every change, so a row renders
 * only when its own server changed.
 */
const ServerRow = memo(function ServerRow({
	name,
	status,
	count,
	open,
}: {
	readonly name: string;
	readonly status: McpStatus["kind"];
	readonly count: number;
	readonly open: Sheet["open"];
}) {
	return (
		<ValueRow
			control={<StatusLine count={count} status={status} />}
			data={{ "data-mcp-file-server": name }}
			label={name}
			onChoose={() => open(SERVER)}
		/>
	);
});

/** An entry a file left out, in one line: its dot and "Not loaded". */
function NotLoaded() {
	const { t } = useMessages(messages);
	return (
		<Text data-mcp-status="notLoaded">
			<StatusDot status="failed" />
			{t("notLoaded")}
		</Text>
	);
}

/** The switches, in the order their files are read. */
const SWITCHES = ["machineFile", "projectFile"] as const;

/** The two switch rows showing `values`; without `onTurn` they can't be turned. */
function Switches({
	values,
	onTurn,
	disabled = false,
	row: Row = SwitchRow,
}: {
	readonly values: McpFilesSwitches;
	readonly onTurn: ((name: keyof McpFilesSwitches, on: boolean) => void) | undefined;
	readonly disabled?: boolean;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<RowList>
			{SWITCHES.map((name) => (
				<Row
					checked={values[name]}
					data={{ "data-mcp-files-switch": name }}
					disabled={disabled}
					key={name}
					label={t(name)}
					onChange={onTurn === undefined ? undefined : (on) => onTurn(name, on)}
				/>
			))}
		</RowList>
	);
}
