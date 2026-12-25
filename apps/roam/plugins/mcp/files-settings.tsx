// The mcp.json make form and Settings. Only a session shows file servers, grouped by folder. It reads the worker's
// report from the server (`McpFileStatus`) without starting or keeping a worker. Refused entries expand in place.
// Each server owns its sheet so the sheet closes when the server stops.

import { Heading, Notice, Stack, Text } from "@earendil-works/elanor-react";
import {
	type Context,
	type InputOf,
	type SessionId,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ManageOff } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ActionRow,
	CheckRow,
	ErrorLine,
	LogoutIcon,
	type MakeProps,
	NotAvailable,
	PlugConnectIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SwitchRow,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLocate,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ManageDraft, ManageSetting } from "@earendil-works/pi-roam/v1/web/harness";
import { memo, useCallback, useMemo, useState } from "react";
import type { McpServerKey, McpStatus } from "./contract.ts";
import { McpFileStatus, type PlaceStatus } from "./file-status.ts";
import { FIRST_SWITCHES, type McpFilesId, McpFilesKind, type McpFilesSwitches } from "./files-kind.ts";
import { messages } from "./messages.ts";
import { MCP_FILES_FLOW } from "./own.ts";
import { ConnectionNotice, StatusLine, ToolList } from "./server-settings.tsx";
import { SignInRow } from "./sign-in-row.tsx";

/** Source labels stay the same in the make form and in Settings. The paths are on the session's machine. */
const SWITCHES = ["machineFile", "projectFile"] as const;
const PATHS = { machineFile: "~/.config/pi/mcp.json", projectFile: ".pi/mcp.json" };

/** What a new thing starts with when it overrides none, and what the make form reads of one it overrides. */
const FIRST = { ...FIRST_SWITCHES, disabled: [] as ManageOff };
const MAKE_READ = [...SWITCHES, "disabled"] as const;

/** What the make form hands over. */
type Props = MakeProps<InputOf<typeof McpFilesKind>>;

/** The make form: the switches starting from the MCP files it overrides when given, else `FIRST_SWITCHES`. */
export function McpFilesMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={FIRST} /> : <FromThing {...props} thing={overrides} />;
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
		MAKE_READ,
		({ machineFile, projectFile, disabled }) => ({ machineFile, projectFile, disabled }),
		FIRST,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** The make form over the switches `start`: the note and the switches, each turn telling the frame. */
function MakeForm({ blocked, onState, start, prefill }: Props & { readonly start: typeof FIRST }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(() => ({ ...start, ...prefill }));
	useMakeState(onState, () => ({ kind: "ready", input: shown }), [shown]);
	return (
		<div data-mcp-files-make="">
			<RowNote>{t("filesNote")}</RowNote>
			<RowList>
				{SWITCHES.map((name) => (
					<CheckRow
						key={name}
						checked={shown[name]}
						label={t(name)}
						description={PATHS[name]}
						data={{ "data-mcp-files-switch": name }}
						onChange={(on) => setShown({ ...shown, [name]: on })}
					/>
				))}
			</RowList>
			<ManageDraft
				blocked={blocked}
				off={shown.disabled ?? []}
				onChange={(disabled) => setShown({ ...shown, disabled })}
			/>
		</div>
	);
}

/** The Settings part: see the file's head. */
export function McpFilesSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof McpFilesKind>) {
	const { t } = useMessages(messages);
	const session = useSessionHere(workspace, thing);
	// `undefined` without Read (Edit gives it).
	const read = held.can.read;
	const machineFile = useWatch(read?.machineFile);
	const projectFile = useWatch(read?.projectFile);
	const signIns = useWatch(read?.signIns);
	const editing = held.can.edit;
	const edit = readOnly ? undefined : editing;
	// Signing in changes no source setting. Editors can still sign in when the session inherits the switches.
	const signing = useMemo(
		() => (editing === undefined || signIns === undefined ? undefined : { thing, edit: editing, signIns }),
		[editing, signIns, thing],
	);
	if (machineFile === undefined || projectFile === undefined) return null;
	return (
		<Stack align="stretch" gap="xxSmall">
			<RowNote data={{ "data-mcp-files-note": "" }}>{t("filesNote")}</RowNote>
			<SourceSwitch name="machineFile" checked={machineFile} edit={edit} />
			<SourceSwitch name="projectFile" checked={projectFile} edit={edit} />
			<ManageSetting held={held} readOnly={readOnly} />
			{session === undefined ? null : (
				<>
					<RowHeading>{t("servers")}</RowHeading>
					<SessionServers session={session} signing={signing} thing={thing} />
				</>
			)}
		</Stack>
	);
}

