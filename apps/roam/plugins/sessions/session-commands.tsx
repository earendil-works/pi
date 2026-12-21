// The sessions plugin's commands (target §21, "Commands and keys"). A view showing a session (the coding app's session
// frame, the transcript's session view) renders `SessionPlaceCommands` (`SessionPlaceCommandsView`), which handles them
// for that session in the view's scope, each only where the reader may do it (`usePlaceActs`): Rename session (its
// Rename tick), Archive session and Delete session… (its place's Move), each a page over a place (`place-pages.tsx`),
// Delete session… asking first, as Delete project… does; Move to project… (its place's Move and its own Share), the
// move dialog (`move-session.tsx`); and Switch session…, a page of the sessions beside it (`sessions-here.ts`: its
// place's), newest activity first or ranked by the query while one is typed, the session shown checked, a pick opening
// one, Cmd+K finding it by "Change session" too and listing it among the first at an equal match (`searchTerms`,
// `priority` 1, as New session); and the commands on the session defaults above it (`DefaultsCommandsView`: Set default
// model…, Set default thinking level…, Change default location…). The page hold (`SessionCommandsHold`) offers
// Restore session… for archived sessions below Global. When no session view has focus, it also offers Switch session…
// and the defaults commands at Global. Switch session… lists one level. Direct title search in the root menu reaches
// other projects through the session mention source (session-mention-web.ts). No default keys.

import { type FacetSelf, PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	ArchiveIcon,
	ChatBubbleIcon,
	CheckIcon,
	type Command,
	command,
	DeleteIcon,
	EditIcon,
	MoveUpIcon,
	UnarchiveIcon,
	useCommand,
	useLinks,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { SessionWorkspace } from "./contract.ts";
import { PlacePage } from "./contract.web.ts";
import { DefaultsCommandsView, DefaultsHandlers } from "./defaults-commands.tsx";
import { useDefaults } from "./defaults-write.ts";
import { messages } from "./messages.ts";
import { useMoveDialog } from "./move-session.tsx";
import { usePlaceActs } from "./place-acts.ts";
import { sessionsPlugin } from "./plugin.ts";
import { useSessionsHere } from "./sessions-here.ts";

/** Rename session: a page whose query is the new name. */
export const RenameSession: Command = {
	id: sessionsPlugin.id("rename"),
	title: messages.message("renameSession"),
	icon: EditIcon,
};

/** Archive session: a page of its one choice. */
export const ArchiveSession: Command = {
	id: sessionsPlugin.id("archive"),
	title: messages.message("archiveSession"),
	icon: ArchiveIcon,
};

/** Delete session…: a page of its one choice, then the confirm. */
export const DeleteSession: Command = {
	id: sessionsPlugin.id("delete"),
	title: messages.message("deleteSession"),
	icon: DeleteIcon,
};

/** Restore session…: a page of the archived sessions below Global. */
export const RestoreSession: Command = {
	id: sessionsPlugin.id("restore"),
	title: messages.message("restoreSession"),
	icon: UnarchiveIcon,
};

/** Switch session…: a page of the sessions beside the one shown (Global's, where none is). */
export const SwitchSession: Command = {
	id: sessionsPlugin.id("switch"),
	title: messages.message("switchSession"),
	searchTerms: [messages.message("changeSession")],
	priority: 1,
	icon: ChatBubbleIcon,
};

/** Move to project…: the destinations level by level. */
export const MoveSession: Command = {
	id: sessionsPlugin.id("move"),
	title: messages.message("moveSession"),
	icon: MoveUpIcon,
};

/** Declares the sessions plugin's commands from its web facet. */
export function sessionCommands(self: FacetSelf): void {
	for (const each of [RenameSession, ArchiveSession, DeleteSession, RestoreSession, SwitchSession, MoveSession])
		command(self, each);
}

/** `SessionPlaceCommands`' implementation: the handlers on `session` in the view showing it (see the file's head). */
export function SessionPlaceCommandsView({ session }: { readonly session: SessionId }) {
	const acts = usePlaceActs(session);
	const move = useMoveDialog();
	useCommand(
		RenameSession,
		acts?.rename ? () => ({ page: <PlacePage action="rename" place={acts.workspace} /> }) : undefined,
	);
	useCommand(
		ArchiveSession,
		acts?.move ? () => ({ page: <PlacePage action="archive" place={acts.workspace} /> }) : undefined,
	);
	useCommand(
		DeleteSession,
		acts?.move ? () => ({ page: <PlacePage action="delete" place={acts.workspace} /> }) : undefined,
	);
	useCommand(MoveSession, acts?.moveTo ? () => move(acts) : undefined);
	useCommand(
		SwitchSession,
		acts === undefined ? undefined : () => ({ page: <SwitchPage current={session} place={acts.parent} /> }),
	);
	return <DefaultsCommandsView place={session} />;
}

/** What the hold reads of Global: its id, which Switch session…'s and the defaults' pages name it by. */
const INFO = ["info"] as const;

/** The page hold: Restore session… and Global's Switch session… and defaults' commands, for the page's life. */
export function SessionCommandsHold() {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const global = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	// Pi's defaults listed through `PI_WORKSPACE`: their list goes with the page's first holds, not once Pi's id answered;
	// their thing by Pi's id (a thing's params never take `""`: the write places a location at their workspace).
	const defaults = useDefaults(PI_WORKSPACE, global);
	useCommand(RestoreSession, () => ({ page: <PlacePage action="restore" kind={SessionWorkspace.name} /> }));
	useCommand(
		SwitchSession,
		global === undefined ? undefined : () => ({ page: <SwitchPage current={undefined} place={global} /> }),
	);
	return global === undefined ? null : <DefaultsHandlers defaults={defaults} listed={PI_WORKSPACE} place={global} />;
}

/** Switch session…'s page: the sessions right below `place`, `current` checked (see the file's head). */
function SwitchPage({ place, current }: { readonly place: WorkspaceId; readonly current: SessionId | undefined }) {
	const here = useSessionsHere(place);
	const query = useCommandMenuQuery();
	const links = useLinks();
	if (here.kind === "loading" || here.kind === "none") return null;
	if (here.kind === "failed")
		return <CommandGroup title={messages.message("errorText", here.error)}>{null}</CommandGroup>;
	const ranked = here.rows
		.map((row) => ({ row, score: rankLabel(query, row.name) }))
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score || b.row.touchedAt - a.row.touchedAt);
	return (
		<CommandGroup title={messages.message("sessionsHere")}>
			{ranked.map(({ row }) => (
				<CommandItem
					icon={current === row.session ? CheckIcon : ChatBubbleIcon}
					key={row.session}
					onPick={() => links.open({ kind: "workspace", workspace: row.session })}
					title={row.name}
				/>
			))}
		</CommandGroup>
	);
}
