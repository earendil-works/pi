// The coding app's command menu commands (target §21, "Commands and keys"; §20), but the sidebar's and the side panel's
// (`pane-commands.tsx`). The app's frame handles New session, New project…, New Thing…, Settings and Restore project…
// for the place it shows (`AppCommands`, in the main area's scope, so a focus anywhere in the app reaches them). New
// session: the app's start screen with its Where preset to the place shown (the rail's focus; in a session, the place
// it is in; with nothing focused, the rail's root), as the app's own "new session" opens it (the piece `~new/<place>`);
// a place that makes none for the reader says so under Where. Outside the app the page hold (`CodingCommandsHold`) handles
// it at the page level: the app's start at home, whose Where is Global. Cmd+K lists it among the first at an equal
// match (`priority` 1, as Switch session…). New project…: the add sheet on a project's make form at the rail's root,
// only where the reader may make one there, opening the project made (as the rail's "+ New" ⋯ New Project does); the
// sheet opens from the frame's state once the handler ran, after the command menu closed. New Thing…: the add sheet at
// the place New session starts at, only where the reader may make something there, as the rail's "New in <place>…"
// opens it (a session picked: the start screen there; anything else made opens), from the frame's state too; in a
// session it makes at the session's place, as the session's own things come from its composer. Settings: the shown
// place's or thing's Settings face in the app (`~settings`), as the rail's ⚙ opens it. Restore project…: the archived
// projects below Global (the sessions plugin's page over a place, `PlacePage`). A project's screen handles Rename
// project…, Archive project and Delete project… for its project (`ProjectCommands`, in its view's scope), each the
// sessions plugin's page over a place, only where the reader may (`usePlaceActs`: Rename, the parent's Move), and the
// commands on its session defaults (`PlaceDefaultsCommands`). The rail orders projects by name, with no order of the
// person's: no Move up or Move down. A session frame handles Pin session or Unpin session in its view's scope, only for
// a present session below the coding rail's root while its Pinned list and the reader's marks are ready (neither in a
// frame another app places). The list reports readiness through the rail's private context. The mark is on the
// session's row in its parent's children, not inferred from the pages Pinned loaded. No default keys: Cmd+N and Cmd+,
// are the browser's own. The page hold also offers Search messages across sessions.