/** Each switch writes just its own field. A pending or refused change shouldn't block the other one. */
function SourceSwitch({
	name,
	checked,
	edit,
}: {
	readonly name: keyof McpFilesSwitches;
	readonly checked: boolean;
	readonly edit: Access<typeof McpFilesKind.contract, "edit"> | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	return (
		<>
			<RowList>
				<SwitchRow
					data={{ "data-mcp-files-switch": name }}
					label={t(name)}
					description={PATHS[name]}
					checked={checked}
					disabled={action.pending}
					onChange={edit === undefined ? undefined : (on) => action.run((ctx) => edit.set({ [name]: on }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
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
 * by URL; `undefined` without Edit.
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
	const refused = problems.flatMap(({ server, path, reason }) => (server === null ? [] : [{ server, path, reason }]));
	const unreadable = problems.filter(({ server }) => server === null);
	const off = files.filter((file) => file.off);
	const hasRows = servers.length + replaced.length + unreadable.length + off.length > 0;
	const line: LineKey | undefined =
		state.kind === "noMachine"
			? "filesNoMachine"
			: state.kind === "reading"
				? "filesReading"
				: !hasRows && refused.length === 0
					? "filesNone"
					: undefined;
	return (
		<Stack align="stretch" data-mcp-files-place={place.folder} gap="xxSmall">
			<Heading data-mcp-files-folder="" level={4} size={6}>
				{place.folder}
			</Heading>
			{hasRows ? (
				<RowList>
					{servers.map((server) => (
						<FileServer key={server.name} machine={place.machine} server={server} signing={signing} />
					))}
					{replaced.map(({ name, url }) => (
						<TextRow
							data={{ "data-mcp-file-replaced": name }}
							key={name}
							text={`${name}\n${t("usesSettingsServer", url)}`}
							empty=""
							whole
						/>
					))}
					{unreadable.map(({ path, reason }) => (
						<TextRow
							data={{ "data-mcp-file-problem": path }}
							key={path}
							text={`${path}: ${reason}`}
							empty=""
							whole
						/>
					))}
					{off.map(({ source, path }) => (
						<TextRow
							data={{ "data-mcp-file-off": source }}
							key={path}
							text={source === "project" ? t("projectFileOff", path) : t("fileOff", path)}
							empty=""
							whole
						/>
					))}
				</RowList>
			) : null}
			{line === undefined ? null : <Line line={line} />}
			{refused.map(({ server, path, reason }) => (
				<Notice.Root key={`${path}\n${server}`} live={false} semantic="warning" data-mcp-status="notLoaded">
					<Notice.Icon />
					<Notice.Trigger data-mcp-file-refused={server} ref={focusOnResolution}>
						{t("notLoaded", server)}
					</Notice.Trigger>
					<Notice.Detail>
						<Text data-mcp-file-reason="">{reason}</Text>
						<Text data-mcp-file-path="">{path}</Text>
					</Notice.Detail>
				</Notice.Root>
			))}
		</Stack>
	);
}

/** If a report replaces the focused refusal with a server, follow it within this folder. */
function focusOnResolution(trigger: HTMLElement | null) {
	if (trigger === null) return;
	return () => {
		if (document.activeElement !== trigger) return;
		const place = trigger.closest("[data-mcp-files-place]");
		// The replacement row may mount later in this commit. Don't take focus back if it moved elsewhere.
		queueMicrotask(() => {
			if (!place?.isConnected || trigger.isConnected || document.activeElement !== document.body) return;
			const rows = place.querySelectorAll<HTMLElement>("[data-mcp-file-server]");
			for (const row of rows) {
				if (row.dataset.mcpFileServer === trigger.dataset.mcpFileRefused) {
					row.focus();
					return;
				}
			}
		});
	};
}

/** One file server's row and tools sheet, including the address and sign-in actions for HTTP servers. */
function FileServer({
	server,
	machine,
	signing,
}: {
	readonly server: PlaceStatus["servers"][number];
	readonly machine: MachineId;
	readonly signing: Signing | undefined;
}) {
	const [open, setOpen] = useState(false);
	const { http, status, tools } = server;
	return (
		<>
			<ServerRow count={tools.length} name={server.name} setOpen={setOpen} status={status.kind} />
			{open ? (
				<RowSheet
					Icon={PlugConnectIcon}
					line={<StatusLine count={tools.length} status={status.kind} />}
					title={server.name}
					onClose={() => setOpen(false)}
				>
					{() => (
						<Stack align="stretch" gap="small">
							<ToolList tools={tools} />
							<ConnectionNotice status={status} />
							{http === null || signing === undefined ? null : (
								<FileSignIn
									key={http.key}
									alias={server.name}
									asks={status.kind === "signIn"}
									http={http}
									machine={machine}
									signing={signing}
								/>
							)}
							{http === null ? null : (
								<RowList>
									<TextRow data={{ "data-mcp-file-url": "" }} text={http.url} empty="" whole />
								</RowList>
							)}
						</Stack>
					)}
				</RowSheet>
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

/** Reports replace every server object. Pass only the displayed fields and a stable setter to skip unchanged rows. */
const ServerRow = memo(function ServerRow({
	name,
	status,
	count,
	setOpen,
}: {
	readonly name: string;
	readonly status: McpStatus["kind"];
	readonly count: number;
	readonly setOpen: (open: boolean) => void;
}) {
	return (
		<ValueRow
			control={<StatusLine count={count} status={status} />}
			data={{ "data-mcp-file-server": name }}
			label={name}
			onChoose={() => setOpen(true)}
		/>
	);
});
