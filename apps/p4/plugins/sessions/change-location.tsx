// The command menu's Change location… (target §21, "Commands and keys"), handled by the holder of a location it can
// change, which renders `LocationCommand` (`LocationCommandView`) in its command scope: a session's composer for its
// conversation, with Configure on the session's agent thing (a pick moves the conversation through `moveLocation`, the
// main one's taking the session's default with it, as the header's folder picker), and the start screen for the session
// about to start (a pick sets its location there, as its pill does). Two pages, nested: the machines the person may use
// where the location is used (This device first, then the others by name; one offline is not offered), the current one
// checked; a pick answers the picked machine's folders, as the folder picker offers them without browsing: its home,
// the person's recent folders there, and once a path is typed "Use <path>", a full path or one from `~` (offered once
// the machine's home is known), placed by the machine at the pick (`Files.folder`: what a location stores is the
// machine's spelling; a folder missing is refused there). The files plugin's folder picker is a sheet of its own and
// draws no menu rows, so browsing stays the picker's. Change default location… (`defaults-commands.tsx`) draws the same
// pages over the session defaults' location. A page draws inside the menu, from the node its handler answered: it gets
// the holder as it was then.

import {
	type FacetSelf,
	type FolderPath,
	isFullPath,
	resolvedPath,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { rankLabel } from "@earendil-works/p4/v1/mentions";
import {
	CheckIcon,
	type Command,
	type CommandResult,
	ComputerIcon,
	command,
	FolderIcon,
	HistoryIcon,
	HomeIcon,
	useAction,
	useCommand,
	useHeld,
	useMessages,
	useThings,
} from "@earendil-works/p4/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/p4/v1/web/commands";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import type { LocationCommandProps } from "./contract.web.ts";
import { useConversationLocation } from "./conversation-location.ts";
import { shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";
import { RecentFolders } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";
import { useSessionAgent } from "./session-agent.ts";

/** Change location…: the machines, then a machine's folders. */
export const ChangeLocation: Command = {
	id: sessionsPlugin.id("change-location"),
	title: messages.message("changeLocation"),
	icon: FolderIcon,
};

/** Declares Change location… from the sessions plugin's web facet. */
export function locationCommand(self: FacetSelf): void {
	command(self, ChangeLocation);
}

/**
 * A location as the pages read it: where it is used, the location (`null`: This device's home), how a pick changes it
 * (the holder's own call, through its action: its promise, which the pick answers, so a refusal reaches the base's
 * failure notice; nothing, for a holder taking the change in place, the start screen).
 */
export type Holder = {
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly onChange: (location: Location) => CommandResult;
};

/** The machines' page over `holder`: Change location…'s answer, and Change default location…'s. */
export function locationPage(holder: Holder): CommandResult {
	return { page: <Machines holder={holder} /> };
}

/** `LocationCommand`'s implementation: the handler of a conversation's location or the start screen's. */
export function LocationCommandView(props: LocationCommandProps) {
	return props.kind === "start" ? (
		<StartLocation holder={props} />
	) : (
		<ConversationLocation conversation={props.conversation} session={props.session} />
	);
}

/** The start screen's location: its handler, always. */
function StartLocation({ holder }: { readonly holder: Holder }) {
	useCommand(ChangeLocation, () => locationPage(holder));
	return null;
}

/** What Configure gives on the session's agent thing: no member read (the location is `useConversationLocation`'s). */
const NO_READ = [] as const;

/** A conversation's location, moved with Configure: the handler while it is known and the reader has Configure. */
function ConversationLocation({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const where = useConversationLocation(session, conversation);
	const agent = useSessionAgent(session, NO_READ);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const action = useAction(configure);
	const value = where.kind === "ready" ? where.chosen : undefined;
	useCommand(
		ChangeLocation,
		configure === undefined || value === undefined
			? undefined
			: () =>
					locationPage({
						workspace: session,
						value,
						onChange: (location) => action.run((ctx) => configure.moveLocation({ conversation, location }, ctx)),
					}),
	);
	return null;
}

/** The machines the person may use where the location is used, This device first; a pick answers its folders. */
function Machines({ holder }: { readonly holder: Holder }) {
	const query = useCommandMenuQuery();
	const machines = useMachines(holder.workspace);
	const devices = useThings(holder.workspace, { kind: ThisDevice });
	if (machines.kind !== "ready" || devices.kind !== "ready") return null;
	const device = devices.rows[0]?.thing;
	const usable = machines.rows.filter(
		(row) => row.usable && row.status !== "unavailable" && rankLabel(query, row.name) > 0,
	);
	const rows = [...usable.filter((row) => row.machine === device), ...usable.filter((row) => row.machine !== device)];
	// A `null` location works on This device's home.
	const current = holder.value?.machine ?? device;
	return (
		<CommandGroup title={messages.message("machineHeading")}>
			{rows.map((row) => (
				<CommandItem
					icon={row.machine === current ? CheckIcon : ComputerIcon}
					key={row.machine}
					onPick={() => ({ page: <Folders holder={holder} machine={row.machine} /> })}
					title={row.name}
				/>
			))}
		</CommandGroup>
	);
}

/** What the folders' page reads of the person's recent folders. */
const FOLDERS = ["folders"] as const;

/** No recent folders: while they load, or refused. */
const NO_FOLDERS: readonly FolderPath[] = [];

/** `Files`' hold for the typed path's placing: no member read. */
const NO_FILES_READ = [] as const;

/** A picked machine's folders: a typed path to use, its home, the person's recent folders there. */
function Folders({ holder, machine }: { readonly holder: Holder; readonly machine: MachineId }) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const machines = useMachines(holder.workspace);
	const home = useHome(holder.workspace, machine);
	const recent = useHeld(RecentFolders, { machine }, FOLDERS);
	const files = useHeld(Files, { workspace: holder.workspace, machine }, NO_FILES_READ);
	const action = useAction(files.kind === "ready" ? files.held : undefined);
	const name = machines.kind === "ready" ? machines.rows.find((row) => row.machine === machine)?.name : undefined;
	const homeFolder = home.kind === "known" ? home.home : undefined;
	const pick = (folder: FolderPath) => () => holder.onChange({ machine, folder });
	const current = (folder: FolderPath) => holder.value?.machine === machine && holder.value.folder === folder;
	const typed = query.trim();
	const path = typed === "" ? undefined : isFullPath(typed) ? typed : fromHome(homeFolder, typed);
	const place = files.kind === "ready" ? files.held.plain.folder : undefined;
	const folders = (recent.kind === "ready" ? recent.held.data.folders.rows : NO_FOLDERS).filter(
		(folder) => folder !== homeFolder && rankLabel(query, shortened(folder, home)) > 0,
	);
	return (
		<CommandGroup title={messages.message("folderOnMachine", name ?? machine)}>
			{path === undefined || place === undefined ? null : (
				<CommandItem
					icon={FolderIcon}
					onPick={async () => {
						// The path placed first (its refusal this page's), then the holder's change (its refusal the holder's).
						const placed = await action.run((ctx) => place({ path }, ctx));
						return placed.kind === "done" ? holder.onChange({ machine, folder: placed.value }) : placed;
					}}
					title={t("usePath", typed)}
				/>
			)}
			{homeFolder === undefined || rankLabel(query, t("home")) === 0 ? null : (
				<CommandItem
					hint={homeFolder}
					icon={current(homeFolder) ? CheckIcon : HomeIcon}
					onPick={pick(homeFolder)}
					title={t("home")}
				/>
			)}
			{folders.map((folder) => (
				<CommandItem
					icon={current(folder) ? CheckIcon : HistoryIcon}
					key={folder}
					onPick={pick(folder)}
					title={shortened(folder, home)}
				/>
			))}
		</CommandGroup>
	);
}

/**
 * `typed` read from the machine's home: `~` itself, `~/…` below it, any other relative path below it too; none while
 * the home isn't known.
 */
function fromHome(home: FolderPath | undefined, typed: string): string | undefined {
	if (home === undefined) return undefined;
	// machine-paths: a typed `~` and the separator after it, never a path's own separator.
	const below = typed === "~" ? "" : typed.startsWith("~/") || typed.startsWith("~\\") ? typed.slice(2) : typed;
	return resolvedPath(home, below);
}