import {
	type FacetSelf,
	MyMarks,
	mayMake,
	type PathRow,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	AddIcon,
	AddThing,
	ArchiveIcon,
	ChatBubbleIcon,
	type Command,
	command,
	DeleteIcon,
	EditIcon,
	homePath,
	KeepIcon,
	KeepOffIcon,
	navigate,
	SettingsIcon,
	type Target,
	UnarchiveIcon,
	useAction,
	useCommand,
	useHeld,
	useWatch,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { PlaceDefaultsCommands, PlacePage, usePlaceActs } from "@earendil-works/p4/v1/web/sessions";
import { useState } from "react";
import { type CodingRoute, SETTINGS } from "./app-route.ts";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { CodingApp, codingPlugin } from "./plugin.ts";
import { pinChange, useCanPin, useRailRoot } from "./rail-data.tsx";
import { isPinned } from "./rail-model.ts";
import { MessageResults } from "./rail-search.tsx";
import { useNewSession } from "./start.tsx";

/** New session: the app's start screen at the place shown. */
export const NewSession: Command = {
	id: codingPlugin.id("new-session"),
	title: messages.message("newSession"),
	priority: 1,
	icon: AddIcon,
};

/** New project…: the add sheet on a project's make form at the rail's root. */
export const NewProject: Command = {
	id: codingPlugin.id("new-project"),
	title: messages.message("newProject"),
	icon: AddIcon,
};

/** New Thing…: the add sheet at the place shown. */
export const NewThing: Command = {
	id: codingPlugin.id("new-thing"),
	title: messages.message("newAny"),
	icon: AddIcon,
};

/** Search readable messages across sessions, only after the command is picked. */
const SearchMessages: Command = {
	id: codingPlugin.id("search-messages"),
	title: messages.message("searchMessages"),
	icon: ChatBubbleIcon,
	forQuery: {
		title: (query) => messages.message("searchMessagesFor", query),
		placeholder: messages.message("messagePlaceholder"),
	},
};

/** Pin session: add the session shown to the reader's pins. */
export const PinSession: Command = {
	id: codingPlugin.id("pin-session"),
	title: messages.message("pinSession"),
	icon: KeepIcon,
};

/** Unpin session: remove the session shown from the reader's pins. */
export const UnpinSession: Command = {
	id: codingPlugin.id("unpin-session"),
	title: messages.message("unpinSession"),
	icon: KeepOffIcon,
};

/** Settings: the shown place's or thing's Settings face. */
export const OpenPlaceSettings: Command = {
	id: codingPlugin.id("settings"),
	title: messages.message("openSettings"),
	icon: SettingsIcon,
};

/** Rename project…: a page whose query is the new name. */
export const RenameProject: Command = {
	id: codingPlugin.id("rename-project"),
	title: messages.message("renameProject"),
	icon: EditIcon,
};

/** Archive project: a page of its one choice. */
export const ArchiveProject: Command = {
	id: codingPlugin.id("archive-project"),
	title: messages.message("archiveProject"),
	icon: ArchiveIcon,
};

/** Delete project…: a page of its one choice, then the confirm. */
export const DeleteProject: Command = {
	id: codingPlugin.id("delete-project"),
	title: messages.message("deleteProject"),
	icon: DeleteIcon,
};

/** Restore project…: a page of the archived projects below Global. */
export const RestoreProject: Command = {
	id: codingPlugin.id("restore-project"),
	title: messages.message("restoreProject"),
	icon: UnarchiveIcon,
};

/** Declares the coding app's commands (see the file's head) from its web facet. */
export function codingCommands(self: FacetSelf): void {
	for (const each of [
		NewSession,
		NewProject,
		NewThing,
		SearchMessages,
		PinSession,
		UnpinSession,
		OpenPlaceSettings,
		RenameProject,
		ArchiveProject,
		DeleteProject,
		RestoreProject,
	])
		command(self, each);
}

/** What New project… and New Thing… read of the rail's root and the place shown: what the reader may make there. */
const MAKES = ["makes"] as const;

/** The add sheet's start for New project…: the project's make form. */
const MAKE_PROJECT = { kind: Project.name } as const;

/** Where the add sheet opened from a command makes, and on which form (none: the place's whole list). */
type Adding = { readonly workspace: WorkspaceId; readonly start: typeof MAKE_PROJECT | undefined };

/** The app frame's handlers for the place it shows (see the file's head). */
export function AppCommands({
	railRoot,
	path,
	focus,
	route,
}: {
	readonly railRoot: WorkspaceId;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
}) {
	// The place a new session is made in: the nearest row of the path that is no session, else the rail's root.
	const place = path.findLast((row) => row.kind !== SessionWorkspace.name)?.workspace ?? railRoot;
	const settled = focus === null || focus.kind === "workspace" || focus.kind === "thing";
	const session = focus?.kind === "workspace" && path.at(-1)?.kind === SessionWorkspace.name;
	const top = useWorkspace(railRoot, MAKES);
	const here = useWorkspace(place, MAKES);
	const newSession = useNewSession();
	// The add sheet's place stays where the command opened it while the app moves on under it.
	const [adding, setAdding] = useState<Adding>();
	useCommand(NewSession, () => route.go({ kind: "start", place }));
	useCommand(
		NewProject,
		top.kind === "ready" && mayMake(top.held.data.makes, Project)
			? () => setAdding({ workspace: railRoot, start: MAKE_PROJECT })
			: undefined,
	);
	useCommand(
		NewThing,
		here.kind === "ready" && here.held.data.makes.length > 0
			? () => setAdding({ workspace: place, start: undefined })
			: undefined,
	);
	useCommand(OpenPlaceSettings, settled && !session ? () => route.go(SETTINGS) : undefined);
	useCommand(RestoreProject, () => ({ page: <PlacePage action="restore" kind={Project.name} /> }));
	return adding === undefined ? null : (
		<AddThing
			instead={newSession}
			onAdded={() => setAdding(undefined)}
			onClose={() => setAdding(undefined)}
			opens
			start={adding.start}
			workspace={adding.workspace}
		/>
	);
}

/** The page hold offers message search everywhere and New session at home outside the app. */
export function CodingCommandsHold() {
	useCommand(NewSession, () => navigate(homePath([], CodingApp)));
	useCommand(SearchMessages, () => ({ page: <MessageResults /> }));
	return null;
}

const INFO = ["info"] as const;
const NO_READ = [] as const;

/** The session frame's handlers for the reader's pin (see the file's head). */
export function SessionPinCommands({ session }: { readonly session: SessionId }) {
	const root = useRailRoot();
	const canPin = useCanPin(root !== undefined && session !== root);
	const own = useWorkspace(canPin ? session : undefined, INFO);
	const info = own.kind === "ready" ? own.held.data.info : undefined;
	// A read would follow `children` as long as anyone holds the parent; the watch ends with the frame.
	const parent = useWorkspace(info?.parent ?? undefined, NO_READ);
	const children = useWatch(parent.kind === "ready" ? parent.held.plain.children : undefined);
	const row = children?.rows.find((child) => child.workspace === session);
	const hold = useHeld(MyMarks, canPin ? {} : undefined, NO_READ);
	const marks = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(marks);
	const pinned = row?.presence.kind === "present" ? isPinned(row) : undefined;
	const toggle =
		marks === undefined || pinned === undefined || action.pending
			? undefined
			: () => action.run((ctx) => marks.set(pinChange(session, !pinned), ctx));
	useCommand(PinSession, pinned === false ? toggle : undefined);
	useCommand(UnpinSession, pinned === true ? toggle : undefined);
	return null;
}

/** A project screen's handlers for its project (see the file's head). */
export function ProjectCommands({ project }: { readonly project: WorkspaceId }) {
	const acts = usePlaceActs(project);
	useCommand(
		RenameProject,
		acts?.rename ? () => ({ page: <PlacePage action="rename" place={acts.workspace} /> }) : undefined,
	);
	useCommand(
		ArchiveProject,
		acts?.move ? () => ({ page: <PlacePage action="archive" place={acts.workspace} /> }) : undefined,
	);
	useCommand(
		DeleteProject,
		acts?.move ? () => ({ page: <PlacePage action="delete" place={acts.workspace} /> }) : undefined,
	);
	return <PlaceDefaultsCommands place={project} />;
}
